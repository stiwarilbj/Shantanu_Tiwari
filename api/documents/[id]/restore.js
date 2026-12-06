import {
  DOCUMENT_KEY_PREFIX,
  DOCUMENT_REVISION_KEY_PREFIX,
  MAX_DOCUMENT_REVISIONS,
  applyCors,
  checkRateLimit,
  getClientIdentifier,
  getServices,
  jsonBodyConfig,
  parseStoredDocument,
  sendHandlerError,
  sendJson,
  validateDocument
} from '../../../lib/google-documents.js';

export const config = jsonBodyConfig;

const RESTORE_DOCUMENT_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return {0, 0, ''} end
local ok, current = pcall(cjson.decode, raw)
if not ok then return {-1, 0, ''} end
local revision = tonumber(current.revision) or 0
if revision ~= tonumber(ARGV[1]) then return {1, revision, raw} end

local restored = cjson.decode(ARGV[2])
restored.revision = revision + 1
restored.createdAt = current.createdAt or restored.createdAt or ARGV[3]
restored.updatedAt = ARGV[3]
local encoded = cjson.encode(restored)
local snapshot = cjson.decode(encoded)
snapshot.summary = 'Restored revision ' .. ARGV[4]
snapshot.restoredFrom = tonumber(ARGV[4])
redis.call('SET', KEYS[1], encoded)
redis.call('LPUSH', KEYS[2], cjson.encode(snapshot))
redis.call('LTRIM', KEYS[2], 0, tonumber(ARGV[5]) - 1)
return {2, revision + 1, encoded}
`;

function getDocumentId(request) {
  const value = request.query?.id;
  return Array.isArray(value) ? value[0] : value;
}

function isValidDocumentId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{22}$/.test(id);
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!applyCors(request, response)) return sendJson(response, 403, { error: 'This site is not allowed to access cloud documents.' });
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(response, 405, { error: 'Use POST to restore a saved revision.' });
  }

  const id = getDocumentId(request);
  if (!isValidDocumentId(id)) return sendJson(response, 400, { error: 'This cloud document link is invalid.' });

  try {
    const services = getServices();
    if (!services) return sendJson(response, 503, { error: 'Cloud documents are not configured yet.' });
    if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
      return sendJson(response, 415, { error: 'Send the restore request as JSON.' });
    }
    if (!await checkRateLimit(services.limiters.update, getClientIdentifier(request), response)) return;

    const { revision: sourceRevision, expectedRevision } = request.body || {};
    if (!Number.isSafeInteger(sourceRevision) || sourceRevision < 1
      || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1
      || Object.keys(request.body || {}).some(key => !['revision', 'expectedRevision'].includes(key))) {
      return sendJson(response, 400, { error: 'Choose a revision and include the current expected revision.' });
    }

    const documentKey = `${DOCUMENT_KEY_PREFIX}${id}`;
    const revisionsKey = `${DOCUMENT_REVISION_KEY_PREFIX}${id}`;
    const current = parseStoredDocument(await services.redis.get(documentKey));
    if (!current) return sendJson(response, 404, { error: 'This cloud document does not exist.' });

    const storedRevisions = await services.redis.lrange(revisionsKey, 0, MAX_DOCUMENT_REVISIONS - 1);
    const selected = storedRevisions
      .map(parseStoredDocument)
      .find(snapshot => snapshot?.revision === sourceRevision);
    if (!selected) return sendJson(response, 404, { error: 'That revision is no longer available.' });

    const document = validateDocument({
      schemaVersion: selected.schemaVersion,
      sections: selected.sections,
      styles: selected.styles
    });
    const restored = { ...document, createdAt: current.createdAt, updatedAt: new Date().toISOString() };
    const result = await services.redis.eval(
      RESTORE_DOCUMENT_SCRIPT,
      [documentKey, revisionsKey],
      [expectedRevision, JSON.stringify(restored), restored.updatedAt, sourceRevision, MAX_DOCUMENT_REVISIONS]
    );
    const status = Number(result?.[0]);
    const latestRevision = Number(result?.[1]);
    if (status === 0) return sendJson(response, 404, { error: 'This cloud document no longer exists.' });
    if (status === -1) return sendJson(response, 500, { error: 'This cloud document could not be read.' });
    if (status === 1) {
      return sendJson(response, 409, {
        error: 'revision_conflict',
        message: 'This document changed while the revision was being restored. Both copies are preserved.',
        currentRevision: latestRevision,
        document: parseStoredDocument(result?.[2])
      });
    }
    if (status !== 2) return sendJson(response, 500, { error: 'The restored revision could not be confirmed.' });
    return sendJson(response, 200, {
      id,
      restoredFrom: sourceRevision,
      document: parseStoredDocument(result?.[2])
    });
  } catch (error) {
    return sendHandlerError(error, response);
  }
}
