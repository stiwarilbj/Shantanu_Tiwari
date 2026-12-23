import { contrast, mixHex, sortByLightness } from '../color.js'
import { n, rect } from '../paths.js'
import { createRandom, newSeed } from '../random.js'
import { geometricMotifs, motifNames, motifs, organicMotifs } from './motifs.js'

export const TILE = 100
const PERFORATIONS = 11
const ART_INSET = 9

export const tileKey = (row, col) => `${row},${col}`
export const parseKey = key => key.split(',').map(Number)

export function createMosaic({ seed = newSeed(), palette, cols = 8, rows = 5, weight = 0.5, border = true, gap = 4 } = {}) {
  return { seed, palette, cols, rows, weight, border, gap, paper: null, locks: {}, overrides: {} }
}

const decks = new Map()
/** Each poster deals its motifs from a shuffled deck, so neighbors differ and none shows up too often. */
function dealtMotif(mosaic, key) {
  if (!decks.has(mosaic.seed)) {
    if (decks.size > 60) decks.clear()
    const random = createRandom('deck', mosaic.seed)
    decks.set(mosaic.seed, [organicMotifs, geometricMotifs].map(group => random.shuffle(Object.keys(group))))
  }
  const [row, col] = parseKey(key)
  const deck = decks.get(mosaic.seed)[Number(createRandom('tile', `${mosaic.seed}/${key}`).next() < mosaic.weight)]
  return deck[(row * 5 + col * 3) % deck.length]
}

/** The settings for one square. Locked squares keep the seed, colors, and weight they were locked with. */
export function tileAt(mosaic, key) {
  const locked = mosaic.locks[key]
  if (locked) return { ...locked, border: mosaic.border, paper: mosaic.paper }
  const shared = { palette: mosaic.palette, weight: mosaic.weight, border: mosaic.border, paper: mosaic.paper }
  // An override is a square that was rerolled or unlocked. It lasts until the whole poster is regenerated.
  const override = mosaic.overrides[key]
  return override ? { ...shared, ...override } : { ...shared, seed: `${mosaic.seed}/${key}`, motif: dealtMotif(mosaic, key) }
}

export const mosaicKeys = mosaic => Array.from({ length: mosaic.rows * mosaic.cols }, (_, i) =>
  tileKey(Math.floor(i / mosaic.cols), i % mosaic.cols))

export function mosaicSize({ cols, rows, gap, border }) {
  const space = border ? gap : 0
  const margin = border ? Math.max(gap, 4) * 2 : 0
  return {
    width: cols * TILE + (cols - 1) * space + margin * 2,
    height: rows * TILE + (rows - 1) * space + margin * 2,
    pitch: TILE + space,
    margin,
  }
}

export function tilePosition(mosaic, key) {
  const [row, col] = parseKey(key)
  const { pitch, margin } = mosaicSize(mosaic)
  return { x: margin + col * pitch, y: margin + row * pitch }
}

function stampOutline() {
  const r = (TILE / PERFORATIONS) * 0.27
  const step = TILE / PERFORATIONS
  const flat = step - 2 * r
  const arc = (dx, dy) => `a${n(r)} ${n(r)} 0 0 0 ${n(dx)} ${n(dy)}`
  const side = (dx, dy) => {
    let d = `l${n((dx * flat) / 2)} ${n((dy * flat) / 2)}`
    for (let i = 0; i < PERFORATIONS; i++) {
      d += arc(dx * 2 * r, dy * 2 * r) + `l${n(dx * (i === PERFORATIONS - 1 ? flat / 2 : flat))} ${n(dy * (i === PERFORATIONS - 1 ? flat / 2 : flat))}`
    }
    return d
  }
  return `M0 0${side(1, 0)}${side(0, 1)}${side(-1, 0)}${side(0, -1)}Z`
}
export const stampPath = stampOutline()

function pickColors(random, palette) {
  const sorted = sortByLightness(palette)
  // Pale and deep backgrounds both read well, so mix them, then demand contrast from the main shape.
  const background = random.weighted([[sorted.at(-1), 4], [sorted[0], 2.2], ...sorted.slice(1, -1).map(color => [color, 1])])
  const others = random.shuffle(palette.filter(color => color !== background))
  others.sort((a, b) => Number(contrast(b, background) > 1.9) - Number(contrast(a, background) > 1.9))
  const colors = [background, ...others]
  while (colors.length < 5) colors.push(mixHex(colors[1 % colors.length], colors[0], 0.35))
  return colors
}

