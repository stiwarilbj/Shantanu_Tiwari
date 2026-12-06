import { randomBytes } from 'node:crypto';
import { parseFragment } from 'parse5';

export const MAX_HTML_IMPORT_BYTES = 64 * 1024;
const MAX_IMPORT_SECTIONS = 100;
const MAX_SECTION_TEXT = 20_000;
const MAX_TOTAL_TEXT = 256 * 1024;
const BLOCK_TYPES = new Map([
  ['h1', 'h1'], ['h2', 'h2'], ['h3', 'h2'], ['h4', 'h2'], ['h5', 'h2'], ['h6', 'h2'],
  ['p', 'p'], ['li', 'p'], ['blockquote', 'p'], ['pre', 'p'], ['address', 'p'],
  ['div', 'p'], ['section', 'p'], ['article', 'p']
]);
const CONTAINER_TAGS = new Set(['html', 'body', 'main', 'header', 'footer', 'nav', 'ul', 'ol']);
const DROP_CONTENT_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template', 'noscript', 'canvas', 'video', 'audio']);
const NAMED_COLORS = new Map(Object.entries({
  black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], green: [0, 128, 0], blue: [0, 0, 255],
  yellow: [255, 255, 0], orange: [255, 165, 0], purple: [128, 0, 128], gray: [128, 128, 128], grey: [128, 128, 128],
  navy: [0, 0, 128], teal: [0, 128, 128], maroon: [128, 0, 0], lime: [0, 255, 0], aqua: [0, 255, 255],
  fuchsia: [255, 0, 255], silver: [192, 192, 192], olive: [128, 128, 0], transparent: null
}));

function fail(message, statusCode = 400) {
  throw Object.assign(new Error(message), { statusCode });
}

function randomId() {
  return randomBytes(6).toString('hex');
}

function rgb(values) {
  return `rgb(${values.map(value => Math.round(value)).join(', ')})`;
}

function normalizeColor(value) {
  const color = value.trim().toLowerCase();
  if (NAMED_COLORS.has(color)) {
    const values = NAMED_COLORS.get(color);
    return values ? rgb(values) : null;
  }
  const hex = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (hex) {
    const normalized = hex.length === 3 ? [...hex].map(character => character + character).join('') : hex;
    return rgb([0, 2, 4].map(index => Number.parseInt(normalized.slice(index, index + 2), 16)));
  }
  const match = color.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|1|0?\.\d+))?\s*\)$/);
  if (!match) return null;
  const channels = match.slice(1, 4).map(Number);
  if (channels.some(channel => channel > 255) || (match[4] !== undefined && Number(match[4]) !== 1)) return null;
  return rgb(channels);
}

function copyFormat(format) {
  return {
    ...(format.bold === undefined ? {} : { bold: format.bold }),
    ...(format.italic === undefined ? {} : { italic: format.italic }),
    ...(format.underline === undefined ? {} : { underline: format.underline }),
    ...(format.color ? { color: format.color } : {})
  };
}

function formatInline(node, inherited, warnings) {
  const format = { ...inherited };
  const tag = node.tagName;
  if (tag === 'b' || tag === 'strong') format.bold = true;
  if (tag === 'i' || tag === 'em') format.italic = true;
  if (tag === 'u') format.underline = true;
  const style = node.attrs?.find(attribute => attribute.name === 'style')?.value || '';
  for (const declaration of style.split(';')) {
    const separator = declaration.indexOf(':');
    if (separator < 1) continue;
    const property = declaration.slice(0, separator).trim().toLowerCase();
    const value = declaration.slice(separator + 1).trim();
    if (property === 'color') {
      const color = normalizeColor(value);
      if (color) format.color = color;
      else warnings.add('Some unsupported or transparent text colors were removed.');
    } else if (property === 'font-weight') {
      if (/^(bold|bolder|[6-9]00)$/i.test(value)) format.bold = true;
      else if (/^(normal|lighter|[1-5]00)$/i.test(value)) format.bold = false;
      else warnings.add('Some unsupported inline styles were removed.');
    } else if (property === 'font-style') {
      if (/^(italic|oblique)$/i.test(value)) format.italic = true;
      else if (/^normal$/i.test(value)) format.italic = false;
      else warnings.add('Some unsupported inline styles were removed.');
    } else if (property === 'text-decoration' || property === 'text-decoration-line') {
      if (/\bunderline\b/i.test(value)) format.underline = true;
      else if (/^(none|overline|line-through)$/i.test(value)) format.underline = false;
      else warnings.add('Some unsupported inline styles were removed.');
    } else if (!['font-weight', 'font-style', 'text-decoration', 'text-decoration-line'].includes(property)) {
      warnings.add('Unsupported inline CSS was removed.');
    }
  }
  return format;
}

function sameFormat(left, right) {
  return left.bold === right.bold && left.italic === right.italic
    && left.underline === right.underline && left.color === right.color;
}

