import { canvasBlend, reframe } from './design.js'
import { isNeutral } from './gl.js'
import { drawMosaic, drawTile } from './mosaic/tiles.js'
import { drawPattern } from './patterns.js'
import { maskPath } from './shapes.js'
import { styleById } from './styles/index.js'
import { layOutText, withTextRoom } from './text.js'

export function createCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

/** The same canvas wiped clean, or a new one if the size changed. */
function cleared(canvas, width, height) {
  if (canvas?.width !== Math.max(1, Math.round(width)) || canvas.height !== Math.max(1, Math.round(height))) return createCanvas(width, height)
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height)
  return canvas
}

/** Where to stop when there's only time for `count` more rows of a picture `height` rows tall. */
function lastRow(row, count, height) {
  if (row + count >= height) return height
  // Shaders compare pixels in pairs of rows, so stopping on the same side of a pair as the whole picture keeps every pixel the same.
  const stop = row + Math.max(16, Math.floor(count))
  return Math.min(height, stop + ((height - stop) & 1))
}

export function usesBackdrop(source) {
  if (source.type === 'style') return source.tone === 'auto' || Boolean(styleById.get(source.style)?.backdrop)
  if (source.type === 'mix') return usesBackdrop(source.mix.a) || usesBackdrop(source.mix.b)
  return false
}

export function isAnimated(source) {
  if (source.type === 'style') return true
  if (source.type === 'pattern') return source.pattern.kind === 'waves'
  if (source.type === 'design') return source.design.layers.some(isAnimated)
  if (source.type === 'mix') return isAnimated(source.mix.a) || isAnimated(source.mix.b)
  if (source.type === 'text') return Boolean(source.text.fill)
  return false
}

export const textAnchor = { left: 0, center: 0.5, right: 1 }

function drawText(ctx, text, width, height) {
  const lines = layOutText(ctx, text, width)
  const leading = text.size * text.leading
  const top = (height - lines.length * leading) / 2
  ctx.fillStyle = text.color
  ctx.textAlign = text.align
  ctx.textBaseline = 'middle'
  lines.forEach((line, i) => ctx.fillText(line, width * textAnchor[text.align], top + leading * (i + 0.5)))
}

export class Compositor {
  /** `images` maps uploaded image ids to something canvas can draw. */
  constructor(renderer, images = new Map()) {
    this.renderer = renderer
    this.images = images
    this.cache = new Map()
  }

  clear() {
    this.cache.clear()
    this.part = null
  }

