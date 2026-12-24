import { clamp, normalizeHex } from './color.js'
import { neutralFinishing } from './gl.js'
import { createPattern, patternKinds } from './patterns.js'
import { createRandom, newId, newSeed } from './random.js'
import { maskShapes } from './shapes.js'
import { motifs } from './mosaic/motifs.js'
import { adapts, defaultParams, styleById } from './styles/index.js'

export const DESIGN_VERSION = 1

export const blendModes = [
  ['normal', 'Normal'],
  ['multiply', 'Multiply'],
  ['screen', 'Screen'],
  ['overlay', 'Overlay'],
  ['soft-light', 'Soft light'],
  ['difference', 'Difference'],
]
/** What a see-through style should stand out against. */
export const layerTones = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']]
export const canvasBlend = Object.fromEntries(blendModes.map(([id]) => [id, id === 'normal' ? 'source-over' : id]))

export const textFonts = [
  ['instrument', 'Instrument Sans', '"Instrument Sans Variable"', 'sans-serif'],
  ['josefin', 'Josefin Sans', '"Josefin Sans Variable"', 'sans-serif'],
  ['bricolage', 'Bricolage Grotesque', '"Bricolage Grotesque Variable"', 'sans-serif'],
  ['young', 'Young Serif', '"Young Serif"', 'serif'],
]
export const fontFamily = id => {
  const [, , family, fallback] = textFonts.find(([key]) => key === id) ?? textFonts[0]
  return `${family}, ${fallback}`
}

export const clone = value => JSON.parse(JSON.stringify(value))

export function defaultNodes(seed) {
  const random = createRandom('nodes', seed)
  return [[0.14, 0.16], [0.84, 0.12], [0.5, 0.48], [0.16, 0.86], [0.88, 0.82]].map(([x, y], index) => ({
    x: clamp(x + random.range(-0.1, 0.1), 0.02, 0.98),
    y: clamp(y + random.range(-0.1, 0.1), 0.02, 0.98),
    index,
    color: null,
  }))
}

export function createDesign({ name = 'Untitled', seed = newSeed(), palette, width = 1920, height = 1080, background = null, backgroundOpacity = 1, layers = [], light, prompt = '', kind = 'canvas' }) {
  return {
    version: DESIGN_VERSION,
    id: newId('design'),
    kind,
    name,
    seed,
    prompt,
    palette: [...palette],
    width,
    height,
    background,
    backgroundOpacity,
    light: { x: 0.3, y: 0.18, intensity: 1, on: true, ...light },
    nodes: defaultNodes(seed),
    layers,
    finishing: { ...neutralFinishing },
    motion: { on: false, speed: 1, parallax: 0.5 },
  }
}

/** Styles inside a wallpaper inside a patch, and so on. This only stops files built to nest forever. */
const DEEPEST = 8

const layerDefaults = {
  visible: true,
  locked: false,
  opacity: 1,
  blend: 'normal',
  rotation: 0,
  mask: 'none',
  feather: 0,
  crop: null,
  fill: false,
}

/** x and y are the layer's center. A layer with `fill` always covers the whole design. */
export function createLayer(type, design, props = {}) {
  const box = props.fill ? { x: design.width / 2, y: design.height / 2, w: design.width, h: design.height } : {}
  // The shape seed keeps a blob mask the same through copies, links, and recipes.
  return { id: newId('layer'), type, name: '', shapeSeed: newId('shape'), ...layerDefaults, ...box, ...props }
}

export function styleLayer(design, id, props = {}) {
  const style = styleById.get(id)
  return createLayer('style', design, {
    name: style.name,
    style: id,
    params: { ...defaultParams(style), ...props.params },
    blend: style.blend,
    seed: `${design.seed}/${id}`,
    palette: null,
    fill: true,
    ...Object.fromEntries(Object.entries(props).filter(([key]) => key !== 'params')),
  })
}

