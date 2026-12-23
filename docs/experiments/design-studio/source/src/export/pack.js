import { mixHex, sortByLightness } from '../engine/color.js'
import { createCanvas } from '../engine/compositor.js'
import { clone, createDesign, createLayer, layerLabel, reframe } from '../engine/design.js'
import { createMosaic, mosaicKeys, mosaicSize, parseKey, tileAt } from '../engine/mosaic/tiles.js'
import { breathe, slug, textBlob, zipFiles } from './files.js'
import { aseFile, paletteText, swatchCard } from './palette-files.js'
import { capSize, encode, formats, loadFonts } from './raster.js'
import { recipeFor } from './recipe.js'
import { designSubject, findSubject, layerSubject, tileSubject } from './subjects.js'

export const packRatios = [
  ['desktop-16x9', 16 / 9], ['ultrawide-21x9', 21 / 9], ['mobile-9x16', 9 / 16], ['square-1x1', 1],
]
export const kits = [
  { id: 'device', name: 'Device Pack', about: 'Desktop, tablet, phone, and watch', files: [
    ['desktop', 3840, 2160], ['tablet', 2048, 2732], ['phone', 1290, 2796], ['watch', 410, 502],
  ] },
  { id: 'social', name: 'Brand and Social Kit', about: 'Banner, avatar, story, and post backgrounds', files: [
    ['banner', 1500, 500], ['avatar', 800, 800], ['story', 1080, 1920], ['post-portrait', 1080, 1350], ['post-square', 1080, 1080],
  ] },
  { id: 'slides', name: 'Slide Deck Pack', about: 'Title slide, quiet content backgrounds, and section dividers', files: [
    ['01-title', 1920, 1080], ['02-content-light', 1920, 1080], ['03-content-dark', 1920, 1080], ['04-section-divider-1', 1920, 1080], ['05-section-divider-2', 1920, 1080], ['06-section-divider-3', 1920, 1080],
  ] },
]

/** Give a poster more columns or rows to suit a new shape, moving locked tiles inside if they would fall off. */
export function adaptMosaic(mosaic, ratio) {
  const count = mosaic.cols * mosaic.rows
  let best = { cols: mosaic.cols, rows: mosaic.rows, score: Infinity }
  for (let cols = 1; cols <= 20; cols++) {
    for (let rows = 1; rows <= 20; rows++) {
      const { width, height } = mosaicSize({ ...mosaic, cols, rows })
      const score = Math.abs(Math.log(width / height / ratio)) * 5 + Math.abs(Math.log((cols * rows) / count))
      if (score < best.score) best = { cols, rows, score }
    }
  }
  const next = { ...clone(mosaic), cols: best.cols, rows: best.rows }
  const fits = key => { const [row, col] = parseKey(key); return row < next.rows && col < next.cols }
  const homeless = Object.keys(next.locks).filter(key => !fits(key))
  for (const key of homeless) {
    const [row, col] = parseKey(key)
    const free = mosaicKeys(next).filter(other => !next.locks[other])
      .sort((a, b) => Math.hypot(parseKey(a)[0] - row, parseKey(a)[1] - col) - Math.hypot(parseKey(b)[0] - row, parseKey(b)[1] - col))[0]
    if (free) next.locks[free] = next.locks[key]
    delete next.locks[key]
  }
  return next
}

/** The design redrawn for another shape. */
export function fitDesign(design, width, height) {
  const index = design.layers.findIndex(layer => layer.type === 'mosaic')
  if (index < 0) return reframe(design, (design.height * width) / height, design.height)
  const mosaic = adaptMosaic(design.layers[index].mosaic, width / height)
  const h = Math.sqrt((design.width * design.height * height) / width)
  const framed = reframe(design, (h * width) / height, h)
  framed.layers = framed.layers.map((layer, i) => (i === index ? { ...layer, mosaic } : layer))
  return framed
}

async function picture(design, width, height, format = 'png') {
  await loadFonts(design)
  const size = capSize(width, height)
  return encode(designSubject(fitDesign(design, width, height)).draw(size), format, 0.93)
}

function overlay(canvas, paint) {
  paint(canvas.getContext('2d'), canvas.width, canvas.height)
  return canvas
}

