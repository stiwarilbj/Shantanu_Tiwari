[Open Design Studio](https://stiwarilbj.github.io/Shantanu_Tiwari/experiments/design-studio/)

# Design Studio

Make mosaics, wallpapers, and layered designs in your browser, then download them in the format you need. Nothing you make or upload leaves your device.

## Try it

- **Canvas** opens blank. Drag a preview from **Styles** to place it, or choose one to center it. On a phone, use the grip to drag. Move and resize each layer or choose **Fill canvas**. Open **Layers** to add text or an image. **Mix** blends two ideas into one layer.
- The **strip on the right** of the canvas holds its tools: settings, **Fill**, **Opacity**, and zoom. Tools for mosaics and wallpapers show up there when you need them. Nothing sits under the canvas, and the page always fits your window, so only long lists scroll.
- **Patterns** have no background, so the artwork under them shows through. Each one picks colors from your palette that are easy to see. Move it somewhere new and it checks again. To keep a color you like, choose it under **Layers**.
- **Show up on** controls see-through styles such as glass and light. **Auto** makes them darker over pale artwork and lets them glow over dark artwork. Pick **Light** or **Dark** to decide for yourself.
- **Opacity** appears in the strip when you select a layer. Drag the slider or type a percentage. Shift-click more layers to change them together. To bring back a layer at 0%, select it in **Layers**. Open **Design** to adjust the background separately.
- **Add mosaic** places an independent copy of the current mosaic on your canvas. **Fit** keeps every tile square and visible. **Fill** crops the grid to cover the frame. **Stretch** makes the whole grid match the frame. Choose **Edit tiles** to work in place or **Full grid** to see even the cropped tiles.
- **Projects** keeps separate designs in this browser. Each design saves automatically after its first edit. Reopen a project to keep working, duplicate it to start a new version, or choose **New canvas** to start fresh. Download a recipe or Style Pack before clearing browser data.
- **Mosaic** fills a grid with mid-century stamp tiles. Type a master seed to get the same poster again, lock the tiles you like, and select **Regenerate the rest**. Open a tile to change its design, colors, or opacity. Use **Choose tiles** to export a strip or any connected shape.
- **Wallpaper** turns a short description into finished art. The words it understands show up under the prompt, and any other words change the seed. Each prompt makes four versions. Open one to see its seed and styles, or edit its layers.
- Open the inspector and drag the glowing orb to move the light. Under **Finish**, turn on Ambient Motion, adjust the color, or preview a lock screen.
- **Export** saves PNG, JPG, WebP, SVG, MP4, WebM, and GIF files. A Style Pack puts wallpapers, tiles, separate layers, color files, and a recipe in one ZIP. Open that ZIP or its recipe later to keep editing.

## Drag and drop

A label under the item says what letting go will do. Press Escape to cancel. To reach a closed panel or another tab, hold the item over its button for a moment.

| Drag this | Onto this | Or do it without dragging |
| --- | --- | --- |
| A style, pattern, tile, or project | The canvas, or a spot in the layer list | Select it in the sidebar |
| The **Text** or **Image** button | The canvas | Select the button |
| A color or palette | A layer, to change only that layer | Select the layer and open its colors |
| A color or palette | Empty canvas, to change the background or the whole design | Use the **Design** tab |
| A layer | The list, the mixer, **Assets**, or the strip on the right, to delete it | Use the buttons in **Layers** and **Mix** |
| A mosaic tile | Another tile, to swap them | Press Shift + an arrow key |
| A saved tile | A mosaic square | Open the square and choose the saved tile |
| A style or palette | The wallpaper prompt | Select it in the sidebar |
| A pinned style | Anywhere outside the prompt | Select it under the prompt |

## Good to know

- The prompt box and AI Palette Generator use a built-in word list and color math, not an AI model. They read colors, weather, places, times, moods, and materials, but they can’t draw a specific object.
- Mosaics, text, and patterns export to SVG as real shapes. The two grain textures use an SVG filter instead. Shaded styles such as glass and clouds go into the SVG as a picture.
- Share links hold the full design except for uploaded images. Send a recipe or Style Pack to include those.
- GIF files stop at 50 frames per second because of the format. MP4 and WebM go up to 60 in browsers that can encode them.
- While something moves, the canvas may look a little softer so it keeps up with you. It turns sharp again when you stop, and exports are always full quality.
- Styles need WebGL 2. Without it, mosaics, patterns, text, and palettes still work.

## Keyboard

| Keys | What they do |
| --- | --- |
| Arrow keys, Enter, L | Move between mosaic tiles, open one, or lock it |
| Shift + arrow keys on a tile | Swap it with the tile beside it |
| Arrow keys, Shift + arrow keys | Nudge the selected layer |
| Ctrl/Cmd + Z, Ctrl/Cmd + Shift + Z | Undo and redo |
| Ctrl/Cmd + D, Delete | Duplicate or delete layers |
| [ and ] | Move a layer down or up the stack |

## Work on it

Run these from this folder.

```bash
npm install
```

```bash
npm run dev
```

- `npm test` checks the seeds, layout math, share links, pattern colors, and color files.
- `npm run test:browser` draws all 40 styles and 39 patterns, tries every kind of drag, opens real exported files, and checks the layout at twelve screen sizes. It needs `ffprobe`, which comes with FFmpeg.
- `npm run thumbnails` redraws the previews in the Styles sidebar and the sample wallpapers. Run it after adding or changing a style or a sample.
- `npm run build:pages` builds the Project Lab page, copies it into the parent folder, and refreshes the shared navbar.

The canvas lives in `src/components/stage/StageView.vue`, and `src/engine/compositor.js` puts the layers together. While things move, it draws with only as much detail as the device can keep up with. Once they stop, the sharp picture is spread over as many frames as it needs, so the page keeps answering. The canvas has `data-detail="1"` when it's fully sharp, which the tests wait for.

Each style is a short shader in `src/engine/styles`. Patterns are repeating shapes in `src/engine/patterns.js` and `src/engine/pattern-shapes.js`. What each drop does is listed in `src/drag.js`. A design is plain JSON, described in `src/engine/design.js`, so undo, share links, recipes, and saved work all use the same format.
