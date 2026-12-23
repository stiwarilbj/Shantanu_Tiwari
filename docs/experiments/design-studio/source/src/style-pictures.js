import sheet from './assets/style-thumbs.webp'
import { patternKinds } from './engine/patterns.js'
import { styles } from './engine/styles/index.js'

// The sheet holds one small picture for each style and pattern, drawn ahead of time by make-thumbnails.mjs.
const COLUMNS = 8
const ids = [...styles.map(style => style.id), ...Object.keys(patternKinds)]
const rows = Math.ceil(ids.length / COLUMNS)

export const stylePictures = Object.fromEntries(ids.map((id, index) => [id, {
  backgroundImage: `url("${sheet}")`,
  backgroundSize: `${COLUMNS * 100}% auto`,
  backgroundPosition: `${((index % COLUMNS) / (COLUMNS - 1)) * 100}% ${(Math.floor(index / COLUMNS) / (rows - 1)) * 100}%`,
}]))
