import { randomBytes, createHash } from 'node:crypto';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

const DEFAULT_ALLOWED_ORIGIN = 'https://stiwarilbj.github.io';
const PRESET_TTL_SECONDS = 30 * 24 * 60 * 60;
const MAX_REQUEST_BYTES = 16 * 1024;
const PRESET_KEY_PREFIX = 'ascii-art:shared-recipe:v1:';
const SUPPORTED_API_VERSION = 1;
const SUPPORTED_ALGORITHM_VERSION = 'ascii-ramp-v4';
const ALLOWED_DITHERING = new Set(['floyd', 'atkinson', 'noise', 'ordered']);
const ALLOWED_EDGES = new Set(['none', 'sobel', 'dog']);
const ALLOWED_THEMES = new Set(['light', 'dark']);

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '16kb'
    }
  }
};

let redisClient;
let createLimiter;
let readLimiter;

function sendJson(response, status, value) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  return response.status(status).send(JSON.stringify(value));
}

function applyCors(request, response) {
  const origin = request.headers.origin;
  response.setHeader('Vary', 'Origin');
  if (!origin) return true;

  const allowed = new Set([
    DEFAULT_ALLOWED_ORIGIN,
    ...(process.env.ASCII_PRESET_ALLOWED_ORIGINS || '')
      .split(',')
      .map(value => value.trim())
      .filter(Boolean)
  ]);
  if (!allowed.has(origin)) return false;

  response.setHeader('Access-Control-Allow-Origin', origin);
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  response.setHeader('Access-Control-Max-Age', '86400');
  return true;
}

function getServices() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;

  if (!redisClient) {
    redisClient = new Redis({ url, token });
    createLimiter = new Ratelimit({
      redis: redisClient,
      limiter: Ratelimit.slidingWindow(30, '1 h'),
      prefix: 'ascii-art:presets:create:v1'
    });
    readLimiter = new Ratelimit({
      redis: redisClient,
      limiter: Ratelimit.slidingWindow(120, '1 h'),
      prefix: 'ascii-art:presets:read:v1'
    });
  }

  return { redis: redisClient, createLimiter, readLimiter };
}

function getClientIdentifier(request) {
  const realIp = request.headers['x-real-ip'];
  const forwarded = request.headers['x-forwarded-for'];
  const candidate = (typeof realIp === 'string' && realIp.trim())
    || (typeof forwarded === 'string' && forwarded.split(',')[0].trim())
    || 'unknown';
  return createHash('sha256').update(candidate).digest('hex');
}

async function checkRateLimit(limiter, identifier, response) {
  const result = await limiter.limit(identifier);
  if (result.success) return true;

  const retryAfterSeconds = Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
  response.setHeader('Retry-After', String(retryAfterSeconds));
  sendJson(response, 429, { error: 'Too many preset requests. Please wait and try again.' });
  return false;
}

function invalidRecipe(message) {
  throw Object.assign(new Error(message), { statusCode: 400 });
}

function numberSetting(settings, name, minimum, maximum, step = 1) {
  const value = settings[name];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum) {
    invalidRecipe(`The ${name} setting is outside its supported range.`);
  }
  const stepPosition = (value - minimum) / step;
  if (Math.abs(stepPosition - Math.round(stepPosition)) > 1e-6) {
    invalidRecipe(`The ${name} setting is not on a supported increment.`);
  }
  return Number(value.toFixed(2));
}

function booleanSetting(settings, name) {
  if (typeof settings[name] !== 'boolean') invalidRecipe(`The ${name} setting must be true or false.`);
  return settings[name];
}

function enumSetting(settings, name, choices) {
  if (typeof settings[name] !== 'string' || !choices.has(settings[name])) {
    invalidRecipe(`The ${name} setting is not supported.`);
  }
  return settings[name];
}

