import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('**/blank', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body>' }))
  await page.goto('/blank')
  await page.evaluate(async () => {
    const names = { design: 'design', styles: 'styles/index', colors: 'color', tiles: 'mosaic/tiles', patterns: 'patterns', share: 'share', prompt: 'prompt', engine: 'studio-engine', ink: 'ink' }
    window.lab = Object.assign({}, ...await Promise.all(Object.values(names).map(name => import(`/src/engine/${name}.js`))))
    window.pixels = canvas => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    // Average difference for each channel, from 0 to 255.
    window.difference = (a, b) => {
      const [x, y] = [window.pixels(a), window.pixels(b)]
      let sum = 0
      for (let i = 0; i < x.length; i++) sum += Math.abs(x[i] - y[i])
      return sum / x.length
    }
    window.scene = (id, extra = {}) => {
      const style = window.lab.styleById.get(id)
      const design = window.lab.createDesign({ seed: 'amber-kite-204', palette: window.lab.curatedPalettes[0].colors, width: 960, height: 600 })
      if (!style.base || style.backdrop) design.layers.push(window.lab.styleLayer(design, 'mesh-gradients'))
      design.layers.push(window.lab.styleLayer(design, id, extra))
      return design
    }
  })
})

test('all forty styles draw, change with time, and loop without a jump', async ({ page }) => {
  const report = await page.evaluate(() => {
    const { styles, createCompositor } = window.lab
    return styles.map(({ id }) => {
      const compositor = createCompositor()
      const at = phase => compositor.render(window.scene(id), { width: 160, height: 100, phase })
      const [start, middle, end, nearly] = [at(0), at(0.37), at(1), at(179 / 180)]
      const alone = compositor.render(window.scene(id), { width: 160, height: 100, isolate: window.scene(id).layers.at(-1).id })
      const blank = window.lab.createCanvas(160, 100)
      return { id, drawn: window.difference(start, blank), alone: alone.width, moves: window.difference(start, middle), seam: window.difference(start, end), step: window.difference(start, nearly) }
    })
  })
  expect(report).toHaveLength(40)
  for (const { id, drawn, moves, seam, step } of report) {
    expect.soft(drawn, `${id} draws something`).toBeGreaterThan(10)
    expect.soft(moves, `${id} moves`).toBeGreaterThan(0.05)
    expect.soft(seam, `${id} ends where it began`).toBeLessThan(0.6)
    expect.soft(step, `${id} has no jump at the seam`).toBeLessThan(6)
  }
})

test('every style responds to its palette, and lit styles respond to the light', async ({ page }) => {
  const report = await page.evaluate(() => {
    const { styles, curatedPalettes, createCompositor } = window.lab
    const draw = design => createCompositor().render(design, { width: 160, height: 100 })
    return styles.map(({ id, light }) => {
      const design = window.scene(id)
      const first = draw(design)
      const recolored = draw({ ...design, palette: curatedPalettes[6].colors })
      const moved = draw({ ...design, light: { ...design.light, x: 0.9, y: 0.8 } })
      return { id, light: Boolean(light), palette: window.difference(first, recolored), moved: window.difference(first, moved) }
    })
  })
  for (const { id, light, palette, moved } of report) {
    expect.soft(palette, `${id} follows the palette`).toBeGreaterThan(0.5)
    if (light) expect.soft(moved, `${id} follows the light`).toBeGreaterThan(0.02)
  }
  expect(report.filter(entry => entry.moved > 0.02).length).toBeGreaterThan(18)
})

test('drawing in pieces has no visible joins', async ({ page }) => {
  const differences = await page.evaluate(() => {
    const { styles, createCompositor, renderer } = window.lab
    return styles.map(({ id }) => {
      const whole = createCompositor().render(window.scene(id), { width: 300, height: 190 })
      renderer.piece = 64
      const pieces = createCompositor().render(window.scene(id), { width: 300, height: 190 })
      renderer.piece = 2048
      return { id, value: window.difference(whole, pieces) }
    })
  })
  for (const { id, value } of differences) expect.soft(value, id).toBeLessThan(0.02)
})

