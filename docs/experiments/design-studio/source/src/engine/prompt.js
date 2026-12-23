import { hexToOklch, makePalette, mixHex, sortByLightness } from './color.js'
import { createDesign, patternLayer, styleLayer } from './design.js'
import { createRandom } from './random.js'
import { styles, styleById } from './styles/index.js'

// Hues are OKLCH angles.
const colorWords = {
  red: 27, crimson: 20, scarlet: 30, ruby: 15, burgundy: 12, maroon: 18, coral: 35, salmon: 38, rose: 8, pink: 355,
  magenta: 335, fuchsia: 330, plum: 325, purple: 305, violet: 295, lavender: 298, lilac: 308, indigo: 278, navy: 262,
  blue: 258, cobalt: 262, azure: 245, sky: 238, cyan: 210, aqua: 200, turquoise: 190, teal: 192, mint: 165, seafoam: 170,
  emerald: 158, green: 145, sage: 140, olive: 115, lime: 125, moss: 128, yellow: 100, lemon: 105, mustard: 88, gold: 85,
  golden: 82, amber: 72, orange: 55, apricot: 60, peach: 52, tangerine: 50, rust: 42, copper: 48, bronze: 65, terracotta: 40,
  brown: 58, tan: 72, sand: 80, beige: 85, cream: 90,
}
const quietColors = {
  sage: 0.06, beige: 0.04, cream: 0.04, sand: 0.06, tan: 0.07, brown: 0.08, navy: 0.09, burgundy: 0.12, maroon: 0.12, lavender: 0.09,
  mint: 0.09, peach: 0.1, moss: 0.09, olive: 0.09, rust: 0.13, lilac: 0.09, seafoam: 0.09,
}
const neutralWords = { black: -0.3, charcoal: -0.24, gray: -0.02, grey: -0.02, silver: 0.1, white: 0.24, monochrome: 0 }

