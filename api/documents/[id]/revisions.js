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
  sendJson
} from '../../../lib/google-documents.js';

export const config = jsonBodyConfig;

const BACKFILL_HISTORY_SCRIPT = `
if redis.call('LLEN', KEYS[2]) == 0 then
  local raw = redis.call('GET', KEYS[1])
  if not raw then return 0 end
  local ok, current = pcall(cjson.decode, raw)
  if not ok then return -1 end
  current.summary = 'History started'
  redis.call('LPUSH', KEYS[2], cjson.encode(current))
end
return 1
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
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET, OPTIONS');
    return sendJson(response, 405, { error: 'Use GET to load revision history.' });
  }

  const id = getDocumentId(request);
  if (!isValidDocumentId(id)) return sendJson(response, 400, { error: 'This cloud document link is invalid.' });

  try {
    const services = getServices();
    if (!services) return sendJson(response, 503, { error: 'Cloud documents are not configured yet.' });
    if (!await checkRateLimit(services.limiters.read, getClientIdentifier(request), response)) return;

    const documentKey = `${DOCUMENT_KEY_PREFIX}${id}`;
    const revisionsKey = `${DOCUMENT_REVISION_KEY_PREFIX}${id}`;
    const current = parseStoredDocument(await services.redis.get(documentKey));
    if (!current) return sendJson(response, 404, { error: 'This cloud document does not exist.' });

    const backfillStatus = Number(await services.redis.eval(BACKFILL_HISTORY_SCRIPT, [documentKey, revisionsKey], []));
    if (backfillStatus === 0) return sendJson(response, 404, { error: 'This cloud document does not exist.' });
    if (backfillStatus < 0) return sendJson(response, 500, { error: 'This cloud document history could not be read.' });

    const storedRevisions = await services.redis.lrange(revisionsKey, 0, MAX_DOCUMENT_REVISIONS - 1);
    const revisions = storedRevisions
      .map(parseStoredDocument)
      .filter(revision => Number.isSafeInteger(revision?.revision) && typeof revision?.updatedAt === 'string')
      .map(revision => ({
        revision: revision.revision,
        updatedAt: revision.updatedAt,
        summary: typeof revision.summary === 'string' ? revision.summary : 'Saved revision',
        ...(Number.isSafeInteger(revision.restoredFrom) ? { restoredFrom: revision.restoredFrom } : {})
      }));
    return sendJson(response, 200, {
      id,
      currentRevision: Number(current.revision) || 0,
      revisions
    });
  } catch (error) {
    return sendHandlerError(error, response);
  }
}
