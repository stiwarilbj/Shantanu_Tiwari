import {
  applyCors,
  checkRateLimit,
  getClientIdentifier,
  getServices,
  sendHandlerError,
  sendJson,
  validateDocument,
  DOCUMENT_SCHEMA_VERSION
} from '../lib/google-documents.js';
import { convertHtmlToSections, MAX_HTML_IMPORT_BYTES } from '../lib/html-import.js';

export const config = {
  api: {
    bodyParser: { sizeLimit: '80kb' }
  }
};

const DEFAULT_STYLES = {
  h1: { fontFamily: 'Montserrat', fontSize: '48px', fontWeight: '700', color: 'rgb(30, 40, 60)', textAlign: 'left', fontStyle: 'normal', lineHeight: '1.2' },
  h2: { fontFamily: 'Lato', fontSize: '32px', fontWeight: '400', color: 'rgb(50, 65, 85)', textAlign: 'left', fontStyle: 'normal', lineHeight: '1.3' },
  p: { fontFamily: 'Open Sans', fontSize: '16px', fontWeight: '400', color: 'rgb(70, 85, 105)', textAlign: 'left', fontStyle: 'normal', lineHeight: '1.6' }
};

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (!applyCors(request, response)) return sendJson(response, 403, { error: 'This site is not allowed to access the HTML import service.' });
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(response, 405, { error: 'Use POST to import HTML.' });
  }

  try {
    const services = getServices();
    if (!services) return sendJson(response, 503, { error: 'The HTML import service is not configured yet.' });
    if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
      return sendJson(response, 415, { error: 'Send the HTML source as JSON.' });
    }
    if (!await checkRateLimit(services.limiters.import, getClientIdentifier(request), response)) return;

    const source = request.body?.html;
    if (typeof source !== 'string') return sendJson(response, 400, { error: 'Include the HTML source in an “html” field.' });
    if (Buffer.byteLength(source, 'utf8') > MAX_HTML_IMPORT_BYTES) {
      return sendJson(response, 413, { error: 'HTML imports are limited to 64 KB.' });
    }
    if (Object.keys(request.body || {}).some(key => key !== 'html')) {
      return sendJson(response, 400, { error: 'Only the HTML source can be imported.' });
    }

    const { sections, warnings } = convertHtmlToSections(source);
    const document = validateDocument({ schemaVersion: DOCUMENT_SCHEMA_VERSION, sections, styles: DEFAULT_STYLES });
    return sendJson(response, 200, {
      schemaVersion: DOCUMENT_SCHEMA_VERSION,
      sections: document.sections,
      warnings
    });
  } catch (error) {
    return sendHandlerError(error, response);
  }
}