/** Slides that leave room for words: washed-out backgrounds and dividers with the art held to one side. */
async function slide(design, index, width, height) {
  await loadFonts(design)
  const draw = source => designSubject(fitDesign(source, width, height)).draw({ width, height })
  const sorted = sortByLightness(design.palette)
  if (index === 0) return draw(design)
  if (index <= 2) {
    const wash = index === 1 ? mixHex(sorted.at(-1), '#ffffff', 0.7) : mixHex(sorted[0], '#0b1220', 0.55)
    return overlay(draw(design), (ctx, w, h) => {
      ctx.globalAlpha = 0.86
      ctx.fillStyle = wash
      ctx.fillRect(0, 0, w, h)
    })
  }
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  const art = draw(design)
  ctx.fillStyle = [mixHex(sorted.at(-1), '#ffffff', 0.45), sorted[0], mixHex(sorted[1], sorted[0], 0.4)][index - 3]
  ctx.fillRect(0, 0, width, height)
  ctx.beginPath()
  if (index === 3) ctx.rect(width * 0.62, 0, width * 0.38, height)
  else if (index === 4) ctx.arc(width * 0.98, height * 0.5, height * 0.62, 0, Math.PI * 2)
  else ctx.rect(0, height * 0.72, width, height * 0.28)
  ctx.clip()
  ctx.drawImage(art, 0, 0)
  return canvas
}

/** The poster a pack's tiles come from: the visitor's own locked or chosen tiles, or a set made to match. */
export function packTiles(design, studio) {
  const kept = [...new Set([...studio.lockedTiles.map(({ key }) => key), ...studio.chosenTiles])]
  const own = design.layers.find(layer => layer.type === 'mosaic')?.mosaic
  if (own) {
    const { mosaic } = studio
    const same = mosaic && own.seed === mosaic.seed
    return { mosaic: own, keys: same && kept.length ? kept : mosaicKeys(own), source: same && kept.length ? 'kept' : 'all' }
  }
  if (kept.length) return { mosaic: studio.mosaic, keys: kept, source: 'kept' }
  const mosaic = createMosaic({ seed: design.seed, palette: design.palette, cols: 4, rows: 3 })
  return { mosaic, keys: mosaicKeys(mosaic), source: 'matching' }
}

function posterDesign(mosaic, name = 'Poster') {
  const { width, height } = mosaicSize(mosaic)
  const design = createDesign({ name, seed: mosaic.seed, palette: mosaic.palette, width: width * 2, height: height * 2 })
  design.layers.push(createLayer('mosaic', design, { mosaic, fill: true }))
  return design
}

async function paletteFiles(palette, title, folder) {
  return [
    { path: `${folder}swatches.png`, blob: await encode(await swatchCard(palette, title), 'png') },
    ...Object.values(paletteText).map(([name, write, type]) => ({ path: `${folder}${name}`, blob: textBlob(write(palette), type) })),
    { path: `${folder}palette.ase`, blob: new Blob([aseFile(palette, title)]) },
  ]
}

const recipeEntry = async (design, assets, path) => ({ path, blob: textBlob(JSON.stringify(await recipeFor(design, assets), null, 2), 'application/json') })

async function collect(jobs, { onProgress = () => {}, signal } = {}) {
  const entries = []
  for (const [i, job] of jobs.entries()) {
    signal?.throwIfAborted()
    onProgress(i / jobs.length)
    await breathe()
    entries.push(...[await job()].flat())
  }
  signal?.throwIfAborted()
  onProgress(1)
  return zipFiles(entries)
}

