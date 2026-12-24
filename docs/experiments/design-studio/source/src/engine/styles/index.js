import { atmosphereStyles } from './atmosphere.js'
import { colorStyles } from './color.js'
import { glassStyles } from './glass.js'
import { lightStyles } from './light.js'
import { shapeStyles } from './shape.js'
import { surfaceStyles } from './surface.js'

export const styleGroups = [
  ['color', 'Color'],
  ['atmosphere', 'Sky and air'],
  ['glass', 'Glass'],
  ['light', 'Light'],
  ['surface', 'Surfaces'],
  ['shape', 'Shapes'],
]

const byGroup = {
  color: colorStyles,
  atmosphere: atmosphereStyles,
  glass: glassStyles,
  light: lightStyles,
  surface: surfaceStyles,
  shape: shapeStyles,
}

export const styles = styleGroups.flatMap(([group]) => byGroup[group].map(style => ({ blend: 'normal', ...style, group })))
export const styleById = new Map(styles.map(style => [style.id, style]))

/** Styles made only of light or mist. Without help they vanish on pale artwork. */
export const glows = style => style.blend === 'screen' || Boolean(style.mist)
/** Styles that look at the artwork under them when someone adds them by hand. */
export const adapts = style => glows(style) || Boolean(style.text || style.backdrop)

export const defaultParams = style => ({
  scale: style?.scale ?? 1,
  intensity: style?.intensity ?? 1,
  detail: 0.5,
  angle: style?.angle ?? 0,
  soft: style?.soft ?? 0.5,
})