/** A style the way people add it by hand. See-through ones follow the artwork below so they always show up. */
export const addedStyle = (design, id, props = {}) => {
  const style = styleById.get(id)
  return styleLayer(design, id, { ...(adapts(style) && { tone: 'auto', blend: 'normal' }), ...(style.added && { params: style.added }), ...props })
}

export const patternLayer = (design, kind, color, props = {}) => createLayer('pattern', design, {
  name: patternKinds[kind].name,
  pattern: { ...createPattern(kind, color), ...props.pattern },
  opacity: kind === 'grain' ? 0.35 : kind === 'flutes' ? 0.5 : 0.3,
  blend: kind === 'grain' ? 'overlay' : kind === 'flutes' ? 'soft-light' : 'normal',
  fill: true,
  ...Object.fromEntries(Object.entries(props).filter(([key]) => key !== 'pattern')),
})

export const createText = (value = 'Your text') => ({
  value, font: 'josefin', size: 120, weight: 600, align: 'center', color: '#ffffff', spacing: -0.01, leading: 1.1, fill: null,
})

export const layerLabel = layer => layer.name || {
  style: styleById.get(layer.style)?.name,
  pattern: patternKinds[layer.pattern?.kind]?.name,
  mosaic: 'Mosaic poster', tile: 'Mosaic tile', image: 'Image', design: layer.crop ? 'Patch' : 'Wallpaper',
  text: layer.text?.value?.split('\n')[0], mix: 'Dual-Concept mix',
}[layer.type] || 'Layer'

/** Opaque layers that only exist to fill the back of the design. */
export const isBackground = layer => Boolean(layer.fill && layer.blend === 'normal' && layer.opacity === 1 && layer.mask === 'none' && (
  (layer.type === 'style' && styleById.get(layer.style)?.base) || layer.type === 'design'))

/**
 * Fit a design to another shape. Full layers are redrawn for the new frame rather than stretched,
 * and placed layers keep their relative position and proportions.
 */
export function reframe(design, width, height) {
  if (Math.abs(design.width / design.height - width / height) < 0.002) {
    return design.width === width ? design : scaleDesign(design, width / design.width, width, height)
  }
  const spread = Math.sqrt((width * height) / (design.width * design.height))
  const layers = design.layers.map(layer => {
    if (layer.fill) return { ...scaleLayer(layer, spread), x: width / 2, y: height / 2, w: width, h: height }
    const fit = Math.min(spread, (width * 0.94) / layer.w, (height * 0.94) / layer.h)
    const covers = layer.w >= design.width * 0.98 && layer.h >= design.height * 0.98
    if (covers && layer.crop) {
      // A cropped piece can't be redrawn wider or taller, so it covers the new frame at its own proportions.
      const cover = Math.max(width / layer.w, height / layer.h)
      return { ...scaleLayer(layer, cover), x: width / 2, y: height / 2, w: layer.w * cover, h: layer.h * cover }
    }
    if (covers) return { ...scaleLayer(layer, spread), x: width / 2, y: height / 2, w: width, h: height }
    const w = layer.w * fit
    const h = layer.h * fit
    const inside = (at, size, old, now) => {
      const next = (at / old) * now
      return at - size / 2 < 0 || at + size / 2 > old ? next : clamp(next, size / 2, Math.max(size / 2, now - size / 2))
    }
    return { ...scaleLayer(layer, fit), x: inside(layer.x, w, design.width, width), y: inside(layer.y, h, design.height, height), w, h }
  })
  return { ...design, width, height, layers }
}

/** A patch as a design of its own. With a `frame`, the patch covers that size without being stretched. */
export function patchDesign(layer, name, { width, height } = { width: layer.w, height: layer.h }) {
  const palette = layer.type === 'design' ? layer.design.palette : layer.palette ?? ['#1f3b4d', '#d9573f', '#f0a04b', '#7fb7a6', '#f6ead2']
  const design = createDesign({ name, palette, seed: layer.seed ?? 'patch', width, height })
  const k = Math.max(width / layer.w, height / layer.h)
  const placed = scaleLayer(clone(layer), k)
  design.layers.push(createLayer(layer.type, design, { ...placed, x: width / 2, y: height / 2, w: layer.w * k, h: layer.h * k, rotation: 0, fill: false }))
  return design
}

