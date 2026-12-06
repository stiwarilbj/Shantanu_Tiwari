# Cloud autosave API

The Google Docs Style Editor keeps its current document in `localStorage` and can also sync it through two Vercel Node.js functions:

- `POST /api/documents` creates a cloud document and returns its unguessable document ID and initial revision.
- `GET /api/documents/{id}` loads a cloud document for a document link.
- `PATCH /api/documents/{id}` saves an update when `expectedRevision` matches the stored revision.
- `GET /api/documents/{id}/revisions` lists the latest saved checkpoints with their time and change summary.
- `POST /api/documents/{id}/restore` restores a checkpoint as a new revision.
- `POST /api/validate-css` generates and validates the editor's CSS before export.

Each document stores schema version 2, a persistent random id for every section, section types and plain text, plus the shared style values used by each heading or paragraph type. The API rebuilds a canonical record from the request, rejects unsupported fields and style values, and never stores images or arbitrary HTML. Documents are capped at 256 KiB, 100 sections, and 20,000 characters per section. The function body parser is capped at 512 KiB. Existing schema version 1 documents still load; the editor assigns ids and upgrades them on the next cloud save.

The page saves locally as the user works, then sends one cloud update after 500 ms without edits. New documents use a browser-generated idempotency key so a retry after a lost network response reuses the original cloud document. If the network is unavailable, local edits remain in `localStorage`; the page retries when the browser reports that it is online. Successful, meaningful updates increment the server revision atomically and create a checkpoint; repeated autosaves with no content change do not create a checkpoint. The 500 ms pause groups rapid typing into one checkpoint. A stale update returns `409` with the current revision and document, and the editor lets the user load the cloud copy or deliberately replace it with the local copy.

Each document keeps the latest 30 complete snapshots, including its initial version. The editor's Revision history panel shows each checkpoint's local time and a short summary, and lets the user restore an earlier snapshot. Restoration requires the current expected revision and appends a new revision marked `Restored revision N`; it never removes later history. Existing cloud documents without history receive a starting checkpoint the first time their history is requested.

The CSS preview is generated locally so it updates immediately. Each section receives a stable export class such as `.doc-heading-a17f03c95d21`; adding or deleting another section does not change that class. Before copying or downloading, select **Validate CSS** to send section ids, types, and structured style settings to the validation endpoint. It generates CSS on the server, parses it with PostCSS, and checks selectors, allowed declarations and values, font imports, and colors. The response includes the validated CSS, errors, and useful warnings (such as an unused style or remote font requirement). Copy and download remain disabled until the current preview passes validation; any later edit clears that validation.

Create requests send schema version 2 with `sections` shaped as `{ "id": "a17f03c95d21", "type": "h1", "text": "Title" }`, shared `styles`, and a `creationKey`. Update requests send the same document fields plus `expectedRevision`. Restore requests send `{ "revision": 4, "expectedRevision": 7 }`. CSS validation sends schema version 2, section ids and type names, and populated h1/h2/p style settings, without document text. The server accepts schema version 2 and migrates version 1 documents to it; image, document text, and other extra fields are not sent to the CSS validator.

Document IDs contain 128 bits of randomness and act as bearer links: anyone who has a link can read and edit that document. The API does not provide user accounts or access control. A link may be copied from the editor after the first cloud save. If a different cloud document is opened while there is a local draft, the editor keeps that draft in browser storage and offers a restore button.

## Deployment

GitHub Pages serves the editor as a static page and cannot run these API functions. Deploy the repository's Vercel functions and configure the Vercel project with `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. The document API allows `https://stiwarilbj.github.io` by default; list extra origins in `GOOGLE_DOCS_ALLOWED_ORIGINS`, separated by commas.

Set the page's `google-docs-api-endpoint` meta tag to the deployed `/api/documents` URL to turn on cloud sync. CSS validation derives the matching `/api/validate-css` URL from that setting; set `google-docs-validation-endpoint` explicitly only if the validator is hosted elsewhere. Without a validation endpoint or Redis configuration, the editor keeps the local preview available but blocks unvalidated copy and download. Documents remain in Redis until they are deleted from that database; the API does not set an automatic document expiration.

Creation is limited to 10 requests per IP per day, reads to 120 per IP per hour, and updates to 240 per IP per hour. IP addresses are hashed before being used as rate-limit keys. The idempotency mapping expires after 24 hours.
