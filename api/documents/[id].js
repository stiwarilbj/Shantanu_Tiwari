import { timingSafeEqual } from 'node:crypto';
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
} from '../../lib/google-documents.js';

export const config = jsonBodyConfig;

function isCollaborationServiceRequest(request) {
  const secret = process.env.GOOGLE_DOCS_COLLABORATION_SECRET;
  const authorization = request.headers.authorization;
  if (!secret || typeof authorization !== 'string') return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const supplied = Buffer.from(authorization);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

const UPDATE_DOCUMENT_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then
  return {0, 0, ''}
end
local ok, current = pcall(cjson.decode, raw)
if not ok then
  return {-1, 0, ''}
end
local revision = tonumber(current.revision) or 0
local expected = tonumber(ARGV[1])
if revision ~= expected then
  return {1, revision, raw}
end
local updated = cjson.decode(ARGV[2])
local sectionStructureChanged = false
local textChanged = false
local styleChanged = false
if current.schemaVersion ~= updated.schemaVersion then
  sectionStructureChanged = true
end
local currentSections = current.sections or {}
local updatedSections = updated.sections or {}
local function runsEqual(left, right)
  left = left or {}
  right = right or {}
  if #left ~= #right then return false end
  for runIndex = 1, #left do
    for _, property in ipairs({'id', 'text', 'bold', 'italic', 'underline', 'color'}) do
      if left[runIndex][property] ~= right[runIndex][property] then return false end
    end
  end
  return true
end
if #currentSections ~= #updatedSections then
  sectionStructureChanged = true
end
for index = 1, math.min(#currentSections, #updatedSections) do
  if currentSections[index].type ~= updatedSections[index].type
    or currentSections[index].id ~= updatedSections[index].id then
    sectionStructureChanged = true
  end
  if currentSections[index].text ~= updatedSections[index].text then
    textChanged = true
  end
  if not runsEqual(currentSections[index].runs, updatedSections[index].runs) then
    textChanged = true
  end
end
for _, elementType in ipairs({'h1', 'h2', 'p'}) do
  local oldStyle = (current.styles or {})[elementType] or {}
  local newStyle = (updated.styles or {})[elementType] or {}
  for _, property in ipairs({'fontFamily', 'fontSize', 'fontWeight', 'color', 'textAlign', 'fontStyle', 'lineHeight'}) do
    if oldStyle[property] ~= newStyle[property] then
      styleChanged = true
    end
  end
end
if not sectionStructureChanged and not textChanged and not styleChanged then
  return {3, revision, raw}
end
local summary
if sectionStructureChanged and #updatedSections > #currentSections then
  summary = 'Added a section'
elseif sectionStructureChanged and #updatedSections < #currentSections then
  summary = 'Removed a section'
elseif sectionStructureChanged then
  summary = 'Changed section structure'
elseif textChanged and styleChanged then
  summary = 'Edited text and changed styles'
elseif textChanged then
  summary = 'Edited text'
else
  summary = 'Changed styles'
end
updated.revision = revision + 1
updated.createdAt = current.createdAt or updated.updatedAt
local encoded = cjson.encode(updated)
redis.call('SET', KEYS[1], encoded)
local snapshot = cjson.decode(encoded)
snapshot.summary = summary
redis.call('LPUSH', KEYS[2], cjson.encode(snapshot))
redis.call('LTRIM', KEYS[2], 0, tonumber(ARGV[3]) - 1)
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
  if (request.method !== 'GET' && request.method !== 'PATCH') {
    response.setHeader('Allow', 'GET, PATCH, OPTIONS');
    return sendJson(response, 405, { error: 'Use GET to load or PATCH to update a cloud document.' });
  }

  const id = getDocumentId(request);
  if (!isValidDocumentId(id)) return sendJson(response, 400, { error: 'This cloud document link is invalid.' });

  try {
    const services = getServices();
    if (!services) return sendJson(response, 503, { error: 'Cloud documents are not configured yet.' });
    const action = request.method === 'GET' ? 'read' : 'update';
    if (!isCollaborationServiceRequest(request)
      && !await checkRateLimit(services.limiters[action], getClientIdentifier(request), response)) return;

    const key = `${DOCUMENT_KEY_PREFIX}${id}`;
    if (request.method === 'GET') {
      const document = parseStoredDocument(await services.redis.get(key));
      if (!document) return sendJson(response, 404, { error: 'This cloud document does not exist.' });
      return sendJson(response, 200, { id, document, access: 'Anyone with this link can view and edit this document.' });
    }

    if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
      return sendJson(response, 415, { error: 'Send the document update as JSON.' });
    }
    const expectedRevision = request.body?.expectedRevision;
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
      return sendJson(response, 400, { error: 'A valid expected revision is required.' });
    }
    const document = validateDocument(request.body);
    const nextRecord = { ...document, updatedAt: new Date().toISOString() };
    const result = await services.redis.eval(
      UPDATE_DOCUMENT_SCRIPT,
      [key, `${DOCUMENT_REVISION_KEY_PREFIX}${id}`],
      [expectedRevision, JSON.stringify(nextRecord), MAX_DOCUMENT_REVISIONS]
    );
    const status = Number(result?.[0]);
    const revision = Number(result?.[1]);
    if (status === 0) return sendJson(response, 404, { error: 'This cloud document no longer exists.' });
    if (status === -1) return sendJson(response, 500, { error: 'This cloud document could not be read.' });
    if (status === 1) {
      const currentDocument = parseStoredDocument(result?.[2]);
      return sendJson(response, 409, {
        error: 'revision_conflict',
        message: 'This document was changed in another tab or device. Both copies are preserved.',
        currentRevision: revision,
        document: currentDocument
      });
    }
    if (status === 3) {
      return sendJson(response, 200, { id, document: parseStoredDocument(result?.[2]), unchanged: true });
    }
    if (status !== 2) return sendJson(response, 500, { error: 'The document update could not be confirmed.' });
    return sendJson(response, 200, { id, document: parseStoredDocument(result?.[2]) });
  } catch (error) {
    return sendHandlerError(error, response);
  }
}
