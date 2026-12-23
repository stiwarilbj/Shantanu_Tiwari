import { createCanvas } from '../engine/compositor.js'
import { fontFamily } from '../engine/design.js'

export const formats = {
  png: { name: 'PNG', type: 'image/png', transparent: true },
  jpg: { name: 'JPG', type: 'image/jpeg', quality: true },
  webp: { name: 'WebP', type: 'image/webp', quality: true, transparent: true },
  svg: { name: 'SVG', type: 'image/svg+xml', transparent: true },
}

const LARGEST_SIDE = 8192
let largestArea

/** Browsers silently return a blank canvas when it is too big, so try the big one once. */
function areaLimit() {
  if (largestArea) return largestArea
  for (const area of [36e6, 24e6]) {
    const side = Math.floor(Math.sqrt(area))
    const canvas = createCanvas(side, side)
    const ctx = canvas.getContext('2d')
    ctx.fillRect(side - 1, side - 1, 1, 1)
    const works = ctx.getImageData(side - 1, side - 1, 1, 1).data[3] === 255
    canvas.width = canvas.height = 0
    if (works) return (largestArea = area)
  }
  return (largestArea = 16.7e6)
}

/** The largest size this browser can draw with the same shape as the one asked for. */
export function capSize(width, height) {
  const k = Math.min(1, LARGEST_SIDE / width, LARGEST_SIDE / height, Math.sqrt(areaLimit() / (width * height)))
  const size = { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
  return { ...size, capped: k < 0.999 }
}

/** Canvas text needs its font ready before the first draw. */
export async function loadFonts(design) {
  const fonts = new Set()
  const visit = source => {
    if (source.type === 'text') fonts.add(`${source.text.weight} 40px ${fontFamily(source.text.font)}`)
    if (source.type === 'design') source.design.layers.forEach(visit)
    if (source.type === 'mix') [source.mix.a, source.mix.b].forEach(visit)
  }
  design?.layers.forEach(visit)
  await Promise.all([...fonts].map(font => document.fonts.load(font).catch(() => {})))
}

export function encode(canvas, format, quality = 0.92) {
  const { type } = formats[format]
  let source = canvas
  if (format === 'jpg') {
    // JPG has no transparency, so clear areas become white instead of black.
    source = createCanvas(canvas.width, canvas.height)
    const ctx = source.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, source.width, source.height)
    ctx.drawImage(canvas, 0, 0)
  }
  return new Promise((resolve, reject) => source.toBlob(blob => {
    if (!blob) reject(new Error('This size is too large for this browser. Choose a smaller one.'))
    else if (blob.type !== type) reject(new Error(`This browser can’t save ${formats[format].name}. Choose PNG instead.`))
    else resolve(blob)
  }, type, quality))
}

export async function renderImage(subject, { width, height, format = 'png', quality, transparent = false }) {
  await loadFonts(subject.design)
  if (format === 'svg') return new Blob([await subject.svg({ width, height, transparent })], { type: 'image/svg+xml' })
  const canvas = subject.draw({ width, height, transparent: transparent && formats[format].transparent })
  return encode(canvas, format, quality)
}
