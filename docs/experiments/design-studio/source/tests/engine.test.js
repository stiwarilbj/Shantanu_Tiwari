import assert from 'node:assert/strict'
import { test } from 'node:test'
import { colorNames, contrast, curatedPalettes, extractPalette, finishColor, hexToOklch, makePalette, normalizeHex } from '../src/engine/color.js'
import { addedStyle, createDesign, createLayer, patchDesign, readDesign, reframe, styleLayer } from '../src/engine/design.js'
import { adaptMosaic, clusterBounds, createMosaic, isConnected, mosaicKeys, mosaicLayout, mosaicSize, mosaicSvg, parseKey, tileAt, tileShapes, tileSvg } from '../src/engine/mosaic/tiles.js'
import { addedPattern, pickInk, settleInk } from '../src/engine/ink.js'
import { boldPattern, createPattern, patternCards, patternGroups, patternKinds, patternTileSvg } from '../src/engine/patterns.js'
import { canRecolor, recolor } from '../src/engine/recolor.js'
import { composeWallpaper, readPrompt } from '../src/engine/prompt.js'
import { createSamples, outputSize } from '../src/engine/samples.js'
import { layOutText, textHeight } from '../src/engine/text.js'
import { decodeDesign, encodeDesign } from '../src/engine/share.js'
import { alignBoxes, cropBox, distributeBoxes, resizeBox, snapAngle, snapMove, uncropBox } from '../src/engine/snapping.js'
import { styles } from '../src/engine/styles/index.js'
import { aseFile, cssVariables, jsonTokens, tailwindConfig } from '../src/export/palette-files.js'
import { webBackground } from '../src/export/snippets.js'

const { colors } = curatedPalettes[0]
// Ids are random on purpose, so leave them out of comparisons.
const plain = design => JSON.parse(JSON.stringify(design, (key, value) => (key === 'id' ? undefined : value)))

test('there are forty styles with unique names', () => {
  assert.equal(styles.length, 40)
  assert.equal(new Set(styles.map(style => style.name)).size, 40)
})

test('the same seed always makes the same mosaic', () => {
  const [a, b] = [1, 2].map(() => createMosaic({ seed: 'amber-kite-204', palette: colors }))
  assert.equal(mosaicSvg(a, 800, 500), mosaicSvg(b, 800, 500))
  assert.notEqual(mosaicSvg(a, 800, 500), mosaicSvg({ ...a, seed: 'other-seed-1' }, 800, 500))
})

test('locked tiles survive a new seed and a new palette', () => {
  const mosaic = createMosaic({ seed: 'one', palette: colors })
  const { seed, palette, weight, motif } = tileAt(mosaic, '1,2')
  const before = tileSvg(tileAt(mosaic, '1,2'))
  mosaic.locks['1,2'] = { seed, palette, weight, motif }
  assert.equal(tileSvg(tileAt(mosaic, '1,2')), before)
  Object.assign(mosaic, { seed: 'two', palette: curatedPalettes[3].colors, weight: 1 })
  assert.equal(tileSvg(tileAt(mosaic, '1,2')), before)
})

test('the shape control picks only organic or only geometric tiles at its ends', () => {
  const names = weight => new Set(mosaicKeys(createMosaic({ seed: 's', palette: colors, cols: 12, rows: 10 }))
    .map(key => tileShapes(tileAt(createMosaic({ seed: 's', palette: colors, cols: 12, rows: 10, weight }), key)).motif))
  const [organic, geometric] = [names(0), names(1)]
  assert.ok(organic.size >= 12 && geometric.size >= 12)
  assert.equal([...organic].filter(name => geometric.has(name)).length, 0)
})

test('neighboring tiles never repeat a motif from the same family', () => {
  const mosaic = createMosaic({ seed: 'n', palette: colors, cols: 12, rows: 8 })
  for (const key of mosaicKeys(mosaic)) {
    const [row, col] = parseKey(key)
    if (col < 11) assert.notEqual(tileAt(mosaic, key).motif, tileAt(mosaic, `${row},${col + 1}`).motif)
    if (row < 7) assert.notEqual(tileAt(mosaic, key).motif, tileAt(mosaic, `${row + 1},${col}`).motif)
  }
})

test('clusters know whether their tiles touch', () => {
  assert.ok(isConnected(['0,0', '0,1', '1,1']))
  assert.ok(!isConnected(['0,0', '1,1']))
  const mosaic = createMosaic({ seed: 'c', palette: colors })
  const box = clusterBounds(mosaic, ['0,0', '0,1', '1,1'])
  assert.deepEqual([box.width, box.height], [204, 204])
})

