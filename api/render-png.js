import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const FONT_FAMILY = 'ASCII Art Calibration Mono';
const RENDER_ALGORITHM_VERSION = 'ascii-png-v1';
const MAX_TEXT_LENGTH = 1_000_000;
const MAX_REQUEST_BYTES = 4_000_000;
const MAX_IMAGE_DIMENSION = 16_384;
const MAX_IMAGE_PIXELS = 16_000_000;
const MAX_PNG_BYTES = 4_000_000;
const PNG_CACHE_TTL_MS = 60_000;
const MAX_PNG_CACHE_ENTRIES = 8;
const MAX_PNG_CACHE_BYTES = 8_000_000;
const MAX_COALESCED_RENDER_KEYS = 16;
const DEFAULT_ALLOWED_ORIGIN = 'https://stiwarilbj.github.io';
const COLOR_PATTERN = /^(?:#[\da-f]{3}|#[\da-f]{4}|#[\da-f]{6}|#[\da-f]{8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?(?:\s*,\s*(?:[\d.]+%?))?\s*\)|transparent)$/i;
const pngCache = new Map();
const inFlightRenders = new Map();
let pngCacheBytes = 0;

const fontPath = join(process.cwd(), 'docs', 'assets', 'ascii-art-noto-sans-mono.ttf');
if (!GlobalFonts.registerFromPath(fontPath, FONT_FAMILY, { weight: 400, style: 'normal' })) {
  throw new Error('The bundled ASCII export font could not be registered.');
}

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '4mb'
    }
  }
};

function allowedOrigins() {
  return new Set([
    DEFAULT_ALLOWED_ORIGIN,
    ...(process.env.ASCII_PNG_ALLOWED_ORIGINS || '')
      .split(',')
      .map(origin => origin.trim())
      .filter(Boolean)
  ]);
}

function applyCors(request, response) {
  const origin = request.headers.origin;
  response.setHeader('Vary', 'Origin');
  if (!origin) return true;
  if (!allowedOrigins().has(origin)) return false;

  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  response.setHeader('Access-Control-Max-Age', '86400');
  return true;
}

function sendError(response, status, message) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  return response.status(status).send(JSON.stringify({ error: message }));
}

function boundedNumber(value, fallback, min, max) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

function safeColor(value, fallback) {
  if (typeof value !== 'string' || value.length > 64 || !COLOR_PATTERN.test(value.trim())) return fallback;
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function getRequestSettings(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.text !== 'string') {
    throw Object.assign(new Error('Send JSON with an ASCII text field.'), { statusCode: 400 });
  }
  const text = body.text.replace(/\r\n?/g, '\n');
  if (!text.length || !text.trim()) {
    throw Object.assign(new Error('There is no ASCII text to export.'), { statusCode: 400 });
  }
  if (text.length > MAX_TEXT_LENGTH || text.includes('\0')) {
    throw Object.assign(new Error('The ASCII text is too large or contains an unsupported control character.'), { statusCode: 413 });
  }

  return {
    text,
    fontSize: boundedNumber(body.fontSize, 10, 1, 72),
    lineHeight: boundedNumber(body.lineHeight, 12, 1, 128),
    padding: boundedNumber(body.padding, 20, 0, 128),
    foreground: safeColor(body.foreground, '#000000'),
    background: safeColor(body.background, '#ffffff')
  };
}

function measureLayout(context, settings) {
  context.font = `400 ${settings.fontSize}px "${FONT_FAMILY}"`;
  const lines = settings.text.split('\n');
  const maxLineWidth = lines.reduce((maximum, line) => Math.max(maximum, context.measureText(line).width), 0);
  const metrics = context.measureText('Mg');
  const ascent = Math.max(1, metrics.fontBoundingBoxAscent || metrics.actualBoundingBoxAscent || settings.fontSize * 0.8);
  const descent = Math.max(0, metrics.fontBoundingBoxDescent || metrics.actualBoundingBoxDescent || settings.fontSize * 0.2);
  const lineHeight = Math.max(settings.lineHeight, ascent + descent);
  const width = Math.ceil(maxLineWidth + settings.padding * 2);
  const height = Math.ceil(ascent + descent + (lines.length - 1) * lineHeight + settings.padding * 2);

  if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION || width * height > MAX_IMAGE_PIXELS) {
    throw Object.assign(new Error('This PNG would be too large to render safely. Reduce the output width or preview zoom and try again.'), { statusCode: 413 });
  }
  return { lines, width: Math.max(1, width), height: Math.max(1, height), ascent, lineHeight };
}

