import { shades } from './color.js'
import { pickInk } from './ink.js'
import { usesAccent } from './patterns.js'

/** The palette a layer draws with, or null for things that keep their own colors. */
export function layerPalette(source, palette) {
  switch (source.type) {
    case 'style': return source.palette ?? palette
    case 'tile': return source.tile.palette
    case 'mosaic': return source.mosaic.palette
    case 'design': return source.design.palette
    case 'mix': return layerPalette(source.mix.a, palette) ?? layerPalette(source.mix.b, palette)
    default: return null
  }
}

/** Pictures and grain have no colors to change. */
export const canRecolor = source => !(source.type === 'image' || source.pattern?.kind === 'grain'
  || (source.type === 'mix' && !canRecolor(source.mix.a) && !canRecolor(source.mix.b)))

/**
 * Give one layer new colors, from a whole palette or a single color. A single color becomes five shades
 * where a palette is needed. `under` holds the colors behind the layer, so lines and words stay easy to see.
 */
export function recolor(source, colors, under) {
  const palette = colors.length > 1 ? [...colors] : shades(colors[0])
  switch (source.type) {
    case 'style':
      source.palette = palette
      break
    case 'pattern': {
      const { pattern } = source
      const ink = colors.length > 1 ? pickInk(under, colors) : { color: colors[0] }
      Object.assign(pattern, { color: ink.color, ...(usesAccent(pattern) && ink.accent && { accent: ink.accent }) })
      delete pattern.auto
      break
    }
    case 'text':
      if (source.text.fill && colors.length > 1) source.palette = palette
      else Object.assign(source.text, { color: colors.length > 1 ? pickInk(under, colors).color : colors[0], fill: null })
      break
    case 'tile':
      source.tile.palette = palette
      break
    case 'mosaic':
      source.mosaic.palette = palette
      break
    case 'design': {
      const { design } = source
      design.palette = palette
      for (const layer of design.layers) {
        if (layer.type === 'style') layer.palette = null
        else if (canRecolor(layer)) recolor(layer, palette, [design.background ?? palette.at(-1)])
      }
      break
    }
    case 'mix':
      for (const side of [source.mix.a, source.mix.b]) if (canRecolor(side)) recolor(side, colors, under)
      break
  }
}
