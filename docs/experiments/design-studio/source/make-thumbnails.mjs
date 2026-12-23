// Draws the style dock's picture sheet with the real engine. Run it after adding or changing a style.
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
  const picture = await page.evaluate(async () => {
    const load = path => import(/* @vite-ignore */ `/src/engine/${path}.js`)
    const [{ StyleRenderer }, { Compositor, createCanvas }, { createDesign, styleLayer, patternLayer }, { styles }, { curatedPalettes }, { patternKinds }] = await Promise.all(
      ['gl', 'compositor', 'design', 'styles/index', 'color', 'patterns'].map(load))
    const [columns, width, height] = [8, 176, 110]
    const items = [...styles.map(style => ({ style })), ...Object.keys(patternKinds).map(pattern => ({ pattern }))]
    const sheet = createCanvas(columns * width, Math.ceil(items.length / columns) * height)
    const ctx = sheet.getContext('2d')
    const compositor = new Compositor(new StyleRenderer())
    const night = ['#0c1526', '#13233c', '#1b3352']
    const palettes = { 'volumetric-altocumulus': ['#2b5c93', '#5b93c9', '#a9cdea', '#f3d9c4', '#fdf8f1'] }
    items.forEach(({ style, pattern }, i) => {
      const design = createDesign({ seed: 'amber-kite-204', palette: palettes[style?.id] ?? curatedPalettes[(i * 5) % curatedPalettes.length].colors, width: 1040, height: 650, light: style?.light && { x: style.light[0], y: style.light[1] } })
      if (pattern) {
        design.layers.push(styleLayer(design, 'gradients'), patternLayer(design, pattern, '#ffffff', { opacity: pattern === 'grain' ? 0.7 : 0.9, pattern: { scale: pattern === 'grain' ? 1 : 2.2 } }))
      } else {
        const glow = style.blend === 'screen'
        if (!style.base || style.backdrop) design.layers.push(styleLayer(design, glow || !style.backdrop ? 'gradients' : 'mesh-gradients', glow ? { palette: night } : {}))
        if (style.backdrop && !glow) design.layers.push(styleLayer(design, 'translucent-layered-ribbons'))
        design.layers.push(styleLayer(design, style.id))
      }
      ctx.drawImage(compositor.render(design, { width: width * 2, height: height * 2 }), (i % columns) * width, Math.floor(i / columns) * height, width, height)
    })
    return sheet.toDataURL('image/webp', 0.84)
  })
  writeFileSync(new URL('src/assets/style-thumbs.webp', import.meta.url), Buffer.from(picture.split(',')[1], 'base64'))
} finally {
  await browser.close()
  await server.close()
}