function makeRenderKey(settings) {
  const canonicalSettings = JSON.stringify({
    algorithm: RENDER_ALGORITHM_VERSION,
    font: FONT_FAMILY,
    text: settings.text,
    fontSize: settings.fontSize,
    lineHeight: settings.lineHeight,
    padding: settings.padding,
    foreground: settings.foreground,
    background: settings.background
  });
  return createHash('sha256').update(canonicalSettings).digest('hex');
}

function removeCachedPng(key) {
  const entry = pngCache.get(key);
  if (!entry) return;
  pngCache.delete(key);
  pngCacheBytes -= entry.png.byteLength;
}

function getCachedPng(key) {
  const now = Date.now();
  for (const [cachedKey, entry] of pngCache) {
    if (entry.expiresAt <= now) removeCachedPng(cachedKey);
  }

  const entry = pngCache.get(key);
  if (!entry) return null;

  // Promote a hit to the newest LRU position without extending its fixed TTL.
  pngCache.delete(key);
  pngCache.set(key, entry);
  return entry.png;
}

function cachePng(key, png) {
  if (png.byteLength > MAX_PNG_CACHE_BYTES) return;
  removeCachedPng(key);
  while (pngCache.size >= MAX_PNG_CACHE_ENTRIES || pngCacheBytes + png.byteLength > MAX_PNG_CACHE_BYTES) {
    const oldestKey = pngCache.keys().next().value;
    if (oldestKey === undefined) break;
    removeCachedPng(oldestKey);
  }
  pngCache.set(key, { png, expiresAt: Date.now() + PNG_CACHE_TTL_MS });
  pngCacheBytes += png.byteLength;
}

async function encodePng(settings) {
  const measurementCanvas = createCanvas(1, 1);
  const measurementContext = measurementCanvas.getContext('2d');
  const layout = measureLayout(measurementContext, settings);
  const canvas = createCanvas(layout.width, layout.height);
  const context = canvas.getContext('2d');
  context.font = `400 ${settings.fontSize}px "${FONT_FAMILY}"`;
  context.textBaseline = 'alphabetic';

  if (settings.background !== 'transparent') {
    context.fillStyle = settings.background;
    context.fillRect(0, 0, layout.width, layout.height);
  }

  context.fillStyle = settings.foreground;
  layout.lines.forEach((line, index) => {
    context.fillText(line, settings.padding, settings.padding + layout.ascent + index * layout.lineHeight);
  });

  const png = await canvas.encode('png');
  if (png.byteLength > MAX_PNG_BYTES) {
    throw Object.assign(new Error('This PNG is too detailed to send at this size. Reduce the output width or preview zoom and try again.'), { statusCode: 413 });
  }
  return png;
}

async function getOrRenderPng(settings) {
  const key = makeRenderKey(settings);
  const cachedPng = getCachedPng(key);
  if (cachedPng) return { png: cachedPng, cacheStatus: 'HIT' };

  const inFlight = inFlightRenders.get(key);
  if (inFlight) return { png: await inFlight, cacheStatus: 'COALESCED' };

  if (inFlightRenders.size >= MAX_COALESCED_RENDER_KEYS) {
    const png = await encodePng(settings);
    cachePng(key, png);
    return { png, cacheStatus: 'MISS' };
  }

  const render = encodePng(settings).then(png => {
    cachePng(key, png);
    return png;
  });
  inFlightRenders.set(key, render);
  try {
    return { png: await render, cacheStatus: 'MISS' };
  } finally {
    if (inFlightRenders.get(key) === render) inFlightRenders.delete(key);
  }
}

export default async function handler(request, response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cache-Control', 'no-store');

  if (!applyCors(request, response)) {
    return sendError(response, 403, 'This site is not allowed to use the PNG export service.');
  }
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST, OPTIONS');
    return sendError(response, 405, 'Use POST to render a PNG.');
  }

  const requestBytes = Number(request.headers['content-length']);
  if (Number.isFinite(requestBytes) && requestBytes > MAX_REQUEST_BYTES) {
    return sendError(response, 413, 'The export request is too large. Reduce the output width and try again.');
  }
  if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
    return sendError(response, 415, 'Send the export settings as JSON.');
  }

  let body;
  try {
    body = request.body;
  } catch (_) {
    return sendError(response, 400, 'The export request is not valid JSON.');
  }

  try {
    const settings = getRequestSettings(body);
    const { png, cacheStatus } = await getOrRenderPng(settings);

    response.setHeader('Content-Type', 'image/png');
    response.setHeader('Content-Length', String(png.byteLength));
    response.setHeader('Content-Disposition', 'attachment; filename="ascii-art.png"');
    response.setHeader('X-Render-Cache', cacheStatus);
    return response.status(200).send(png);
  } catch (error) {
    if (error.statusCode) return sendError(response, error.statusCode, error.message);
    console.error('PNG rendering failed:', error);
    return sendError(response, 500, 'The PNG could not be rendered. Please try again.');
  }
}
