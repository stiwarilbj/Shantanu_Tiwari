import { composeWallpaper } from './prompt.js'

// Each sample is a prompt and a seed, drawn live by the same engine visitors use.
const list = [
  ['Deep space, orbiting glass rings', 'h8', 16 / 9],
  ['Paper confetti party', 'm4', 1],
  ['Silk in rose gold', 'g7', 9 / 16],
  ['Misty teal dawn, fluted glass', 'a1', 16 / 9],
  ['Lemon and coral bubbles', 'v3', 1],
  ['Crystal prism rainbow', 'l3', 16 / 9],
  ['Northern lights over an arctic night', 'b2', 9 / 16],
  ['Cherry red torus sculpture', 'y6', 16 / 9],
  ['Playful clay toys, pink and yellow', 'k2', 1],
  ['Indigo ribbons, calm', 'q7', 16 / 9],
  ['Neon cyberpunk city', 'e5', 9 / 16],
  ['Cozy autumn forest in fog', 'd4', 16 / 9],
  ['Pastel dreamy clouds', 'f6', 1],
  ['Golden sunset over the ocean', 'n5', 16 / 9],
  ['Emerald silk, luxurious', 'x5', 9 / 16],
  ['Frosted icy window', 'p6', 1],
  ['Molten lava lamp, retro warm', 'c3', 16 / 9],
  ['Minimal sage office', 'j1', 1],
]

export const aspects = [
  { id: '16:9', name: 'Desktop', ratio: 16 / 9 },
  { id: '9:16', name: 'Phone', ratio: 9 / 16 },
  { id: '1:1', name: 'Square', ratio: 1 },
]
export const resolutions = [
  { id: '2k', name: '2K', long: 2560, square: 2048 },
  { id: '4k', name: '4K', long: 3840, square: 4096 },
]

/** Designs are laid out at a comfortable working size; exports draw them again at full resolution. */
export function workingSize(ratio) {
  if (ratio === 1) return { width: 1440, height: 1440 }
  return ratio > 1 ? { width: 1920, height: Math.round(1920 / ratio) } : { width: Math.round(1920 * ratio), height: 1920 }
}

export function outputSize(design, resolution) {
  const ratio = design.width / design.height
  const { long, square } = resolutions.find(({ id }) => id === resolution) ?? resolutions[1]
  if (Math.abs(ratio - 1) < 0.01) return { width: square, height: square }
  return ratio > 1 ? { width: long, height: Math.round(long / ratio) } : { width: Math.round(long * ratio), height: long }
}

/** Where a sample sits on the sheet of ready-made pictures. Each one has a square cell and starts at its top left corner. */
export const sampleSheet = { columns: 6, rows: Math.ceil(list.length / 6), cell: 520 }
export function samplePlace(index, { width, height }) {
  const { columns, cell } = sampleSheet
  const scale = cell / Math.max(width, height)
  return { x: (index % columns) * cell, y: Math.floor(index / columns) * cell, width: Math.round(width * scale), height: Math.round(height * scale) }
}

export const createSamples = () => list.map(([prompt, seed, ratio], i) => ({
  ...composeWallpaper({ prompt, seed, ...workingSize(ratio) }),
  id: `sample-${i}`,
}))
