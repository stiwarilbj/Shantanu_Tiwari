import { Server } from '@hocuspocus/server';
import { Redis } from '@upstash/redis';
import * as Y from 'yjs';
import {
  COLLABORATION_GENERATION_KEY_PREFIX,
  COLLABORATION_RESOLUTION_KEY_PREFIX
} from '../lib/google-documents.js';

const DOCUMENT_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const SECTION_ID_PATTERN = /^[a-f0-9]{12}$/;
const ALLOWED_SECTION_TYPES = new Set(['h1', 'h2', 'p']);
const STYLE_TYPES = ['h1', 'h2', 'p'];
const STYLE_PROPERTIES = ['fontFamily', 'fontSize', 'fontWeight', 'color', 'textAlign', 'fontStyle', 'lineHeight'];
const STATE_KEY_PREFIX = 'google-docs-style-editor:collaboration:v1:';
const DEFAULT_ORIGINS = ['https://stiwarilbj.github.io'];
const apiEndpoint = process.env.GOOGLE_DOCS_API_ENDPOINT?.trim();
const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
const collaborationSecret = process.env.GOOGLE_DOCS_COLLABORATION_SECRET?.trim();

if (!apiEndpoint || !redisUrl || !redisToken || !collaborationSecret) {
  throw new Error('Set GOOGLE_DOCS_API_ENDPOINT, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN, and GOOGLE_DOCS_COLLABORATION_SECRET before starting the collaboration service.');
}

const apiBase = new URL(apiEndpoint);
if (!apiBase.pathname.replace(/\/+$/, '').endsWith('/api/documents')) {
  throw new Error('GOOGLE_DOCS_API_ENDPOINT must point to the /api/documents collection endpoint.');
}

const allowedOrigins = new Set([
  ...DEFAULT_ORIGINS,
  ...(process.env.COLLABORATION_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean)
]);
const redis = new Redis({ url: redisUrl, token: redisToken });
const lastCloudSyncAttempt = new Map();
const cloudSyncRetryTimers = new Map();
const documentSaveQueues = new Map();

function clearCloudSyncRetry(documentId) {
  const timer = cloudSyncRetryTimers.get(documentId);
  if (timer) clearTimeout(timer);
  cloudSyncRetryTimers.delete(documentId);
}

function scheduleCloudSyncRetry(documentId, document, delay = 5000) {
  if (cloudSyncRetryTimers.has(documentId)) return;
  const timer = setTimeout(() => {
    cloudSyncRetryTimers.delete(documentId);
    persistAndSync(documentId, document).catch(error => {
      console.error(`Cloud sync retry failed for collaboration document ${documentId}:`, error.message);
    });
  }, Math.max(50, delay));
  timer.unref?.();
  cloudSyncRetryTimers.set(documentId, timer);
}

function documentUrl(documentId) {
  const endpoint = new URL(apiBase);
  endpoint.pathname = `${endpoint.pathname.replace(/\/+$/, '')}/${encodeURIComponent(documentId)}`;
  endpoint.search = '';
  endpoint.hash = '';
  return endpoint;
}

