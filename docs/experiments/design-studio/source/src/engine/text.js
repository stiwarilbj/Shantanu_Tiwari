import { fontFamily } from './design.js'

/** The longest start of a word that fits, and never less than one character. */
function splitWord(ctx, word, room) {
  const letters = Array.from(word)
  let count = letters.length
  while (count > 1 && ctx.measureText(letters.slice(0, count).join('')).width > room) count--
  return [letters.slice(0, count).join(''), letters.slice(count).join('')]
}

/** Break text into lines that fit the box. A word too long for one line continues on the next. */
export function layOutText(ctx, text, width) {
  ctx.font = `${text.weight} ${text.size}px ${fontFamily(text.font)}`
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${text.spacing * text.size}px`
  // Box sizes are rounded to whole pixels, which shouldn't push a word that just fits onto a new line.
  const room = width + 0.5
  const lines = []
  for (const paragraph of text.value.split('\n')) {
    let line = ''
    for (let word of paragraph.split(' ')) {
      const next = line ? `${line} ${word}` : word
      if (ctx.measureText(next).width <= room) {
        line = next
        continue
      }
      if (line) lines.push(line)
      while (ctx.measureText(word).width > room) {
        const [start, rest] = splitWord(ctx, word, room)
        if (!rest) break
        lines.push(start)
        word = rest
      }
      line = word
    }
    lines.push(line)
  }
  return lines
}

let ruler
const measure = () => (ruler ??= document.createElement('canvas').getContext('2d'))

/** The height all the lines need, with room for the tallest and lowest letters. */
export const textHeight = (text, width, ctx = measure()) => text.size * (1.4 + (layOutText(ctx, text, width).length - 1) * text.leading)

/**
 * Change a text layer, then keep its box around the words. A box made taller on purpose stays tall,
 * and grows only when the words need it.
 */
export function editText(layer, edit = () => {}) {
  const snug = layer.h <= textHeight(layer.text, layer.w) * 1.02
  edit(layer)
  const needed = textHeight(layer.text, layer.w)
  if (snug || layer.h < needed) layer.h = needed
}

/** Designs saved before boxes grew with their words can hold text that is taller than its box. */
export const withTextRoom = layer => (layer.type === 'text' ? { ...layer, h: Math.max(layer.h, textHeight(layer.text, layer.w)) } : layer)