export async function stylePack(design, { studio, assets, large = true, ...options }) {
  const root = `${slug(design.name)}-style-pack/`
  const longest = large ? 3840 : 2560
  const { mosaic, keys } = packTiles(design, studio)
  const shown = design.layers.filter(layer => layer.visible && layer.opacity > 0)
  const layerWidth = Math.min(2560, 2560 * Math.sqrt(design.width / design.height))
  const jobs = [
    ...packRatios.map(([name, ratio]) => async () => {
      const [width, height] = ratio >= 1 ? [longest, Math.round(longest / ratio)] : [Math.round(longest * ratio), longest]
      return { path: `${root}Wallpapers/${name}.png`, blob: await picture(design, width, height) }
    }),
    ...keys.map((key, i) => async () => {
      const [row, col] = parseKey(key)
      return { path: `${root}Individual_Tiles/tile-${String(i + 1).padStart(2, '0')}-row${row + 1}-col${col + 1}.png`, blob: await encode(tileSubject(tileAt(mosaic, key), 'Tile').draw({ width: 1000, height: 1000 }), 'png') }
    }),
    async () => {
      const poster = posterDesign(mosaic)
      const size = capSize((longest * poster.width) / Math.max(poster.width, poster.height), (longest * poster.height) / Math.max(poster.width, poster.height))
      return { path: `${root}Individual_Tiles/poster.png`, blob: await encode(designSubject(poster).draw(size), 'png') }
    },
    ...shown.map((layer, i) => async () => {
      await loadFonts(design)
      // Every layer keeps the full frame, so they line up when stacked in another app.
      const canvas = fullFrameLayer(design, layer, layerWidth)
      return { path: `${root}Separated_Layers/${String(i + 1).padStart(2, '0')}-${slug(layerLabel(layer))}.png`, blob: await encode(canvas, 'png') }
    }),
    () => paletteFiles(design.palette, design.name, `${root}Color_Palettes/`),
    () => recipeEntry(design, assets, `${root}Project_Recipe/${slug(design.name)}.json`),
  ]
  return { name: `${root.slice(0, -1)}.zip`, blob: await collect(jobs, options) }
}

function fullFrameLayer(design, layer, width) {
  const height = (width * design.height) / design.width
  const subject = layerSubject(design, layer)
  if (layer.fill) return subject.draw({ width, height })
  const k = width / design.width
  const out = createCanvas(width, height)
  const part = subject.draw({ width: subject.width * k, height: subject.height * k })
  out.getContext('2d').drawImage(part, layer.x * k - part.width / 2, layer.y * k - part.height / 2)
  return out
}

export async function kitPack(id, design, options) {
  const kit = kits.find(entry => entry.id === id)
  const root = `${slug(design.name)}-${slug(kit.name)}/`
  const jobs = kit.files.map(([name, width, height], i) => async () => ({
    path: `${root}${name}-${width}x${height}.png`,
    blob: id === 'slides' ? await encode(await slide(design, i, width, height), 'png') : await picture(design, width, height),
  }))
  return { name: `${root.slice(0, -1)}.zip`, blob: await collect(jobs, options) }
}

const bundleFolders = { wallpaper: 'Wallpapers', canvas: 'Compositions', tile: 'Tiles', patch: 'Patches' }

/** Any mix of tray items in one folder, with an optional palette and recipe for each design. */
export async function bundlePack(items, { studio, assets, format = 'png', longest = 3840, palettes = true, recipes = true, ...options }) {
  const root = 'design-studio-bundle/'
  const used = new Set()
  const unique = name => {
    let next = name
    for (let i = 2; used.has(next); i++) next = `${name}-${i}`
    used.add(next)
    return next
  }
  const jobs = items.flatMap(item => {
    const base = unique(`${bundleFolders[item.kind]}/${slug(item.name)}`)
    const subject = item.lock ? findSubject(`tile:${item.lock}`, { studio, assets }) : findSubject(item.kind === 'wallpaper' ? `wallpaper:${item.id}` : `asset:${item.id}`, { studio, assets })
    const work = [async () => {
      await loadFonts(subject.design)
      const goal = item.kind === 'tile' ? 1000 : longest
      const k = goal / Math.max(subject.width, subject.height)
      const size = capSize(subject.width * k, subject.height * k)
      const clear = item.kind === 'tile' || item.kind === 'patch'
      const type = clear && !formats[format].transparent ? 'png' : format
      return { path: `${root}${base}.${type}`, blob: await encode(subject.draw({ ...size, transparent: false }), type) }
    }]
    if (item.design && palettes) work.push(() => paletteFiles(item.design.palette, item.name, `${root}Color_Palettes/${base.split('/')[1]}/`))
    if (item.design && recipes) work.push(() => recipeEntry(item.design, assets, `${root}Project_Recipe/${base.split('/')[1]}.json`))
    return work
  })
  return { name: 'design-studio-bundle.zip', blob: await collect(jobs, options) }
}