test('a poster adapts to other shapes and keeps every locked tile', () => {
  const mosaic = createMosaic({ seed: 'a', palette: colors })
  for (const key of ['0,0', '4,7', '2,6']) mosaic.locks[key] = { seed: `lock ${key}`, palette: colors, weight: 0.5 }
  for (const ratio of [16 / 9, 21 / 9, 9 / 16, 1]) {
    const next = adaptMosaic(mosaic, ratio)
    const { width, height } = mosaicSize(next)
    assert.ok(Math.abs(width / height / ratio - 1) < 0.12, `ratio ${ratio}`)
    assert.deepEqual(Object.values(next.locks).map(lock => lock.seed).sort(), ['lock 0,0', 'lock 2,6', 'lock 4,7'])
    for (const key of Object.keys(next.locks)) {
      const [row, col] = parseKey(key)
      assert.ok(row < next.rows && col < next.cols)
    }
  }
})

test('prompts are read for colors, places, and styles', () => {
  const reading = readPrompt('Misty teal dawn behind fluted glass')
  const words = reading.chips.map(chip => chip.word.toLowerCase()).join(' ')
  for (const word of ['misty', 'teal', 'dawn', 'fluted']) assert.ok(words.includes(word), word)
  const design = composeWallpaper({ prompt: 'Misty teal dawn behind fluted glass', seed: 'x', width: 1920, height: 1080 })
  assert.ok(design.layers.some(layer => layer.style === 'fluted-ribbed-glass'))
  assert.ok(design.palette.some(color => { const { c, h } = hexToOklch(color); return c > 0.04 && h > 160 && h < 225 }), design.palette.join())
})

test('a prompt and seed always make the same wallpaper, and a new seed makes another', () => {
  const make = seed => plain(composeWallpaper({ prompt: 'Golden sunset over the ocean', seed, width: 1920, height: 1080 }))
  const shape = design => JSON.stringify([design.palette, design.layers.map(({ shapeSeed, ...layer }) => layer)])
  assert.equal(shape(make('n5')), shape(make('n5')))
  assert.notEqual(shape(make('n5')), shape(make('n6')))
})

test('every sample is a complete design', () => {
  const samples = createSamples()
  assert.equal(samples.length, 18)
  for (const design of samples) assert.ok(design.layers.length > 0 && design.name)
})

test('presets give the right pixel sizes', () => {
  const at = (width, height, id) => Object.values(outputSize({ width, height }, id)).join('x')
  assert.equal(at(1920, 1080, '4k'), '3840x2160')
  assert.equal(at(1080, 1920, '2k'), '1440x2560')
  assert.equal(at(1440, 1440, '4k'), '4096x4096')
})

test('a share link brings back the same design', () => {
  const design = composeWallpaper({ prompt: 'Northern lights over an arctic night', seed: 'b2', width: 1080, height: 1920 })
  design.layers.push(createLayer('text', design, { text: { value: 'Hello “there” 🌊', font: 'young', size: 90, weight: 400, align: 'left', color: '#ffeecc', spacing: 0, leading: 1.2, fill: null }, x: 500, y: 700, w: 600, h: 200, rotation: 12, mask: 'none' }))
  const back = decodeDesign(encodeDesign(design))
  assert.equal(back.layers.length, design.layers.length)
  back.layers.forEach((layer, i) => {
    for (const field of ['type', 'style', 'seed', 'shapeSeed', 'opacity', 'blend', 'rotation', 'fill']) assert.deepEqual(layer[field], design.layers[i][field], field)
  })
  assert.equal(back.layers.at(-1).text.value, 'Hello “there” 🌊')
  assert.ok(encodeDesign(design).length < 3000)
})

