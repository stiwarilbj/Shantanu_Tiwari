import { finishColor } from '../engine/color.js'
import { createCanvas } from '../engine/compositor.js'
import { fontFamily, reframe, textFonts } from '../engine/design.js'
import { isNeutral } from '../engine/gl.js'
import { artClip, mosaicSvg, tileSvg } from '../engine/mosaic/tiles.js'
import { n } from '../engine/paths.js'
import { patternSvg } from '../engine/patterns.js'
import { maskPath } from '../engine/shapes.js'
import { layOutText, withTextRoom } from '../engine/text.js'
import { createCompositor } from '../engine/studio-engine.js'
import { encode } from './raster.js'

const fontFiles = {
  instrument: () => import('@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2?url'),
  josefin: () => import('@fontsource-variable/josefin-sans/files/josefin-sans-latin-wght-normal.woff2?url'),
  bricolage: () => import('@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2?url'),
  young: () => import('@fontsource/young-serif/files/young-serif-latin-400-normal.woff2?url'),
}

const escape = text => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const toDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

/** Shapes, patterns, and text have true outlines. Shader styles, photos, and soft edges are pictures. */
export function isVector(layer) {
  if (layer.feather > 0) return false
  if (layer.type === 'mosaic' || layer.type === 'tile') return true
  if (layer.type === 'pattern') return layer.pattern.kind !== 'grain'
  return layer.type === 'text' && !layer.text.fill
}
export function vectorKind(design) {
  const shown = design.layers.filter(layer => layer.visible && layer.opacity > 0)
  const count = shown.filter(isVector).length
  if (count === shown.length) return 'full'
  return count ? 'mixed' : 'none'
}

let measure
function textSvg(text, w, h) {
  measure ??= createCanvas(8, 8).getContext('2d')
  const lines = layOutText(measure, text, w)
  // Canvas centers each line, but drawing apps only agree on the baseline, so convert.
  measure.textBaseline = 'middle'
  const middle = measure.measureText('Hx').actualBoundingBoxAscent
  measure.textBaseline = 'alphabetic'
  const drop = measure.measureText('Hx').actualBoundingBoxAscent - middle
  const leading = text.size * text.leading
  const top = (h - lines.length * leading) / 2
  const x = { left: 0, center: w / 2, right: w }[text.align]
  return `<text font-family="${escape(fontFamily(text.font).replaceAll('"', '\''))}" font-size="${n(text.size)}" font-weight="${text.weight}" letter-spacing="${n(text.spacing * text.size)}" text-anchor="${{ left: 'start', center: 'middle', right: 'end' }[text.align]}" fill="${text.color}">${
    lines.map((line, i) => `<tspan x="${n(x)}" y="${n(top + leading * (i + 0.5) + drop)}">${escape(line)}</tspan>`).join('')}</text>`
}

function vectorLayer(layer, index) {
  const { w, h } = layer
  const defs = []
  const crop = layer.crop ?? { x: 0, y: 0, w: 1, h: 1 }
  const full = { w: w / crop.w, h: h / crop.h }
  let body
  if (layer.type === 'mosaic') body = mosaicSvg(layer.mosaic, full.w, full.h, undefined, layer.clearBase ? null : undefined, layer.sizing)
  else if (layer.type === 'tile') {
    const size = Math.min(full.w, full.h)
    body = `<g transform="translate(${n((full.w - size) / 2)} ${n((full.h - size) / 2)}) scale(${n(size / 100)})">${tileSvg(layer.tile)}</g>`
  } else if (layer.type === 'pattern') {
    const pattern = patternSvg(layer.pattern, full.w, full.h, `pattern-${index}`)
    defs.push(pattern.defs)
    body = pattern.body
  } else body = textSvg(layer.text, full.w, full.h)
  if (layer.crop) body = `<g transform="translate(${n(-crop.x * full.w)} ${n(-crop.y * full.h)})">${body}</g>`
  const clipped = layer.mask !== 'none' || layer.crop || (layer.type === 'mosaic' && layer.sizing === 'fill')
  if (clipped) defs.push(`<clipPath id="mask-${index}"><path d="${maskPath(layer.mask, w, h, layer.shapeSeed)}"/></clipPath>`)
  return {
    defs,
    body: `<g transform="translate(${n(layer.x)} ${n(layer.y)})${layer.rotation ? ` rotate(${n(layer.rotation)})` : ''} translate(${n(-w / 2)} ${n(-h / 2)})"${clipped ? ` clip-path="url(#mask-${index})"` : ''}>${body}</g>`,
  }
}

