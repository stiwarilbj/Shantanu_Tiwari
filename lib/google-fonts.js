import { createHash } from 'node:crypto';

export const FONT_CATALOG_KEY = 'google-docs-style-editor:font-catalog:v1';
export const FONT_CATALOG_SCHEMA_VERSION = 1;

const SYSTEM_FONTS = [
  { family: 'Arial', category: 'sans-serif', fallbacks: ['Helvetica', 'sans-serif'] },
  { family: 'Verdana', category: 'sans-serif', fallbacks: ['Arial', 'sans-serif'] },
  { family: 'Tahoma', category: 'sans-serif', fallbacks: ['Arial', 'sans-serif'] },
  { family: 'Trebuchet MS', category: 'sans-serif', fallbacks: ['Arial', 'sans-serif'] },
  { family: 'Times New Roman', category: 'serif', fallbacks: ['Georgia', 'serif'] },
  { family: 'Georgia', category: 'serif', fallbacks: ['Times New Roman', 'serif'] },
  { family: 'Garamond', category: 'serif', fallbacks: ['Georgia', 'serif'] },
  { family: 'Courier New', category: 'monospace', fallbacks: ['monospace'] },
  { family: 'Brush Script MT', category: 'handwriting', fallbacks: ['cursive'] }
];

const FALLBACKS_BY_CATEGORY = {
  'sans-serif': ['Arial', 'Helvetica', 'sans-serif'],
  serif: ['Georgia', 'Times New Roman', 'serif'],
  monospace: ['Courier New', 'monospace'],
  handwriting: ['cursive'],
  display: ['Arial', 'sans-serif']
};

export const FONT_FAMILY_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,79}$/u;

function makeVariant(weight, style) {
  return { weight: Number(weight), style };
}

function parseGoogleVariant(value) {
  if (value === 'regular') return makeVariant(400, 'normal');
  if (value === 'italic') return makeVariant(400, 'italic');
  const match = /^([1-9]00)(italic)?$/.exec(value);
  return match ? makeVariant(match[1], match[2] ? 'italic' : 'normal') : null;
}

function normalizeFont(font) {
  const variants = [...new Map(font.variants
    .map(parseGoogleVariant)
    .filter(Boolean)
    .map(variant => [`${variant.weight}:${variant.style}`, variant])).values()]
    .sort((left, right) => left.weight - right.weight || left.style.localeCompare(right.style));
  if (!variants.length) return null;
  const category = Object.hasOwn(FALLBACKS_BY_CATEGORY, font.category) ? font.category : 'sans-serif';
  return {
    family: font.family,
    category,
    source: 'google',
    verified: true,
    weights: [...new Set(variants.map(variant => variant.weight))].sort((a, b) => a - b),
    italicStyles: [...new Set(variants.map(variant => variant.style))],
    variants,
    fallbacks: FALLBACKS_BY_CATEGORY[category]
  };
}

export function buildFontCatalog(items, updatedAt = new Date().toISOString()) {
  if (!Array.isArray(items) || items.length > 20_000) {
    throw Object.assign(new Error('Google Fonts returned an invalid font list.'), { statusCode: 502 });
  }
  const fontsByFamily = new Map();
  for (const item of items) {
    if (!item || typeof item.family !== 'string' || !FONT_FAMILY_PATTERN.test(item.family)
      || !Array.isArray(item.variants)) continue;
    const font = normalizeFont(item);
    if (font) fontsByFamily.set(font.family, font);
  }
  for (const font of SYSTEM_FONTS) {
    fontsByFamily.set(font.family, {
      ...font,
      source: 'system',
      verified: true,
      weights: [400, 700],
      italicStyles: ['normal', 'italic'],
      variants: [400, 700].flatMap(weight => ['normal', 'italic'].map(style => makeVariant(weight, style)))
    });
  }
  return {
    schemaVersion: FONT_CATALOG_SCHEMA_VERSION,
    catalogReady: true,
    updatedAt,
    fonts: [...fontsByFamily.values()].sort((left, right) => left.family.localeCompare(right.family))
  };
}

export function buildFallbackFontCatalog() {
  const fonts = SYSTEM_FONTS.map(font => ({
    ...font,
    source: 'system',
    verified: true,
    weights: [400, 700],
    italicStyles: ['normal', 'italic'],
    variants: [400, 700].flatMap(weight => ['normal', 'italic'].map(style => makeVariant(weight, style)))
  }));
  return { schemaVersion: FONT_CATALOG_SCHEMA_VERSION, catalogReady: false, updatedAt: null, fonts };
}