test('broken or hostile designs are refused or cleaned', () => {
  for (const input of [null, 'x', [], { layers: 'no' }, { version: 99, layers: [] }]) assert.equal(readDesign(input), null)
  assert.equal(decodeDesign('not-a-design'), null)
  const design = readDesign({
    name: 'x'.repeat(500), width: 1e9, height: -4, palette: ['red', '#123456', '<script>'], background: 'url(x)',
    layers: [{ type: 'style', style: 'nope' }, { type: 'tile', tile: { seed: 'a', motif: 'constructor' } }, { type: 'style', style: 'aurora-glow', opacity: 99, blend: 'evil', x: 'NaN', params: { scale: 1e9 } }, { type: 'wat' }],
  })
  assert.equal(design.name.length, 80)
  assert.ok(design.width <= 8192 && design.height >= 16)
  assert.equal(design.background, null)
  assert.equal(design.layers.length, 2)
  assert.equal(design.layers[0].tile.motif, undefined)
  assert.deepEqual([design.layers[1].opacity, design.layers[1].blend], [1, 'normal'])
  assert.ok(design.layers[1].params.scale <= 4)
  let deep = { version: 1, layers: [] }
  for (let i = 0; i < 40; i++) deep = { version: 1, layers: [{ type: 'design', design: deep }] }
  assert.ok(JSON.stringify(readDesign(deep)).length < 10_000)
})

test('reframing fills the new shape and keeps placed layers inside', () => {
  const design = createDesign({ palette: colors, seed: 's' })
  design.layers.push(styleLayer(design, 'gradients'), createLayer('tile', design, { tile: { seed: 'a', palette: colors, weight: 0.5, border: true }, x: 1800, y: 200, w: 200, h: 200 }))
  const phone = reframe(design, 1080, 1920)
  assert.deepEqual([phone.layers[0].w, phone.layers[0].h], [1080, 1920])
  const tile = phone.layers[1]
  assert.equal(tile.w, tile.h)
  assert.ok(tile.x + tile.w / 2 <= 1080.01 && tile.x - tile.w / 2 >= -0.01)
})

test('dragging snaps to the center and to other layers', () => {
  const frame = { width: 1000, height: 600 }
  const snapped = snapMove({ x: 497, y: 100, w: 100, h: 50, rotation: 0 }, [], frame, 6)
  assert.equal(snapped.x, 500)
  assert.ok(snapped.guides.some(guide => guide.axis === 'x' && guide.at === 500))
  const beside = snapMove({ x: 300, y: 203, w: 100, h: 100, rotation: 0 }, [{ x: 700, y: 200, w: 100, h: 100, rotation: 0 }], frame, 6)
  assert.equal(beside.y, 200)
  assert.equal(snapAngle(44), 45)
})

test('align and even spacing do the math', () => {
  const boxes = [{ x: 60, y: 50, w: 100, h: 20, rotation: 0 }, { x: 300, y: 90, w: 50, h: 20, rotation: 0 }, { x: 700, y: 10, w: 200, h: 20, rotation: 0 }]
  assert.deepEqual(alignBoxes(boxes, 'left', { width: 1000, height: 500 }).map((spot, i) => spot.x - boxes[i].w / 2), [10, 10, 10])
  const spots = distributeBoxes(boxes, 'x').map((spot, i) => ({ ...boxes[i], ...spot }))
  const gaps = [spots[1].x - spots[1].w / 2 - (spots[0].x + spots[0].w / 2), spots[2].x - spots[2].w / 2 - (spots[1].x + spots[1].w / 2)]
  assert.ok(Math.abs(gaps[0] - gaps[1]) < 0.001)
})

test('resizing a turned layer keeps the opposite corner still', () => {
  const box = { x: 200, y: 200, w: 100, h: 60, rotation: 30 }
  const corner = b => { const a = (b.rotation * Math.PI) / 180; return [b.x + (-b.w / 2) * Math.cos(a) - (-b.h / 2) * Math.sin(a), b.y + (-b.w / 2) * Math.sin(a) + (-b.h / 2) * Math.cos(a)] }
  const next = { ...box, ...resizeBox(box, 'se', 40, 30, false, 5) }
  corner(box).forEach((value, i) => assert.ok(Math.abs(value - corner(next)[i]) < 0.01))
})

test('generated palettes have a dark, a light, and readable contrast', () => {
  for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
    const palette = makePalette({ seed })
    assert.equal(palette.length, 5)
    const best = Math.max(...palette.flatMap(a => palette.map(b => contrast(a, b))))
    assert.ok(best > 4.5, `${seed}: ${best}`)
  }
  const kept = makePalette({ seed: 'z', locked: [undefined, '#ff0000'] })
  assert.equal(kept[1], '#ff0000')
})

