// Draws the picture sheets for the style dock and the sample wallpapers with the real engine. Run it after adding or changing a style or a sample.
import { writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const server = await createServer({ server: { port: 43180, strictPort: true }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.route('**/blank', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await page.goto('http://localhost:43180/blank')
  const pictures = await page.evaluate(async () => {
    const load = path => import(/* @vite-ignore */ `/src/engine/${path}.js`)
    const [{ StyleRenderer }, { Compositor, createCanvas }, { addedStyle, createDesign }, { styles }, { curatedPalettes }, { createSamples, samplePlace, sampleSheet }] = await Promise.all(
      ['gl', 'compositor', 'design', 'styles/index', 'color', 'samples'].map(load))
    const [columns, width, height] = [8, 176, 110]
    const sheet = createCanvas(columns * width, Math.ceil(styles.length / columns) * height)
    const ctx = sheet.getContext('2d')
    const compositor = new Compositor(new StyleRenderer())
    const palettes = { 'volumetric-altocumulus': ['#2b5c93', '#5b93c9', '#a9cdea', '#f3d9c4', '#fdf8f1'] }
    styles.forEach((style, i) => {
      // Each picture shows the style alone on a white canvas, which is what adding it to a new design gives you.
      const design = createDesign({ seed: 'amber-kite-204', background: '#ffffff', palette: palettes[style.id] ?? curatedPalettes[(i * 5) % curatedPalettes.length].colors, width: 1040, height: 650, light: style.light && { x: style.light[0], y: style.light[1] } })
      design.layers.push(addedStyle(design, style.id, { blend: 'normal' }))
      ctx.drawImage(compositor.render(design, { width: width * 2, height: height * 2 }), (i % columns) * width, Math.floor(i / columns) * height, width, height)
    })
    const wall = createCanvas(sampleSheet.columns * sampleSheet.cell, sampleSheet.rows * sampleSheet.cell)
    const on = wall.getContext('2d')
    on.imageSmoothingQuality = 'high'
    createSamples().forEach((design, i) => {
      const { x, y, width: w, height: h } = samplePlace(i, design)
      on.drawImage(compositor.render(design, { width: w * 2, height: h * 2 }), x, y, w, h)
    })
    return { 'style-thumbs': sheet.toDataURL('image/webp', 0.84), 'sample-wallpapers': wall.toDataURL('image/webp', 0.8) }
  })
  for (const [name, picture] of Object.entries(pictures)) writeFileSync(new URL(`src/assets/${name}.webp`, import.meta.url), Buffer.from(picture.split(',')[1], 'base64'))
} finally {
  await browser.close()
  await server.close()
}