async function getCloudDocument(documentId) {
  const response = await fetch(documentUrl(documentId), {
    headers: { Accept: 'application/json', Authorization: `Bearer ${collaborationSecret}` },
    cache: 'no-store'
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.document) {
    throw new Error(payload.message || payload.error || `Cloud document lookup failed (${response.status}).`);
  }
  return payload.document;
}

function getTypes(document) {
  return {
    order: document.getArray('sectionOrder'),
    sections: document.getMap('sections'),
    styles: document.getMap('styles'),
    metadata: document.getMap('metadata')
  };
}

async function getRoomGeneration(documentId) {
  return Number(await redis.get(`${COLLABORATION_GENERATION_KEY_PREFIX}${documentId}`)) || 0;
}

function seedYDocument(document, cloudDocument, roomGeneration = 0) {
  const types = getTypes(document);
  document.transact(() => {
    for (const section of cloudDocument.sections || []) {
      if (!SECTION_ID_PATTERN.test(section.id) || !ALLOWED_SECTION_TYPES.has(section.type)) continue;
      const stored = new Y.Map();
      stored.set('id', section.id);
      stored.set('type', section.type);
      const text = new Y.Text();
      const runs = Array.isArray(section.runs) && section.runs.length ? section.runs : [{ text: section.text }];
      let offset = 0;
      for (const run of runs) {
        if (!run?.text) continue;
        const attributes = {
          ...(typeof run.bold === 'boolean' ? { bold: run.bold } : {}),
          ...(typeof run.italic === 'boolean' ? { italic: run.italic } : {}),
          ...(typeof run.underline === 'boolean' ? { underline: run.underline } : {}),
          ...(typeof run.color === 'string' ? { color: run.color } : {}),
          ...(SECTION_ID_PATTERN.test(run.id || '') ? { runId: run.id } : {})
        };
        text.insert(offset, run.text, attributes);
        offset += run.text.length;
      }
      stored.set('text', text);
      types.sections.set(section.id, stored);
      types.order.push([section.id]);
    }
    for (const type of STYLE_TYPES) {
      const style = new Y.Map();
      for (const property of STYLE_PROPERTIES) {
        if (cloudDocument.styles?.[type]?.[property] !== undefined) style.set(property, cloudDocument.styles[type][property]);
      }
      types.styles.set(type, style);
    }
    types.metadata.set('schemaVersion', 1);
    types.metadata.set('cloudRevision', Number(cloudDocument.revision) || 1);
    types.metadata.set('cloudBaseline', JSON.stringify(snapshotFromYDocument(document)));
    types.metadata.set('cloudSyncState', 'saved');
    types.metadata.set('roomGeneration', roomGeneration);
  });
}

function runIdFor(documentId, sectionId, offset, attributes) {
  const existing = attributes.runId;
  if (SECTION_ID_PATTERN.test(existing || '')) return existing;
  let hash = 0;
  const source = `${documentId}:${sectionId}:${offset}:${JSON.stringify(attributes)}`;
  for (const character of source) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return hash.toString(16).padStart(12, '0').slice(-12);
}

function snapshotFromYDocument(document) {
  const types = getTypes(document);
  const sections = [];
  const seenSectionIds = new Set();
  for (const id of types.order.toArray()) {
    if (seenSectionIds.has(id)) continue;
    seenSectionIds.add(id);
    const stored = types.sections.get(id);
    if (!(stored instanceof Y.Map) || !SECTION_ID_PATTERN.test(id)) continue;
    const type = stored.get('type');
    const text = stored.get('text');
    if (!ALLOWED_SECTION_TYPES.has(type) || !(text instanceof Y.Text)) continue;
    const runs = [];
    let offset = 0;
    for (const part of text.toDelta()) {
      if (typeof part.insert !== 'string' || !part.insert) continue;
      const attributes = part.attributes || {};
      const run = {
        id: runIdFor(document.guid || 'document', id, offset, attributes),
        text: part.insert,
        ...(typeof attributes.bold === 'boolean' ? { bold: attributes.bold } : {}),
        ...(typeof attributes.italic === 'boolean' ? { italic: attributes.italic } : {}),
        ...(typeof attributes.underline === 'boolean' ? { underline: attributes.underline } : {}),
        ...(typeof attributes.color === 'string' && /^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/.test(attributes.color) ? { color: attributes.color } : {})
      };
      const previous = runs.at(-1);
      if (previous && previous.bold === run.bold && previous.italic === run.italic
        && previous.underline === run.underline && previous.color === run.color) previous.text += run.text;
      else runs.push(run);
      offset += part.insert.length;
    }
    const value = runs.map(run => run.text).join('');
    const hasInlineFormatting = runs.some(run => run.bold !== undefined || run.italic !== undefined || run.underline !== undefined || run.color);
    sections.push({ id, type, text: value, ...(hasInlineFormatting ? { runs } : {}) });
  }

  const styles = {};
  for (const type of STYLE_TYPES) {
    const stored = types.styles.get(type);
    const style = {};
    for (const property of STYLE_PROPERTIES) {
      const value = stored instanceof Y.Map ? stored.get(property) : undefined;
      if (value !== undefined) style[property] = value;
    }
    styles[type] = style;
  }
  return { schemaVersion: 3, sections, styles };
}

function sameDocument(left, right) {
  if (!left || !right || left.schemaVersion !== right.schemaVersion || left.sections.length !== right.sections.length) return false;
  if (left.sections.some((section, index) => {
    const other = right.sections[index];
    return !other || section.id !== other.id || section.type !== other.type || section.text !== other.text
      || JSON.stringify(section.runs || []) !== JSON.stringify(other.runs || []);
  })) return false;
  return STYLE_TYPES.every(type => STYLE_PROPERTIES.every(property => left.styles[type]?.[property] === right.styles[type]?.[property]));
}

async function persistAndSyncNow(documentId, document) {
  const key = `${STATE_KEY_PREFIX}${documentId}`;
  const types = getTypes(document);
  const metadata = types.metadata;
  const currentGeneration = await getRoomGeneration(documentId);
  const documentGeneration = Number(metadata.get('roomGeneration')) || 0;
  if (documentGeneration !== currentGeneration) {
    const message = 'This live room was reset after a conflict. Leave and rejoin to continue.';
    if (metadata.get('cloudSyncState') !== 'offline' || metadata.get('cloudSyncError') !== message
      || metadata.get('roomResetRequired') !== true) {
      document.transact(() => {
        metadata.set('roomResetRequired', true);
        metadata.set('cloudSyncState', 'offline');
        metadata.set('cloudSyncError', message);
      });
    }
    return;
  }
  const encoded = Buffer.from(Y.encodeStateAsUpdate(document)).toString('base64');
  await redis.set(key, encoded);

  if (typeof metadata.get('cloudConflict') === 'string' || metadata.get('roomResetRequired') === true) return;
  const snapshot = snapshotFromYDocument(document);
  let baseline = null;
  try { baseline = JSON.parse(metadata.get('cloudBaseline') || 'null'); } catch { /* a missing baseline forces the safe revision check */ }
  if (baseline && sameDocument(snapshot, baseline)) {
    if (metadata.get('cloudSyncState') !== 'saved') {
      document.transact(() => metadata.set('cloudSyncState', 'saved'));
    }
    return;
  }

  const lastAttempt = lastCloudSyncAttempt.get(documentId) || 0;
  if (Date.now() - lastAttempt < 5000) {
    document.transact(() => metadata.set('cloudSyncState', 'saving'));
    scheduleCloudSyncRetry(documentId, document, 5000 - (Date.now() - lastAttempt));
    return;
  }
  lastCloudSyncAttempt.set(documentId, Date.now());
  document.transact(() => metadata.set('cloudSyncState', 'saving'));
  const expectedRevision = Number(metadata.get('cloudRevision')) || 1;
  try {
    const response = await fetch(documentUrl(documentId), {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${collaborationSecret}`
      },
      body: JSON.stringify({ ...snapshot, expectedRevision })
    });
    const result = await response.json().catch(() => ({}));
    if (response.status === 409 && result.document) {
      clearCloudSyncRetry(documentId);
      document.transact(() => {
        metadata.set('cloudConflict', JSON.stringify({ document: result.document, message: result.message || 'The cloud document changed outside this live room.' }));
        metadata.set('cloudSyncState', 'conflict');
      });
      await redis.set(key, Buffer.from(Y.encodeStateAsUpdate(document)).toString('base64'));
      return;
    }
    if (!response.ok || !result.document) throw new Error(result.message || result.error || `Cloud save failed (${response.status}).`);
    const revision = Number(result.document.revision) || expectedRevision;
    document.transact(() => {
      metadata.set('cloudRevision', revision);
      metadata.set('cloudBaseline', JSON.stringify(snapshot));
      metadata.set('cloudSyncState', 'saved');
      metadata.delete('cloudSyncError');
    });
    await redis.set(key, Buffer.from(Y.encodeStateAsUpdate(document)).toString('base64'));
    clearCloudSyncRetry(documentId);
    lastCloudSyncAttempt.delete(documentId);
  } catch (error) {
    console.error(`Cloud sync failed for collaboration document ${documentId}:`, error.message);
    document.transact(() => {
      metadata.set('cloudSyncState', 'offline');
      metadata.set('cloudSyncError', String(error.message || 'Cloud save failed').slice(0, 240));
    });
    await redis.set(key, Buffer.from(Y.encodeStateAsUpdate(document)).toString('base64'));
    scheduleCloudSyncRetry(documentId, document);
  }
}

function persistAndSync(documentId, document) {
  const previous = documentSaveQueues.get(documentId) || Promise.resolve();
  const current = previous.catch(() => {}).then(() => persistAndSyncNow(documentId, document));
  documentSaveQueues.set(documentId, current);
  return current.finally(() => {
    if (documentSaveQueues.get(documentId) === current) documentSaveQueues.delete(documentId);
  });
}

const server = new Server({
  name: 'google-docs-style-editor-collaboration',
  address: '0.0.0.0',
  port: Number(process.env.PORT) || 1234,
  quiet: true,
  debounce: 500,
  maxDebounce: 2000,
  maxUnauthenticatedQueueSize: 1024 * 1024,
  maxUnauthenticatedQueueMessages: 100,
  maxPendingDocuments: 1,
  async onAuthenticate({ documentName, token, requestHeaders }) {
    if (!DOCUMENT_ID_PATTERN.test(documentName) || token !== documentName) throw new Error('This cloud document link is invalid.');
    const origin = requestHeaders.get('origin');
    if (!origin || !allowedOrigins.has(origin)) throw new Error('This site is not allowed to use live collaboration.');
    return { documentId: documentName };
  },
  async onLoadDocument({ documentName, context }) {
    const documentId = context?.documentId || documentName;
    const document = new Y.Doc({ guid: documentId });
    const stateKey = `${STATE_KEY_PREFIX}${documentId}`;
    const stored = await redis.get(stateKey);
    if (typeof stored === 'string' && stored) {
      Y.applyUpdate(document, Buffer.from(stored, 'base64'));
      const metadata = getTypes(document).metadata;
      const roomGeneration = await getRoomGeneration(documentId);
      const roomNeedsReset = typeof metadata.get('cloudConflict') === 'string' || metadata.get('roomResetRequired') === true;
      if (roomNeedsReset) {
        const resolutionKey = `${COLLABORATION_RESOLUTION_KEY_PREFIX}${documentId}`;
        const selectedRevision = Number(await redis.get(resolutionKey));
        if (Number.isSafeInteger(selectedRevision) && selectedRevision > 0) {
          const cloudDocument = await getCloudDocument(documentId);
          if (Number(cloudDocument.revision) === selectedRevision) {
            // Conflict choices are made after leaving the live room. Re-seed only
            // on a later room load, once the chosen cloud revision is confirmed.
            const resolvedDocument = new Y.Doc({ guid: documentId });
            seedYDocument(resolvedDocument, cloudDocument, roomGeneration);
            await redis.set(stateKey, Buffer.from(Y.encodeStateAsUpdate(resolvedDocument)).toString('base64'));
            await redis.del(resolutionKey);
            document.destroy();
            return resolvedDocument;
          }
          // Someone changed the cloud copy after the selection; keep the conflict
          // visible so it must be resolved against the newest revision.
          await redis.del(resolutionKey);
        }
      }
      const storedGeneration = Number(metadata.get('roomGeneration')) || 0;
      if (!roomNeedsReset && storedGeneration !== roomGeneration) {
        const cloudDocument = await getCloudDocument(documentId);
        const refreshedDocument = new Y.Doc({ guid: documentId });
        seedYDocument(refreshedDocument, cloudDocument, roomGeneration);
        await redis.set(stateKey, Buffer.from(Y.encodeStateAsUpdate(refreshedDocument)).toString('base64'));
        document.destroy();
        return refreshedDocument;
      }
      if (storedGeneration !== roomGeneration) {
        document.transact(() => metadata.set('roomGeneration', roomGeneration));
      }
      if (typeof metadata.get('cloudBaseline') !== 'string') {
        const cloudDocument = await getCloudDocument(documentId);
        document.transact(() => {
          metadata.set('cloudRevision', Number(cloudDocument.revision) || 1);
          metadata.set('cloudBaseline', JSON.stringify(snapshotFromYDocument(document)));
          metadata.set('cloudSyncState', 'saved');
        });
      }
      await persistAndSync(documentId, document);
      return document;
    }

    const cloudDocument = await getCloudDocument(documentId);
    seedYDocument(document, cloudDocument, await getRoomGeneration(documentId));
    await redis.set(stateKey, Buffer.from(Y.encodeStateAsUpdate(document)).toString('base64'));
    return document;
  },
  async onStoreDocument({ documentName, document }) {
    if (!DOCUMENT_ID_PATTERN.test(documentName)) throw new Error('This cloud document link is invalid.');
    await persistAndSync(documentName, document);
  },
  async onRequest({ request, response }) {
    const path = new URL(request.url || '/', 'http://localhost').pathname;
    if (path !== '/healthz') return;
    response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end('ok');
    throw undefined;
  },
  async onListen({ port }) {
    console.log(`Google Docs collaboration service listening on ${port}`);
  }
});

await server.listen();
