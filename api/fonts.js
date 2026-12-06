import {
  applyCors,
  checkRateLimit,
  getClientIdentifier,
  getServices,
  sendHandlerError,
  sendJson
} from '../lib/google-documents.js';
import { getCatalogEtag, loadFontCatalog } from '../lib/google-fonts.js';

export const config = { maxDuration: 10 };

function etagMatches(header, etag) {
  if (typeof header !== 'string') return false;
  return header.split(',').some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === etag);
}

export default async function handler(request, response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
  if (!applyCors(request, response)) return sendJson(response, 403, { error: 'This site is not allowed to access the font catalog.' });
  response.setHeader('Vary', 'Origin, If-None-Match');
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET, OPTIONS');
    return sendJson(response, 405, { error: 'Use GET to load the font catalog.' });
  }

  try {
    const services = getServices();
    if (!services) return sendJson(response, 503, { error: 'The font catalog is not configured yet.' });
    if (!await checkRateLimit(services.limiters.read, getClientIdentifier(request), response)) return;

    const catalog = await loadFontCatalog(services.redis);
    const etag = getCatalogEtag(catalog);
    response.setHeader('ETag', etag);
    if (etagMatches(request.headers['if-none-match'], etag)) return response.status(304).end();
    return sendJson(response, 200, catalog);
  } catch (error) {
    return sendHandlerError(error, response);
  }
}
