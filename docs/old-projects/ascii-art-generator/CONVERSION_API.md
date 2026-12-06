# ASCII conversion API

The generator is hosted as a static GitHub Pages site, so conversions run in a Web Worker rather than on a server. The worker message contract is versioned independently from the page UI.

## Request: `ascii-conversion/v1`

Send a `process` message to `ascii-art-worker.js`. The normalized raster is an RGBA8 `ArrayBuffer`; transfer the buffer to avoid copying it.

```js
worker.postMessage({
  type: 'process',
  apiVersion: 1,
  algorithmVersion: 'ascii-ramp-v3',
  jobId: 42,
  normalizedImage: {
    format: 'rgba8',
    width: 120,
    height: 72,
    pixels: rgbaArrayBuffer // exactly width * height * 4 bytes
  },
  settings: {
    outputWidth: 120,
    outputHeight: 72,
    brightness: 0,
    contrast: 0,
    invertColors: false,
    ignoreWhite: true,
    characterRamp: ['@', '#', '+', '.', ' '],
    dithering: { enabled: false, algorithm: 'floyd' },
    edge: { algorithm: 'none', threshold: 50 },
    trimLineSpaces: false,
    noiseSeed: 123456,
    preprocessing: {
      blur: 0,
      mirrorHorizontal: false,
      flipVertical: false,
      characterProportions: 0.6
    }
  }
}, [rgbaArrayBuffer]);
```

`normalizedImage` must already contain the final output raster: its dimensions must match `settings.outputWidth` and `settings.outputHeight`. The page prepares it by applying image orientation, blur, and aspect ratio before sending it. Brightness, contrast, inversion, ramp mapping, dithering, edge treatment, and line trimming are applied by the versioned conversion algorithm.

Supported ranges are output width 10–500 characters, output height up to the one-million-character limit, brightness and contrast −100–100, blur 0–3, edge threshold 0–255, and noise seed 0–4,294,967,295. The character ramp must contain 2–1,000 single-line Unicode characters. Dithering methods are `floyd`, `atkinson`, `noise`, and `ordered`; edge methods are `none`, `sobel`, and `dog`. Numeric settings are clamped and invalid enum/boolean values use documented defaults with a warning. Invalid versions, malformed pixel buffers, invalid ramps, or mismatched raster dimensions return an error.

## Responses

Every response includes `apiVersion`, `algorithmVersion`, and `jobId`. `progress` responses include a percentage and stage. A successful `complete` response includes:

```js
{
  type: 'complete',
  apiVersion: 1,
  algorithmVersion: 'ascii-ramp-v3',
  jobId: 42,
  ascii: '...generated text...\n',
  output: { width: 120, height: 72, characters: 8640 },
  settings: { /* validated settings */ },
  validationWarnings: []
}
```

Other response types are `cancelled` and `error` (`message` contains the reason). Send `{ type: 'cancel', jobId }` to cancel a queued or active request. The worker replaces a queued request with a newer one.

`ascii-ramp-v3` implements DoG with separable grayscale Gaussian blurs at σ=1 and σ=2, subtracts the blurred images by absolute difference, then thresholds the result. Its normalized kernels are cached by σ in the worker. The main-thread fallback uses the same kernels and thresholding so browsers without Worker support retain the same output. Floyd–Steinberg and Atkinson error diffusion use flat row buffers and alternate scan direction between rows.

## Reproducible recipes

Use **Save recipe** and **Load recipe** in Advanced settings to export/import a small JSON recipe. It records `recipeVersion`, API and algorithm versions, all conversion settings, the exact character ramp, and the noise seed. An imported recipe is validated and normalized to supported UI values before it runs. The image itself is not included; select the same source image to reproduce the result. A recipe created for an unsupported API or algorithm version is rejected instead of silently producing a different conversion. Recipes from `ascii-ramp-v1` are rejected because that version used the DoG placeholder; `ascii-ramp-v2` recipes are rejected because that version used non-serpentine error diffusion.
