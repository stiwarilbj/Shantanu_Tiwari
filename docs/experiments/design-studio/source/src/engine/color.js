import { createRandom } from './random.js'

export const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value))
export const mod = (value, by) => ((value % by) + by) % by

export function parseHex(hex) {
  const match = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(hex).trim())
  if (!match) return null
  const full = match[1].length === 3 ? [...match[1]].map(c => c + c).join('') : match[1]
  return [0, 2, 4].map(at => parseInt(full.slice(at, at + 2), 16) / 255)
}

export const toHex = rgb => `#${rgb.map(c => Math.round(clamp(c) * 255).toString(16).padStart(2, '0')).join('')}`
export const normalizeHex = hex => {
  const rgb = parseHex(hex)
  return rgb && toHex(rgb)
}

const toLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const fromLinear = c => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055)

export function rgbToOklab(rgb) {
  const [r, g, b] = rgb.map(toLinear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function oklabToRawRgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(fromLinear)
}

export const oklabToRgb = lab => oklabToRawRgb(lab).map(c => clamp(c))
export const hexToOklab = hex => rgbToOklab(parseHex(hex) ?? [0, 0, 0])

export function hexToOklch(hex) {
  const [l, a, b] = hexToOklab(hex)
  return { l, c: Math.hypot(a, b), h: mod((Math.atan2(b, a) * 180) / Math.PI, 360) }
}

// Lower the chroma until the color fits on screen, so hue and lightness stay as asked.
export function oklchToHex({ l, c, h }) {
  const angle = (h * Math.PI) / 180
  const lab = chroma => [clamp(l), chroma * Math.cos(angle), chroma * Math.sin(angle)]
  const fits = chroma => oklabToRawRgb(lab(chroma)).every(v => v >= -0.001 && v <= 1.001)
  if (fits(c)) return toHex(oklabToRgb(lab(c)))
  let low = 0
  let high = c
  for (let i = 0; i < 14; i++) {
    const middle = (low + high) / 2
    if (fits(middle)) low = middle
    else high = middle
  }
  return toHex(oklabToRgb(lab(low)))
}

export function mixHex(from, to, amount) {
  const a = hexToOklab(from)
  const b = hexToOklab(to)
  return toHex(oklabToRgb(a.map((v, i) => v + (b[i] - v) * amount)))
}

export const luminance = hex => {
  const [r, g, b] = (parseHex(hex) ?? [0, 0, 0]).map(toLinear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

export const readableOn = hex => (contrast(hex, '#ffffff') >= contrast(hex, '#14213a') ? '#ffffff' : '#14213a')
export const sortByLightness = palette => [...palette].sort((a, b) => hexToOklab(a)[0] - hexToOklab(b)[0])
export const cssAlpha = (hex, alpha) => {
  const [r, g, b] = (parseHex(hex) ?? [0, 0, 0]).map(c => Math.round(c * 255))
  return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(3))})`
}

/** The finishing sliders applied to one flat color. Matches the finishing shader in gl.js. */
export function finishColor(hex, { hue, saturation, contrast, temperature }) {
  let [l, a, b] = hexToOklab(hex)
  const turn = (hue * Math.PI) / 180
  const strength = 1 + saturation / 100
  ;[a, b] = [(Math.cos(turn) * a - Math.sin(turn) * b) * strength, (Math.sin(turn) * a + Math.cos(turn) * b) * strength]
  l = clamp((l - 0.6) * (1 + contrast / 125) + 0.6)
  const t = clamp(l / 0.5)
  const warmth = (temperature / 100) * t * t * (3 - 2 * t)
  return toHex(oklabToRgb([l, a + warmth * 0.022, b + warmth * 0.055]))
}

const hueNames = [[18, 'rose'], [42, 'red'], [66, 'orange'], [92, 'amber'], [112, 'yellow'], [132, 'lime'], [160, 'green'], [190, 'teal'], [222, 'cyan'], [250, 'sky'], [272, 'blue'], [290, 'indigo'], [312, 'violet'], [336, 'purple'], [361, 'pink']]
/** Short readable names for design files, such as deep-teal and pale-amber. */
export function colorNames(palette) {
  const used = new Map()
  return palette.map(hex => {
    const { l, c, h } = hexToOklch(hex)
    const depth = l < 0.38 ? 'deep-' : l < 0.56 ? 'dark-' : l > 0.88 ? 'pale-' : l > 0.76 ? 'light-' : ''
    const base = `${depth}${c < 0.03 ? 'gray' : hueNames.find(([end]) => mod(h, 360) < end)[1]}`
    const count = (used.get(base) ?? 0) + 1
    used.set(base, count)
    return count > 1 ? `${base}-${count}` : base
  })
}

/** A dark-to-light ramp through the palette, as RGB triples. */
export function paletteRamp(palette, steps) {
  const labs = sortByLightness(palette).map(hexToOklab)
  return Array.from({ length: steps }, (_, i) => {
    const at = (i / (steps - 1)) * (labs.length - 1)
    const index = Math.min(labs.length - 2, Math.floor(at))
    if (index < 0) return oklabToRgb(labs[0])
    const t = at - index
    const ease = t * t * (3 - 2 * t) * 0.35 + t * 0.65
    return oklabToRgb(labs[index].map((v, k) => v + (labs[index + 1][k] - v) * ease))
  })
}

/** Five colors made from one, deep to pale, with the color itself in the step closest to it. */
export function shades(hex) {
  const { l, c, h } = hexToOklch(hex)
  const steps = [0.3, 0.5, 0.68, 0.82, 0.95]
  const own = steps.indexOf([...steps].sort((a, b) => Math.abs(a - l) - Math.abs(b - l))[0])
  return steps.map((step, i) => (i === own ? hex : oklchToHex({ l: step, c: c * [0.8, 1, 0.95, 0.7, 0.3][i], h: warmShadow(h, step) })))
}

export const harmonies = [
  ['auto', 'Surprise me'],
  ['analogous', 'Neighbors'],
  ['complementary', 'Opposites'],
  ['split', 'Split opposites'],
  ['triad', 'Triad'],
  ['mono', 'One hue'],
]

const harmonyHues = {
  analogous: (h, r) => [h, h + r.range(18, 34), h - r.range(18, 34), h + r.range(40, 62), h - r.range(8, 16)],
  complementary: (h, r) => [h, h + r.range(-14, 14), h + 180, h + 180 + r.range(-18, 18), h + r.range(10, 26)],
  split: (h, r) => [h, h + 150, h + 210, h + r.range(-12, 12), h + 180 + r.range(-26, 26)],
  triad: (h, r) => [h, h + 120, h + 240, h + r.range(-10, 10), h + 120 + r.range(-10, 10)],
  mono: (h, r) => [h, h + r.range(-6, 6), h + r.range(-6, 6), h + r.range(-9, 9), h + r.range(-9, 9)],
}

const naturalLightness = hue => Math.cos(((hue - 105) * Math.PI) / 180)
// Dark yellow looks like mud, so its shadows lean toward brown and rust.
const warmShadow = (hue, l) => (hue > 62 && hue < 128 ? hue - (hue - 44) * clamp((0.74 - l) / 0.34) : hue)

/**
 * Five colors with a deep, a bright, and a pale anchor so every mode has enough range to work with.
 * `hues` and `mood` come from the prompt reader; `locked` keeps chosen swatches in place.
 */
export function makePalette({ seed, hues = [], harmony = 'auto', mood = {}, locked = [] }) {
  const random = createRandom('palette', seed)
  const scheme = harmony === 'auto'
    ? random.weighted([['analogous', 4], ['complementary', 3], ['split', 2], ['triad', 1.4], ['mono', 1]])
    : harmony
  const base = hues.length ? hues[0] : random.range(0, 360)
  let wheel = harmonyHues[scheme](base, random)
  if (hues.length > 1) {
    wheel = wheel.map((hue, i) => (i < hues.length ? hues[i] : hues[i % hues.length] + random.range(-16, 16)))
  }
  // Yellows are bright and blues are deep by nature, so give each hue the step that suits it.
  wheel = wheel.map(hue => mod(hue, 360)).sort((a, b) => naturalLightness(a) - naturalLightness(b))
  const chroma = mood.chroma ?? random.range(0.1, 0.17)
  const shift = mood.lightness ?? 0
  const lightness = [0.3, 0.5, 0.66, 0.8, 0.94].map((l, i) =>
    clamp(l + shift * [0.7, 1, 0.9, 0.6, 0.35][i] + random.range(-0.035, 0.035), 0.14, 0.975))
  const amount = [0.72, 1.05, 1.1, 0.85, 0.26]
  return lightness.map((l, i) => locked[i] ?? oklchToHex({ l, c: chroma * amount[i], h: warmShadow(wheel[i], l) }))
}

/** Group an image's pixels by color and return the strongest distinct colors. */
export function extractPalette(pixels, count = 5) {
  const buckets = new Map()
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue
    const key = ((pixels[i] >> 4) << 8) | ((pixels[i + 1] >> 4) << 4) | (pixels[i + 2] >> 4)
    const bucket = buckets.get(key) ?? [0, 0, 0, 0]
    bucket[0] += pixels[i]
    bucket[1] += pixels[i + 1]
    bucket[2] += pixels[i + 2]
    bucket[3] += 1
    buckets.set(key, bucket)
  }
  if (!buckets.size) return null
  const points = [...buckets.values()].map(([r, g, b, n]) => {
    const lab = rgbToOklab([r / n / 255, g / n / 255, b / n / 255])
    // Vivid colors matter more to the eye than their share of the picture suggests.
    return { lab, weight: Math.sqrt(n) * (1 + 6 * Math.hypot(lab[1], lab[2])) }
  })
  const distance = (a, b) => (a[0] - b[0]) ** 2 + 2.4 * ((a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)

  const centers = [points.reduce((best, p) => (p.weight > best.weight ? p : best)).lab]
  while (centers.length < count) {
    const next = points.reduce((best, p) => {
      const score = Math.min(...centers.map(c => distance(c, p.lab))) * p.weight
      return score > best.score ? { score, lab: p.lab } : best
    }, { score: 0, lab: null })
    if (!next.lab) break
    centers.push(next.lab)
  }
  for (let pass = 0; pass < 12; pass++) {
    const sums = centers.map(() => [0, 0, 0, 0])
    for (const { lab, weight } of points) {
      let nearest = 0
      for (let c = 1; c < centers.length; c++) if (distance(lab, centers[c]) < distance(lab, centers[nearest])) nearest = c
      const sum = sums[nearest]
      for (let k = 0; k < 3; k++) sum[k] += lab[k] * weight
      sum[3] += weight
    }
    sums.forEach((sum, i) => { if (sum[3]) centers[i] = sum.slice(0, 3).map(v => v / sum[3]) })
  }
  const colors = centers.map(lab => toHex(oklabToRgb(lab)))
  while (colors.length < count) colors.push(mixHex(colors[0], colors.length % 2 ? '#ffffff' : '#101828', 0.3 + 0.12 * colors.length))
  return sortByLightness(colors)
}

export const curatedPalettes = [
  { name: 'Palm Springs', colors: ['#1f3b4d', '#d9573f', '#f0a04b', '#7fb7a6', '#f6ead2'] },
  { name: 'Airmail', colors: ['#1d3461', '#cf4a3d', '#6d9dc5', '#e9b872', '#f3efe4'] },
  { name: 'Orchard', colors: ['#2f4b36', '#7a9e4f', '#e07a3f', '#f1c45b', '#f7f0dc'] },
  { name: 'Lagoon', colors: ['#0f3d4c', '#1f7a8c', '#58b4ae', '#ffb385', '#eaf6f3'] },
  { name: 'Record Shop', colors: ['#2b2036', '#8a3352', '#e2694a', '#f2b544', '#f4e6d4'] },
  { name: 'Alpine', colors: ['#22384f', '#4f7ea8', '#9cc5dd', '#e8a598', '#f2f6f8'] },
  { name: 'Matinee', colors: ['#3a1f3d', '#a23b6d', '#ef7d7d', '#f8c19c', '#fbeee3'] },
  { name: 'Teak', colors: ['#3b2a20', '#8b5a35', '#c98f4e', '#7d8f69', '#efe4cf'] },
  { name: 'Swim Club', colors: ['#123b63', '#2a8fbd', '#74cfd6', '#f7d25c', '#f4fbf9'] },
  { name: 'Violet Hour', colors: ['#241c4a', '#5b4aa6', '#a67fd4', '#f2a5b7', '#f3ecfa'] },
  { name: 'Terrazzo', colors: ['#36454f', '#5f9ea0', '#e58f7b', '#e6c79c', '#f5f3ee'] },
  { name: 'Northern', colors: ['#0c1f3a', '#17587a', '#2fb39a', '#9be38f', '#eafbe9'] },
  { name: 'Peony', colors: ['#4a1d38', '#b83b6e', '#f084a1', '#8fbf9f', '#fdeef1'] },
  { name: 'Lemonade', colors: ['#37512f', '#93b84b', '#f4d948', '#ff9e7a', '#fffbe6'] },
  { name: 'Ink & Paper', colors: ['#16202e', '#3f5168', '#8092a8', '#c9d2dc', '#f4f6f8'] },
  { name: 'Desert Radio', colors: ['#40233a', '#9c4a3c', '#dd8452', '#eec58a', '#dfe8dc'] },
]
