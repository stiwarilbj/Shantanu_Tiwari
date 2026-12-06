import { randomBytes, createHash } from 'node:crypto';
import {
  CREATE_REQUEST_KEY_PREFIX,
  DOCUMENT_KEY_PREFIX,
  DOCUMENT_SCHEMA_VERSION,
  applyCors,
  checkRateLimit,
  getClientIdentifier,
  getServices,
  jsonBodyConfig,
  parseStoredDocument,
  sendHandlerError,
  sendJson,
  validateDocument
} from '../lib/google-documents.js';

export const config = jsonBodyConfig;

const CREATE_DOCUMENT_SCRIPT = `
local previousId = redis.call('GET', KEYS[2])
if previousId then
  return previousId
end
local stored = redis.call('SET', KEYS[1], ARGV[1], 'NX')
if not stored then
  return false
end
redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3])
return ARGV[2]
`;

function validateIdempotencyKey(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{22}$/.test(value);
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!applyCors(request, response)) return sendJson(response, 403, { error: 'This site is not allowed to access cloud documents.' });
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(response, 405, { error: 'Use POST to create a cloud document.' });
  }

  try {
    const services = getServices();
    if (!services) return sendJson(response, 503, { error: 'Cloud documents are not configured yet.' });
    if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
      return sendJson(response, 415, { error: 'Send the document as JSON.' });
    }
    if (!await checkRateLimit(services.limiters.create, getClientIdentifier(request), response)) return;

    const document = validateDocument(request.body);
    if (!validateIdempotencyKey(request.body?.creationKey)) {
      return sendJson(response, 400, { error: 'The cloud document creation key is missing or invalid.' });
    }

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const id = randomBytes(16).toString('base64url');
      const createdAt = new Date().toISOString();
      const record = { ...document, revision: 1, createdAt, updatedAt: createdAt };
      const idempotencyKey = createHash('sha256').update(request.body.creationKey).digest('hex');
      const result = await services.redis.eval(
        CREATE_DOCUMENT_SCRIPT,
        [`${DOCUMENT_KEY_PREFIX}${id}`, `${CREATE_REQUEST_KEY_PREFIX}${idempotencyKey}`],
        [JSON.stringify(record), id, 24 * 60 * 60]
      );
      if (result) {
        const finalId = String(result);
        const saved = finalId === id
          ? record
          : parseStoredDocument(await services.redis.get(`${DOCUMENT_KEY_PREFIX}${finalId}`));
        return sendJson(response, 201, { id: finalId, document: saved, access: 'Anyone with this link can view and edit this document.' });
      }
    }
    return sendJson(response, 503, { error: 'The cloud document could not be created. Please try again.' });
  } catch (error) {
    return sendHandlerError(error, response);
  }
}