test('a design looks the same after a share link', async ({ page }) => {
  const differences = await page.evaluate(() => {
    const { composeWallpaper, createLayer, createText, encodeDesign, decodeDesign, createCompositor, styleLayer, patternLayer, tileAt, createMosaic, curatedPalettes } = window.lab
    const base = composeWallpaper({ prompt: 'Neon cyberpunk city', seed: 'e5', width: 960, height: 600 })
    const mosaic = createMosaic({ seed: 'tiles', palette: curatedPalettes[2].colors })
    const mixed = structuredClone(base)
    mixed.layers.push(
      createLayer('tile', mixed, { tile: tileAt(mosaic, '1,1'), x: 200, y: 200, w: 180, h: 180, rotation: 14, mask: 'blob', feather: 0.2 }),
      createLayer('text', mixed, { text: { ...createText('Loop'), fill: 'aurora-glow' }, x: 500, y: 300, w: 500, h: 160 }),
      createLayer('mix', mixed, { mix: { mode: 'blend', shape: 'radial', angle: 0, position: 0.5, softness: 0.4, opacityA: 1, opacityB: 0.8, blend: 'normal', a: styleLayer(mixed, 'gradients'), b: { type: 'tile', tile: tileAt(mosaic, '2,3') } }, x: 760, y: 420, w: 240, h: 200, mask: 'arch' }),
      patternLayer(mixed, 'waves', '#ffffff'),
    )
    mixed.finishing = { hue: 25, saturation: 20, contrast: -10, temperature: 30 }
    return [base, mixed].map(design => {
      const size = { width: 480, height: 300 }
      return window.difference(createCompositor().render(design, size), createCompositor().render(decodeDesign(encodeDesign(design)), size))
    })
  })
  for (const value of differences) expect(value).toBeLessThan(0.15)
})