function appendText(runs, text, format) {
  if (!text) return;
  const last = runs.at(-1);
  if (last && sameFormat(last, format)) last.text += text;
  else runs.push({ text, ...copyFormat(format) });
}

function trimRuns(runs) {
  const result = runs.map(run => ({ ...run }));
  while (result.length && !result[0].text.trim()) result.shift();
  while (result.length && !result.at(-1).text.trim()) result.pop();
  if (result.length) {
    result[0].text = result[0].text.replace(/^\s+/, '');
    result.at(-1).text = result.at(-1).text.replace(/\s+$/, '');
  }
  return result.filter(run => run.text);
}

function isBlock(node) {
  return node?.nodeName === 'hr' || (node?.tagName && (BLOCK_TYPES.has(node.tagName) || CONTAINER_TAGS.has(node.tagName)));
}

function importHtmlNodes(nodes) {
  const sections = [];
  const warnings = new Set();
  const baseFormat = {};
  let visitedNodes = 0;

  function countNode(depth) {
    visitedNodes += 1;
    if (visitedNodes > 25_000) fail('This HTML contains too many elements to import safely.', 413);
    if (depth > 64) fail('This HTML is nested too deeply to import safely.');
  }

  function pushSection(type, runs) {
    const normalizedRuns = trimRuns(runs);
    if (!normalizedRuns.length) return;
    const text = normalizedRuns.map(run => run.text).join('');
    if (text.length > MAX_SECTION_TEXT) fail('A paragraph is too long to import. Keep each section under 20,000 characters.', 413);
    const hasInlineFormatting = normalizedRuns.some(run => run.bold !== undefined || run.italic !== undefined || run.underline !== undefined || run.color);
    sections.push({
      id: randomId(),
      type,
      text,
      ...(hasInlineFormatting ? {
        runs: normalizedRuns.map(run => ({
          ...(run.bold !== undefined || run.italic !== undefined || run.underline !== undefined || run.color ? { id: randomId() } : {}),
          ...run
        }))
      } : {})
    });
    if (sections.length > MAX_IMPORT_SECTIONS) fail(`Import up to ${MAX_IMPORT_SECTIONS} sections at a time.`, 413);
  }

  function collectInline(node, inherited, runs, depth = 0) {
    if (!node) return;
    countNode(depth);
    if (node.nodeName === '#text') {
      appendText(runs, node.value || '', inherited);
      return;
    }
    if (!node.tagName || DROP_CONTENT_TAGS.has(node.tagName)) {
      if (node.tagName && DROP_CONTENT_TAGS.has(node.tagName)) warnings.add('Scripts, embedded media, and active content were removed.');
      return;
    }
    if (node.tagName === 'br') {
      appendText(runs, '\n', inherited);
      return;
    }
    if (isBlock(node)) return;
    const nextFormat = formatInline(node, inherited, warnings);
    for (const child of node.childNodes || []) collectInline(child, nextFormat, runs, depth + 1);
  }

  function processBlock(node, depth = 0) {
    countNode(depth);
    const tag = node.tagName;
    if (tag === 'hr') return;
    if (DROP_CONTENT_TAGS.has(tag)) {
      warnings.add('Scripts, embedded media, and active content were removed.');
      return;
    }
    if (CONTAINER_TAGS.has(tag)) {
      processNodes(node.childNodes || [], depth + 1);
      return;
    }
    const type = BLOCK_TYPES.get(tag) || 'p';
    const runs = [];
    const blockFormat = formatInline(node, baseFormat, warnings);
    for (const child of node.childNodes || []) {
      if (isBlock(child)) {
        if (runs.length) {
          pushSection(type, runs.splice(0));
        }
        processBlock(child, depth + 1);
      } else {
        collectInline(child, blockFormat, runs, depth + 1);
      }
    }
    pushSection(type, runs);
  }

  function processNodes(children, depth = 0) {
    const looseRuns = [];
    for (const node of children || []) {
      if (isBlock(node)) {
        if (looseRuns.length) pushSection('p', looseRuns.splice(0));
        processBlock(node, depth + 1);
      } else {
        collectInline(node, baseFormat, looseRuns, depth + 1);
      }
    }
    if (looseRuns.length) pushSection('p', looseRuns);
  }

  processNodes(nodes);
  if (!sections.length) fail('No headings or paragraph text were found in that HTML.');
  const totalTextLength = Buffer.byteLength(sections.map(section => section.text).join(''), 'utf8');
  if (totalTextLength > MAX_TOTAL_TEXT) fail('The imported text is too large. Use a smaller HTML document.', 413);
  return { sections, warnings: [...warnings] };
}

export function convertHtmlToSections(source) {
  if (typeof source !== 'string') fail('Paste HTML text or select an HTML file.');
  if (Buffer.byteLength(source, 'utf8') > MAX_HTML_IMPORT_BYTES) {
    fail('HTML imports are limited to 64 KB. Remove images and embedded content, then try again.', 413);
  }
  const fragment = parseFragment(source, { scriptingEnabled: false });
  return importHtmlNodes(fragment.childNodes);
}
