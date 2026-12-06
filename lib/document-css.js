import {
  buildGoogleFontsImportUrl,
  createFontStack
} from './google-fonts.js';

const SECTION_TYPES = ['h1', 'h2', 'p'];
const SECTION_CLASS_NAMES = { h1: 'heading', h2: 'subheading', p: 'paragraph' };

export function buildDocumentCss(document, catalog, { legacySelectors = false } = {}) {
  const activeTypes = [...new Set(document.sections.map(section => section.type))];
  const importUrl = buildGoogleFontsImportUrl(document.styles, catalog, activeTypes);
  let css = importUrl ? `@import url('${importUrl}');\n\n` : '';

  for (const type of SECTION_TYPES) {
    const style = document.styles[type];
    const sections = document.sections.filter(item => item.type === type);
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
        css += `${selector} .doc-run-${run.id} {\n`;
        for (const [property, value] of Object.entries(runDeclarations)) css += `  ${property}: ${value};\n`;
        css += '}\n\n';
      }
    }
  }

  const expectedFontImport = importUrl;
  return { css: css.trim(), counts, expectedRules, expectedFontImport };
}

export function generateDocumentCss(document, catalog) {
  return buildDocumentCss(document, catalog).css;
}