const layerStyle = layer => [layer.opacity < 1 && `opacity:${n(layer.opacity)}`, layer.blend !== 'normal' && `mix-blend-mode:${layer.blend}`].filter(Boolean).join(';')

/** Build an SVG in design units, sized for the asked output. */
export async function designSvg(design, { width, height, only, background = true }) {
  const framed = reframe(design, (design.height * width) / height, design.height)
  const { width: w, height: h, finishing } = framed
  const layers = framed.layers.filter(layer => layer.visible && layer.opacity > 0 && (!only || only.includes(layer.id))).map(withTextRoom)
  const compositor = createCompositor()
  const defs = []
  const body = []
  const fonts = new Set()
  const tint = markup => (isNeutral(finishing) ? markup : markup.replace(/#[0-9a-f]{6}\b/gi, color => finishColor(color, finishing)))
  const picture = async (canvas, format, style = '') => body.push(`<image width="${n(w)}" height="${n(h)}" preserveAspectRatio="none"${style ? ` style="${style}"` : ''} href="${await toDataUrl(await encode(canvas, format, 0.95))}"/>`)

  // Pictures at the very back can be flattened into one image with their blending already done.
  let start = layers.findIndex(isVector)
  if (start < 0) start = layers.length
  if (start > 0) {
    const flat = compositor.render(framed, { width, height, background, only: layers.slice(0, start).map(layer => layer.id) })
    await picture(flat, background && framed.background && (framed.backgroundOpacity ?? 1) === 1 ? 'jpg' : 'png')
  } else if (background && framed.background) body.push(tint(`<rect width="${n(w)}" height="${n(h)}" fill="${framed.background}" opacity="${framed.backgroundOpacity ?? 1}"/>`))

  for (const [index, layer] of layers.entries()) {
    if (index < start) continue
    if (isVector(layer)) {
      const part = vectorLayer(layer, index)
      const style = layerStyle(layer)
      defs.push(...part.defs.map(tint))
      body.push(tint(style ? `<g style="${style}">${part.body}</g>` : part.body))
      if (layer.type === 'text') fonts.add(layer.text.font)
    } else {
      // The picture already includes the layer's opacity, so only its blend mode is left.
      await picture(compositor.render(framed, { width, height, isolate: layer.id }), 'png', layer.blend === 'normal' ? '' : `mix-blend-mode:${layer.blend}`)
    }
  }
  const faces = await Promise.all([...fonts].map(async id => {
    const { default: url } = await fontFiles[id]()
    const [, , family] = textFonts.find(([key]) => key === id)
    return `@font-face{font-family:${family.replaceAll('"', '\'')};font-weight:${id === 'young' ? '400' : '100 900'};src:url(${await toDataUrl(await (await fetch(url)).blob())}) format("woff2")}`
  }))
  const needsClip = body.join('').includes('#tile-art')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width)}" height="${Math.round(height)}" viewBox="0 0 ${n(w)} ${n(h)}">
<title>${escape(design.name)}</title>
${faces.length ? `<style>${faces.join('')}</style>\n` : ''}<defs>${needsClip ? artClip : ''}${defs.join('')}</defs>
<g style="isolation:isolate">
${body.join('\n')}
</g>
</svg>`
}

/** A picture wrapped in an SVG, for anything that has no outlines to keep. */
export async function pictureSvg(canvas, name) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}"><title>${escape(name)}</title><image width="${canvas.width}" height="${canvas.height}" href="${await toDataUrl(await encode(canvas, 'png'))}"/></svg>`
}
