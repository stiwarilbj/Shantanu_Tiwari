import { cssAlpha } from './color.js'
import { ellipse, line, n, polar, polygon, rect } from './paths.js'
import { shapeCells } from './pattern-shapes.js'
import { createRandom } from './random.js'

const shapeDefaults = { spacing: 120, weight: 7, rotation: 0 }

/*
 * `defaults` are what wallpapers are made with, so changing them would change every seeded wallpaper.
 * `bold` replaces them when someone adds a pattern by hand, and `cards` holds clearer names for the library.
 */
export const patternKinds = {
  linework: {
    name: 'Linework', group: 'lines', variants: [['stripes', 'Stripes'], ['grid', 'Grid'], ['chevron', 'Chevrons'], ['triangles', 'Triangles'], ['hex', 'Hexagons']],
    defaults: { spacing: 48, weight: 1.6, rotation: 0 }, bold: { spacing: 60, weight: 7 },
  },
  dots: {
    name: 'Dot matrix', group: 'dots', variants: [['square', 'Rows'], ['staggered', 'Staggered'], ['plus', 'Plus signs']],
    defaults: { spacing: 28, weight: 3, rotation: 0 }, bold: { spacing: 48, weight: 20 }, boldest: { plus: { spacing: 56, weight: 11 } }, cards: { square: 'Polka dots', staggered: 'Staggered dots' },
  },
  waves: {
    name: 'Organic waves', group: 'flow', variants: [['swell', 'Swell'], ['scallop', 'Scallops'], ['ripple', 'Ripples']],
    defaults: { spacing: 44, weight: 2, rotation: 0 }, bold: { spacing: 60, weight: 9 }, boldest: { scallop: { spacing: 60, weight: 6 } },
  },
  geo: {
    name: 'Geometric', group: 'geo', variants: [['cubes', 'Cubes'], ['checker', 'Checks'], ['argyle', 'Argyle'], ['stars', 'Stars'], ['quatrefoil', 'Quatrefoil'], ['pinwheel', 'Pinwheels']],
    defaults: shapeDefaults, cards: { checker: 'Checkerboard', stars: 'Eight-point stars' }, twoTone: true,
  },
  weave: {
    name: 'Woven', group: 'weave', variants: [['herringbone', 'Herringbone'], ['basket', 'Basket weave'], ['houndstooth', 'Houndstooth']],
    defaults: shapeDefaults, twoTone: true,
  },
  retro: {
    name: 'Retro', group: 'retro', variants: [['fans', 'Fans'], ['starbursts', 'Starbursts'], ['flowers', 'Flowers'], ['arches', 'Arches'], ['confetti', 'Confetti'], ['groovy', 'Groovy']],
    defaults: shapeDefaults, cards: { fans: 'Deco fans', flowers: 'Retro flowers', arches: 'Rainbow arches', groovy: 'Groovy stripes' }, twoTone: true,
  },
  nature: {
    name: 'Nature', group: 'nature', variants: [['leaves', 'Leaves'], ['leopard', 'Leopard'], ['terrazzo', 'Terrazzo'], ['contours', 'Contours'], ['night', 'Night']],
    defaults: shapeDefaults, cards: { leopard: 'Leopard spots', contours: 'Map contours', night: 'Moon and stars' }, twoTone: true,
  },
  flow: {
    name: 'Flow', group: 'flow', variants: [['maze', 'Maze'], ['circuit', 'Circuit'], ['squiggles', 'Squiggles'], ['sparkles', 'Sparkles']],
    defaults: shapeDefaults, cards: { maze: 'Maze curves', circuit: 'Circuit lines' }, twoTone: true,
  },
  flutes: { name: 'Fluted texture', group: 'texture', variants: [['soft', 'Soft'], ['sharp', 'Sharp']], defaults: { spacing: 44, weight: 1, rotation: 0 }, bold: { weight: 1.6 }, cards: { soft: 'Soft flutes', sharp: 'Sharp flutes' } },
  grain: { name: 'Micro-grain', group: 'texture', variants: [['fine', 'Fine'], ['coarse', 'Coarse']], defaults: { spacing: 2, weight: 1, rotation: 0 }, bold: { spacing: 6, weight: 2 }, cards: { fine: 'Fine grain', coarse: 'Coarse grain' } },
}
export const patternGroups = [['geo', 'Geometric'], ['retro', 'Retro'], ['nature', 'Nature'], ['flow', 'Flowing'], ['weave', 'Woven'], ['lines', 'Lines'], ['dots', 'Dots'], ['texture', 'Texture']]

