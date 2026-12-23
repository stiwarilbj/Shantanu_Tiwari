import { capSize, renderImage } from './raster.js'

const blocked = 'This browser blocked the clipboard. Allow copying for this site and try again.'

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    throw new Error(blocked)
  }
}

/** Copy a picture. Safari only allows this when the item is created before the drawing finishes. */
export async function copyPicture(subject, { width, height, transparent }) {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) throw new Error('This browser can’t copy images. Download a PNG instead.')
  const size = capSize(width, height)
  const picture = renderImage(subject, { ...size, transparent, format: 'png' })
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })])
  } catch (error) {
    if (error.name === 'NotAllowedError') throw new Error(blocked)
    throw error
  }
}