test('SVG files match the canvas and stay real shapes', async ({ page }) => {
  const report = await page.evaluate(async () => {
    const { createDesign, createLayer, createText, createMosaic, mosaicSize, patternLayer, styleLayer, tileAt, curatedPalettes, createCanvas, createCompositor } = window.lab
    const { designSvg } = await import('/src/export/vector.js')
    const { loadFonts } = await import('/src/export/raster.js')
    await import('/src/styles.css')
    const palette = curatedPalettes[0].colors
    const mosaic = createMosaic({ seed: 'svg', palette, cols: 6, rows: 4 })
    const size = mosaicSize(mosaic)
    const poster = createDesign({ palette, seed: 'svg', width: size.width, height: size.height })
    poster.layers.push(createLayer('mosaic', poster, { mosaic, fill: true }))
    const shapes = createDesign({ palette, seed: 'svg', width: 800, height: 500, background: palette[4] })
    shapes.layers.push(
      patternLayer(shapes, 'linework', palette[0], { opacity: 0.5 }), patternLayer(shapes, 'dots', palette[1], { pattern: { rotation: 20 } }),
      createLayer('tile', shapes, { tile: tileAt(mosaic, '1,1'), x: 240, y: 250, w: 220, h: 220, rotation: 20, mask: 'squircle' }),
      createLayer('text', shapes, { text: { ...createText('Hello out there'), size: 70, color: palette[1] }, x: 560, y: 250, w: 320, h: 180 }),
    )
    shapes.finishing = { hue: 30, saturation: 10, contrast: 15, temperature: 20 }
    const mixed = structuredClone(shapes)
    mixed.layers.splice(0, 0, styleLayer(mixed, 'mesh-gradients'))
    mixed.layers.push(styleLayer(mixed, 'glass-morphism'))
    const out = []
    const placed = ['fit', 'fill', 'stretch'].map(sizing => {
      const canvas = createDesign({ palette, width: 900, height: 600, background: '#ffffff' })
      canvas.layers.push(createLayer('mosaic', canvas, { mosaic, sizing, w: 640, h: 200, x: 440, y: 290, rotation: 23 }))
      return canvas
    })
    for (const design of [poster, shapes, mixed, ...placed]) {
      await loadFonts(design)
      const box = { width: design.width, height: design.height }
      const svg = await designSvg(design, box)
      const image = new Image()
      image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
      await image.decode()
      const canvas = createCanvas(box.width, box.height)
      canvas.getContext('2d').drawImage(image, 0, 0, box.width, box.height)
      out.push({ difference: window.difference(canvas, createCompositor().render(design, box)), pictures: svg.split('<image').length - 1, valid: !new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror') })
    }
    return out
  })
  expect(report.map(entry => entry.pictures)).toEqual([0, 0, 2, 0, 0, 0])
  for (const entry of report) {
    expect(entry.valid).toBe(true)
    expect(entry.difference).toBeLessThan(3)
  }
})

test('clear backgrounds and single layers are really transparent', async ({ page }) => {
  const report = await page.evaluate(async () => {
    const { designSubject, layerSubject, tileSubject } = await import('/src/export/subjects.js')
    const { tileAt, createMosaic, curatedPalettes } = window.lab
    const orbs = window.scene('floating-glass-orbs')
    const share = canvas => {
      const data = window.pixels(canvas)
      let clear = 0
      for (let i = 3; i < data.length; i += 4) if (data[i] === 0) clear++
      return clear / (data.length / 4)
    }
    const size = { width: 480, height: 300 }
    const tile = tileAt(createMosaic({ seed: 't', palette: curatedPalettes[0].colors }), '0,0')
    return {
      full: share(designSubject(orbs).draw(size)), cleared: share(designSubject(orbs).draw({ ...size, transparent: true })),
      layer: share(layerSubject(orbs, orbs.layers[1]).draw(size)), tile: share(tileSubject(tile, 'Tile').draw({ width: 400, height: 400 })),
    }
  })
  expect(report.full).toBe(0)
  for (const value of [report.cleared, report.layer]) {
    expect(value).toBeGreaterThan(0.3)
    expect(value).toBeLessThan(0.98)
  }
  expect(report.tile).toBeGreaterThan(0.005)
  expect(report.tile).toBeLessThan(0.1)
})

/** The share of a box in the middle of the canvas that clearly changes when an item lands there. */
const reach = (page, kind, grounds) => page.evaluate(([kind, grounds]) => {
  const { addedPattern, addedStyle, createCanvas, createCompositor, createDesign, curatedPalettes, patternCards, styles } = window.lab
  const compositor = createCompositor()
  const [width, height] = [480, 270]
  const box = { fill: false, x: 960, y: 540, w: 1152, h: 648 }
  const flat = design => {
    const page = createCanvas(width, height)
    const ctx = page.getContext('2d')
    ctx.fillStyle = '#f0f2f6'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(compositor.render(design, { width, height }), 0, 0)
    return page
  }
  const inside = canvas => canvas.getContext('2d').getImageData(96, 54, 288, 162).data
  const items = kind === 'styles' ? styles.map(({ id, name }) => [name, design => addedStyle(design, id, box)])
    : patternCards.map(card => [card.name, (design, under) => addedPattern(design, card.kind, card.variant, under, box)])
  return items.flatMap(([name, make]) => grounds.map(background => {
    const design = createDesign({ seed: 'amber-kite-204', palette: curatedPalettes[1].colors, background })
    const before = flat(design)
    design.layers.push(make(design, before))
    const [a, b] = [before, flat(design)].map(inside)
    let changed = 0
    for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].some(k => Math.abs(a[i + k] - b[i + k]) > 40)) changed++
    return { name, background, share: changed / (a.length / 4) }
  }))
}, [kind, grounds])

for (const kind of ['styles', 'patterns']) {
  test(`all ${kind} are easy to see on white, cream, gray, dark, and clear canvases`, async ({ page }) => {
    const found = await reach(page, kind, ['#ffffff', '#fdf8f1', '#8d96a6', '#101c33', null])
    expect(found.length).toBe((kind === 'styles' ? 40 : 39) * 5)
    expect(found.filter(({ share }) => share < 0.08)).toEqual([])
  })
}