/** Every pattern in the library, one for each look. */
export const patternCards = patternGroups.flatMap(([group]) => Object.entries(patternKinds).filter(([, kind]) => kind.group === group)
  .flatMap(([kind, { variants, cards = {} }]) => variants.map(([variant, name]) => ({ kind, variant, name: cards[variant] ?? name, group }))))
export const patternName = ({ kind, variant }) => patternCards.find(card => card.kind === kind && card.variant === variant)?.name ?? patternKinds[kind].name
/** The heavier look for patterns people add themselves. */
export const boldPattern = (kind, variant) => ({ ...patternKinds[kind].bold, ...patternKinds[kind].boldest?.[variant] })
/** Whether changing the second color would change the picture. */
export const usesAccent = ({ kind, variant }) => Boolean(patternKinds[kind].twoTone) && !['maze', 'houndstooth'].includes(variant)

export function createPattern(kind = 'dots', color = '#ffffff') {
  const { variants, defaults } = patternKinds[kind]
  return { kind, variant: variants[0][0], color, scale: 1, ...defaults }
}

const shapeCache = new Map()
/** Some of these take a moment to work out, so the latest ones are remembered. */
function shapeCell(kind, variant, look) {
  const key = JSON.stringify([kind, variant, look])
  if (!shapeCache.has(key)) {
    if (shapeCache.size > 80) shapeCache.delete(shapeCache.keys().next().value)
    shapeCache.set(key, shapeCells[kind][variant](look))
  }
  return shapeCache.get(key)
}

/**
 * One repeating cell of the pattern. Shapes may spill past the cell edge, so they are repeated
 * around it when a single seamless tile is cut out.
 */
export function patternCell({ kind, variant, spacing, weight, scale, color, accent }) {
  const s = Math.max(2, spacing * scale)
  const w = weight * scale
  if (shapeCells[kind]) return shapeCell(kind, variant, { s, w, color, accent: accent ?? color })
  const stroke = d => ({ d, stroke: color, width: w })
  const fill = d => ({ d, fill: color })
  if (kind === 'linework') {
    if (variant === 'stripes') return { w: s, h: s, shapes: [fill(rect(0, 0, w, s))] }
    if (variant === 'grid') return { w: s, h: s, shapes: [fill(rect(0, 0, w, s)), fill(rect(w, 0, s - w, w))] }
    if (variant === 'chevron') return { w: s, h: s, shapes: [stroke(line([-s / 2, s * 0.75], [0, s * 0.25], [s / 2, s * 0.75], [s, s * 0.25], [s * 1.5, s * 0.75]))] }
    if (variant === 'triangles') {
      const h = s * Math.sqrt(3)
      return { w: s, h, shapes: [stroke(line([0, 0], [s, h])), stroke(line([s, 0], [0, h])), stroke(line([0, 0], [s, 0])), stroke(line([0, h / 2], [s, h / 2]))] }
    }
    const r = s / 2
    const h = r * Math.sqrt(3)
    const hex = (cx, cy) => stroke(polygon(Array.from({ length: 6 }, (_, i) => polar(cx, cy, r, i * 60))))
    return { w: r * 3, h, shapes: [hex(0, 0), hex(r * 1.5, h / 2)] }
  }
  if (kind === 'dots') {
    if (variant === 'plus') return { w: s, h: s, shapes: [fill(rect(s / 2 - w * 1.6, s / 2 - w * 0.3, w * 3.2, w * 0.6)), fill(rect(s / 2 - w * 0.3, s / 2 - w * 1.6, w * 0.6, w * 3.2))] }
    if (variant === 'staggered') return { w: s, h: s, shapes: [fill(ellipse(s / 4, s / 4, w / 2)), fill(ellipse(s * 0.75, s * 0.75, w / 2))] }
    return { w: s, h: s, shapes: [fill(ellipse(s / 2, s / 2, w / 2))] }
  }
  if (kind === 'waves') {
    if (variant === 'scallop') {
      const arcs = (cx, cy) => [1, 0.66, 0.33].map(k => stroke(`M${n(cx - s * k)} ${n(cy)}A${n(s * k)} ${n(s * k)} 0 0 1 ${n(cx + s * k)} ${n(cy)}`))
      return { w: s * 2, h: s * 2, shapes: [...arcs(s, s), ...arcs(0, s * 2)] }
    }
    const width = s * (variant === 'ripple' ? 2 : 4)
    const lift = s * (variant === 'ripple' ? 0.22 : 0.42)
    const wave = y => ({ d: `M0 ${n(y)}Q${n(width / 4)} ${n(y - lift * 2)} ${n(width / 2)} ${n(y)}T${n(width)} ${n(y)}`, stroke: color, width: w })
    return { w: width, h: s, shapes: [wave(s / 2)] }
  }
  if (kind === 'flutes') {
    const strength = Math.min(1, weight * 0.42)
    const stops = variant === 'sharp'
      ? [[0, color, strength], [0.12, color, strength * 0.25], [0.8, '#0b1830', strength * 0.18], [1, '#0b1830', strength * 0.75]]
      : [[0, '#0b1830', strength * 0.5], [0.24, color, strength * 0.2], [0.5, color, strength], [0.76, color, strength * 0.2], [1, '#0b1830', strength * 0.5]]
    return { w: s, h: s, shapes: [{ d: rect(0, 0, s, s), gradient: stops, x2: s }] }
  }
  return null
}

