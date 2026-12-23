import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('**/blank', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body>' }))
  await page.goto('/blank')
  await page.evaluate(async () => {
    const names = { design: 'design', styles: 'styles/index', colors: 'color', tiles: 'mosaic/tiles', patterns: 'patterns', share: 'share', prompt: 'prompt', engine: 'studio-engine' }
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