  /**
   * Draw a design at the given pixel size.
   * `only` limits drawing to certain layer ids, `background: false` leaves out the back of the design,
   * and `quality` below 1 draws the shader layers smaller while things are moving.
   * `isolate` returns one layer on a clear canvas, with glass still bending the layers under it.
   * `reuse` draws on the same canvas every time, for a caller that copies the picture before it asks for the next one.
   * `share` below 1 puts the layers together on a smaller canvas, which is lighter work while things are moving.
   * `budget` says about how many pixels of a kind of layer there is time for, before the rest is left for later. Then the
   * result is null, and what has been drawn is kept, so asking again carries on from there. `turn` says what was drawn.
   */
  render(design, { width, height, phase = 0, pointer = [0, 0], only, isolate, background = true, quality = 1, scope = '', reuse = false, share = 1, budget = () => Infinity }) {
    // `used` is the share of the time that is gone.
    const turn = { budget, used: 0, kinds: new Set() }
    if (!scope) this.turn = turn
    const out = reuse ? this.sheet = cleared(this.sheet, width * share, height * share) : createCanvas(width * share, height * share)
    const ctx = out.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    if (background && design.background) {
      ctx.save()
      ctx.globalAlpha = design.backgroundOpacity ?? 1
      ctx.fillStyle = design.background
      ctx.fillRect(0, 0, out.width, out.height)
      ctx.restore()
    }
    // Layers are drawn for the full size, so the ones that hold still can be used again when the share changes.
    const [fullWidth, fullHeight] = share === 1 ? [out.width, out.height] : [Math.max(1, Math.round(width)), Math.max(1, Math.round(height))]
    const kx = fullWidth / design.width
    const ky = fullHeight / design.height
    const used = new Set()
    let below = background && design.background ? design.background + (design.backgroundOpacity ?? 1) : ''
    let alone = null
    for (const [index, stored] of design.layers.entries()) {
      if (alone || !stored.visible || stored.opacity <= 0 || (only && !only.includes(stored.id))) continue
      const layer = withTextRoom(stored)
      const cacheId = `${scope}${layer.id}`
      used.add(cacheId)
      const content = this.layerContent(design, layer, { kx, ky, phase, pointer, quality, share, out, below, cacheId, turn })
      if (!content) return null
      const depth = layer.fill ? 0 : design.motion.parallax * (0.25 + (0.75 * (index + 1)) / design.layers.length)
      if (layer.id === isolate) alone = createCanvas(out.width, out.height)
      const onto = alone?.getContext('2d') ?? ctx
      onto.imageSmoothingQuality = 'high'
      onto.save()
      onto.globalAlpha = layer.opacity
      onto.globalCompositeOperation = alone ? 'source-over' : canvasBlend[layer.blend] ?? 'source-over'
      if (share !== 1) onto.scale(out.width / fullWidth, out.height / fullHeight)
      onto.translate((layer.x + pointer[0] * depth * design.width * 0.02) * kx, (layer.y + pointer[1] * depth * design.width * 0.02) * ky)
      onto.rotate((layer.rotation * Math.PI) / 180)
      onto.drawImage(content, (-layer.w * kx) / 2, (-layer.h * ky) / 2, layer.w * kx, layer.h * ky)
      onto.restore()
      below += JSON.stringify(layer)
    }
    if (!scope) {
      for (const key of this.cache.keys()) if (!used.has(key.split('/')[0]) && !used.has(key)) this.cache.delete(key)
    }
    const picture = isolate ? alone ?? createCanvas(out.width, out.height) : out
    if (isNeutral(design.finishing)) return picture
    const finished = createCanvas(out.width, out.height)
    return this.renderer.finish(picture, finished.getContext('2d'), design.finishing) ? finished : picture
  }

  /** The layer's own picture with its crop and mask applied, before opacity, blending, and rotation. Null means it has to wait its turn. */
  layerContent(design, layer, env) {
    const { kx, ky, phase, pointer, quality, share, below, cacheId, turn } = env
    const animated = isAnimated(layer)
    const behind = usesBackdrop(layer)
    const w = Math.max(1, Math.round(layer.w * kx))
    const h = Math.max(1, Math.round(layer.h * ky))
    const shaded = animated ? quality : 1
    const { id, x, y, rotation, opacity, blend, visible, locked, name, ...picture } = layer
    const key = JSON.stringify([
      picture, w, h, design.palette, design.light, design.nodes, design.seed,
      animated ? phase : 0, animated ? pointer : 0, behind ? [below, x, y, rotation, phase] : 0,
      layer.type === 'image' ? this.images.has(layer.assetId) : 0,
    ])
    const cached = this.cache.get(cacheId)
    // A sharper picture than needed is ready already, so there's no reason to draw a rougher one.
    if (cached?.key === key && cached.shaded >= shaded) return cached.canvas
    // Something gets drawn every time, so the picture always gets finished.
    if (turn.used >= 1) return null

    const crop = layer.crop ?? { x: 0, y: 0, w: 1, h: 1 }
    const begun = this.part?.cacheId === cacheId && this.part.key === key && this.part.shaded === shaded ? this.part : null
    this.part = null
    const canvas = begun?.canvas ?? createCanvas(w * shaded, h * shaded)
    const full = { w: canvas.width / crop.w, h: canvas.height / crop.h }
    const target = begun?.target ?? (layer.crop ? createCanvas(full.w, full.h) : canvas)
    const part = begun ?? { cacheId, key, shaded, canvas, target, row: 0 }
    const kind = layer.style ?? layer.type
    const room = turn.budget(kind)
    const rows = [part.row, layer.type === 'style' ? lastRow(part.row, ((1 - turn.used) * room) / target.width, target.height) : target.height]
    turn.used += (target.width * (rows[1] - rows[0])) / room
    turn.kinds.add(kind)
    this.drawSource(target.getContext('2d'), layer, target.width, target.height, {
      ...env,
      design,
      layer,
      rows,
      phase: animated ? phase : 0,
      unit: kx * shaded,
      // A layer drawn small only needs a small copy of what is under it.
      backdrop: behind ? { canvas: env.out, matrix: backdropMatrix(design, layer, crop), share: Math.min(1, shaded / share), part } : null,
    })
    if (rows[1] < target.height) {
      this.part = Object.assign(part, { row: rows[1] })
      return null
    }
    const ctx = canvas.getContext('2d')
    if (layer.crop) ctx.drawImage(target, -crop.x * full.w, -crop.y * full.h)
    if (layer.mask !== 'none' || layer.feather > 0) this.applyMask(ctx, layer, canvas.width, canvas.height)
    this.cache.set(cacheId, { key, shaded, canvas })
    return canvas
  }