const scene = (kind, hues, options = {}) => ({ kind, hues, ...options })
const sceneWords = {
  // Time
  dawn: scene('time', [42, 355, 255], { light: [0.5, 0.6] }), sunrise: scene('time', [60, 25, 300], { light: [0.4, 0.58] }),
  morning: scene('time', [85, 220, 60], { lightness: 0.08 }), noon: scene('time', [240, 95], { lightness: 0.1, light: [0.5, 0.02] }),
  sunset: scene('time', [35, 65, 330], { light: [0.5, 0.56] }), dusk: scene('time', [300, 20, 265], { lightness: -0.1, light: [0.6, 0.6] }),
  twilight: scene('time', [285, 330, 250], { lightness: -0.12 }), evening: scene('time', [40, 290], { lightness: -0.08 }),
  night: scene('time', [265, 285, 200], { lightness: -0.18 }), midnight: scene('time', [268, 280], { lightness: -0.22 }),
  // Places
  ocean: scene('place', [225, 195, 250], { styles: ['liquid-color-flow', 'silky-fluid-flow'] }), sea: scene('place', [215, 190], { styles: ['silky-fluid-flow'] }),
  beach: scene('place', [200, 80, 50], { lightness: 0.08, styles: ['sunset-bleed'] }), lagoon: scene('place', [195, 170, 60], { styles: ['liquid-color-flow'] }),
  desert: scene('place', [55, 75, 30], { chroma: 0.1, styles: ['atmospheric-depth'] }), canyon: scene('place', [40, 25, 70], { styles: ['silky-fluid-flow'] }),
  forest: scene('place', [150, 130, 170], { chroma: 0.09, lightness: -0.06, styles: ['atmospheric-depth'] }), jungle: scene('place', [145, 120, 60], { chroma: 0.13 }),
  meadow: scene('place', [130, 105, 340], { lightness: 0.05 }), garden: scene('place', [140, 350, 95]), mountain: scene('place', [250, 230, 60], { chroma: 0.07 }),
  space: scene('place', [280, 320, 215], { lightness: -0.2, styles: ['luminous-depth-horizon', 'ambient-particle-dust'] }), galaxy: scene('place', [295, 340, 230], { lightness: -0.18 }),
  city: scene('place', [265, 330, 195], { lightness: -0.12 }), arctic: scene('place', [225, 170, 250], { chroma: 0.08, lightness: 0.04 }), tropical: scene('place', [170, 40, 95], { chroma: 0.17 }),
  // Weather
  fog: scene('weather', [240, 220], { chroma: 0.035 }), mist: scene('weather', [225, 200], { chroma: 0.045 }), misty: scene('weather', [225, 200], { chroma: 0.05 }), foggy: scene('weather', [240, 220], { chroma: 0.035 }),
  rain: scene('weather', [245, 220], { chroma: 0.06, lightness: -0.08, styles: ['frosted-translucency'] }), rainy: scene('weather', [245, 220], { chroma: 0.06, lightness: -0.08, styles: ['frosted-translucency'] }),
  storm: scene('weather', [260, 285], { chroma: 0.07, lightness: -0.16, styles: ['vibrant-color-cloud'] }), stormy: scene('weather', [260, 285], { chroma: 0.07, lightness: -0.16, styles: ['vibrant-color-cloud'] }),
  snow: scene('weather', [235, 260], { chroma: 0.04, lightness: 0.14 }), snowy: scene('weather', [235, 260], { chroma: 0.04, lightness: 0.14 }),
  sunny: scene('weather', [92, 235, 60], { lightness: 0.08 }), windy: scene('weather', [215, 190]), icy: scene('weather', [220, 200], { chroma: 0.06, lightness: 0.1 }), frost: scene('weather', [225, 210], { chroma: 0.05, lightness: 0.1 }),
  // Seasons
  spring: scene('season', [140, 350, 100], { lightness: 0.08 }), summer: scene('season', [95, 220, 30], { chroma: 0.16 }),
  autumn: scene('season', [50, 30, 85], { chroma: 0.13 }), fall: scene('season', [50, 30, 85], { chroma: 0.13 }), winter: scene('season', [240, 220, 280], { chroma: 0.05, lightness: 0.08 }),
  // Mood
  calm: scene('mood', null, { chroma: 0.07, lightness: 0.05, styles: ['mesh-gradients', 'pearlescent-wash'] }), peaceful: scene('mood', null, { chroma: 0.07, lightness: 0.05, styles: ['mesh-gradients'] }),
  serene: scene('mood', null, { chroma: 0.07, lightness: 0.06, styles: ['silky-fluid-flow'] }), cozy: scene('mood', [55, 35, 80], { chroma: 0.1, styles: ['mesh-gradients'] }),
  moody: scene('mood', null, { chroma: 0.08, lightness: -0.15 }), dark: scene('mood', null, { lightness: -0.2 }), bold: scene('mood', null, { chroma: 0.2 }),
  vivid: scene('mood', null, { chroma: 0.21 }), vibrant: scene('mood', null, { chroma: 0.2 }), bright: scene('mood', null, { chroma: 0.17, lightness: 0.08 }),
  muted: scene('mood', null, { chroma: 0.05 }), pastel: scene('mood', null, { chroma: 0.075, lightness: 0.14 }), soft: scene('mood', null, { chroma: 0.08, lightness: 0.07, soft: 0.85 }),
  dreamy: scene('mood', [310, 350, 230], { chroma: 0.09, lightness: 0.08, soft: 0.85 }), warm: scene('mood', [55, 30, 85]), cool: scene('mood', [235, 200, 270]), cold: scene('mood', [240, 215], { chroma: 0.07 }),
  happy: scene('mood', [95, 40, 350], { chroma: 0.17, lightness: 0.06 }), playful: scene('mood', [350, 90, 200], { chroma: 0.17, lightness: 0.05 }), romantic: scene('mood', [5, 345, 45], { chroma: 0.11 }),
  mysterious: scene('mood', [295, 260], { lightness: -0.16 }), elegant: scene('mood', null, { chroma: 0.06 }), luxurious: scene('mood', [80, 300], { chroma: 0.09, lightness: -0.12 }),
  retro: scene('mood', [40, 75, 190], { chroma: 0.12 }), vintage: scene('mood', [50, 80, 200], { chroma: 0.08 }), futuristic: scene('mood', [265, 200, 330], { lightness: -0.1 }), minimal: scene('mood', null, { chroma: 0.04, lightness: 0.08, few: true }),
  simple: scene('mood', null, { few: true }), neon: scene('mood', [330, 200, 285], { chroma: 0.24, lightness: -0.16 }), cyberpunk: scene('mood', [335, 200, 290], { chroma: 0.23, lightness: -0.18 }), tranquil: scene('mood', null, { chroma: 0.06, lightness: 0.06 }),
}