test('a palette can be pulled out of pixels', () => {
  const pixels = new Uint8ClampedArray(4 * 900)
  for (let i = 0; i < 900; i++) pixels.set(i < 300 ? [200, 30, 30, 255] : i < 600 ? [20, 60, 160, 255] : [240, 230, 200, 255], i * 4)
  const palette = extractPalette(pixels, 5)
  const near = target => palette.some(color => { const a = hexToOklch(color); const b = hexToOklch(target); return Math.abs(a.l - b.l) < 0.08 && Math.abs(a.c - b.c) < 0.08 })
  for (const target of ['#c81e1e', '#143ca0', '#f0e6c8']) assert.ok(near(target), `${target} in ${palette}`)
})

test('color files are complete and well formed', () => {
  const names = colorNames(colors)
  assert.equal(new Set(names).size, colors.length)
  assert.equal(new Set(colorNames(['#336699', '#336698', '#336697'])).size, 3)
  const tokens = JSON.parse(jsonTokens(colors))
  assert.deepEqual(names.map(name => tokens.color[name].$value), colors)
  for (const color of colors) assert.ok(cssVariables(colors).includes(color) && tailwindConfig(colors).includes(color))
})

test('the swatch file follows the Adobe format', () => {
  const bytes = aseFile(colors, 'Test')
  const view = new DataView(bytes.buffer)
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'ASEF')
  assert.equal(view.getUint32(8), colors.length + 2)
  let at = 12
  const found = []
  for (let block = 0; block < colors.length + 2; block++) {
    const type = view.getUint16(at)
    const length = view.getUint32(at + 2)
    if (type === 1) {
      const model = at + 6 + 2 + view.getUint16(at + 6) * 2
      assert.equal(String.fromCharCode(...bytes.slice(model, model + 4)), 'RGB ')
      found.push(`#${[0, 1, 2].map(i => Math.round(view.getFloat32(model + 4 + i * 4) * 255).toString(16).padStart(2, '0')).join('')}`)
    }
    at += 6 + length
  }
  assert.equal(at, bytes.length)
  assert.deepEqual(found, colors)
})

test('finishing leaves neutral colors alone and shifts others', () => {
  const none = { hue: 0, saturation: 0, contrast: 0, temperature: 0 }
  for (const color of colors) assert.equal(finishColor(color, none), color)
  assert.ok(hexToOklch(finishColor('#c0392b', { ...none, saturation: -100 })).c < 0.01)
})

test('patterns save as shapes and code needs no script', () => {
  for (const kind of Object.keys(patternKinds)) {
    const svg = patternTileSvg(createPattern(kind), 200)
    assert.ok(svg.startsWith('<svg') && !svg.includes('NaN') && !svg.includes('<image'), kind)
  }
  for (const { kind, variant, name } of patternCards) {
    const svg = patternTileSvg({ ...createPattern(kind, colors[0]), ...boldPattern(kind, variant), variant, accent: colors[1] }, 200)
    assert.ok(!/NaN|undefined|<image/.test(svg), name)
  }
  const code = webBackground(createDesign({ palette: colors, seed: 'web' }), 12)
  assert.ok(code.includes('@keyframes') && code.includes('prefers-reduced-motion') && !code.includes('<script'))
  assert.equal(normalizeHex('ABC'), '#aabbcc')
})

const near = (box, wanted) => Object.entries(wanted).forEach(([key, value]) => assert.ok(Math.abs(box[key] - value) < 1e-6, `${key} is ${box[key]}, not ${value}`))

test('cropping follows a turned layer, and removing the crop puts it back', () => {
  const layer = { x: 500, y: 300, w: 400, h: 200, rotation: 0, crop: null }
  const flat = cropBox(layer, { x: 300, y: 200, w: 100, h: 50 })
  near(flat, { x: 350, y: 225, w: 100, h: 50 })
  near(flat.crop, { x: 0, y: 0, w: 0.25, h: 0.25 })
  // A quarter turn clockwise puts the layer's left end at the top.
  const turned = cropBox({ ...layer, rotation: 90 }, { x: 450, y: 100, w: 100, h: 80 })
  near(turned, { x: 500, y: 140, w: 80, h: 100 })
  near(turned.crop, { x: 0, y: 0.25, w: 0.2, h: 0.5 })
  for (const rotation of [0, 30, 90, -140]) {
    const before = { ...layer, rotation }
    const part = cropBox(before, { x: 470, y: 260, w: 90, h: 70 })
    const again = cropBox({ ...before, ...part }, { x: 490, y: 280, w: 40, h: 30 })
    near(uncropBox({ ...before, ...part, ...again }), { x: 500, y: 300, w: 400, h: 200 })
  }
  assert.equal(cropBox(layer, { x: 0, y: 0, w: 50, h: 50 }), null)
})

