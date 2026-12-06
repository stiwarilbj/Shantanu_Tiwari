import { createHash, randomBytes } from 'node:crypto';
import {
  DOCUMENT_KEY_PREFIX,
  DOCUMENT_SHARE_INDEX_KEY_PREFIX,
  DOCUMENT_SHARE_TOKEN_KEY_PREFIX,
  MAX_DOCUMENT_SHARES,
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

const CREATE_SHARE_SCRIPT = `
local document = redis.call('GET', KEYS[1])
if not document then return {0} end

local indexed = redis.call('HGETALL', KEYS[2])
for index = 1, #indexed, 2 do
  local ok, share = pcall(cjson.decode, indexed[index + 1])
  local expiry = ok and tonumber(share.expiresAtMs) or 0
  if not ok or (expiry > 0 and expiry <= tonumber(ARGV[4])) then
    if ok and share.tokenHash then redis.call('DEL', '${DOCUMENT_SHARE_TOKEN_KEY_PREFIX}' .. share.tokenHash) end
    redis.call('HDEL', KEYS[2], indexed[index])
  end
end

if redis.call('HLEN', KEYS[2]) >= tonumber(ARGV[5]) then return {-1} end
local stored = redis.call('SET', KEYS[3], ARGV[1], 'NX')
if not stored then return {-2} end
if tonumber(ARGV[6]) > 0 then redis.call('EXPIRE', KEYS[3], tonumber(ARGV[6])) end
redis.call('HSET', KEYS[2], ARGV[2], ARGV[3])
return {1}
`;

const REVOKE_SHARE_SCRIPT = `
local raw = redis.call('HGET', KEYS[2], ARGV[1])
if not raw then return 0 end
local ok, share = pcall(cjson.decode, raw)
if ok and share.tokenHash then redis.call('DEL', '${DOCUMENT_SHARE_TOKEN_KEY_PREFIX}' .. share.tokenHash) end
redis.call('HDEL', KEYS[2], ARGV[1])
return 1
`;

function getDocumentId(request) {
  const value = request.query?.id;
  return Array.isArray(value) ? value[0] : value;
}

function isValidDocumentId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{22}$/.test(id);
}

function publicShareDetails(share) {
  return {
    shareId: share.shareId,
    createdAt: share.createdAt,
    expiresAt: share.expiresAt || null,
    revision: share.revision
  };
}

function getExpiration(body, now) {
  if (body === undefined) body = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some(key => key !== 'expiresAt')) {
    throw Object.assign(new Error('Send only an optional expiresAt date.'), { statusCode: 400 });
  }
  if (body.expiresAt === undefined || body.expiresAt === null) return { expiresAt: null, expiresAtMs: 0, ttlSeconds: 0 };
  if (typeof body.expiresAt !== 'string') {
    throw Object.assign(new Error('The expiration date must be an ISO date or null.'), { statusCode: 400 });
  }
  const expiresAtMs = Date.parse(body.expiresAt);
  const maxExpirationMs = now + 365 * 24 * 60 * 60 * 1000;
  if (!Number.isFinite(expiresAtMs) || expiresAtMs < now + 60_000 || expiresAtMs > maxExpirationMs) {
    throw Object.assign(new Error('Choose an expiration at least one minute away and within one year, or select no expiration.'), { statusCode: 400 });
  }
  return {
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresAtMs,
    ttlSeconds: Math.ceil((expiresAtMs - now) / 1000)
  };
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!applyCors(request, response)) return sendJson(response, 403, { error: 'This site is not allowed to access cloud documents.' });
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (!['GET', 'POST', 'DELETE'].includes(request.method)) {
    response.setHeader('Allow', 'GET, POST, DELETE, OPTIONS');
    return sendJson(response, 405, { error: 'Use GET to list shares, POST to create one, or DELETE to revoke one.' });
  }

  const id = getDocumentId(request);
  if (!isValidDocumentId(id)) return sendJson(response, 400, { error: 'This cloud document link is invalid.' });

  try {
    const services = getServices();
    if (!services) return sendJson(response, 503, { error: 'Cloud documents are not configured yet.' });
    const limiterName = request.method === 'GET' ? 'shareList' : request.method === 'POST' ? 'shareCreate' : 'shareRevoke';
    if (!await checkRateLimit(services.limiters[limiterName], getClientIdentifier(request), response)) return;

    const documentKey = `${DOCUMENT_KEY_PREFIX}${id}`;
    const indexKey = `${DOCUMENT_SHARE_INDEX_KEY_PREFIX}${id}`;
    const source = parseStoredDocument(await services.redis.get(documentKey));
    if (!source) return sendJson(response, 404, { error: 'This cloud document does not exist.' });

    if (request.method === 'GET') {
      const index = await services.redis.hgetall(indexKey) || {};
      const now = Date.now();
      const shares = Object.values(index)
        .map(parseStoredDocument)
        .filter(share => share && (!share.expiresAtMs || share.expiresAtMs > now))
        .map(publicShareDetails)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
      return sendJson(response, 200, { id, shares });
    }

    if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
      return sendJson(response, 415, { error: 'Send the share action as JSON.' });
    }

    if (request.method === 'DELETE') {
      const shareId = request.body?.shareId;
      if (typeof shareId !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(shareId)
        || Object.keys(request.body || {}).some(key => key !== 'shareId')) {
        return sendJson(response, 400, { error: 'Choose a valid share link to revoke.' });
      }
      const revoked = Number(await services.redis.eval(REVOKE_SHARE_SCRIPT, [documentKey, indexKey], [shareId]));
      if (revoked !== 1) return sendJson(response, 404, { error: 'That share link is no longer active.' });
      return sendJson(response, 200, { shareId, revoked: true });
    }

    const expiration = getExpiration(request.body, Date.now());
    const document = validateDocument({
      schemaVersion: source.schemaVersion,
      sections: source.sections,
      styles: source.styles
    });
    const createdAt = new Date().toISOString();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const token = randomBytes(32).toString('base64url');
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const shareId = randomBytes(12).toString('base64url');
      const share = {
        shareId,
        tokenHash,
        createdAt,
        expiresAt: expiration.expiresAt,
        expiresAtMs: expiration.expiresAtMs,
        revision: Number.isSafeInteger(source.revision) ? source.revision : 1,
        snapshot: document
      };
      const metadata = { ...share };
      delete metadata.snapshot;
      const result = await services.redis.eval(
        CREATE_SHARE_SCRIPT,
        [documentKey, indexKey, `${DOCUMENT_SHARE_TOKEN_KEY_PREFIX}${tokenHash}`],
        [JSON.stringify(share), shareId, JSON.stringify(metadata), Date.now(), MAX_DOCUMENT_SHARES, expiration.ttlSeconds]
      );
      const status = Number(result?.[0]);
      if (status === 0) return sendJson(response, 404, { error: 'This cloud document no longer exists.' });
      if (status === -1) return sendJson(response, 409, { error: `A document can have up to ${MAX_DOCUMENT_SHARES} active share links.` });
      if (status === 1) {
        return sendJson(response, 201, {
          ...publicShareDetails(share),
          token,
          sharePath: `/api/shares/${token}`,
          readOnly: true
        });
      }
    }
    return sendJson(response, 503, { error: 'A secure share link could not be created. Please try again.' });
  } catch (error) {
    return sendHandlerError(error, response);
  }
}
