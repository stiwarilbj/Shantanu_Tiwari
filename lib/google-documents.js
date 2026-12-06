import { createHash, randomBytes } from 'node:crypto';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

export const DOCUMENT_SCHEMA_VERSION = 2;
export const DOCUMENT_KEY_PREFIX = 'google-docs-style-editor:document:v1:';
export const DOCUMENT_REVISION_KEY_PREFIX = 'google-docs-style-editor:revisions:v1:';
export const CREATE_REQUEST_KEY_PREFIX = 'google-docs-style-editor:create-request:v1:';
export const MAX_DOCUMENT_BYTES = 256 * 1024;
export const MAX_SECTION_COUNT = 100;
export const MAX_SECTION_TEXT_LENGTH = 20_000;
export const MAX_DOCUMENT_REVISIONS = 30;

const DEFAULT_ALLOWED_ORIGIN = 'https://stiwarilbj.github.io';
const FONT_FAMILIES = new Set([
  'Poppins', 'Roboto', 'Open Sans', 'Noto Sans Japanese', 'Montserrat', 'Lato', 'Inter',
  'Roboto Condensed', 'Roboto Mono', 'Oswald', 'Raleway', 'Nunito Sans', 'Nunito', 'Ubuntu',
  'Rubik', 'Playfair Display', 'Merriweather', 'Noto Sans Korean', 'Roboto Slab', 'PT Sans',
  'Kanit', 'Work Sans', 'Mulish', 'Lora', 'DM Sans', 'Noto Sans Traditional Chinese',
  'Fira Sans', 'Quicksand', 'Barlow', 'Inconsolata', 'Manrope', 'Hind Siliguri', 'Heebo',
  'Titillium Web', 'IBM Plex Sans', 'PT Serif', 'Noto Serif', 'Karla', 'Bebas Neue',
  'Nanum Gothic', 'Schibsted Grotesk', 'Libre Franklin', 'Outfit', 'Noto Color Emoji',
  'Josefin Sans', 'Jost', 'Libre Baskerville', 'Source Sans 3', 'Mukta', 'Arial', 'Verdana',
  'Tahoma', 'Trebuchet MS', 'Times New Roman', 'Georgia', 'Garamond', 'Courier New',
  'Brush Script MT'
]);
const FONT_SIZES = new Set([
  '8px', '10px', '12px', '14px', '16px', '18px', '20px', '24px', '28px', '32px', '36px',
  '40px', '48px', '56px', '64px', '72px', '80px', '96px'
]);
const ALLOWED_LINE_HEIGHTS = new Set(['1.1', '1.2', '1.3', '1.6']);
const STYLE_TYPES = ['h1', 'h2', 'p'];
const RATE_LIMITS = {
  create: [10, '1 d'],
  read: [120, '1 h'],
  update: [240, '1 h']
};

let redisClient;
let limiters;

export const jsonBodyConfig = {
  api: {
    bodyParser: {
      sizeLimit: '512kb'
    }
  }
};

export function sendJson(response, status, value) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  return response.status(status).send(JSON.stringify(value));
}

export function applyCors(request, response) {
  const origin = request.headers.origin;
  response.setHeader('Vary', 'Origin');
  if (!origin) return true;

  const allowed = new Set([
    DEFAULT_ALLOWED_ORIGIN,
    ...(process.env.GOOGLE_DOCS_ALLOWED_ORIGINS || '')
      .split(',')
      .map(value => value.trim())
      .filter(Boolean)
  ]);
  if (!allowed.has(origin)) return false;

  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  response.setHeader('Access-Control-Max-Age', '86400');
  return true;
}

export function getServices() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;

  if (!redisClient) {
    redisClient = new Redis({ url, token });
    limiters = Object.fromEntries(Object.entries(RATE_LIMITS).map(([name, [limit, duration]]) => [
      name,
      new Ratelimit({
        redis: redisClient,
        limiter: Ratelimit.slidingWindow(limit, duration),
        prefix: `google-docs-style-editor:${name}:v1`
      })
    ]));
  }

  return { redis: redisClient, limiters };
}

export function getClientIdentifier(request) {
  const realIp = request.headers['x-real-ip'];
  const forwarded = request.headers['x-forwarded-for'];
  const candidate = (typeof realIp === 'string' && realIp.trim())
    || (typeof forwarded === 'string' && forwarded.split(',')[0].trim())
    || 'unknown';
  return createHash('sha256').update(candidate).digest('hex');
}

export async function checkRateLimit(limiter, identifier, response) {
  const result = await limiter.limit(identifier);
  if (result.success) return true;

  const retryAfterSeconds = Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
  response.setHeader('Retry-After', String(retryAfterSeconds));
  sendJson(response, 429, { error: 'Too many requests. Please wait and try again.' });
  return false;
}