export function isFontCatalog(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && value.schemaVersion === FONT_CATALOG_SCHEMA_VERSION
    && Array.isArray(value.fonts)
    && value.fonts.every(font => font && typeof font.family === 'string'
      && FONT_FAMILY_PATTERN.test(font.family) && Array.isArray(font.variants)
      && Array.isArray(font.weights) && Array.isArray(font.italicStyles)
      && Array.isArray(font.fallbacks)));
}

export async function loadFontCatalog(redis) {
  const stored = await redis.get(FONT_CATALOG_KEY);
  let catalog = stored;
  if (typeof catalog === 'string') {
    try { catalog = JSON.parse(catalog); } catch { catalog = null; }
  }
  return isFontCatalog(catalog) && catalog.catalogReady ? catalog : buildFallbackFontCatalog();
}

export function findFont(catalog, family) {
  return catalog?.fonts?.find(font => font.family === family) || null;
}

export function supportsVariant(font, weight, style) {
  return Boolean(font?.variants?.some(variant => Number(variant.weight) === Number(weight) && variant.style === style));
}

export function getCatalogEtag(catalog) {
  const hash = createHash('sha256').update(JSON.stringify({ schemaVersion: catalog.schemaVersion, fonts: catalog.fonts })).digest('hex');
  return `"${hash}"`;
}

export function createFontStack(family, catalog) {
  const font = findFont(catalog, family);
  const fallbackNames = font?.fallbacks?.length ? font.fallbacks : ['sans-serif'];
  const cssNames = [family, ...fallbackNames].map(name => {
    if (/^[a-z-]+$/i.test(name)) return name;
    return `'${name}'`;
  });
  return cssNames.join(', ');
}

export function buildGoogleFontsImportUrl(styles, catalog, activeTypes = ['h1', 'h2', 'p'], additionalVariants = []) {
  const variantsByFamily = new Map();
  const addVariant = (familyName, fontWeight, fontStyle) => {
    const font = findFont(catalog, familyName);
    if (!font || font.source !== 'google' || !supportsVariant(font, fontWeight, fontStyle)) return;
    if (!variantsByFamily.has(font.family)) variantsByFamily.set(font.family, new Set());
    variantsByFamily.get(font.family).add(`${fontStyle === 'italic' ? 1 : 0},${fontWeight}`);
  };

  for (const type of activeTypes) {
    const style = styles[type];
    if (style) addVariant(style.fontFamily, style.fontWeight, style.fontStyle);
  }
  for (const variant of additionalVariants) {
    if (variant?.fontFamily) addVariant(variant.fontFamily, variant.fontWeight, variant.fontStyle);
  }
  if (!variantsByFamily.size) return '';

  const families = [...variantsByFamily.entries()].sort(([left], [right]) => left.localeCompare(right));
  const familyParams = families.map(([family, variants]) => {
    const values = [...variants].sort((left, right) => {
      const [leftStyle, leftWeight] = left.split(',').map(Number);
      const [rightStyle, rightWeight] = right.split(',').map(Number);
      return leftStyle - rightStyle || leftWeight - rightWeight;
    });
    const hasItalic = values.some(value => value.startsWith('1,'));
    const axes = hasItalic ? 'ital,wght' : 'wght';
    const coordinates = values.map(value => hasItalic ? value : value.split(',')[1]).join(';');
    return `family=${encodeURIComponent(family).replace(/%20/g, '+')}:${axes}@${coordinates}`;
  });
  return `https://fonts.googleapis.com/css2?${familyParams.join('&')}&display=swap`;
}

export function validateSelectedFonts(styles, catalog, activeTypes = ['h1', 'h2', 'p']) {
  const errors = [];
  for (const type of activeTypes) {
    const style = styles[type];
    if (!style) continue;
    const font = findFont(catalog, style.fontFamily);
    if (!catalog.catalogReady && (!font || font.source === 'google')) {
      errors.push({
        code: 'font_catalog_not_ready',
        message: 'The Google Fonts catalog has not been refreshed yet, so supported families and variants cannot be confirmed. Refresh it before exporting.'
      });
      continue;
    }
    if (!font) {
      errors.push({
        code: 'unsupported_font_family',
        message: `“${style.fontFamily}” is not in the current font catalog. Choose an available family before export.`
      });
      continue;
    }
    if (!supportsVariant(font, style.fontWeight, style.fontStyle)) {
      errors.push({
        code: 'unsupported_font_variant',
        message: `${font.family} does not provide ${style.fontWeight} ${style.fontStyle}. Choose a supported weight or style before export.`
      });
    }
  }
  return errors;
}