const patternWords = {
  dots: ['dots', 'square'], dotted: ['dots', 'staggered'], polka: ['dots', 'staggered'], halftone: ['dots', 'staggered'],
  stripes: ['linework', 'stripes'], striped: ['linework', 'stripes'], grid: ['linework', 'grid'], chevron: ['linework', 'chevron'], zigzag: ['linework', 'chevron'],
  triangles: ['linework', 'triangles'], hexagon: ['linework', 'hex'], hexagons: ['linework', 'hex'], honeycomb: ['linework', 'hex'], linework: ['linework', 'stripes'],
  ripples: ['waves', 'ripple'], scallops: ['waves', 'scallop'], scales: ['waves', 'scallop'], grain: ['grain', 'fine'], grainy: ['grain', 'coarse'], noise: ['grain', 'fine'], texture: ['grain', 'fine'],
}
const placeWords = { left: { x: 0.12 }, right: { x: 0.88 }, top: { y: 0.06 }, above: { y: 0.04 }, bottom: { y: 0.88 }, below: { y: 0.9 }, center: { x: 0.5, y: 0.45 } }

const styleWords = new Map()
for (const style of styles) {
  for (const word of style.words) {
    if (!styleWords.has(word)) styleWords.set(word, [])
    styleWords.get(word).push(style.id)
  }
}
const singular = word => (word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word)
const lookUp = (table, word) => table[word] ?? table[singular(word)]

/**
 * Read a prompt into colors, mood, light, styles, and patterns. `chips` lists the words that were
 * understood, in the order they were written, so the page can show how a prompt was read.
 */
