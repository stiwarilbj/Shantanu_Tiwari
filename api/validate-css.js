import postcss from 'postcss';
import {
  applyCors,
  checkRateLimit,
  getClientIdentifier,
  getServices,
  sendHandlerError,
  sendJson,
  validateDocument,
  MAX_SECTION_COUNT
} from '../lib/google-documents.js';
import {
  buildGoogleFontsImportUrl,
  createFontStack,
  loadFontCatalog,
  validateSelectedFonts
} from '../lib/google-fonts.js';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '64kb'
    }
  }
};

const SECTION_TYPES = ['h1', 'h2', 'p'];
const FONT_PROPERTIES = ['fontFamily', 'fontSize', 'fontWeight', 'color', 'textAlign', 'fontStyle', 'lineHeight'];
const CSS_PROPERTIES = new Set(['font-family', 'font-size', 'font-weight', 'line-height', 'color', 'text-align', 'font-style', 'text-decoration-line']);
const SECTION_CLASS_NAMES = { h1: 'heading', h2: 'subheading', p: 'paragraph' };

function validateRequest(body) {
  const fail = message => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  const legacySelectors = body?.schemaVersion === 1;
  const supportsInlineRuns = body?.schemaVersion >= 3;
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some(key => !['schemaVersion', 'sections', 'styles'].includes(key))) {
    fail('Send only the editor schema version, section ids and types, and style settings.');
  }
  if (!Array.isArray(body.sections) || body.sections.length > MAX_SECTION_COUNT) {
    fail(`A document can contain up to ${MAX_SECTION_COUNT} sections.`);
  }
  const sections = body.sections.map((section, index) => {
    if (!section || typeof section !== 'object' || Array.isArray(section)
      || Object.keys(section).some(key => !['id', 'type', 'text', ...(supportsInlineRuns ? ['runs'] : [])].includes(key))
      || !SECTION_TYPES.includes(section.type)
      || (!legacySelectors && (typeof section.id !== 'string' || !/^[a-f0-9]{12}$/.test(section.id)))) {
      fail(`Section ${index + 1} has an unsupported type.`);
    }
    return {
      ...(section.id === undefined ? {} : { id: section.id }),
      type: section.type,
      text: typeof section.text === 'string' ? section.text : '',
      ...(section.runs === undefined ? {} : { runs: section.runs })
    };
  });

  if (!body.styles || typeof body.styles !== 'object' || Array.isArray(body.styles)
    || Object.keys(body.styles).length !== SECTION_TYPES.length
    || SECTION_TYPES.some(type => !Object.hasOwn(body.styles, type))) {
    fail('The editor must include one supported style set for h1, h2, and p.');
  }
  for (const type of SECTION_TYPES) {
    const style = body.styles[type];
    if (!style || typeof style !== 'object' || Array.isArray(style)
      || Object.keys(style).length !== FONT_PROPERTIES.length
      || FONT_PROPERTIES.some(property => !Object.hasOwn(style, property))) {
      fail(`The ${type} style contains missing or unsupported properties.`);
    }
  }

  return {
    document: validateDocument({
      schemaVersion: body.schemaVersion,
      sections,
      styles: body.styles
    }),
    legacySelectors
  };
}

function buildFontImport(styles, catalog, activeTypes) {
  const url = buildGoogleFontsImportUrl(styles, catalog, activeTypes);
  return url ? `@import url('${url}');\n\n` : '';
}

function generateCss(document, catalog, { legacySelectors = false } = {}) {
  const activeTypes = [...new Set(document.sections.map(section => section.type))];
  let css = buildFontImport(document.styles, catalog, activeTypes);
  const counts = Object.fromEntries(SECTION_TYPES.map(type => [
    type,
    document.sections.filter(section => section.type === type).length
  ]));
  const expectedRules = new Map();

  for (const type of SECTION_TYPES) {
    const style = document.styles[type];
    const sections = document.sections.filter(section => section.type === type);
    for (let index = 0; index < sections.length; index += 1) {
      const section = sections[index];
      const selector = legacySelectors
        ? (sections.length === 1 ? type : `.${type}_${index + 1}`)
        : `.doc-${SECTION_CLASS_NAMES[type]}-${section.id}`;
      const declarations = {
        'font-family': createFontStack(style.fontFamily, catalog),
        'font-size': style.fontSize,
        'font-weight': style.fontWeight,
        'line-height': style.lineHeight,
        color: style.color,
        'text-align': style.textAlign,
        'font-style': style.fontStyle
      };
      expectedRules.set(selector, declarations);
      css += `${selector} {\n`;
      for (const [property, value] of Object.entries(declarations)) css += `  ${property}: ${value};\n`;
      css += '}\n\n';
      for (const run of section.runs || []) {
        if (!run.id) continue;
        const runDeclarations = {};
        if (run.bold !== undefined) runDeclarations['font-weight'] = run.bold ? '700' : '400';
        if (run.italic !== undefined) runDeclarations['font-style'] = run.italic ? 'italic' : 'normal';
        if (run.underline !== undefined) runDeclarations['text-decoration-line'] = run.underline ? 'underline' : 'none';
        if (run.color) runDeclarations.color = run.color;
        if (!Object.keys(runDeclarations).length) continue;
        const runSelector = `${selector} .doc-run-${run.id}`;
        expectedRules.set(runSelector, runDeclarations);
        css += `${runSelector} {\n`;
        for (const [property, value] of Object.entries(runDeclarations)) css += `  ${property}: ${value};\n`;
        css += '}\n\n';
      }
    }
  }

  return { css: css.trim(), counts, expectedRules };
}

