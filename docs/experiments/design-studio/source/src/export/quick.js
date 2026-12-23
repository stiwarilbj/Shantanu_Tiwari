import { saveBlob, slug } from './files.js'
import { capSize, renderImage } from './raster.js'
import { designSubject } from './subjects.js'

/** The one-click wallpaper download: a PNG at the chosen resolution. */
export async function saveDesignImage(design, size) {
  const { width, height } = capSize(size.width, size.height)
  saveBlob(await renderImage(designSubject(design), { width, height, format: 'png' }), `${slug(design.name)}-${width}x${height}.png`)
}
