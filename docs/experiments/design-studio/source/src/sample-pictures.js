import sheet from './assets/sample-wallpapers.webp'
import { samplePlace } from './engine/samples.js'

// The first drawing with a style takes a moment, and the samples use nearly all of them, so make-thumbnails.mjs draws them ahead of time.
let loading = null
function load() {
  loading ??= new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = sheet
  })
  return loading
}

/** Draw a sample's ready-made picture. Returns false for any other design, or if the pictures can't be loaded. */
export async function drawSample(canvas, design, longest) {
  const index = /^sample-(\d+)$/.exec(design.id ?? '')?.[1]
  if (index === undefined) return false
  try {
    const image = await load()
    const { x, y, width, height } = samplePlace(Number(index), design)
    const scale = Math.min(1, longest / Math.max(width, height))
    Object.assign(canvas, { width: Math.round(width * scale), height: Math.round(height * scale) })
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height)
    return true
  } catch {
    return false
  }
}