const withPaths = shapes => shapes.map(shape => ({ ...shape, path: new Path2D(shape.d) }))
function paint(ctx, shape) {
  const { path } = shape
  if (shape.gradient) {
    const gradient = ctx.createLinearGradient(0, 0, shape.x2, 0)
    for (const [at, color, alpha] of shape.gradient) gradient.addColorStop(at, cssAlpha(color, alpha))
    ctx.fillStyle = gradient
    ctx.fill(path)
  } else if (shape.fill) {
    ctx.fillStyle = shape.fill
    ctx.fill(path)
  } else {
    ctx.strokeStyle = shape.stroke
    ctx.lineWidth = shape.width
    ctx.lineJoin = 'round'
    ctx.stroke(path)
  }
}

const grainTiles = new Map()
export function grainTile(variant) {
  if (!grainTiles.has(variant)) {
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')
    const image = ctx.createImageData(size, size)
    const random = createRandom('grain', variant)
    for (let i = 0; i < size * size; i++) {
      const value = random.next() + random.next() - 1
      image.data.fill(value > 0 ? 255 : 0, i * 4, i * 4 + 3)
      image.data[i * 4 + 3] = Math.abs(value) * 120
    }
    ctx.putImageData(image, 0, 0)
    grainTiles.set(variant, canvas)
  }
  return grainTiles.get(variant)
}

/** Grain people add themselves gets a second pass above full strength. Older grain keeps the look it was saved with. */
const grainPasses = ({ weight, auto }) => [Math.min(1, weight), ...(auto && weight > 1 ? [Math.min(1, weight - 1)] : [])]

/** Fill a width by height box (in design units) with the pattern. `drift` from 0 to 1 slides one whole cell. */
export function drawPattern(ctx, pattern, width, height, drift = 0) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, width, height)
  ctx.clip()
  ctx.translate(width / 2, height / 2)
  ctx.rotate((pattern.rotation * Math.PI) / 180)
  const reach = Math.hypot(width, height) / 2
  if (pattern.kind === 'grain') {
    const tile = grainTile(pattern.variant)
    const size = 256 * Math.max(0.25, (pattern.spacing / 2) * pattern.scale * (pattern.variant === 'coarse' ? 2 : 1))
    const base = ctx.globalAlpha
    ctx.imageSmoothingEnabled = pattern.variant === 'coarse' || size * ctx.getTransform().a < 250
    ctx.imageSmoothingQuality = 'high'
    for (let x = -Math.ceil(reach / size) * size; x < reach; x += size) {
      for (let y = -Math.ceil(reach / size) * size; y < reach; y += size) {
        for (const strength of grainPasses(pattern)) {
          ctx.globalAlpha = base * strength
          ctx.drawImage(tile, x, y, size, size)
        }
      }
    }
    ctx.restore()
    return
  }
  const cell = patternCell(pattern)
  const shapes = withPaths(cell.shapes)
  const slide = drift * cell.w
  const columns = Math.ceil(reach / cell.w) + 1
  const rows = Math.ceil(reach / cell.h) + 1
  if (pattern.kind === 'flutes') {
    for (let col = -columns; col <= columns; col++) {
      ctx.save()
      ctx.translate(col * cell.w + slide, -reach)
      ctx.scale(1, (reach * 2) / cell.h)
      shapes.forEach(shape => paint(ctx, shape))
      ctx.restore()
    }
    ctx.restore()
    return
  }
  for (let row = -rows; row <= rows; row++) {
    for (let col = -columns; col <= columns; col++) {
      ctx.save()
      ctx.translate(col * cell.w + slide, row * cell.h)
      shapes.forEach(shape => paint(ctx, shape))
      ctx.restore()
    }
  }
  ctx.restore()
}

