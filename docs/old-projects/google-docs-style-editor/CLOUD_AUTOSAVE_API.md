# Cloud autosave API

The Google Docs Style Editor keeps its current document in `localStorage` and can also sync it through two Vercel Node.js functions:

- `POST /api/documents` creates a cloud document and returns its unguessable document ID and initial revision.
- `GET /api/documents/{id}` loads a cloud document for a document link.
- `PATCH /api/documents/{id}` saves an update when `expectedRevision` matches the stored revision.

Each document stores schema version 1, section types and plain text, plus the shared style values used by each heading or paragraph type. The API rebuilds a canonical record from the request, rejects unsupported fields and style values, and never stores images or arbitrary HTML. Documents are capped at 256 KiB, 100 sections, and 20,000 characters per section. The function body parser is capped at 512 KiB.

The page saves locally as the user works, then sends one cloud update after 500 ms without edits. New documents use a browser-generated idempotency key so a retry after a lost network response reuses the original cloud document. If the network is unavailable, local edits remain in `localStorage`; the page retries when the browser reports that it is online. Successful updates increment the server revision atomically. A stale update returns `409` with the current revision and document, and the editor lets the user load the cloud copy or deliberately replace it with the local copy.

Create requests send `schemaVersion`, `sections`, `styles`, and a `creationKey`. Update requests send the same document fields plus `expectedRevision`. The server accepts only schema version 1 and reconstructs the stored document from supported values; image or other extra fields are rejected. A successful response includes the new `revision` and `updatedAt` values.

Document IDs contain 128 bits of randomness and act as bearer links: anyone who has a link can read and edit that document. The API does not provide user accounts or access control. A link may be copied from the editor after the first cloud save. If a different cloud document is opened while there is a local draft, the editor keeps that draft in browser storage and offers a restore button.

## Deployment

GitHub Pages serves the editor as a static page and cannot run these API functions. Deploy the repository's Vercel functions and configure the Vercel project with `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. The document API allows `https://stiwarilbj.github.io` by default; list extra origins in `GOOGLE_DOCS_ALLOWED_ORIGINS`, separated by commas.

Set the page's `google-docs-api-endpoint` meta tag to the deployed `/api/documents` URL to turn on cloud sync. Without that URL or Redis configuration, the editor continues saving locally and clearly reports that cloud sync is unavailable. Documents remain in Redis until they are deleted from that database; the API does not set an automatic document expiration.

Creation is limited to 10 requests per IP per day, reads to 120 per IP per hour, and updates to 240 per IP per hour. IP addresses are hashed before being used as rate-limit keys. The idempotency mapping expires after 24 hours.