export function readPrompt(prompt) {
  const result = { chips: [], hues: [], chroma: [], lightness: [], styles: [], votes: {}, patterns: [], light: {}, soft: null, few: false, neutral: false }
  const vote = (ids, weight) => ids.forEach(id => { result.votes[id] = (result.votes[id] ?? 0) + weight })
  let rest = ` ${prompt.toLowerCase().replace(/[^a-z0-9%\s-]/g, ' ')} `
  // Full style names win over the single words inside them.
  for (const style of styles) {
    const name = style.name.toLowerCase()
    const at = [name, name.replaceAll('-', ' '), name.replace(/s$/, '')].find(form => rest.includes(` ${form} `))
    if (!at) continue
    const skipped = new RegExp(`\\b(no|without|not)\\s+${at}\\b`).test(rest)
    if (!skipped) {
      vote([style.id], 6)
      result.chips.push({ word: style.name, kind: 'style' })
    }
    rest = rest.replace(at, ' ')
  }
  const words = rest.split(/[\s-]+/).filter(Boolean)
  const seen = new Set()
  words.forEach((word, i) => {
    if (seen.has(word) || ['no', 'without', 'not'].includes(words[i - 1])) return
    let kind = null
    const hue = colorWords[word] ?? colorWords[singular(word)]
    if (hue !== undefined) {
      kind = 'color'
      result.hues.push(hue)
      if (quietColors[word]) result.chroma.push(quietColors[word])
    } else if (word in neutralWords) {
      kind = 'color'
      result.neutral = true
      result.lightness.push(neutralWords[word])
    }
    const found = lookUp(sceneWords, word)
    if (found) {
      kind ??= found.kind
      if (found.hues) (result.sceneHues ??= []).push(...found.hues)
      if (found.chroma) result.chroma.push(found.chroma)
      if (found.lightness) result.lightness.push(found.lightness)
      if (found.light) [result.light.x, result.light.y] = found.light
      if (found.styles) vote(found.styles, 1)
      if (found.soft) result.soft = found.soft
      if (found.few) result.few = true
    }
    const pattern = lookUp(patternWords, word)
    if (pattern) {
      kind ??= 'pattern'
      result.patterns.push(pattern)
    }
    const matched = styleWords.get(word) ?? styleWords.get(singular(word)) ?? styleWords.get(word.replace(/(ing|ed)$/, ''))
    if (matched && !pattern) {
      kind ??= 'style'
      vote(matched, matched.length === 1 ? 2 : 1)
    }
    if (placeWords[word] && words.some(other => ['light', 'sun', 'glow', 'lit'].includes(other))) {
      kind ??= 'light'
      Object.assign(result.light, placeWords[word])
    }
    if (kind) {
      seen.add(word)
      result.chips.push({ word, kind })
    }
  })
  // Several words pointing at one style count for more than a single loose match.
  const top = Math.max(0, ...Object.values(result.votes))
  result.styles = Object.keys(result.votes).filter(id => result.votes[id] >= top / 2).sort((a, b) => result.votes[b] - result.votes[a])
  return result
}

const average = list => (list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : undefined)

export function promptPalette(reading, seed, harmony = 'auto', locked = []) {
  const chroma = reading.neutral && !reading.hues.length ? 0.018 : average(reading.chroma)
  const scene = reading.sceneHues ?? []
  const hues = reading.hues.length === 1 ? [...reading.hues, ...scene.slice(0, 2)] : reading.hues.length ? reading.hues : scene
  return makePalette({
    seed,
    // One named color should lead, so keep the rest close to it.
    harmony: harmony === 'auto' && hues.length === 1 ? 'analogous' : harmony,
    hues,
    mood: { chroma, lightness: reading.lightness.length ? Math.max(-0.26, Math.min(0.22, reading.lightness.reduce((a, b) => a + b, 0))) : 0 },
    locked,
  })
}

const calmBases = [['mesh-gradients', 5], ['gradients', 2.2], ['silky-fluid-flow', 3], ['liquid-color-flow', 2], ['atmospheric-depth', 2], ['sunset-bleed', 1.2], ['luminous-depth-horizon', 1.2], ['soft-holographic', 0.7], ['pearlescent-wash', 0.7]]
const paleBases = ['soft-holographic', 'pearlescent-wash']
const lightOverlays = ['soft-volumetric-sunbeams', 'ambient-particle-dust', 'subtle-light-leak', 'specular-highlights']
const quietOverlays = ['soft-volumetric-sunbeams', 'ambient-particle-dust', 'subtle-light-leak']
const bodyOverlays = ['translucent-layered-ribbons', 'floating-glass-orbs', 'orbital-glass-rings', 'glass-morphism', 'fluted-ribbed-glass', 'curved-torus-rings', 'frosted-acrylic-sheets', 'ephemeral-cloud-formations', 'volumetric-altocumulus', 'prismatic-refraction', 'beveled-glass-prisms', 'floating-paper-flutter', 'translucent-dimensional-floating-tiles', 'clay-morphism']

export const deepen = (palette, amount) => palette.map(color => mixHex(color, '#070d1c', amount * (0.35 + 0.65 * hexToOklch(color).l)))

