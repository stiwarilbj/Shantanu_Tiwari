import { parseHex } from '../engine/color.js'
import { createCanvas, isAnimated, usesBackdrop } from '../engine/compositor.js'
import { isBackground, layerLabel, patchDesign, reframe } from '../engine/design.js'
import { colorsUnder } from '../engine/ink.js'
import { TILE, artClip, clusterBacking, clusterBounds, drawMosaic, drawTile, mosaicSvg, parseKey, tileAt, tileSvg, mosaicBase, mosaicKeys } from '../engine/mosaic/tiles.js'
import { n } from '../engine/paths.js'
import { drawPatternTile, patternTileRatio, patternTileSvg } from '../engine/patterns.js'
import { createCompositor } from '../engine/studio-engine.js'
import { withTextRoom } from '../engine/text.js'
import { capSize } from './raster.js'
import { designSvg, isVector, pictureSvg, vectorKind } from './vector.js'

/*
 * A subject is anything that can be exported on its own. They all share this shape:
 * { name, width, height, reframes, clear, vector, animated, design?, draw({ width, height, transparent, phase }), svg() }
 * `clear` says whether a transparent background would change anything.
 */

const follows = source => (source.type === 'mix' ? follows(source.mix.a) || follows(source.mix.b) : source.tone === 'auto')
const withTone = (source, tone) => {
  if (source.type === 'mix') return { ...source, mix: { ...source.mix, a: withTone(source.mix.a, tone), b: withTone(source.mix.b, tone) } }
  return source.tone === 'auto' ? { ...source, tone } : source
}
/** Whether the artwork under a layer is mostly light, matching how the shaders judge it. */
function overLight(compositor, design, index) {
  const spots = colorsUnder(compositor, design, design.layers[index], index).map(parseHex)
  return spots.reduce((sum, [r, g, b]) => sum + 0.2126 * r + 0.7152 * g + 0.0722 * b, 0) / spots.length > 0.49
}

/** Remove whatever fills the back of a design, so only the objects on it remain, looking the way they did. */
function withoutBack(design, compositor) {
  const layers = design.layers
    .map((layer, i) => (follows(layer) ? withTone(layer, overLight(compositor, design, i) ? 'light' : 'dark') : layer))
    .filter(layer => !isBackground(layer))
    .map(layer => (layer.type === 'mosaic' ? { ...layer, clearBase: true } : layer))
  return { ...design, background: null, layers }
}

export function designSubject(design, name = design.name) {
  const compositor = createCompositor()
  const cleared = withoutBack(design, compositor)
  const mosaicOnly = design.layers.length === 1 && design.layers[0].type === 'mosaic'
  const shape = (transparent, width, height) => reframe(transparent ? cleared : design, (design.height * width) / height, design.height)
  return {
    name, design,
    width: design.width, height: design.height, reframes: true,
    clear: (cleared.layers.length > 0 && (cleared.layers.length < design.layers.length || Boolean(design.background))) || (mosaicOnly && design.layers[0].mosaic.border),
    vector: vectorKind(design),
    animated: design.layers.some(layer => layer.visible && isAnimated(layer)),
    draw: ({ width, height, transparent, phase = 0 }) => compositor.render(shape(transparent, width, height), { width, height, phase }),
    svg: ({ width, height, transparent }) => designSvg(transparent ? cleared : design, { width, height }),
  }
}

/** One layer by itself on a clear background, trimmed to its own edges. */
export function layerSubject(design, stored) {
  const layer = withTextRoom(stored)
  const angle = (layer.rotation * Math.PI) / 180
  const [c, s] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))]
  const box = layer.fill ? { x: 0, y: 0, w: design.width, h: design.height } : (() => {
    const w = layer.w * c + layer.h * s
    const h = layer.w * s + layer.h * c
    return { x: layer.x - w / 2, y: layer.y - h / 2, w, h }
  })()
  // The layer in a frame of its own size, with the light still in the same place.
  const alone = {
    ...design, name: layerLabel(layer), background: null, width: box.w, height: box.h,
    light: { ...design.light, x: (design.light.x * design.width - box.x) / box.w, y: (design.light.y * design.height - box.y) / box.h },
    layers: [{ ...layer, visible: true, blend: 'normal', x: layer.x - box.x, y: layer.y - box.y }],
  }
  const glass = usesBackdrop(layer)
  const compositor = createCompositor()
  return {
    name: layerLabel(layer), design: alone,
    width: box.w, height: box.h, reframes: false, clear: true, alwaysClear: true,
    vector: isVector(layer) ? 'full' : 'none', animated: isAnimated(layer),
    draw({ width, height, phase = 0 }) {
      if (!glass) return compositor.render(alone, { width, height, phase })
      // Glass bends what is under it, so the layers below have to be drawn too.
      const whole = { ...design, layers: design.layers.map(other => (other.id === layer.id ? { ...other, visible: true } : other)) }
      const size = capSize((design.width * width) / box.w, (design.height * height) / box.h)
      const picture = compositor.render(whole, { width: size.width, height: size.height, isolate: layer.id, phase })
      const out = createCanvas(width, height)
      const ctx = out.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(picture, (box.x / design.width) * picture.width, (box.y / design.height) * picture.height, (box.w / design.width) * picture.width, (box.h / design.height) * picture.height, 0, 0, out.width, out.height)
      return out
    },
    async svg({ width, height }) {
      if (!glass) return designSvg(alone, { width, height })
      return pictureSvg(this.draw({ width, height }), layerLabel(layer))
    },
  }
}