test('every pattern has clear gaps and repeats without a seam', async ({ page }) => {
  const report = await page.evaluate(() => {
    const { boldPattern, createCanvas, createPattern, drawPatternTile, patternCards, patternTileRatio } = window.lab
    return patternCards.map(({ kind, variant, name }) => {
      const pattern = { ...createPattern(kind, '#1d3461'), ...boldPattern(kind, variant), variant, accent: '#c8553d' }
      const canvas = createCanvas(320, 320 * patternTileRatio(pattern))
      const ctx = canvas.getContext('2d')
      ctx.save()
      drawPatternTile(ctx, pattern, canvas.width, canvas.height)
      ctx.restore()
      const { width, height } = canvas
      const data = window.pixels(canvas)
      const step = (a, b) => [0, 1, 2, 3].reduce((sum, k) => sum + Math.abs(data[a * 4 + k] * (k < 3 ? data[a * 4 + 3] / 255 : 1) - data[b * 4 + k] * (k < 3 ? data[b * 4 + 3] / 255 : 1)), 0)
      const across = (x, by = 1) => { let sum = 0; for (let y = 0; y < height; y++) sum += step(y * width + x, y * width + ((x + by) % width)); return sum / height }
      const down = (y, by = 1) => { let sum = 0; for (let x = 0; x < width; x++) sum += step(y * width + x, ((y + by) % height) * width + x); return sum / width }
      // Edges inside the tile are smoothed over a few pixels, so measure them over a few pixels.
      const most = (count, get) => Math.max(...Array.from({ length: count - 3 }, (_, i) => get(i, 3)))
      let clear = 0
      for (let i = 3; i < data.length; i += 4) if (data[i] < 128) clear++
      // Sharp flutes have a hard ridge on the tile's own edge by design.
      return { name, faint: kind === 'grain', clear: clear / (width * height), seam: variant === 'sharp' || across(width - 1) <= most(width, across) * 1.15 + 1 && down(height - 1) <= most(height, down) * 1.15 + 1 }
    })
  })
  expect(report).toHaveLength(39)
  expect(report.filter(({ faint, clear, seam }) => clear < 0.15 || (clear > 0.97 && !faint) || !seam)).toEqual([])
})

test('a see-through export looks the same as the canvas once it is back on that background', async ({ page }) => {
  const report = await page.evaluate(async () => {
    const { designSubject } = await import('/src/export/subjects.js')
    const { addedStyle, createCanvas, createDesign, curatedPalettes } = window.lab
    const size = { width: 480, height: 270 }
    const found = {}
    for (const background of ['#101c33', '#ffffff']) for (const id of ['aurora-glow', 'neon-circuit-glow', 'floating-glass-orbs', 'ephemeral-cloud-formations']) {
      const design = createDesign({ seed: 'amber-kite-204', palette: curatedPalettes[1].colors, background })
      design.layers.push(addedStyle(design, id))
      const subject = designSubject(design)
      const again = createCanvas(size.width, size.height)
      const ctx = again.getContext('2d')
      ctx.fillStyle = background
      ctx.fillRect(0, 0, size.width, size.height)
      ctx.drawImage(subject.draw({ ...size, transparent: true }), 0, 0)
      found[`${id} on ${background}`] = window.difference(subject.draw(size), again)
    }
    return found
  })
  for (const [name, value] of Object.entries(report)) expect(value, name).toBeLessThan(name.startsWith('floating') ? 14 : 5)
})

test('things that move are drawn smaller, but a sharp picture that still fits is kept', async ({ page }) => {
  const report = await page.evaluate(() => {
    const { addedStyle, createCompositor, createDesign, curatedPalettes } = window.lab
    const design = createDesign({ seed: 'amber-kite-204', palette: curatedPalettes[0].colors })
    design.layers.push(addedStyle(design, 'mesh-gradients'), addedStyle(design, 'glass-morphism'))
    const compositor = createCompositor()
    const size = { width: 480, height: 270, reuse: true }
    const widths = () => design.layers.map(layer => compositor.cache.get(layer.id).canvas.width)
    const first = compositor.render(design, size)
    const sharp = widths()
    design.layers[1].x += 40
    const same = compositor.render(design, { ...size, quality: 0.5 }) === first
    const rushed = widths()
    compositor.render(design, size)
    const late = createCompositor().render(design, { width: 480, height: 270 })
    return { sharp, rushed, again: widths(), same, off: window.difference(first, late) }
  })
  expect(report.rushed).toEqual([report.sharp[0], Math.round(report.sharp[1] / 2)])
  expect(report.again).toEqual(report.sharp)
  expect(report.same).toBe(true)
  expect(report.off).toBeLessThan(0.05)
})