test('text wraps, breaks words that are too long, and needs room for every line', () => {
  // Every character is 10 units wide here.
  const ctx = { measureText: value => ({ width: [...value].length * 10 }) }
  const text = { value: 'one two three', size: 20, weight: 500, font: 'josefin', spacing: 0, leading: 1.2 }
  assert.deepEqual(layOutText(ctx, text, 80), ['one two', 'three'])
  assert.deepEqual(layOutText(ctx, { ...text, value: 'a extraordinary day\nend' }, 60), ['a', 'extrao', 'rdinar', 'y day', 'end'])
  assert.deepEqual(layOutText(ctx, { ...text, value: 'hi' }, 4), ['h', 'i'])
  assert.deepEqual(layOutText(ctx, { ...text, value: '' }, 60), [''])
  assert.equal(textHeight(text, 200, ctx), 28)
  assert.ok(Math.abs(textHeight(text, 80, ctx) - (28 + 24)) < 1e-9)
})

test('a patch keeps its crop and proportions inside another design', () => {
  const whole = createDesign({ palette: colors, width: 1600, height: 900, layers: [] })
  whole.layers.push(styleLayer(whole, 'gradients'))
  const layer = createLayer('design', whole, { design: whole, crop: { x: 0.5, y: 0, w: 0.25, h: 0.5 }, w: 400, h: 450 })
  const patch = patchDesign(layer, 'Patch', { width: 1600, height: 900 })
  const [placed] = patch.layers
  assert.deepEqual(placed.crop, layer.crop)
  assert.ok(placed.w >= 1600 && placed.h >= 900)
  assert.ok(Math.abs(placed.w / placed.h - 400 / 450) < 1e-9)
  // Another shape shows more or less of it, but never stretches it.
  const [tall] = reframe(patch, 900, 1600).layers
  assert.ok(tall.w >= 900 - 1e-6 && tall.h >= 1600 - 1e-6)
  assert.ok(Math.abs(tall.w / tall.h - 400 / 450) < 1e-9)
})

test('designs nested several patches deep survive being saved', () => {
  let design = createDesign({ palette: colors })
  design.layers.push(styleLayer(design, 'gradients'))
  for (let i = 0; i < 6; i++) {
    const next = createDesign({ palette: colors })
    next.layers.push(createLayer('design', next, { design, fill: true }))
    design = next
  }
  let read = readDesign(JSON.parse(JSON.stringify(design)))
  for (let i = 0; i < 6; i++) read = read.layers[0].design
  assert.equal(read.layers[0].style, 'gradients')
})

test('a square mosaic fits, crops or stretches without losing a single tile', () => {
  const mosaic = createMosaic({ cols: 4, rows: 4, border: false, palette: colors })
  mosaic.locks['0,0'] = tileAt(mosaic, '0,0')
  const before = JSON.stringify(mosaic)
  assert.deepEqual(mosaicLayout(mosaic, 800, 400), { x: 200, y: 0, w: 400, h: 400, scaleX: 1, scaleY: 1 })
  assert.deepEqual(mosaicLayout(mosaic, 800, 400, 'fill'), { x: 0, y: -200, w: 800, h: 800, scaleX: 2, scaleY: 2 })
  assert.deepEqual(mosaicLayout(mosaic, 800, 400, 'stretch'), { x: 0, y: 0, w: 800, h: 400, scaleX: 2, scaleY: 1 })
  assert.equal(JSON.stringify(mosaic), before)
  const design = createDesign({ palette: colors })
  for (const sizing of ['fill', 'stretch', undefined, 'invalid']) design.layers.push(createLayer('mosaic', design, { fill: true, mosaic, sizing }))
  const { layers } = readDesign(design)
  assert.deepEqual(layers.map(layer => layer.sizing), ['fill', 'stretch', 'fit', 'fit'])
  assert.ok(layers.every(layer => layer.fill && layer.mosaic.locks['0,0']))
  layers[0].mosaic.palette[1] = '#ffffff'
  assert.equal(layers[1].mosaic.palette[1], colors[1])
})