function validateRecipe(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    invalidRecipe('Send a conversion recipe as JSON.');
  }
  if (body.format !== 'ascii-art-conversion-recipe' || body.recipeVersion !== 1) {
    invalidRecipe('This conversion recipe format is not supported.');
  }
  if (body.apiVersion !== SUPPORTED_API_VERSION || body.algorithmVersion !== SUPPORTED_ALGORITHM_VERSION) {
    invalidRecipe('This conversion recipe uses an unsupported algorithm version.');
  }

  const inputSettings = body.settings;
  if (!inputSettings || typeof inputSettings !== 'object' || Array.isArray(inputSettings)) {
    invalidRecipe('The recipe settings are missing or invalid.');
  }
  if (!Array.isArray(body.characterRamp) || body.characterRamp.length < 2 || body.characterRamp.length > 1000) {
    invalidRecipe('The character ramp must contain between 2 and 1,000 characters.');
  }
  if (body.characterRamp.some(character => (
    typeof character !== 'string'
    || Array.from(character).length !== 1
    || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(character)
  ))) {
    invalidRecipe('The character ramp contains an unsupported character.');
  }
  if (!Number.isInteger(body.noiseSeed) || body.noiseSeed < 0 || body.noiseSeed > 0xffffffff) {
    invalidRecipe('The recipe noise seed is invalid.');
  }

  const proportion = inputSettings.characterProportions;
  if (![0.45, 0.6, 0.8].includes(proportion)) {
    invalidRecipe('The character proportions setting is not supported.');
  }
  if (!ALLOWED_THEMES.has(inputSettings.theme)) invalidRecipe('The theme setting is not supported.');

  return {
    format: 'ascii-art-conversion-recipe',
    recipeVersion: 1,
    apiVersion: SUPPORTED_API_VERSION,
    algorithmVersion: SUPPORTED_ALGORITHM_VERSION,
    noiseSeed: body.noiseSeed,
    settings: {
      theme: inputSettings.theme,
      ignoreWhite: booleanSetting(inputSettings, 'ignoreWhite'),
      outputWidth: numberSetting(inputSettings, 'outputWidth', 10, 500, 10),
      brightness: numberSetting(inputSettings, 'brightness', -100, 100, 10),
      contrast: numberSetting(inputSettings, 'contrast', -100, 100, 10),
      blur: numberSetting(inputSettings, 'blur', 0, 3, 0.1),
      invertColors: booleanSetting(inputSettings, 'invertColors'),
      enableDithering: booleanSetting(inputSettings, 'enableDithering'),
      ditherAlgorithm: enumSetting(inputSettings, 'ditherAlgorithm', ALLOWED_DITHERING),
      reverseCharRamp: booleanSetting(inputSettings, 'reverseCharRamp'),
      calibrateCharacterRamp: booleanSetting(inputSettings, 'calibrateCharacterRamp'),
      characterProportions: proportion,
      mirrorHorizontal: booleanSetting(inputSettings, 'mirrorHorizontal'),
      flipVertical: booleanSetting(inputSettings, 'flipVertical'),
      trimLineSpaces: booleanSetting(inputSettings, 'trimLineSpaces'),
      edgeDetection: enumSetting(inputSettings, 'edgeDetection', ALLOWED_EDGES),
      sobelThreshold: numberSetting(inputSettings, 'sobelThreshold', 0, 255),
      dogThreshold: numberSetting(inputSettings, 'dogThreshold', 0, 255),
      zoom: numberSetting(inputSettings, 'zoom', 10, 300, 10)
    },
    characterRamp: body.characterRamp
  };
}

function getRequestedCode(request) {
  try {
    return new URL(request.url, 'https://local.invalid').searchParams.get('code') || '';
  } catch (_) {
    return '';
  }
}

async function createPreset(request, response, services) {
  const requestBytes = Number(request.headers['content-length']);
  if (Number.isFinite(requestBytes) && requestBytes > MAX_REQUEST_BYTES) {
    return sendJson(response, 413, { error: 'This recipe is too large to share.' });
  }
  if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
    return sendJson(response, 415, { error: 'Send the conversion recipe as JSON.' });
  }
  if (!await checkRateLimit(services.createLimiter, getClientIdentifier(request), response)) return;

  const recipe = validateRecipe(request.body);
  const expiresAt = new Date(Date.now() + PRESET_TTL_SECONDS * 1000).toISOString();
  const record = { recipe, expiresAt };
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = randomBytes(8).toString('base64url');
    const result = await services.redis.set(`${PRESET_KEY_PREFIX}${code}`, record, {
      ex: PRESET_TTL_SECONDS,
      nx: true
    });
    if (result === 'OK') return sendJson(response, 201, { code, expiresAt });
  }
  return sendJson(response, 503, { error: 'A share link could not be created. Please try again.' });
}

async function readPreset(request, response, services) {
  const code = getRequestedCode(request);
  if (!/^[A-Za-z0-9_-]{11}$/.test(code)) {
    return sendJson(response, 400, { error: 'This share link code is invalid.' });
  }
  if (!await checkRateLimit(services.readLimiter, getClientIdentifier(request), response)) return;

  const record = await services.redis.get(`${PRESET_KEY_PREFIX}${code}`);
  if (!record || typeof record !== 'object' || !record.recipe) {
    return sendJson(response, 404, { error: 'This share link has expired or does not exist.' });
  }
  return sendJson(response, 200, { recipe: record.recipe, expiresAt: record.expiresAt });
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!applyCors(request, response)) {
    return sendJson(response, 403, { error: 'This site is not allowed to use shared presets.' });
  }
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'GET' && request.method !== 'POST') {
    response.setHeader('Allow', 'GET, POST, OPTIONS');
    return sendJson(response, 405, { error: 'Use GET to load a preset or POST to create one.' });
  }

  try {
    const services = getServices();
    if (!services) {
      return sendJson(response, 503, { error: 'Shared presets are not configured yet.' });
    }
    if (request.method === 'POST') return await createPreset(request, response, services);
    return await readPreset(request, response, services);
  } catch (error) {
    if (error.statusCode) return sendJson(response, error.statusCode, { error: error.message });
    console.error('Shared preset request failed:', error);
    return sendJson(response, 503, { error: 'Shared presets are temporarily unavailable. Please try again.' });
  }
}