function scaleLayer(layer, k) {
  const next = { ...layer }
  if (layer.pattern) next.pattern = { ...layer.pattern, scale: layer.pattern.scale * k }
  if (layer.text) next.text = { ...layer.text, size: layer.text.size * k }
  return next
}

export function scaleDesign(design, k, width = design.width * k, height = design.height * k) {
  return {
    ...design,
    width,
    height,
    layers: design.layers.map(layer => ({ ...scaleLayer(layer, k), x: layer.x * k, y: layer.y * k, w: layer.w * k, h: layer.h * k })),
  }
}

// ---- Reading designs from files and links -------------------------------------------------

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const number = (value, min, max, fallback) => (Number.isFinite(value) ? clamp(value, min, max) : fallback)
const text = (value, length, fallback = '') => (typeof value === 'string' ? value.slice(0, length) : fallback)
const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback)
const color = (value, fallback) => normalizeHex(value) ?? fallback

export function readPalette(value, fallback = ['#1f3b4d', '#d9573f', '#f0a04b', '#7fb7a6', '#f6ead2']) {
  const colors = Array.isArray(value) ? value.map(normalizeHex).filter(Boolean).slice(0, 8) : []
  return colors.length >= 2 ? colors : fallback
}

function readTile(tile, fallback) {
  if (!isObject(tile)) return null
  const next = { seed: text(tile.seed, 120, 'tile'), palette: readPalette(tile.palette, fallback), weight: number(tile.weight, 0, 1, 0.5), border: tile.border !== false, paper: color(tile.paper, null) }
  if (Number.isFinite(tile.opacity)) next.opacity = number(tile.opacity, 0, 1, 1)
  if (typeof tile.motif === 'string' && Object.hasOwn(motifs, tile.motif)) next.motif = tile.motif
  return next
}

export function readMosaic(mosaic, fallback) {
  if (!isObject(mosaic)) return null
  const palette = readPalette(mosaic.palette, fallback)
  const cells = (map, read) => Object.fromEntries(Object.entries(isObject(map) ? map : {})
    .filter(([key]) => /^\d{1,2},\d{1,2}$/.test(key)).slice(0, 400).map(([key, value]) => [key, read(value)]).filter(([, value]) => value))
  return {
    seed: text(mosaic.seed, 80, 'mosaic'),
    palette,
    cols: Math.round(number(mosaic.cols, 1, 20, 8)),
    rows: Math.round(number(mosaic.rows, 1, 20, 5)),
    weight: number(mosaic.weight, 0, 1, 0.5),
    border: mosaic.border !== false,
    gap: number(mosaic.gap, 0, 40, 4),
    paper: color(mosaic.paper, null),
    locks: cells(mosaic.locks, tile => {
      const read = readTile(tile, palette)
      return read && { seed: read.seed, palette: read.palette, weight: read.weight, opacity: read.opacity, ...(read.motif && { motif: read.motif }) }
    }),
    overrides: cells(mosaic.overrides, tile => {
      const read = readTile(tile, palette)
      return read && { seed: read.seed, opacity: read.opacity, ...(read.motif && { motif: read.motif }), ...(tile.palette && { palette: read.palette }) }
    }),
  }
}

function readParams(params, style) {
  const base = defaultParams(style)
  return {
    scale: number(params?.scale, 0.2, 4, base.scale),
    intensity: number(params?.intensity, 0, 2, base.intensity),
    detail: number(params?.detail, 0, 1, base.detail),
    angle: number(params?.angle, -360, 360, base.angle),
    soft: number(params?.soft, 0, 1, base.soft),
  }
}