test('opacity survives shared designs and is bounded on import, including zero', () => {
  const mosaic = createMosaic({ palette: colors })
  mosaic.locks['0,0'] = { ...tileAt(mosaic, '0,0'), opacity: 0.28 }
  mosaic.overrides['0,1'] = { seed: 'faded', opacity: 0 }
  const design = createDesign({ palette: colors, background: '#ffffff', backgroundOpacity: 0.4 })
  design.layers.push(createLayer('mosaic', design, { mosaic, fill: true, opacity: 0.75 }))
  const restored = decodeDesign(encodeDesign(design))
  assert.equal(restored.backgroundOpacity, 0.4)
  assert.equal(restored.layers[0].opacity, 0.75)
  const grid = restored.layers[0].mosaic
  assert.equal(tileAt(grid, '0,0').opacity, 0.28)
  assert.equal(tileAt(grid, '0,1').opacity, 0)
  assert.match(tileSvg(tileAt(grid, '0,0')), /^<g opacity="0.28">/)
  mosaic.locks['0,0'].opacity = 10
  assert.equal(readDesign(design).layers[0].mosaic.locks['0,0'].opacity, 1)
  assert.equal(readDesign({ layers: [], backgroundOpacity: -0.5 }).backgroundOpacity, 0)
  assert.equal(readDesign({ layers: [] }).backgroundOpacity, 1)
})

test('every pattern has its own name and a place in the menu', () => {
  assert.equal(patternCards.length, 39)
  assert.equal(new Set(patternCards.map(card => card.name)).size, 39)
  const groups = patternGroups.map(([id]) => id)
  assert.ok(patternCards.every(card => groups.includes(card.group)))
})

test('second colors, automatic colors, and tones survive sharing, and bad ones are dropped', async () => {
  const design = createDesign({ palette: colors, seed: 'look', background: '#101c33' })
  design.layers.push(addedStyle(design, 'aurora-glow'), addedPattern(design, 'retro', 'flowers', ['#101c33']))
  const [glow, flowers] = design.layers
  assert.equal(glow.tone, 'auto')
  assert.equal(flowers.pattern.auto, true)
  assert.notEqual(flowers.pattern.accent, undefined)
  const shared = await decodeDesign(await encodeDesign(design))
  assert.equal(shared.layers[0].tone, 'auto')
  assert.deepEqual(shared.layers[1].pattern, flowers.pattern)
  glow.tone = 'purple'
  Object.assign(flowers.pattern, { accent: 'red;}', auto: 'yes' })
  const [safeGlow, safeFlowers] = readDesign(JSON.parse(JSON.stringify(design))).layers
  assert.equal(safeGlow.tone, undefined)
  assert.equal(safeFlowers.pattern.accent, undefined)
  assert.equal(safeFlowers.pattern.auto, undefined)
  // Designs made before these settings existed stay free of them.
  const old = createDesign({ palette: colors, seed: 'old' })
  old.layers.push(styleLayer(old, 'aurora-glow'))
  assert.ok(!('tone' in readDesign(JSON.parse(JSON.stringify(old))).layers[0]))
})

test('patterns pick a color that stands out, and only change it when they must', () => {
  for (const { colors: palette } of curatedPalettes) {
    for (const ground of ['#ffffff', '#fdf8f1', '#101c33', palette[2]]) {
      assert.ok(contrast(pickInk([ground], palette).color, ground) >= 2.6, `${palette} on ${ground}`)
    }
  }
  const pattern = { ...createPattern('linework'), auto: true, ...pickInk(['#ffffff'], colors) }
  const before = { ...pattern }
  assert.equal(settleInk(pattern, ['#fdfdfd'], colors), false)
  assert.deepEqual(pattern, before)
  assert.equal(settleInk(pattern, [pattern.color], colors), true)
  const chosen = { ...createPattern('linework', '#ffffff') }
  assert.equal(settleInk(chosen, ['#ffffff'], colors), false)
})

test('one color or a palette recolors a layer without touching anything else', () => {
  const design = createDesign({ palette: colors, seed: 'paint' })
  const style = styleLayer(design, 'gradients')
  recolor(style, ['#c0392b'], ['#ffffff'])
  assert.equal(style.palette.length, 5)
  const pattern = addedPattern(design, 'geo', 'argyle', ['#ffffff'])
  recolor(pattern, ['#c0392b'], ['#ffffff'])
  assert.equal(pattern.pattern.color, '#c0392b')
  assert.equal(pattern.pattern.auto, undefined)
  assert.equal(canRecolor(addedPattern(design, 'grain', 'fine', ['#ffffff'])), false)
  assert.deepEqual(design.palette, createDesign({ palette: colors, seed: 'paint' }).palette)
})
