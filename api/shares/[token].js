import { createHash, randomBytes } from 'node:crypto';
import {
  DOCUMENT_SHARE_TOKEN_KEY_PREFIX,
  checkRateLimit,
  getClientIdentifier,
  getServices,
  parseStoredDocument,
  validateDocument
} from '../../lib/google-documents.js';
import { generateDocumentCss } from '../../lib/document-css.js';
import { loadFontCatalog } from '../../lib/google-fonts.js';

const CLASS_NAMES = { h1: 'heading', h2: 'subheading', p: 'paragraph' };

function getToken(request) {
  const value = request.query?.token;
  return Array.isArray(value) ? value[0] : value;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function renderRuns(section) {
  if (!Array.isArray(section.runs)) return escapeHtml(section.text);
  return section.runs.map(run => {
    const text = escapeHtml(run.text);
    return run.id ? `<span class="doc-run-${run.id}">${text}</span>` : text;
  }).join('');
}

function renderDocument(document) {
  if (!document.sections.length) return '<p class="empty-document">This shared document has no sections yet.</p>';
  return document.sections.map(section => {
    const className = `doc-${CLASS_NAMES[section.type]}-${section.id}`;
    return `<${section.type} class="${className}">${renderRuns(section)}</${section.type}>`;
  }).join('\n');
}

function errorPage(response, status, title, message) {
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  return response.status(status).send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><style>body{margin:0;padding:8vh 6vw;background:#eef5ff;color:#21354a;font:16px/1.6 system-ui,sans-serif}.card{max-width:620px;margin:0 auto;padding:36px;border:1px solid #d2e0ef;border-radius:24px;background:white;box-shadow:0 18px 45px #23436a18}h1{margin-top:0}</style></head><body><main class="card"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></main></body></html>`);
}

function sharedDocumentPage(document, css, share, nonce) {
  const expiresLabel = share.expiresAt
    ? `Link expires ${new Date(share.expiresAt).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`
    : 'This read-only link does not expire';
  const safeCss = css.replace(/<\/style/gi, '<\\/style');
  const stylesheet = `
    :root{color-scheme:light}*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(ellipse at 18% 4%,#d8efff 0,transparent 38%),linear-gradient(145deg,#eff6ff,#f8fbff 52%,#e8f7f7);color:#1e293b;font:16px/1.55 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.shell{width:min(1180px,calc(100% - 40px));margin:0 auto;padding:42px 0 56px}.topline{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-bottom:20px}.eyebrow{margin:0;color:#38658f;font-size:12px;font-weight:750;letter-spacing:.14em;text-transform:uppercase}.expiration{margin:4px 0 0;color:#64748b;font-size:13px}.actions{display:flex;flex-wrap:wrap;gap:10px}.actions button{border:1px solid #a7c7e3;border-radius:12px;background:linear-gradient(135deg,#fff,#e7f3ff);color:#194f83;padding:10px 15px;font:600 14px system-ui,sans-serif;cursor:pointer;box-shadow:0 5px 14px #315d8512}.actions button:hover{background:#dceeff}.card{padding:clamp(24px,5vw,64px);border:1px solid #fff;border-radius:26px;background:#ffffffd9;box-shadow:0 18px 60px #294d6f18;backdrop-filter:blur(16px);min-height:320px}.document-content>*{white-space:pre-wrap}.empty-document{color:#64748b;font-size:18px}.export{margin-top:24px}.export summary{width:max-content;color:#315a80;cursor:pointer;font-weight:650}.export textarea{display:block;width:100%;min-height:220px;margin-top:12px;padding:16px;border:1px solid #c9d9e8;border-radius:14px;background:#152237;color:#e3edf8;font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;resize:vertical}.notice{min-height:1.5em;margin:8px 0 0;color:#23734a;font-size:13px}@media(max-width:700px){.shell{width:min(100% - 24px,1180px);padding:24px 0 36px}.topline{align-items:flex-start;flex-direction:column}.actions{width:100%}.actions button{flex:1}.card{min-height:240px}}
  `;
  const escapedCss = escapeHtml(css);
  const content = renderDocument(document);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Read-only shared document</title>
<style>${safeCss}</style><style>${stylesheet}</style></head><body>
<main class="shell"><header class="topline"><div><p class="eyebrow">Google Docs Style Editor · Read-only</p><p class="expiration">${escapeHtml(expiresLabel)}</p></div><div class="actions"><button id="copyCss" type="button">Copy CSS</button><button id="downloadCss" type="button">Download CSS</button></div></header>
<article class="card document-content" aria-label="Shared document preview">${content}</article>
<details class="export"><summary>View generated CSS</summary><textarea id="cssSource" aria-label="Generated CSS" readonly spellcheck="false">${escapedCss}</textarea></details><p id="notice" class="notice" role="status" aria-live="polite"></p></main>
<script nonce="${nonce}">
const cssSource=document.getElementById('cssSource');const notice=document.getElementById('notice');
document.getElementById('copyCss').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(cssSource.value);notice.textContent='CSS copied'}catch{document.querySelector('.export').open=true;cssSource.focus();cssSource.select();notice.textContent='Select and copy the CSS shown below'}});
document.getElementById('downloadCss').addEventListener('click',()=>{const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([cssSource.value],{type:'text/css;charset=utf-8'}));link.download='shared-document.css';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);notice.textContent='CSS download started'});
</script></body></html>`;
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return errorPage(response, 405, 'Read-only share', 'This link can only be used to view the saved document.');
  }

  const token = getToken(request);
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return errorPage(response, 404, 'Share link unavailable', 'This read-only share link is invalid or has been revoked.');
  }

  try {
    const services = getServices();
    if (!services) return errorPage(response, 503, 'Sharing is unavailable', 'The document service is not configured right now.');
    if (!await checkRateLimit(services.limiters.shareRead, getClientIdentifier(request), response)) return;

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const record = parseStoredDocument(await services.redis.get(`${DOCUMENT_SHARE_TOKEN_KEY_PREFIX}${tokenHash}`));
    if (!record || !record.snapshot) {
      return errorPage(response, 404, 'Share link unavailable', 'This read-only share link has been revoked or does not exist.');
    }
    if (record.expiresAtMs && record.expiresAtMs <= Date.now()) {
      return errorPage(response, 410, 'Share link expired', 'Ask the document owner to create a new read-only share link.');
    }

    const document = validateDocument(record.snapshot);
    const catalog = await loadFontCatalog(services.redis);
    const css = generateDocumentCss(document, catalog);
    const nonce = randomBytes(18).toString('base64');
    const page = sharedDocumentPage(document, css, record, nonce);
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
    return response.status(200).send(page);
  } catch (error) {
    if (error.statusCode) return errorPage(response, error.statusCode, 'Shared document unavailable', error.message);
    console.error('Google Docs Style Editor share request failed:', error);
    return errorPage(response, 503, 'Shared document unavailable', 'The read-only preview could not be loaded right now.');
  }
}
