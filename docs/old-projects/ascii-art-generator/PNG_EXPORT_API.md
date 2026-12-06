# PNG export API

The PNG renderer is a Vercel Node.js Function at `POST /api/render-png`. The repository's `vercel.json` serves the existing site from `docs/` and includes the bundled Noto Sans Mono font in the function package. GitHub Pages remains static, so the current GitHub Pages deployment cannot execute this endpoint until the function is deployed separately.

The page reads the endpoint URL from the `ascii-png-render-endpoint` meta tag. An empty value uses the browser renderer, which shares the same bundled font, uses measured canvas glyph widths, and creates a PNG `Blob` without a base64 data URL. Set the tag to `/api/render-png` when the page and function share an origin, or to the deployed function URL when they are hosted separately. The API allows `https://stiwarilbj.github.io` by default; add other origins with the `ASCII_PNG_ALLOWED_ORIGINS` environment variable as a comma-separated list.

## Request

Send JSON with the text and export presentation settings:

```json
{
  "text": "  .:+#\n .+#@@",
  "fontSize": 10,
  "lineHeight": 12,
  "padding": 20,
  "foreground": "rgb(32, 56, 78)",
  "background": "rgb(255, 255, 255)"
}
```

The renderer always uses the bundled `ASCII Art Calibration Mono` font at weight 400. It measures the line and glyph metrics before sizing the canvas. Font family and font file are not accepted from the request, so the output stays predictable. `background: "transparent"` creates a transparent PNG.

## Response and limits

Success returns the PNG bytes directly with `Content-Type: image/png` and an attachment filename. Errors return JSON with an `error` message. The endpoint limits requests to 4 MB, text to 1,000,000 UTF-16 code units, canvas dimensions to 16,384 pixels, canvas area to 16 million pixels, and encoded PNG responses to 4 MB. Oversized requests receive a clear `413` error before the full canvas is created when their dimensions exceed the limits.

The client downloads the returned `Blob` through an object URL and releases that URL after download. It never converts the server response to base64.