test('a layer drawn over several frames matches one drawn at once', async ({ page }) => {
  const report = await page.evaluate(() => {
    const { createCompositor, createDesign, styleLayer, styles } = window.lab
    // The most any pixel differs
    const most = (a, b) => {
      const [x, y] = [window.pixels(a), window.pixels(b)]
      return x.reduce((most, value, i) => Math.max(most, Math.abs(value - y[i])), 0)
    }
    const size = { width: 400, height: 227 }
    const inParts = (compositor, design) => {
      let [picture, frames] = [null, 0]
      while (!picture && frames < 200) [picture, frames] = [compositor.render(design, { ...size, reuse: true, budget: () => 9000 }), frames + 1]
      return { picture, frames }
    }
    return styles.map((style, i) => {
      const design = createDesign({ palette: ['#1f3b4d', '#d9573f', '#f0a04b', '#7fb7a6', '#f6ead2'], width: 640, height: 361, seed: 'amber' })
      design.layers.push(styleLayer(design, 'mesh-gradients'), styleLayer(design, style.id))
      Object.assign(design.layers[1], { fill: false, w: 420, h: 243, x: 300, y: 170, rotation: 12, opacity: 0.9, ...(!style.base && { tone: 'auto' }) })
      if (i % 3 === 1) Object.assign(design.layers[1], { mask: 'circle', feather: 0.2 })
      if (i % 3 === 2) design.layers[1].crop = { x: 0.1, y: 0.2, w: 0.7, h: 0.6 }
      const compositor = createCompositor()
      const { picture, frames } = inParts(compositor, design)
      const first = most(picture, createCompositor().render(design, size))
      // Something changes while the picture is half drawn.
      design.layers[1].w = 380
      const early = compositor.render(design, { ...size, reuse: true, budget: () => 9000 })
      design.layers[0].seed = 'other'
      design.layers[1].x = 340
      const second = most(inParts(compositor, design).picture, createCompositor().render(design, size))
      return { id: style.id, first, second, frames, early: early === null }
    })
  })
  expect(report).toHaveLength(40)
  for (const { id, first, second, frames, early } of report) {
    expect.soft([first, second], id).toEqual([0, 0])
    expect.soft(frames, id).toBeGreaterThan(5)
    expect.soft(early, id).toBe(true)
  }
})

test('the ready-made sample pictures match the samples', async ({ page }) => {
  const report = await page.evaluate(async () => {
    const [{ createSamples }, { drawSample }] = await Promise.all([import('/src/engine/samples.js'), import('/src/sample-pictures.js')])
    const { createCanvas, createCompositor } = window.lab
    const found = {}
    for (const design of createSamples()) {
      const ready = createCanvas(1, 1)
      if (!await drawSample(ready, design, 200)) throw new Error(`${design.name} has no picture`)
      const live = createCanvas(ready.width, ready.height)
      live.getContext('2d').drawImage(createCompositor().render(design, { width: ready.width * 2, height: ready.height * 2 }), 0, 0, live.width, live.height)
      found[design.name] = window.difference(ready, live)
    }
    return { found, other: await drawSample(createCanvas(1, 1), { id: 'design-1' }, 200) }
  })
  expect(Object.keys(report.found)).toHaveLength(18)
  // Run `npm run thumbnails` if a change to a style or a sample makes this fail.
  for (const [name, value] of Object.entries(report.found)) expect(value, name).toBeLessThan(8)
  expect(report.other).toBe(false)
})
