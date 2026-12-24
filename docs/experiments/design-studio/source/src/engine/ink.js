import { contrast, hexToOklab, toHex } from './color.js'
import { patternLayer } from './design.js'
import { neutralFinishing } from './gl.js'
import { boldPattern, patternKinds, patternName } from './patterns.js'
import { rotatedBounds } from './snapping.js'

// Below this a color starts to sink into the artwork behind it.
const CLEAR = 2.6

/** Flat colors sampled from a small picture, inside a box given as fractions of its size. */
export function sampleColors(canvas, { left = 0, top = 0, right = 1, bottom = 1 } = {}) {
  const { width, height } = canvas
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height)
  const inside = (value, size) => Math.min(size - 1, Math.max(0, Math.floor(value * size)))
  const [x0, x1, y0, y1] = [inside(left, width), inside(right, width), inside(top, height), inside(bottom, height)]
  const colors = []
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 9; col++) {
      const i = (Math.round(y0 + ((y1 - y0) * row) / 6) * width + Math.round(x0 + ((x1 - x0) * col) / 8)) * 4
      const alpha = data[i + 3] / 255
      // Clear spots count as white, which is what most pages put behind a picture.
      colors.push(toHex([0, 1, 2].map(k => (data[i + k] / 255) * alpha + 1 - alpha)))
    }
  }
  return colors
}

/** Colors of the artwork under a layer, sampled from the layers below position `index`. */
export function colorsUnder(compositor, design, layer, index = design.layers.length) {
  const { width, height } = design
  const scale = 96 / Math.max(width, height)
  // The finishing sliders change the layer and what is under it alike, so they can be left out.
  const picture = compositor.render({ ...design, layers: design.layers.slice(0, index), finishing: neutralFinishing }, { width: width * scale, height: height * scale })
  if (layer.fill) return sampleColors(picture)
  const { x, y, w, h } = rotatedBounds(layer)
  return sampleColors(picture, { left: (x - w / 2) / width, right: (x + w / 2) / width, top: (y - h / 2) / height, bottom: (y + h / 2) / height })
}

/** How well a color stands out, leaning on the spots where it does worst. */
function standsOut(color, under) {
  const values = under.map(spot => contrast(color, spot)).sort((a, b) => a - b)
  const worst = values[Math.floor(values.length * 0.2)]
  return worst * 0.6 + (values.reduce((sum, value) => sum + value, 0) / values.length) * 0.4
}
export const showsUp = (color, under) => standsOut(color, under) >= CLEAR
const apart = (a, b) => Math.hypot(...hexToOklab(a).map((value, i) => value - hexToOklab(b)[i]))

/** Two colors that show up on the artwork below. Palette colors win unless none of them can be seen. */
export function pickInk(under, palette) {
  const rank = colors => colors.map(color => ({ color, score: standsOut(color, under) })).sort((a, b) => b.score - a.score)
  const mine = rank(palette)
  const color = (mine[0].score >= CLEAR ? mine : rank([...palette, '#14213a', '#ffffff']))[0].color
  // The second color should differ from the first while still being easy to see.
  const second = mine.filter(entry => entry.score >= 1.5 && apart(entry.color, color) > 0.12)
    .sort((a, b) => apart(b.color, color) * Math.min(b.score, 3) - apart(a.color, color) * Math.min(a.score, 3))[0]
  return { color, accent: second?.color ?? color }
}

/** Colors for a pattern that picks its own. It keeps the ones it has while they still show up. */
export function settleInk(pattern, under, palette) {
  if (!pattern.auto) return false
  const fine = color => !color || (palette.includes(color) && standsOut(color, under) >= 1.5)
  if (palette.includes(pattern.color) && standsOut(pattern.color, under) >= CLEAR && fine(pattern.accent)) return false
  const next = pickInk(under, palette)
  if (next.color === pattern.color && next.accent === pattern.accent) return false
  Object.assign(pattern, next)
  return true
}

/** A pattern the way people add it by hand: see-through, bold, and colored to suit what it lands on. */
export function addedPattern(design, kind, variant, under, props = {}) {
  const { variants } = patternKinds[kind]
  const [look] = variants.find(([id]) => id === variant) ?? variants[0]
  const ink = pickInk(Array.isArray(under) ? under : sampleColors(under), design.palette)
  return patternLayer(design, kind, ink.color, {
    name: patternName({ kind, variant: look }), opacity: 1, blend: 'normal', ...props,
    pattern: { ...boldPattern(kind, look), variant: look, ...ink, auto: true, ...props.pattern },
  })
}
