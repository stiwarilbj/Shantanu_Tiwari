import {
  COLLABORATION_GENERATION_KEY_PREFIX,
  COLLABORATION_RESOLUTION_KEY_PREFIX,
  DOCUMENT_KEY_PREFIX,
  applyCors,
  checkRateLimit,
  getClientIdentifier,
  getServices,
  jsonBodyConfig,
  parseStoredDocument,
  sendHandlerError,
  sendJson
} from '../../../lib/google-documents.js';

export const config = jsonBodyConfig;

const ADVANCE_ROOM_GENERATION_SCRIPT = `
local generation = redis.call('INCR', KEYS[1])
redis.call('SET', KEYS[2], ARGV[1], 'EX', tonumber(ARGV[2]))
return generation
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
  if (request.method !== 'GET' && request.method !== 'POST') {
    response.setHeader('Allow', 'GET, POST, OPTIONS');
    return sendJson(response, 405, { error: 'Use GET to read the room generation or POST to confirm a resolved conflict.' });
  }

  const id = getDocumentId(request);
  if (!isValidDocumentId(id)) return sendJson(response, 400, { error: 'This cloud document link is invalid.' });

  try {
    const services = getServices();
    if (!services) return sendJson(response, 503, { error: 'Cloud documents are not configured yet.' });
    const action = request.method === 'GET' ? 'read' : 'update';
    if (!await checkRateLimit(services.limiters[action], getClientIdentifier(request), response)) return;

    const document = parseStoredDocument(await services.redis.get(`${DOCUMENT_KEY_PREFIX}${id}`));
    if (!document) return sendJson(response, 404, { error: 'This cloud document does not exist.' });
    if (request.method === 'GET') {
      const roomGeneration = Number(await services.redis.get(`${COLLABORATION_GENERATION_KEY_PREFIX}${id}`)) || 0;
      return sendJson(response, 200, { id, roomGeneration });
    }
    if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
      return sendJson(response, 415, { error: 'Send the selected cloud revision as JSON.' });
    }
    const revision = request.body?.revision;
    if (!Number.isSafeInteger(revision) || revision < 1) {
      return sendJson(response, 400, { error: 'A valid cloud revision is required.' });
    }
    if (Number(document.revision) !== revision) {
      return sendJson(response, 409, {
        error: 'revision_conflict',
        message: 'The cloud document changed again. Reload it and resolve the newer version first.',
        currentRevision: Number(document.revision) || 0
      });
    }

    // Each client discards a cached Yjs document from an older room generation.
    // The service uses this short-lived marker to replace the stale room on load.
    const roomGeneration = Number(await services.redis.eval(
      ADVANCE_ROOM_GENERATION_SCRIPT,
      [`${COLLABORATION_GENERATION_KEY_PREFIX}${id}`, `${COLLABORATION_RESOLUTION_KEY_PREFIX}${id}`],
      [String(revision), 30 * 24 * 60 * 60]
    ));
    if (!Number.isSafeInteger(roomGeneration) || roomGeneration < 1) {
      return sendJson(response, 503, { error: 'The collaboration room could not be reset safely.' });
    }
    return sendJson(response, 200, { id, revision, roomGeneration, resolved: true });
  } catch (error) {
    return sendHandlerError(error, response);
  }
}