/** Read the part of a layer that says what it draws. Returns null for anything unknown. */
function readSource(source, palette, depth) {
  if (!isObject(source)) return null
  const base = { type: source.type, name: text(source.name, 80), palette: source.palette ? readPalette(source.palette, palette) : null }
  // Without a seed of its own, a layer follows the design's seed.
  if (typeof source.seed === 'string') base.seed = text(source.seed, 160)
  switch (source.type) {
    case 'style': {
      const style = styleById.get(source.style)
      if (!style) return null
      const tone = adapts(style) && oneOf(source.tone, layerTones.map(([id]) => id), null)
      return { ...base, style: style.id, params: readParams(source.params, style), ...(tone && { tone }) }
    }
    case 'pattern': {
      const kind = Object.hasOwn(patternKinds, source.pattern?.kind) ? source.pattern.kind : null
      if (!kind) return null
      const start = createPattern(kind)
      return { ...base, pattern: {
        kind,
        variant: oneOf(source.pattern.variant, patternKinds[kind].variants.map(([id]) => id), start.variant),
        color: color(source.pattern.color, '#ffffff'),
        scale: number(source.pattern.scale, 0.1, 12, 1),
        spacing: number(source.pattern.spacing, 1, 400, start.spacing),
        weight: number(source.pattern.weight, 0.1, 60, start.weight),
        rotation: number(source.pattern.rotation, -360, 360, 0),
        ...(normalizeHex(source.pattern.accent) && { accent: normalizeHex(source.pattern.accent) }),
        // These patterns keep choosing their own colors until someone picks one.
        ...(source.pattern.auto === true && { auto: true }),
      } }
    }
    case 'mosaic': {
      const mosaic = readMosaic(source.mosaic, palette)
      return mosaic && { ...base, mosaic, sizing: oneOf(source.sizing, ['fit', 'fill', 'stretch'], 'fit') }
    }
    case 'tile': {
      const tile = readTile(source.tile, palette)
      return tile && { ...base, tile }
    }
    case 'image':
      return typeof source.assetId === 'string' ? { ...base, assetId: text(source.assetId, 80) } : null
    case 'design': {
      const design = depth < DEEPEST ? readDesign(source.design, depth + 1) : null
      return design && { ...base, design }
    }
    case 'text': {
      const start = createText()
      const input = isObject(source.text) ? source.text : {}
      return { ...base, text: {
        value: text(input.value, 600, start.value),
        font: oneOf(input.font, textFonts.map(([id]) => id), start.font),
        size: number(input.size, 6, 1600, start.size),
        weight: number(input.weight, 100, 900, start.weight),
        align: oneOf(input.align, ['left', 'center', 'right'], start.align),
        color: color(input.color, start.color),
        spacing: number(input.spacing, -0.2, 1, start.spacing),
        leading: number(input.leading, 0.6, 3, start.leading),
        fill: styleById.has(input.fill) ? input.fill : null,
      } }
    }
    case 'mix': {
      const a = depth < DEEPEST ? readSource(source.mix?.a, palette, depth + 1) : null
      const b = depth < DEEPEST ? readSource(source.mix?.b, palette, depth + 1) : null
      return a && b ? { ...base, mix: { ...readMixSettings(source.mix), a, b } } : null
    }
    default:
      return null
  }
}

export const defaultMix = { mode: 'blend', shape: 'linear', angle: 0, position: 0.5, softness: 0.35, opacityA: 1, opacityB: 1, blend: 'normal' }
const readMixSettings = mix => ({
  mode: oneOf(mix.mode, ['stack', 'blend'], 'blend'),
  shape: oneOf(mix.shape, ['linear', 'radial'], 'linear'),
  angle: number(mix.angle, -360, 360, 0),
  position: number(mix.position, 0, 1, 0.5),
  softness: number(mix.softness, 0, 1, 0.35),
  opacityA: number(mix.opacityA, 0, 1, 1),
  opacityB: number(mix.opacityB, 0, 1, 1),
  blend: oneOf(mix.blend, blendModes.map(([id]) => id), 'normal'),
})