  applyMask(ctx, layer, w, h) {
    const soft = layer.feather * Math.min(w, h) * 0.5
    ctx.save()
    ctx.globalCompositeOperation = 'destination-in'
    if (soft < 1) {
      ctx.fill(new Path2D(maskPath(layer.mask, w, h, layer.shapeSeed)))
    } else {
      // Canvas shadows give a soft edge in every browser, including ones without canvas filters.
      const mask = createCanvas(w, h)
      const m = mask.getContext('2d')
      const inner = [Math.max(1, w - soft * 1.7), Math.max(1, h - soft * 1.7)]
      m.shadowColor = '#000'
      m.shadowBlur = soft * 1.15
      m.shadowOffsetX = w * 2
      m.translate((w - inner[0]) / 2 - w * 2, (h - inner[1]) / 2)
      m.fill(new Path2D(maskPath(layer.mask, ...inner, layer.shapeSeed)))
      ctx.drawImage(mask, 0, 0)
    }
    ctx.restore()
  }

  drawSource(ctx, source, w, h, env) {
    const { design, phase, pointer, backdrop } = env
    const palette = source.palette ?? design.palette
    const seed = source.seed ?? design.seed
    switch (source.type) {
      case 'style':
        this.renderer.render(ctx, {
          style: source.style, params: source.params, palette, seed, light: lightWithin(design, source),
          nodes: design.nodes, width: w, height: h, phase, pointer, backdrop, tone: source.tone, rows: source === env.layer ? env.rows : undefined,
        })
        break
      case 'pattern':
        ctx.save()
        ctx.scale(env.unit, env.unit)
        drawPattern(ctx, source.pattern, w / env.unit, h / env.unit, phase)
        ctx.restore()
        break
      case 'mosaic':
        drawMosaic(ctx, source.mosaic, w, h, undefined, source.clearBase ? null : undefined, source.sizing)
        break
      case 'tile': {
        const size = Math.min(w, h)
        ctx.save()
        ctx.translate((w - size) / 2, (h - size) / 2)
        drawTile(ctx, source.tile, size)
        ctx.restore()
        break
      }
      case 'image': {
        const image = this.images.get(source.assetId)
        if (image) drawCover(ctx, image, w, h)
        break
      }
      case 'design': {
        const inner = source.fill || !source.crop ? reframe(source.design, (source.design.height * w) / h, source.design.height) : source.design
        const child = new Compositor(this.renderer, this.images)
        ctx.drawImage(child.render(inner, { width: w, height: h, phase, pointer: [0, 0], quality: 1, scope: `${env.cacheId}/` }), 0, 0, w, h)
        break
      }
      case 'text': {
        ctx.save()
        ctx.scale(env.unit, env.unit)
        drawText(ctx, source.text, w / env.unit, h / env.unit)
        ctx.restore()
        if (source.text.fill) {
          const picture = createCanvas(w, h)
          const style = styleById.get(source.text.fill)
          this.renderer.render(picture.getContext('2d'), {
            style: style.id, params: { scale: 1, intensity: 1, detail: 0.5, angle: style.angle ?? 0, soft: 0.5 },
            palette, seed, light: design.light, nodes: design.nodes, width: w, height: h, phase, pointer,
          })
          ctx.globalCompositeOperation = 'source-atop'
          ctx.drawImage(picture, 0, 0)
          ctx.globalCompositeOperation = 'source-over'
        }
        break
      }
      case 'mix':
        this.drawMix(ctx, source.mix, w, h, env)
        break
    }
  }