/** A tile as plain shapes, ready for either canvas or SVG. */
export function tileShapes(tile) {
  const random = createRandom('tile', tile.seed)
  const geometric = random.next() < tile.weight
  // Always draw a pick, so naming a motif never changes a tile's colors.
  const drawn = random.pick(Object.keys(geometric ? geometricMotifs : organicMotifs))
  const motif = tile.motif ?? drawn
  const colors = pickColors(random, tile.palette)
  const art = motifs[motif](random, colors)
  const inset = tile.border ? ART_INSET : 0
  return {
    motif,
    name: motifNames[motif],
    colors,
    paper: tile.border ? { d: stampPath, fill: tile.paper ?? mixHex(sortByLightness(tile.palette).at(-1), '#ffffff', 0.62) } : null,
    background: { d: rect(0, 0, 100, 100), fill: colors[0] },
    art,
    inset,
    scale: (TILE - inset * 2) / 100,
  }
}

export function drawShapes(ctx, shapes) {
  for (const shape of shapes) {
    const path = new Path2D(shape.d)
    const before = ctx.globalAlpha
    ctx.globalAlpha = before * (shape.opacity ?? 1)
    if (shape.fill) {
      ctx.fillStyle = shape.fill
      ctx.fill(path)
    }
    if (shape.stroke) {
      ctx.strokeStyle = shape.stroke
      ctx.lineWidth = shape.width
      ctx.lineCap = ctx.lineJoin = 'round'
      ctx.stroke(path)
    }
    ctx.globalAlpha = before
  }
}

let tileBuffer
/** Fade the whole stamp together so overlapping shapes don't darken one another. */
export function drawTile(ctx, tile, size) {
  const opacity = tile.opacity ?? 1
  if (opacity === 1) return paintTile(ctx, tile, size)
  if (opacity === 0) return

  const transform = ctx.getTransform()
  const scale = Math.max(Math.hypot(transform.a, transform.b), Math.hypot(transform.c, transform.d))
  const pixels = Math.min(4096, Math.max(1, Math.ceil(size * scale)))
  tileBuffer ??= document.createElement('canvas')
  if (tileBuffer.width !== pixels || tileBuffer.height !== pixels) tileBuffer.width = tileBuffer.height = pixels
  const buffer = tileBuffer.getContext('2d')
  buffer.clearRect(0, 0, pixels, pixels)
  paintTile(buffer, tile, pixels)
  ctx.save()
  ctx.globalAlpha *= opacity
  ctx.drawImage(tileBuffer, 0, 0, size, size)
  ctx.restore()
}

function paintTile(ctx, tile, size) {
  const shapes = tileShapes(tile)
  ctx.save()
  ctx.scale(size / TILE, size / TILE)
  if (shapes.paper) drawShapes(ctx, [shapes.paper])
  ctx.translate(shapes.inset, shapes.inset)
  ctx.scale(shapes.scale, shapes.scale)
  ctx.beginPath()
  ctx.rect(0, 0, 100, 100)
  ctx.clip()
  drawShapes(ctx, [shapes.background, ...shapes.art])
  ctx.restore()
}

// One transform for the artwork, its interactive tiles, and exported vectors.
export function mosaicLayout(mosaic, width, height, sizing = 'fit') {
  const size = mosaicSize(mosaic)
  const sx = width / size.width
  const sy = height / size.height
  const scale = sizing === 'fill' ? Math.max(sx, sy) : Math.min(sx, sy)
  const scaleX = sizing === 'stretch' ? sx : scale
  const scaleY = sizing === 'stretch' ? sy : scale
  const w = size.width * scaleX
  const h = size.height * scaleY
  return { x: (width - w) / 2, y: (height - h) / 2, w, h, scaleX, scaleY }
}

export function drawMosaic(ctx, mosaic, width, height, keys = mosaicKeys(mosaic), base = mosaicBase(mosaic), sizing = 'fit') {
  const box = mosaicLayout(mosaic, width, height, sizing)
  ctx.save()
  if (base) {
    ctx.fillStyle = base
    ctx.fillRect(0, 0, width, height)
  }
  ctx.beginPath()
  ctx.rect(0, 0, width, height)
  ctx.clip()
  ctx.translate(box.x, box.y)
  ctx.scale(box.scaleX, box.scaleY)
  for (const key of keys) {
    const { x, y } = tilePosition(mosaic, key)
    ctx.save()
    ctx.translate(x, y)
    drawTile(ctx, tileAt(mosaic, key), TILE)
    ctx.restore()
  }
  ctx.restore()
}

/** The table color showing between stamps. Connected tiles have no gaps, so they need none. */
export const mosaicBase = mosaic => (mosaic.border ? mixHex(sortByLightness(mosaic.palette).at(-1), sortByLightness(mosaic.palette)[1], 0.24) : null)