/** Rebuild a design from untrusted JSON, keeping only known fields within safe limits. */
export function readDesign(input, depth = 0) {
  if (!isObject(input) || !Array.isArray(input.layers) || (input.version ?? 1) > DESIGN_VERSION) return null
  const palette = readPalette(input.palette)
  const width = Math.round(number(input.width, 16, 8192, 1920))
  const height = Math.round(number(input.height, 16, 8192, 1080))
  const start = createDesign({ palette, seed: text(input.seed, 80, 'seed') })
  const layers = input.layers.slice(0, 60).map(layer => {
    const source = readSource(layer, palette, depth)
    if (!source) return null
    const crop = isObject(layer.crop) ? { x: number(layer.crop.x, 0, 0.99, 0), y: number(layer.crop.y, 0, 0.99, 0), w: number(layer.crop.w, 0.01, 1, 1), h: number(layer.crop.h, 0.01, 1, 1) } : null
    return {
      ...layerDefaults,
      ...source,
      id: newId('layer'),
      shapeSeed: text(layer.shapeSeed, 60) || newId('shape'),
      visible: layer.visible !== false,
      locked: Boolean(layer.locked),
      opacity: number(layer.opacity, 0, 1, 1),
      blend: oneOf(layer.blend, blendModes.map(([id]) => id), 'normal'),
      x: number(layer.x, -20000, 20000, width / 2),
      y: number(layer.y, -20000, 20000, height / 2),
      w: number(layer.w, 1, 20000, width),
      h: number(layer.h, 1, 20000, height),
      rotation: number(layer.rotation, -3600, 3600, 0),
      mask: oneOf(layer.mask, maskShapes.map(([id]) => id), 'none'),
      feather: number(layer.feather, 0, 1, 0),
      crop,
      fill: Boolean(layer.fill),
    }
  }).filter(Boolean)
  return {
    ...start,
    kind: oneOf(input.kind, ['mosaic', 'wallpaper', 'canvas'], 'canvas'),
    name: text(input.name, 80, 'Untitled'),
    prompt: text(input.prompt, 400),
    width,
    height,
    background: color(input.background, null),
    backgroundOpacity: number(input.backgroundOpacity, 0, 1, 1),
    light: { x: number(input.light?.x, -0.5, 1.5, 0.3), y: number(input.light?.y, -0.5, 1.5, 0.18), intensity: number(input.light?.intensity, 0, 2, 1), on: input.light?.on !== false },
    nodes: Array.isArray(input.nodes) && input.nodes.length
      ? input.nodes.slice(0, 8).filter(isObject).map((node, i) => ({ x: number(node.x, 0, 1, 0.5), y: number(node.y, 0, 1, 0.5), index: Math.round(number(node.index, 0, 7, i)), color: color(node.color, null) }))
      : start.nodes,
    layers,
    finishing: {
      hue: number(input.finishing?.hue, -180, 180, 0),
      saturation: number(input.finishing?.saturation, -100, 100, 0),
      contrast: number(input.finishing?.contrast, -100, 100, 0),
      temperature: number(input.finishing?.temperature, -100, 100, 0),
    },
    motion: { on: Boolean(input.motion?.on), speed: number(input.motion?.speed, 0.1, 3, 1), parallax: number(input.motion?.parallax, 0, 1, 0.5) },
  }
}

/** Every uploaded image a design refers to, including ones inside nested designs and mixes. */
export function imageIds(design) {
  const ids = new Set()
  const visit = source => {
    if (source.type === 'image') ids.add(source.assetId)
    if (source.type === 'design') source.design.layers.forEach(visit)
    if (source.type === 'mix') [source.mix.a, source.mix.b].forEach(visit)
  }
  design.layers.forEach(visit)
  return [...ids]
}