function validateGeneratedCss(css, expectedRules, expectedFontImport, counts, catalog) {
  const errors = [];
  const warnings = [];
  let root;
  try {
    root = postcss.parse(css, { from: undefined });
  } catch (error) {
    return {
      errors: [{
        code: 'css_parse_error',
        message: error.reason || error.message,
        ...(error.line ? { line: error.line } : {}),
        ...(error.column ? { column: error.column } : {})
      }],
      warnings
    };
  }

  const seenSelectors = new Set();
  let seenFontImport = false;
  for (const node of root.nodes) {
    if (node.type === 'atrule') {
      if (node.name !== 'import' || !expectedFontImport || seenFontImport || node.params !== `url('${expectedFontImport}')`) {
        errors.push({ code: 'unsupported_at_rule', message: `Unsupported or unexpected @${node.name} rule.` });
      } else {
        seenFontImport = true;
      }
      continue;
    }
    if (node.type !== 'rule') {
      errors.push({ code: 'unsupported_css_node', message: 'The generated CSS contains an unsupported rule.' });
      continue;
    }

    const selector = node.selector;
    const expectedDeclarations = expectedRules.get(selector);
    if (!expectedDeclarations) {
      errors.push({ code: 'unsupported_selector', message: `Selector “${selector}” is not generated by this editor.` });
      continue;
    }
    if (seenSelectors.has(selector)) {
      errors.push({ code: 'duplicate_selector', message: `Selector “${selector}” appears more than once.` });
      continue;
    }
    seenSelectors.add(selector);

    const seenProperties = new Set();
    for (const child of node.nodes || []) {
      if (child.type !== 'decl') {
        errors.push({ code: 'unsupported_nested_rule', message: `Nested rules are not allowed inside ${selector}.` });
        continue;
      }
      const declaration = child;
      if (!CSS_PROPERTIES.has(declaration.prop)) {
        errors.push({ code: 'unsupported_property', message: `Property “${declaration.prop}” is not allowed.` });
        continue;
      }
      if (seenProperties.has(declaration.prop)) {
        errors.push({ code: 'duplicate_property', message: `Property “${declaration.prop}” is duplicated in ${selector}.` });
      }
      seenProperties.add(declaration.prop);
      if (declaration.important || declaration.value !== expectedDeclarations[declaration.prop]) {
        errors.push({ code: 'invalid_property_value', message: `The ${declaration.prop} value in ${selector} does not match a supported editor setting.` });
      }
    }
    for (const property of Object.keys(expectedDeclarations)) {
      if (!seenProperties.has(property)) {
        errors.push({ code: 'missing_property', message: `The ${selector} rule is missing ${property}.` });
      }
    }
  }

  if (expectedFontImport && !seenFontImport) {
    errors.push({ code: 'missing_font_import', message: 'The generated CSS is missing its expected Google Fonts import.' });
  }
  for (const selector of expectedRules.keys()) {
    if (!seenSelectors.has(selector)) errors.push({ code: 'missing_selector', message: `The generated CSS is missing ${selector}.` });
  }
  for (const type of SECTION_TYPES) {
    if (counts[type] === 0) warnings.push({
      code: 'unused_style',
      message: `The ${type} style is set, but there are no ${type} sections, so its rule was omitted.`
    });
  }
  if (expectedFontImport) warnings.push({
    code: 'remote_font_dependency',
    message: 'Google Fonts are loaded from fonts.googleapis.com and require an internet connection.'
  });
  if (!expectedRules.size) warnings.push({
    code: 'empty_document',
    message: 'There are no document sections, so the CSS contains no style rules.'
  });

  return { errors, warnings };
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!applyCors(request, response)) return sendJson(response, 403, { error: 'This site is not allowed to access the CSS validation service.' });
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(response, 405, { error: 'Use POST to validate generated CSS.' });
  }

  try {
    const services = getServices();
    if (!services) return sendJson(response, 503, { error: 'The CSS validation service is not configured yet.' });
    if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
      return sendJson(response, 415, { error: 'Send the style data as JSON.' });
    }
    if (!await checkRateLimit(services.limiters.read, getClientIdentifier(request), response)) return;

    const { document, legacySelectors } = validateRequest(request.body);
    const catalog = await loadFontCatalog(services.redis);
    const activeTypes = [...new Set(document.sections.map(section => section.type))];
    const fontErrors = validateSelectedFonts(document.styles, catalog, activeTypes);
    const { css, counts, expectedRules } = generateCss(document, catalog, { legacySelectors });
    const fontsImport = buildFontImport(document.styles, catalog, activeTypes).trim();
    let expectedFontImport = '';
    if (fontsImport) {
      const parsedImport = postcss.parse(fontsImport, { from: undefined }).first;
      expectedFontImport = parsedImport.params.match(/^url\('([^']+)'\)$/)?.[1] || '';
    }
    const { errors: cssErrors, warnings } = validateGeneratedCss(css, expectedRules, expectedFontImport, counts, catalog);
    const errors = [...fontErrors, ...cssErrors];
    return sendJson(response, 200, {
      valid: errors.length === 0,
      css,
      errors,
      warnings
    });
  } catch (error) {
    return sendHandlerError(error, response);
  }
}