const shapeSvg = shape => `<path d="${shape.d}"${shape.fill ? ` fill="${shape.fill}"` : ' fill="none"'}${
  shape.stroke ? ` stroke="${shape.stroke}" stroke-width="${shape.width}" stroke-linecap="round" stroke-linejoin="round"` : ''}${
  (shape.opacity ?? 1) < 1 ? ` opacity="${shape.opacity}"` : ''}/>`

export const artClip = '<clipPath id="tile-art"><path d="M0 0h100v100h-100Z"/></clipPath>'

/** One tile as SVG markup in a 100 by 100 box. The document needs `artClip` in its defs. */
export function tileSvg(tile) {
  const shapes = tileShapes(tile)
  const body = `${shapes.paper ? shapeSvg(shapes.paper) : ''}<g transform="translate(${shapes.inset} ${shapes.inset}) scale(${n(shapes.scale)})" clip-path="url(#tile-art)">${
    [shapes.background, ...shapes.art].map(shapeSvg).join('')}</g>`
  return tile.opacity < 1 ? `<g opacity="${tile.opacity}">${body}</g>` : body
}

export function mosaicSvg(mosaic, width, height, keys = mosaicKeys(mosaic), base = mosaicBase(mosaic), sizing = 'fit') {
  const box = mosaicLayout(mosaic, width, height, sizing)
  const tiles = keys.map(key => {
    const { x, y } = tilePosition(mosaic, key)
    return `<g transform="translate(${n(x)} ${n(y)})">${tileSvg(tileAt(mosaic, key))}</g>`
  }).join('\n')
  return `${base ? `<rect width="${n(width)}" height="${n(height)}" fill="${base}"/>` : ''}
<g transform="translate(${n(box.x)} ${n(box.y)}) scale(${box.scaleX} ${box.scaleY})">
${tiles}
</g>`
}

/** The smallest box around the chosen tiles, in mosaic units. */
export function clusterBounds(mosaic, keys) {
  const cells = keys.map(key => tilePosition(mosaic, key))
  const x = Math.min(...cells.map(cell => cell.x))
  const y = Math.min(...cells.map(cell => cell.y))
  return {
    x,
    y,
    width: Math.max(...cells.map(cell => cell.x)) + TILE - x,
    height: Math.max(...cells.map(cell => cell.y)) + TILE - y,
  }
}

/** The backing behind a cluster: one square for each tile, just wide enough to join its neighbors. */
export const clusterBacking = (mosaic, keys) => keys.map(key => {
  const { x, y } = tilePosition(mosaic, key)
  const spread = mosaic.gap / 2 + 0.05
  return { x: x - spread, y: y - spread, size: TILE + spread * 2 }
})

export function isConnected(keys) {
  if (keys.length < 2) return true
  const left = new Set(keys)
  const queue = [keys[0]]
  left.delete(keys[0])
  while (queue.length) {
    const [row, col] = parseKey(queue.pop())
    for (const next of [tileKey(row - 1, col), tileKey(row + 1, col), tileKey(row, col - 1), tileKey(row, col + 1)]) {
      if (left.delete(next)) queue.push(next)
    }
  }
  return left.size === 0
}

/** Give a poster more columns or rows to suit a new shape, moving locked tiles inside if they would fall off. */
export function adaptMosaic(mosaic, ratio) {
  const count = mosaic.cols * mosaic.rows
  let best = { cols: mosaic.cols, rows: mosaic.rows, score: Infinity }
  for (let cols = 1; cols <= 20; cols++) {
    for (let rows = 1; rows <= 20; rows++) {
      const { width, height } = mosaicSize({ ...mosaic, cols, rows })
      const score = Math.abs(Math.log(width / height / ratio)) * 5 + Math.abs(Math.log((cols * rows) / count))
      if (score < best.score) best = { cols, rows, score }
    }
  }
  const next = { ...mosaic, locks: { ...mosaic.locks }, cols: best.cols, rows: best.rows }
  const fits = key => { const [row, col] = parseKey(key); return row < next.rows && col < next.cols }
  const homeless = Object.keys(next.locks).filter(key => !fits(key))
  for (const key of homeless) {
    const [row, col] = parseKey(key)
    const free = mosaicKeys(next).filter(other => !next.locks[other])
      .sort((a, b) => Math.hypot(parseKey(a)[0] - row, parseKey(a)[1] - col) - Math.hypot(parseKey(b)[0] - row, parseKey(b)[1] - col))[0]
    if (free) next.locks[free] = next.locks[key]
    delete next.locks[key]
  }
  return next
}
