import { timingSafeEqual } from 'node:crypto';
import {
  applyCors,
  getServices,
  sendHandlerError,
  sendJson
} from '../../lib/google-documents.js';
import { FONT_CATALOG_KEY, buildFontCatalog, isFontCatalog } from '../../lib/google-fonts.js';

export const config = { maxDuration: 30 };

function hasValidCronSecret(request) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.authorization;
  if (!secret || typeof authorization !== 'string') return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authorization);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!applyCors(request, response)) return sendJson(response, 403, { error: 'This site is not allowed to refresh the font catalog.' });
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET, OPTIONS');
    return sendJson(response, 405, { error: 'Use GET to refresh the font catalog.' });
  }
  if (!hasValidCronSecret(request)) return sendJson(response, 401, { error: 'A valid scheduled-job authorization token is required.' });

  const apiKey = process.env.GOOGLE_FONTS_API_KEY;
  const services = getServices();
  if (!apiKey || !services) {
    return sendJson(response, 503, { error: 'Set GOOGLE_FONTS_API_KEY and configure Upstash Redis before refreshing the catalog.' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const url = new URL('https://www.googleapis.com/webfonts/v1/webfonts');
    url.searchParams.set('key', apiKey);
    url.searchParams.set('sort', 'popularity');
    url.searchParams.set('fields', 'items(family,category,variants)');
    const upstream = await fetch(url, { signal: controller.signal });
    if (!upstream.ok) {
      console.error('Google Fonts catalog refresh failed:', upstream.status, await upstream.text());
      return sendJson(response, 502, { error: 'Google Fonts could not provide an updated catalog. The previous cached version was kept.' });
    }
    const payload = await upstream.json();
    const catalog = buildFontCatalog(payload.items, new Date().toISOString());
    const previousValue = await services.redis.get(FONT_CATALOG_KEY);
    let previous = previousValue;
    if (typeof previous === 'string') {
      try { previous = JSON.parse(previous); } catch { previous = null; }
    }
    if (isFontCatalog(previous) && JSON.stringify(previous.fonts) === JSON.stringify(catalog.fonts)) {
      catalog.updatedAt = previous.updatedAt;
    }
    await services.redis.set(FONT_CATALOG_KEY, JSON.stringify(catalog));
    return sendJson(response, 200, {
      updatedAt: catalog.updatedAt,
      familyCount: catalog.fonts.length,
      catalogReady: true
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      return sendJson(response, 504, { error: 'Google Fonts catalog refresh timed out. The previous cached version was kept.' });
    }
    return sendHandlerError(error, response);
  } finally {
    clearTimeout(timeout);
  }
}