/** Turn a prompt and a seed into a finished, fully editable wallpaper design. */
export function composeWallpaper({ prompt = '', seed, width, height, palette, pinned = [], harmony }) {
  const reading = readPrompt(prompt)
  const random = createRandom('wallpaper', prompt.trim().toLowerCase(), seed)
  const colors = palette ?? promptPalette(reading, `${prompt.trim().toLowerCase()}/${seed}`, harmony)
  const wanted = [...new Set([...pinned, ...random.shuffle(reading.styles).sort((a, b) => reading.votes[b] - reading.votes[a])])]
  const bases = wanted.filter(id => styleById.get(id).base && !styleById.get(id).backdrop)
  const needsDark = wanted.some(id => styleById.get(id).blend === 'screen') || average(reading.lightness) < -0.1
  const base = bases[0] ?? random.weighted(needsDark ? calmBases.filter(([id]) => !paleBases.includes(id)) : calmBases)

  let extras = wanted.filter(id => id !== base && !(styleById.get(id).base && !styleById.get(id).backdrop))
  extras = [...extras.filter(id => pinned.includes(id)), ...extras.filter(id => !pinned.includes(id)).slice(0, reading.few ? 1 : 2)]
  if (!wanted.length && !reading.few) {
    if (random.chance(0.72)) extras.push(random.pick(bodyOverlays))
    if (random.chance(0.45)) extras.push(random.pick(lightOverlays))
  } else if (!extras.length && !reading.few && random.chance(0.55)) {
    extras.push(random.pick(quietOverlays))
  }
  // Glass first so light lands on top of it.
  extras.sort((a, b) => Number(styleById.get(a).blend === 'screen') - Number(styleById.get(b).blend === 'screen'))

  const usual = [...extras, base].map(id => styleById.get(id).light).find(Boolean)
  const light = {
    x: reading.light.x ?? (usual ? usual[0] + random.range(-0.1, 0.1) : random.range(0.14, 0.86)),
    y: reading.light.y ?? (usual ? usual[1] + random.range(-0.04, 0.04) : random.range(0.04, 0.42)),
  }
  const design = createDesign({ seed, palette: colors, width, height, light, prompt, kind: 'wallpaper', name: nameWallpaper(prompt, base, random) })
  const vary = id => {
    const style = styleById.get(id)
    return { params: {
      scale: (style.scale ?? 1) * random.range(0.85, 1.35),
      detail: random.range(0.3, 0.75),
      angle: (style.angle ?? 0) + random.range(-22, 22) * (id === 'text-image-overlays' ? 0 : 1),
      soft: reading.soft ?? Math.min(0.9, (style.soft ?? 0.5) + random.range(-0.18, 0.28)),
    } }
  }
  // Glow styles need something dark enough to glow against.
  const glowing = extras.some(id => styleById.get(id).blend === 'screen')
  design.layers.push(styleLayer(design, base, { ...vary(base), ...(glowing && { palette: deepen(colors, 0.42) }) }))
  for (const id of extras) design.layers.push(styleLayer(design, id, vary(id)))

  const pale = sortByLightness(colors).at(-1)
  for (const [kind, variant] of reading.patterns.slice(0, 2)) {
    design.layers.push(patternLayer(design, kind, pale, { pattern: { variant, rotation: kind === 'linework' && variant === 'stripes' ? random.pick([0, 45, -45]) : 0 } }))
  }
  if (!reading.patterns.length && !reading.few && random.chance(0.3)) design.layers.push(patternLayer(design, 'grain', '#ffffff', { opacity: 0.22 }))
  return design
}

function nameWallpaper(prompt, base, random) {
  const words = prompt.trim().split(/[\s,]+/).filter(Boolean).slice(0, 5).join(' ')
  if (words) return words[0].toUpperCase() + words.slice(1)
  return `${random.pick(['Quiet', 'Slow', 'Late', 'Clear', 'Distant', 'Early', 'Open', 'Still'])} ${random.pick(['tide', 'signal', 'orchard', 'window', 'current', 'afternoon', 'harbor', 'season'])}`
}