function shapeMarkup(shape, id) {
  if (shape.gradient) return `<path d="${shape.d}" fill="url(#${id}-flute)"/>`
  if (shape.fill) return `<path d="${shape.d}" fill="${shape.fill}"/>`
  return `<path d="${shape.d}" fill="none" stroke="${shape.stroke}" stroke-width="${n(shape.width)}" stroke-linejoin="round"/>`
}

/** The cell's shapes repeated around it, so strokes that cross an edge continue on the other side. */
function seamlessMarkup(cell, id) {
  const shapes = cell.shapes.map(shape => shapeMarkup(shape, id)).join('')
  return [-1, 0, 1].flatMap(row => [-1, 0, 1].map(col =>
    `<g transform="translate(${n(col * cell.w)} ${n(row * cell.h)})">${shapes}</g>`)).join('')
}

const fluteDefs = (cell, id) => {
  const flute = cell.shapes.find(shape => shape.gradient)
  if (!flute) return ''
  return `<linearGradient id="${id}-flute" gradientUnits="userSpaceOnUse" x1="0" x2="${n(flute.x2)}" y1="0" y2="0">${
    flute.gradient.map(([at, color, alpha]) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${n(alpha)}"/>`).join('')}</linearGradient>`
}

const grainFilter = (pattern, id) => {
  const frequency = 0.8 / Math.max(0.25, (pattern.spacing / 2) * pattern.scale * (pattern.variant === 'coarse' ? 2 : 1))
  return `<filter id="${id}-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${n(frequency)}" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 ${n(0.9 * pattern.weight)} 0 0 -0.2"/></filter>`
}

export function patternSvg(pattern, width, height, id) {
  if (pattern.kind === 'grain') {
    return { defs: grainFilter(pattern, id), body: `<rect width="${n(width)}" height="${n(height)}" filter="url(#${id}-grain)"/>` }
  }
  const cell = patternCell(pattern)
  return {
    defs: `${fluteDefs(cell, id)}<pattern id="${id}" width="${n(cell.w)}" height="${n(cell.h)}" patternUnits="userSpaceOnUse" patternTransform="translate(${n(width / 2)} ${n(height / 2)}) rotate(${n(pattern.rotation)})">${seamlessMarkup(cell, id)}</pattern>`,
    body: `<rect width="${n(width)}" height="${n(height)}" fill="url(#${id})"/>`,
  }
}

/** A single repeat that tiles without seams, as its own SVG file. */
export function patternTileSvg(pattern, size, opacity = 1) {
  const group = content => opacity < 1 ? `<g opacity="${n(opacity)}">${content}</g>` : content
  if (pattern.kind === 'grain') {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 256 256"><defs>${grainFilter(pattern, 'tile')}</defs>${group('<rect width="256" height="256" filter="url(#tile-grain)"/>')}</svg>`
  }
  const cell = patternCell(pattern)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(size)}" height="${n((size * cell.h) / cell.w)}" viewBox="0 0 ${n(cell.w)} ${n(cell.h)}"><defs>${fluteDefs(cell, 'tile')}</defs>${group(seamlessMarkup(cell, 'tile'))}</svg>`
}

export function drawPatternTile(ctx, pattern, width, height) {
  if (pattern.kind === 'grain') {
    ctx.imageSmoothingEnabled = false
    for (const strength of grainPasses(pattern)) {
      ctx.globalAlpha = strength
      ctx.drawImage(grainTile(pattern.variant), 0, 0, width, height)
    }
    return
  }
  const cell = patternCell(pattern)
  const shapes = withPaths(cell.shapes)
  ctx.scale(width / cell.w, height / cell.h)
  for (const row of [-1, 0, 1]) {
    for (const col of [-1, 0, 1]) {
      ctx.save()
      ctx.translate(col * cell.w, row * cell.h)
      shapes.forEach(shape => paint(ctx, shape))
      ctx.restore()
    }
  }
}

export const patternTileRatio = pattern => {
  const cell = pattern.kind === 'grain' ? { w: 1, h: 1 } : patternCell(pattern)
  return cell.h / cell.w
}