  drawMix(ctx, mix, w, h, env) {
    const draw = source => {
      const canvas = createCanvas(w, h)
      this.drawSource(canvas.getContext('2d'), source, w, h, env)
      return canvas
    }
    const [a, b] = [draw(mix.a), draw(mix.b)]
    if (mix.mode === 'blend') {
      // Fade the second idea in across a soft edge.
      const fade = b.getContext('2d')
      const half = Math.max(0.002, mix.softness / 2)
      const stops = [mix.position - half, mix.position + half]
      let gradient
      if (mix.shape === 'radial') {
        const r = Math.hypot(w, h) / 2
        gradient = fade.createRadialGradient(w / 2, h / 2, Math.max(0, stops[0]) * r, w / 2, h / 2, Math.max(0.01, stops[1]) * r)
      } else {
        const angle = (mix.angle * Math.PI) / 180
        const dir = [Math.cos(angle), Math.sin(angle)]
        const reach = (Math.abs(dir[0]) * w + Math.abs(dir[1]) * h) / 2
        const at = t => [w / 2 + dir[0] * reach * (t * 2 - 1), h / 2 + dir[1] * reach * (t * 2 - 1)]
        gradient = fade.createLinearGradient(...at(stops[0]), ...at(stops[1]))
      }
      for (let i = 0; i <= 8; i++) {
        const t = i / 8
        gradient.addColorStop(t, `rgba(0,0,0,${t * t * (3 - 2 * t)})`)
      }
      fade.globalCompositeOperation = 'destination-in'
      fade.fillStyle = gradient
      fade.fillRect(0, 0, w, h)
    }
    ctx.save()
    ctx.globalAlpha = mix.opacityA
    ctx.drawImage(a, 0, 0)
    ctx.globalAlpha = mix.opacityB
    ctx.globalCompositeOperation = canvasBlend[mix.blend]
    ctx.drawImage(b, 0, 0)
    ctx.restore()
  }
}

export function drawCover(ctx, image, w, h) {
  const iw = image.naturalWidth || image.width
  const ih = image.naturalHeight || image.height
  const k = Math.max(w / iw, h / ih)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k)
}

/** Move the design's light into a placed layer's own space, so highlights point the same way everywhere. */
function lightWithin(design, layer) {
  if (layer.fill || layer.w === undefined) return design.light
  const angle = (-(layer.rotation ?? 0) * Math.PI) / 180
  const dx = design.light.x * design.width - layer.x
  const dy = design.light.y * design.height - layer.y
  const crop = layer.crop ?? { x: 0, y: 0, w: 1, h: 1 }
  return {
    ...design.light,
    x: crop.x + ((dx * Math.cos(angle) - dy * Math.sin(angle)) / layer.w + 0.5) * crop.w,
    y: crop.y + ((dx * Math.sin(angle) + dy * Math.cos(angle)) / layer.h + 0.5) * crop.h,
  }
}

/** Column-major matrix from the source's own uv to the uv of the picture behind it. */
function backdropMatrix(design, layer, crop) {
  const angle = (layer.rotation * Math.PI) / 180
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const fw = layer.w / crop.w
  const fh = layer.h / crop.h
  const ox = (-crop.x / crop.w - 0.5) * layer.w
  const oy = (-crop.y / crop.h - 0.5) * layer.h
  return [
    (c * fw) / design.width, (s * fw) / design.height, 0,
    (-s * fh) / design.width, (c * fh) / design.height, 0,
    (layer.x + c * ox - s * oy) / design.width, (layer.y + s * ox + c * oy) / design.height, 1,
  ]
}

/** Drop empty edges. Returns the cropped canvas, or null when nothing was drawn. */
export function trimCanvas(canvas) {
  const { width, height } = canvas
  const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height)
  let [left, top, right, bottom] = [width, height, -1, -1]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 2) {
        if (x < left) left = x
        if (x > right) right = x
        if (y < top) top = y
        if (y > bottom) bottom = y
      }
    }
  }
  if (right < 0) return null
  const trimmed = createCanvas(right - left + 1, bottom - top + 1)
  trimmed.getContext('2d').drawImage(canvas, -left, -top)
  return trimmed
}
