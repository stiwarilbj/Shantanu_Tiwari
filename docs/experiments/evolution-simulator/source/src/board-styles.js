import { reactive, readonly } from 'vue'

const storageKey = 'evolution-simulator:board-styles'
export const boardStyleRange = { min: 50, max: 200, step: 5 }
export const defaultBoardStyles = { blobSize: 190, foodSize: 180, foodColor: '#83a51e' }
export const defaultBoardColors = {
  surfaceColor: '#ffffff', refugeColor: '#e5e5e5', baseColor: '#aaaaaa',
  backdropColor: '#242424', refugeOutlineColor: '#6c847c',
}
const colorDefaults = { foodColor: defaultBoardStyles.foodColor, ...defaultBoardColors }
const validColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

function validSize(value) {
  const { min, max, step } = boardStyleRange
  return Number.isInteger(value) && value >= min && value <= max && (value - min) % step === 0
}

const storedSize = (value, previousDefaults, nextDefault) =>
  validSize(value) ? (previousDefaults.includes(value) ? nextDefault : value) : nextDefault

function readStyles() {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(storageKey)) ?? {}
  } catch {
    return {}
  }
}

const saved = readStyles()
const styles = reactive({
  blobSize: storedSize(saved.blobSize, [115, 160], defaultBoardStyles.blobSize),
  foodSize: storedSize(saved.foodSize, [75, 150], defaultBoardStyles.foodSize),
  ...Object.fromEntries(Object.entries(colorDefaults).map(([key, fallback]) =>
    [key, validColor(saved[key]) ? saved[key].toLowerCase() : fallback])),
})
export const boardStyles = readonly(styles)
const colorKey = (runId, speciesId) => JSON.stringify([runId, speciesId])
const speciesColors = reactive(Object.fromEntries(
  Object.entries(saved.speciesColors ?? {}).filter(([key, value]) => key.startsWith('[') && validColor(value))
))

function saveStyles() {
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify({ ...styles, speciesColors }))
  } catch {
    // The controls still work for this session if storage is unavailable.
  }
}

export function setBoardStyles(update) {
  for (const key of ['blobSize', 'foodSize']) {
    if (validSize(update[key])) styles[key] = update[key]
  }
  for (const key of Object.keys(colorDefaults)) {
    if (validColor(update[key])) styles[key] = update[key].toLowerCase()
  }
  saveStyles()
}

export function speciesColorOverride(runId, speciesId) {
  return runId == null ? undefined : speciesColors[colorKey(runId, speciesId)]
}

export function setSpeciesColorOverride(runId, speciesId, color) {
  const key = colorKey(runId, speciesId)
  if (color === null) delete speciesColors[key]
  else if (validColor(color)) speciesColors[key] = color.toLowerCase()
  else return
  saveStyles()
}
