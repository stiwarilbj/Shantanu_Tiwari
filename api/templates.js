import { readFileSync } from 'node:fs';
import {
  applyCors,
  sendHandlerError,
  sendJson,
  validateDocument
} from '../lib/google-documents.js';

const TEMPLATE_DATA_URL = new URL('../docs/assets/google-docs-style-editor-templates.json', import.meta.url);
const TEMPLATE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function loadTemplates() {
  const source = JSON.parse(readFileSync(TEMPLATE_DATA_URL, 'utf8'));
  if (source?.schemaVersion !== 1 || !Array.isArray(source.templates) || source.templates.length > 50) {
    throw new Error('The starter template catalog has an unsupported format.');
  }

  const seenIds = new Set();
  return source.templates.map(template => {
    if (!template || typeof template.id !== 'string' || !TEMPLATE_ID_PATTERN.test(template.id) || seenIds.has(template.id)
      || typeof template.name !== 'string' || !template.name.trim() || template.name.length > 80
      || typeof template.description !== 'string' || template.description.length > 240
      || !Array.isArray(template.versions) || !template.versions.length || template.versions.length > 20) {
      throw new Error('The starter template catalog contains an invalid entry.');
    }
    seenIds.add(template.id);

    const seenVersions = new Set();
    const versions = template.versions.map(entry => {
      if (!entry || !Number.isSafeInteger(entry.version) || entry.version < 1 || seenVersions.has(entry.version)
        || entry.document?.schemaVersion !== 3) {
        throw new Error(`Template “${template.name}” has an invalid version.`);
      }
      seenVersions.add(entry.version);
      return { version: entry.version, document: validateDocument(entry.document) };
    }).sort((left, right) => left.version - right.version);

    return {
      id: template.id,
      name: template.name.trim(),
      description: template.description.trim(),
      latestVersion: versions.at(-1).version,
      versions
    };
  });
}

export default function handler(request, response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!applyCors(request, response)) {
    return sendJson(response, 403, { error: 'This site is not allowed to access the starter template catalog.' });
  }
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET, OPTIONS');
    return sendJson(response, 405, { error: 'Use GET to load starter templates.' });
  }

  try {
    const templates = loadTemplates();
    const query = new URL(request.url || '/', 'http://localhost').searchParams;
    const id = query.get('id');
    const versionText = query.get('version');
    if ((id === null) !== (versionText === null)) {
      response.setHeader('Cache-Control', 'no-store');
      return sendJson(response, 400, { error: 'Include both a template id and version, or request the catalog without either.' });
    }

    if (id === null) {
      response.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=3600');
      return sendJson(response, 200, {
        schemaVersion: 1,
        templates: templates.map(({ id: templateId, name, description, latestVersion, versions }) => ({
          id: templateId,
          name,
          description,
          latestVersion,
          versions: versions.map(entry => entry.version)
        }))
      });
    }

    const version = /^\d+$/.test(versionText) ? Number(versionText) : NaN;
    const template = templates.find(entry => entry.id === id);
    const selected = template?.versions.find(entry => entry.version === version);
    if (!selected) {
      response.setHeader('Cache-Control', 'no-store');
      return sendJson(response, 404, { error: 'That starter template version is not available.' });
    }

    response.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    return sendJson(response, 200, {
      id: template.id,
      name: template.name,
      description: template.description,
      version: selected.version,
      document: selected.document
    });
  } catch (error) {
    return sendHandlerError(error, response);
  }
}