export function validateDocument(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Object.assign(new Error('Send a document as JSON.'), { statusCode: 400 });
  }
  if (![1, DOCUMENT_SCHEMA_VERSION].includes(body.schemaVersion)) {
    throw Object.assign(new Error('This document schema version is not supported.'), { statusCode: 400 });
  }
  const legacySchema = body.schemaVersion === 1;
  const allowedFields = new Set(['schemaVersion', 'sections', 'styles', 'expectedRevision', 'creationKey']);
  if (Object.keys(body).some(key => !allowedFields.has(key))) {
    throw Object.assign(new Error('Only document text and styles can be saved.'), { statusCode: 400 });
  }
  if (!Array.isArray(body.sections) || body.sections.length > MAX_SECTION_COUNT) {
    throw Object.assign(new Error(`A document can contain up to ${MAX_SECTION_COUNT} sections.`), { statusCode: 400 });
  }
  if (!body.styles || typeof body.styles !== 'object' || Array.isArray(body.styles)) {
    throw Object.assign(new Error('The document styles are missing or invalid.'), { statusCode: 400 });
  }

  let totalTextLength = 0;
  const usedSectionIds = new Set();
  const sections = body.sections.map((section, index) => {
    if (!section || typeof section !== 'object' || Array.isArray(section)
      || Object.keys(section).some(key => !['id', 'type', 'text'].includes(key))
      || !['h1', 'h2', 'p'].includes(section.type)) {
      throw Object.assign(new Error(`Section ${index + 1} has an unsupported type.`), { statusCode: 400 });
    }
    if (typeof section.text !== 'string' || section.text.length > MAX_SECTION_TEXT_LENGTH) {
      throw Object.assign(new Error(`Section ${index + 1} is too long or has invalid text.`), { statusCode: 400 });
    }
    let id = section.id;
    if (id === undefined && legacySchema) id = randomBytes(6).toString('hex');
    if (typeof id !== 'string' || !/^[a-f0-9]{12}$/.test(id)) {
      throw Object.assign(new Error(`Section ${index + 1} is missing a valid persistent id.`), { statusCode: 400 });
    }
    if (usedSectionIds.has(id)) {
      throw Object.assign(new Error(`Section ${index + 1} repeats another section id.`), { statusCode: 400 });
    }
    usedSectionIds.add(id);
    totalTextLength += Buffer.byteLength(section.text, 'utf8');
    if (totalTextLength > MAX_DOCUMENT_BYTES) {
      throw Object.assign(new Error('The document text is too large.'), { statusCode: 413 });
    }
    return { id, type: section.type, text: section.text };
  });

  const styles = {};
  for (const type of STYLE_TYPES) {
    const style = body.styles[type];
    if (!style || typeof style !== 'object' || Array.isArray(style)) {
      throw Object.assign(new Error(`The ${type} style is missing or invalid.`), { statusCode: 400 });
    }
    if (!FONT_FAMILIES.has(style.fontFamily)) {
      throw Object.assign(new Error(`The ${type} font family is not supported.`), { statusCode: 400 });
    }
    if (!FONT_SIZES.has(style.fontSize)) {
      throw Object.assign(new Error(`The ${type} font size is not supported.`), { statusCode: 400 });
    }
    const colorMatch = typeof style.color === 'string'
      ? style.color.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/)
      : null;
    if (!colorMatch || colorMatch.slice(1).some(value => Number(value) > 255)) {
      throw Object.assign(new Error(`The ${type} color is not supported.`), { statusCode: 400 });
    }
    if (!['400', '700'].includes(style.fontWeight)
      || !['normal', 'italic'].includes(style.fontStyle)
      || !['left', 'center', 'right', 'justify'].includes(style.textAlign)
      || !ALLOWED_LINE_HEIGHTS.has(style.lineHeight)) {
      throw Object.assign(new Error(`The ${type} style contains an unsupported value.`), { statusCode: 400 });
    }

    styles[type] = {
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      color: `rgb(${Number(colorMatch[1])}, ${Number(colorMatch[2])}, ${Number(colorMatch[3])})`,
      textAlign: style.textAlign,
      fontStyle: style.fontStyle,
      lineHeight: style.lineHeight
    };
  }

  const document = { schemaVersion: DOCUMENT_SCHEMA_VERSION, sections, styles };
  if (Buffer.byteLength(JSON.stringify(document), 'utf8') > MAX_DOCUMENT_BYTES) {
    throw Object.assign(new Error('The document is too large to save.'), { statusCode: 413 });
  }
  return document;
}

export function parseStoredDocument(value) {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' ? value : null;
}

export function sendHandlerError(error, response) {
  if (error.statusCode) return sendJson(response, error.statusCode, { error: error.message });
  console.error('Google Docs Style Editor API request failed:', error);
  return sendJson(response, 503, { error: 'The document service is temporarily unavailable. Your local copy is safe.' });
}