export function tileSubject(tile, name) {
  return {
    name, width: 1000, height: 1000, reframes: false, clear: tile.border !== false, alwaysClear: true, vector: 'full', animated: false,
    draw({ width, height }) {
      const canvas = createCanvas(width, height)
      drawTile(canvas.getContext('2d'), tile, Math.min(width, height))
      return canvas
    },
    svg: ({ width, height }) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${TILE} ${TILE}">\n<defs>${artClip}</defs>\n${tileSvg(tile)}\n</svg>`,
  }
}

/** Chosen squares cut out in their poster arrangement. Gaps between them stay clear. */
export function clusterSubject(mosaic, keys) {
  const box = clusterBounds(mosaic, keys)
  const whole = { ...mosaic }
  const offset = clusterBounds(mosaic, mosaicKeys(mosaic))
  return {
    name: `${keys.length} mosaic tiles`, width: box.width * 6, height: box.height * 6, reframes: false, clear: true, alwaysClear: false, vector: 'full', animated: false,
    shaped: keys.length * (TILE + mosaic.gap) ** 2 < (box.width + mosaic.gap) * (box.height + mosaic.gap) - 1,
    draw({ width, height, transparent }) {
      const canvas = createCanvas(width, height)
      const ctx = canvas.getContext('2d')
      const base = mosaicBase(mosaic)
      const k = width / box.width
      ctx.scale(k, k)
      ctx.translate(-box.x, -box.y)
      if (!transparent && base) {
        // Only the chosen squares get a backing, so an L shape exports as an L.
        ctx.fillStyle = base
        for (const { x, y, size } of clusterBacking(mosaic, keys)) ctx.fillRect(x, y, size, size)
      }
      const size = { width: offset.x * 2 + offset.width, height: offset.y * 2 + offset.height }
      drawMosaic(ctx, whole, size.width, size.height, keys, null)
      return canvas
    },
    svg({ width, height, transparent }) {
      const size = { width: offset.x * 2 + offset.width, height: offset.y * 2 + offset.height }
      const base = !transparent && mosaicBase(mosaic)
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width)}" height="${Math.round(height)}" viewBox="${[box.x, box.y, box.width, box.height].map(n).join(' ')}">\n<defs>${artClip}</defs>\n${
        base ? `<g fill="${base}">${clusterBacking(mosaic, keys).map(({ x, y, size }) => `<rect x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}"/>`).join('')}</g>\n` : ''}${mosaicSvg(mosaic, size.width, size.height, keys, null)}\n</svg>`
    },
  }
}

export function patternSubject(pattern, name, opacity = 1) {
  const ratio = patternTileRatio(pattern)
  return {
    name: `${name} seamless tile`, width: 512, height: Math.round(512 * ratio), reframes: false, clear: true, alwaysClear: true, vector: 'full', animated: false,
    draw({ width, height }) {
      const canvas = createCanvas(width, height)
      const ctx = canvas.getContext('2d')
      ctx.save()
      drawPatternTile(ctx, pattern, canvas.width, canvas.height)
      ctx.restore()
      if (opacity < 1) {
        ctx.globalCompositeOperation = 'destination-in'
        ctx.globalAlpha = opacity
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }
      return canvas
    },
    svg: ({ width }) => patternTileSvg(pattern, width, opacity),
  }
}

/** A tray patch is one layer without a design around it. */
export function patchSubject(layer, name) {
  const design = patchDesign(layer, name)
  return { ...layerSubject(design, design.layers[0]), name }
}

/** Turn an export target, such as "layer:abc" or "tile:0,3", into a subject. */
export function findSubject(target, { studio, assets }) {
  const [kind, ...rest] = (target ?? 'design').split(':')
  const id = rest.join(':')
  if (kind === 'tile' && studio.mosaic) return tileSubject(tileAt(studio.mosaic, id), `Tile ${parseKey(id).map(i => i + 1).join('-')}`)
  if (kind === 'cluster' && studio.chosenTiles.length) return clusterSubject(studio.mosaic, [...studio.chosenTiles])
  if (kind === 'pattern') {
    const layer = studio.design?.layers.find(other => other.id === id)
    if (layer?.pattern) return patternSubject(layer.pattern, layerLabel(layer), layer.opacity)
  }
  if (kind === 'layer') {
    const layer = studio.design?.layers.find(other => other.id === id)
    if (layer) return layerSubject(studio.design, layer)
  }
  if (kind === 'wallpaper') {
    const item = assets.findWallpaper(id)
    if (item) return designSubject(item.design)
  }
  if (kind === 'asset') {
    const item = assets.items.find(entry => entry.id === id)
    if (item?.kind === 'tile') return tileSubject(item.tile, item.name)
    if (item?.kind === 'patch') return patchSubject(item.layer, item.name)
    if (item?.design) return designSubject(item.design, item.name)
  }
  return studio.design ? designSubject(studio.design) : designSubject(assets.wallpapers[0].design)
}
