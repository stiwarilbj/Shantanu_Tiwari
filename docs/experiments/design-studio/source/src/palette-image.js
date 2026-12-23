import { extractPalette } from './engine/color.js'
import { createCanvas, drawCover } from './engine/compositor.js'

export function paletteFromCanvas(source) {
  const small = createCanvas(96, 96)
  const ctx = small.getContext('2d', { willReadFrequently: true })
  drawCover(ctx, source, 96, 96)
  return extractPalette(ctx.getImageData(0, 0, 96, 96).data)
}

export async function paletteFromImage(blob) {
  const bitmap = await createImageBitmap(blob)
  const palette = paletteFromCanvas(bitmap)
  bitmap.close()
  if (!palette) throw new Error('The image has no visible colors')
  return palette
}
