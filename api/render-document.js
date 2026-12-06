import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import {
  applyCors,
  checkRateLimit,
  getClientIdentifier,
  getServices,
  sendJson,
  validateDocument
} from '../lib/google-documents.js';
import {
  buildGoogleFontsImportUrl,
  createFontStack,
  findFont,
  loadFontCatalog,
  validateSelectedFonts
} from '../lib/google-fonts.js';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '512kb'
    }
  }
};

const MAX_PDF_HEIGHT = 48_000;
const MAX_PNG_PIXELS = 10_000_000;
const MAX_RENDER_BYTES = 4_000_000;
const PAGE_WIDTH = 816;
const PAGE_HEIGHT = 1_056;
const RENDER_TIMEOUT_MS = 20_000;

function htmlEscape(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function htmlText(value) {
  return htmlEscape(value).replace(/\r\n?|\n/g, '<br>');
}

function runMarkup(run) {
  const declarations = [];
  if (run.bold !== undefined) declarations.push(`font-weight:${run.bold ? '700' : '400'}`);
  if (run.italic !== undefined) declarations.push(`font-style:${run.italic ? 'italic' : 'normal'}`);
  if (run.underline !== undefined) declarations.push(`text-decoration:${run.underline ? 'underline' : 'none'}`);
  if (run.color) declarations.push(`color:${run.color}`);
  const content = htmlText(run.text);
  return declarations.length ? `<span style="${declarations.join(';')}">${content}</span>` : content;
}

function collectGoogleFontVariants(document) {
  const variants = [];
  for (const section of document.sections) {
    const base = document.styles[section.type];
    for (const run of section.runs || []) {
      if (run.bold === undefined && run.italic === undefined) continue;
      variants.push({
        fontFamily: base.fontFamily,
        fontWeight: run.bold === undefined ? base.fontWeight : run.bold ? '700' : '400',
        fontStyle: run.italic === undefined ? base.fontStyle : run.italic ? 'italic' : 'normal'
      });
    }
  }
  return variants;
}

function buildRenderHtml(document, catalog, fontCssUrl) {
  const fontLink = fontCssUrl
    ? `<link rel="stylesheet" href="${htmlEscape(fontCssUrl)}">`
    : '';
  const sections = document.sections.map(section => {
    const style = document.styles[section.type];
    const fontStack = createFontStack(style.fontFamily, catalog);
    const content = section.runs?.length
      ? section.runs.map(runMarkup).join('')
      : htmlText(section.text);
    return `<${section.type} class="document-section" style="font-family:${fontStack};font-size:${style.fontSize};font-weight:${style.fontWeight};font-style:${style.fontStyle};line-height:${style.lineHeight};color:${style.color};text-align:${style.textAlign}">${content}</${section.type}>`;
  }).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src data:; base-uri 'none'; form-action 'none'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Document preview</title>
  ${fontLink}
  <style>
    @page { size: letter; margin: 0.7in; }
    * { box-sizing: border-box; }
    html, body { margin: 0; width: 100%; background: #fff; }
    body { padding: 0; color: #1e293b; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .document-section { display: block; max-width: 100%; margin: 0 0 0.26in; overflow-wrap: anywhere; }
    .document-section:last-child { margin-bottom: 0; }
    span { white-space: inherit; }
  </style>
</head>
<body><main>${sections}</main></body>
</html>`;
}

function fontChecksFor(document, catalog, activeTypes) {
  return activeTypes.flatMap(type => {
    const style = document.styles[type];
    const font = findFont(catalog, style.fontFamily);
    if (font?.source !== 'google') return [];
    const sample = document.sections.filter(section => section.type === type)
      .map(section => section.text).join(' ').slice(0, 160) || 'Ag';
    return [{
      family: font.family,
      weight: style.fontWeight,
      style: style.fontStyle,
      sample
    }];
  });
}

async function waitForFonts(page, checks) {
  const missingFamilies = await page.evaluate(async expectedFonts => {
    await document.fonts.ready;
    const missing = [];
    for (const expected of expectedFonts) {
      const shorthand = `${expected.style} ${expected.weight} 16px "${expected.family}"`;
      const faces = await document.fonts.load(shorthand, expected.sample);
      if (!faces.some(face => face.status === 'loaded')) missing.push(expected.family);
    }
    await document.fonts.ready;
    return [...new Set(missing)];
  }, checks);

  if (missingFamilies.length) {
    throw Object.assign(new Error(`Could not load the selected font${missingFamilies.length === 1 ? '' : 's'}: ${missingFamilies.join(', ')}. Check the font catalog or try again.`), { statusCode: 502 });
  }
}

function validRenderRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some(key => !['format', 'document'].includes(key))) {
    throw Object.assign(new Error('Send a format and the editor document model.'), { statusCode: 400 });
  }
  if (!['pdf', 'png'].includes(body.format)) {
    throw Object.assign(new Error('Choose PDF or PNG as the export format.'), { statusCode: 400 });
  }
  return { format: body.format, document: validateDocument(body.document) };
}

async function renderDocument(format, document, catalog, activeTypes, fontCssUrl) {
  const browser = await puppeteer.launch({
    args: await puppeteer.defaultArgs({ args: chromium.args, headless: 'shell' }),
    defaultViewport: { width: PAGE_WIDTH, height: PAGE_HEIGHT, deviceScaleFactor: 1 },
    executablePath: await chromium.executablePath(),
    headless: 'shell',
    timeout: RENDER_TIMEOUT_MS
  });

  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(RENDER_TIMEOUT_MS);
    page.setDefaultNavigationTimeout(RENDER_TIMEOUT_MS);
    await page.setRequestInterception(true);
    page.on('request', request => {
      let url;
      try { url = new URL(request.url()); } catch {
        request.abort('blockedbyclient').catch(() => {});
        return;
      }
      if (url.protocol === 'about:' || url.protocol === 'data:'
        || ['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) {
        request.continue().catch(() => {});
      } else {
        request.abort('blockedbyclient').catch(() => {});
      }
    });

    const html = buildRenderHtml(document, catalog, fontCssUrl);
    await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: RENDER_TIMEOUT_MS });
    await page.emulateMediaType('print');
    await waitForFonts(page, fontChecksFor(document, catalog, activeTypes));

    const dimensions = await page.evaluate(() => ({
      width: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
      height: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)
    }));
    if (dimensions.width > PAGE_WIDTH || dimensions.height > MAX_PDF_HEIGHT) {
      throw Object.assign(new Error('This document is too long to export in one file. Shorten it and try again.'), { statusCode: 413 });
    }
    if (format === 'png' && dimensions.width * dimensions.height > MAX_PNG_PIXELS) {
      throw Object.assign(new Error('This document is too long for a single PNG preview. Download it as a PDF instead.'), { statusCode: 413 });
    }

    const output = format === 'pdf'
      ? Buffer.from(await page.pdf({
        format: 'Letter',
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: false,
        waitForFonts: true,
        timeout: RENDER_TIMEOUT_MS
      }))
      : Buffer.from(await page.screenshot({
        type: 'png',
        fullPage: true,
        captureBeyondViewport: true,
        encoding: 'binary'
      }));

    if (output.byteLength > MAX_RENDER_BYTES) {
      throw Object.assign(new Error('The exported file is too large to download. Reduce the document length and try again.'), { statusCode: 413 });
    }
    return output;
  } finally {
    await browser.close();
  }
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!applyCors(request, response)) {
    return sendJson(response, 403, { error: 'This site is not allowed to access the document preview service.' });
  }
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(response, 405, { error: 'Use POST to render a document preview.' });
  }

  try {
    if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
      return sendJson(response, 415, { error: 'Send the document model as JSON.' });
    }
    const services = getServices();
    if (!services) return sendJson(response, 503, { error: 'The document preview service is not configured yet.' });
    if (!await checkRateLimit(services.limiters.render, getClientIdentifier(request), response)) return;

    const { format, document } = validRenderRequest(request.body);
    const catalog = await loadFontCatalog(services.redis);
    const activeTypes = [...new Set(document.sections.map(section => section.type))];
    const fontErrors = validateSelectedFonts(document.styles, catalog, activeTypes);
    if (fontErrors.length) return sendJson(response, 422, { error: fontErrors[0].message, details: fontErrors });

    const fontCssUrl = buildGoogleFontsImportUrl(
      document.styles,
      catalog,
      activeTypes,
      collectGoogleFontVariants(document)
    );
    const output = await renderDocument(format, document, catalog, activeTypes, fontCssUrl);
    const contentType = format === 'pdf' ? 'application/pdf' : 'image/png';
    response.setHeader('Content-Type', contentType);
    response.setHeader('Content-Length', String(output.byteLength));
    response.setHeader('Content-Disposition', `attachment; filename="document-preview.${format}"`);
    return response.status(200).send(output);
  } catch (error) {
    if (error.statusCode) return sendJson(response, error.statusCode, { error: error.message });
    console.error('Google Docs Style Editor preview render failed:', error);
    return sendJson(response, 503, { error: 'The document preview renderer is temporarily unavailable. Your document is still saved in this browser.' });
  }
}
