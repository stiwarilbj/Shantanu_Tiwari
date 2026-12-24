import { nextTick } from 'vue'
import { shades } from './engine/color.js'
import { layerLabel } from './engine/design.js'
import { canRecolor } from './engine/recolor.js'
import { styleById } from './engine/styles/index.js'
import { pickImage } from './open-files.js'
import { useAssets } from './stores/assets.js'
import { useStudio } from './stores/studio.js'
import { useUi } from './stores/ui.js'

let toDesign = null
export const setStage = convert => { toDesign = convert }

/** The nearest spot on the canvas, so letting go beside it still counts. */
function spotAt({ x, y }) {
  const { width, height } = useStudio().design
  const at = toDesign?.(x, y)
  if (!at) return undefined
  const spot = { x: Math.min(width, Math.max(0, at.x)), y: Math.min(height, Math.max(0, at.y)) }
  return { ...spot, outside: spot.x !== at.x || spot.y !== at.y }
}

/** What each asset does when it is clicked, or dropped at a point on the stage. */
export function applyAsset(asset, at) {
  const studio = useStudio()
  if (asset.kind !== 'palette') studio.tileView = null
  if (asset.kind === 'style') studio.addStyle(asset.id, at)
  else if (asset.kind === 'mosaic') studio.addMosaic(at)
  else if (asset.kind === 'pattern') studio.addPattern(asset.pattern, asset.variant, at)
  else if (asset.kind === 'palette') studio.applyPalette(asset.colors, `Palette: ${asset.name}`)
  else if (asset.kind === 'text') studio.addText(undefined, at)
  else if (asset.kind === 'upload') pickImage(at)
  else studio.place(asset.kind === 'layer' ? { kind: 'patch', layer: asset.layer } : asset, at)
}

/** A layer as something to drag. `held` means the stage is already moving it, so only the other targets count. */
export const layerAsset = (layer, { ids = [layer.id], held = false } = {}) => ({ kind: 'layer', id: layer.id, ids, held, name: layerLabel(layer), layer: useStudio().portable(layer) })

// ---- What each drop does -------------------------------------------------------------------
/*
 * Each target gets the asset, the part of its name after the dash, and the pointer. It answers with
 * { note, run } when the drop works, { no } with the reason when it doesn't, or null to quietly do nothing.
 */
const colorsOf = asset => ({ palette: asset.colors, color: [asset.color] })[asset.kind]
const stageOnly = new Set(['stage', 'layer', 'layers', 'gallery', 'prompt', 'mode', 'tile'])
/*
 * Resting on a button can open another mode mid-drag, so ask what is on screen now, not where the drag began.
 * A tile only counts as the mosaic's own while that same mosaic is the one being edited.
 */
const ownTile = asset => Boolean(asset.tileKey) && asset.from === useStudio().mosaicLayer?.id
const ownLayers = asset => useStudio().design?.layers.filter(layer => asset.ids?.includes(layer.id)) ?? []
const pictures = 'Pictures and grain keep their own colors. Try another layer.'

/** Colors change the layer they land on. On the empty canvas, a palette changes the design and one color changes the background. */
function paint(asset, colors, spot) {
  const studio = useStudio()
  const label = asset.kind === 'palette' ? `Palette: ${asset.name}` : 'Change palette'
  if (studio.mode === 'mosaic' || studio.editingTiles) {
    return { note: 'Recolor the poster', run: () => studio.applyPalette(colors.length > 1 ? colors : shades(colors[0]), label) }
  }
  const layer = spot && !spot.outside ? studio.layerAt(spot) : null
  if (layer && !(studio.mode === 'wallpaper' && layer.fill && colors.length > 1)) return recolorLayer(layer, colors)
  if (colors.length > 1) return { note: 'Use for the whole design', run: () => studio.applyPalette(colors, label) }
  return { note: 'Color the background', run: () => studio.setBackground(colors[0]) }
}
function recolorLayer(layer, colors) {
  const studio = useStudio()
  if (layer.locked) return { no: 'Unlock this layer to change it.' }
  if (!canRecolor(layer)) return { no: pictures, layer: layer.id }
  return { note: `Recolor ${layerLabel(layer)}`, layer: layer.id, run: () => studio.recolorLayer(layer.id, colors) }
}

/** Whether a drop becomes a layer of the open design. Everything else opens the canvas first. */
const joins = asset => useStudio().mode === 'canvas' || ['style', 'pattern', 'text'].includes(asset.kind)
const fillsBack = asset => {
  const style = asset.kind === 'style' && useStudio().mode === 'wallpaper' && styleById.get(asset.id)
  return Boolean(style && style.base && !style.backdrop)
}

const targets = {
  stage(asset, _, point) {
    const studio = useStudio()
    const colors = colorsOf(asset)
    if (colors) return paint(asset, colors, spotAt(point))
    // While a mosaic is being edited, its own tiles only trade places with each other.
    if (ownTile(asset) && (studio.mode === 'mosaic' || studio.editingTiles)) return null
    const spot = studio.mode === 'canvas' || asset.kind === 'text' ? spotAt(point) : undefined
    if (asset.kind === 'layer') {
      const own = studio.design.layers.find(layer => layer.id === asset.id)
      if (!own) return { note: 'Add a copy here', run: () => applyAsset(asset, spot) }
      if (own.locked) return { no: 'Unlock this layer to move it.' }
      if (studio.mode === 'mosaic' && own.type === 'mosaic') return { no: 'The poster always fills its page.' }
      return { note: 'Move here', run: () => studio.moveLayerTo(asset.id, spotAt(point)) }
    }
    return { note: fillsBack(asset) ? 'Set as the background' : joins(asset) ? 'Add here' : 'Add to the canvas', run: () => applyAsset(asset, spot) }
  },
  gallery(asset) {
    const studio = useStudio()
    const colors = colorsOf(asset)
    if (colors) return { note: 'Use in new wallpapers', run: () => studio.applyPalette(colors.length > 1 ? colors : shades(colors[0]), 'Colors for new wallpapers') }
    if (asset.kind === 'style') {
      if (studio.draft.pinned.includes(asset.id)) return { no: `${asset.name} is already pinned.` }
      return { note: 'Pin to new wallpapers', run: () => studio.addStyle(asset.id) }
    }
    if (asset.kind === 'wallpaper') return null
    return { note: 'Add to the canvas', run: () => applyAsset(asset) }
  },
  prompt: (...drop) => targets.gallery(...drop),
  mode(asset, id) {
    const studio = useStudio()
    const colors = colorsOf(asset)
    const own = asset.kind === 'layer' && ownLayers(asset).length > 0
    if (id === studio.mode && (own || (id !== 'canvas' && asset.tileKey))) return null
    if (id !== 'canvas' && !colors && !['style', 'pattern', 'text'].includes(asset.kind)) return { no: 'That goes on the canvas. Drop it there instead.' }
    return { note: `Add to ${{ mosaic: 'the mosaic', wallpaper: 'the wallpaper', canvas: 'the canvas' }[id]}`, run() {
      studio.setMode(id)
      if (!colors) return applyAsset(asset)
      const { width, height } = studio.design ?? {}
      ;(studio.context === 'gallery' ? targets.gallery(asset) : paint(asset, colors, { x: width / 2, y: height / 2 })).run?.()
    } }
  },
  mix(asset, slot) {
    if (colorsOf(asset)) return { no: 'Colors can’t be mixed. Try a style, pattern, tile, or layer.' }
    if (asset.kind === 'upload') return { no: 'Add the picture first, then drag it here.' }
    return { note: slot === 'a' ? 'Use as the first idea' : 'Use as the second idea', run: () => window.dispatchEvent(new CustomEvent('mix-drop', { detail: { slot, asset } })) }
  },
  /** One row in the layer list. */
  layer(asset, id, { y, element }) {
    const studio = useStudio()
    const row = studio.design.layers.find(layer => layer.id === id)
    if (!row) return null
    const colors = colorsOf(asset)
    if (colors) return recolorLayer(row, colors)
    if (asset.id === id) return null
    if (asset.kind === 'upload' || !joins(asset) || fillsBack(asset)) return targets.layers(asset)
    const box = element.getBoundingClientRect()
    const above = y < box.top + box.height / 2
    const edge = above ? 'above' : 'below'
    if (asset.kind === 'layer' && studio.design.layers.some(layer => layer.id === asset.id)) {
      return { note: `Move ${edge} ${layerLabel(row)}`, edge, run: () => studio.moveLayerBeside(asset.id, id, above) }
    }
    return { note: `Add ${edge} ${layerLabel(row)}`, edge, run: () => applyAsset(asset, { beside: id, above }) }
  },
  /** The rest of the Layers panel. */
  layers(asset) {
    if (asset.kind === 'layer' || colorsOf(asset)) return null
    return { note: fillsBack(asset) ? 'Set as the background' : joins(asset) ? 'Add as the top layer' : 'Add to the canvas', run: () => applyAsset(asset) }
  },
  tile(asset, key, point) {
    const studio = useStudio()
    const colors = colorsOf(asset)
    if (colors) return { note: 'Recolor this tile', run: () => studio.editTile(key, { palette: colors.length > 1 ? [...colors] : shades(colors[0]) }, 'Recolor tile') }
    if (asset.kind !== 'tile') return targets.stage(asset, '', point)
    if (ownTile(asset) && asset.tileKey === key) return null
    if (ownTile(asset)) return { note: 'Swap tiles', run: () => studio.swapTiles(asset.tileKey, key) }
    return { note: 'Put the tile here', run: () => studio.putTile(key, asset.tile) }
  },
  trash(asset) {
    const studio = useStudio()
    if (asset.kind !== 'layer') return null
    const layers = ownLayers(asset)
    if (!layers.length) return null
    if (!layers.some(layer => studio.canRemove(layer))) return { no: layers[0].locked ? 'Unlock this layer to delete it.' : 'The poster can’t be deleted.' }
    return { note: 'Delete', run() {
      studio.removeLayers(asset.ids)
      const { id } = studio.history[studio.step]
      useUi().toast(layers.length > 1 ? `${layers.length} layers deleted` : `${asset.name} deleted`, 'good', { label: 'Undo', run: () => { if (studio.history[studio.step].id === id) studio.undo() } })
    } }
  },
  /** The Assets tab keeps whatever is dropped on it. */
  assets(asset) {
    const studio = useStudio()
    const assets = useAssets()
    const ui = useUi()
    if (asset.kind === 'layer') {
      const layers = ownLayers(asset)
      if (studio.mode === 'mosaic' && layers.some(layer => layer.type === 'mosaic')) return { no: 'Use Save design to keep the whole poster.' }
      return { note: 'Save to Assets', run() {
        for (const layer of layers.length ? layers : [asset.layer]) studio.saveLayer(layer)
        ui.toast(layers.length > 1 ? `${layers.length} layers saved to Assets` : `${asset.name} saved to Assets`)
      } }
    }
    if (ownTile(asset)) {
      if (studio.mosaic.locks[asset.tileKey]) return { no: 'That tile is already in Assets.' }
      return { note: 'Lock and save', run: () => studio.lockTiles([asset.tileKey]) }
    }
    if (asset.kind === 'palette' && !asset.id) return { note: 'Save to Assets', run() { assets.savePalette(asset.colors, asset.name); ui.toast('Palette saved to Assets') } }
    if (asset.kind === 'wallpaper' && !assets.findWallpaper(asset.id)?.favorite) return { note: 'Add to favorites', run: () => assets.toggleFavorite(asset.id) }
    return null
  },
  tray: (asset, id) => (id === 'assets' ? targets.assets(asset) : null),
  inspector: (asset, id) => (id === 'layers' && useStudio().context !== 'gallery' ? targets.layers(asset) : null),
}

function dropOn(asset, target, point) {
  const [, place, id] = /^([a-z]+)-?(.*)$/.exec(target ?? '') ?? []
  if (asset.kind === 'pin') {
    const studio = useStudio()
    return place === 'prompt' ? null : { note: 'Unpin', run: () => studio.addStyle(asset.id) }
  }
  if (asset.held && stageOnly.has(place)) return null
  return targets[place]?.(asset, id, point) ?? null
}

// ---- Resting on a button to open it ----------------------------------------------------------
const opens = {
  mode: id => useStudio().setMode(id),
  tray: id => { useUi().trayTab = id },
  inspector: id => { useUi().tab[useStudio().context] = id },
  open: id => { if (!useUi().panels[id]) useUi().toggle(id) },
}
const REST = 450

/**
 * Follow a dragged asset: show what a drop would do, open the tab or panel it rests on, and run the drop.
 * `drop` returns whether it did something.
 */
export function carry(asset, preview) {
  const ui = useUi()
  let last = null
  let hovered = null
  let opened = null
  let timer
  const look = (x, y) => {
    last = { x, y }
    if (opened && Math.hypot(x - opened.x, y - opened.y) > 24) opened = null
    const element = document.elementFromPoint(x, y)?.closest('[data-drop]')
    let target = element?.dataset.drop ?? null
    // Opening a panel moves the strip, so another button or the place to delete can slide under a pointer that is only holding still.
    if (opened && /^(open-|trash)/.test(target)) target = null
    const drop = dropOn(asset, target, { x, y, element })
    ui.drag = { asset, preview, x, y, target, note: drop?.note, lands: Boolean(drop?.run), edge: drop?.edge, layer: drop?.layer }
    if (target !== hovered) {
      hovered = target
      clearTimeout(timer)
      const [, place, id] = /^([a-z]+)-(.*)$/.exec(target ?? '') ?? []
      // A pin only comes off, so it has nowhere to go that needs opening.
      if (opens[place] && asset.kind !== 'pin' && !(asset.held && place === 'mode')) {
        timer = setTimeout(async () => {
          opens[place](id)
          opened = last
          // Something new may be under the pointer now, even if it hasn't moved.
          await nextTick()
          if (ui.drag) look(last.x, last.y)
        }, REST)
      }
    }
    return drop
  }
  const stop = () => {
    clearTimeout(timer)
    ui.drag = null
  }
  return {
    look,
    stop,
    drop(x, y, before) {
      const drop = look(x, y)
      stop()
      if (drop?.run) {
        before?.()
        drop.run()
      } else if (drop?.no) ui.toast(drop.no)
      return Boolean(drop?.run)
    },
  }
}

/**
 * Drag an asset with a mouse, pen, or finger. `axis` is the direction the asset's list scrolls in,
 * so a swipe along it still scrolls while a pull across it picks the asset up. Use null for no scrolling.
 */
export function startAssetDrag(event, asset, { axis = 'y', preview, onStart } = {}) {
  if (event.button !== 0) return
  const start = { x: event.clientX, y: event.clientY }
  const source = event.currentTarget
  let carried = null

  const move = next => {
    if (next.pointerId !== event.pointerId) return
    const dx = next.clientX - start.x
    const dy = next.clientY - start.y
    if (!carried) {
      if (Math.hypot(dx, dy) < 8) return
      if (next.pointerType === 'touch' && axis && (axis === 'y' ? Math.abs(dy) > Math.abs(dx) : Math.abs(dx) > Math.abs(dy))) return stop()
      carried = carry(asset, preview)
      source.setPointerCapture?.(event.pointerId)
      onStart?.()
    }
    next.preventDefault()
    carried.look(next.clientX, next.clientY)
  }
  const stop = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancelled)
    window.removeEventListener('pointerdown', second, true)
    window.removeEventListener('keydown', cancel, true)
    carried?.stop()
  }
  const cancelled = next => { if (next.pointerId === event.pointerId) stop() }
  // A second finger is the start of a pinch, so let go of the asset.
  const second = next => { if (next.pointerType === 'touch' && next.pointerId !== event.pointerId) stop() }
  const cancel = key => {
    if (key.key !== 'Escape' || !carried) return
    key.preventDefault()
    key.stopPropagation()
    swallowClick(source, true)
    stop()
  }
  const up = next => {
    if (next.pointerId !== event.pointerId) return
    if (carried) {
      swallowClick(source)
      carried.drop(next.clientX, next.clientY)
    }
    stop()
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancelled)
  window.addEventListener('pointerdown', second, true)
  window.addEventListener('keydown', cancel, true)
}

/** The click that follows a drag shouldn't also use the asset. After Escape, that click only comes once the button is let go. */
function swallowClick(source, stillDown = false) {
  const swallow = click => { click.preventDefault(); click.stopImmediatePropagation() }
  const lift = () => setTimeout(() => source.removeEventListener('click', swallow, { capture: true }), 0)
  source.addEventListener('click', swallow, { capture: true, once: true })
  if (stillDown) window.addEventListener('pointerup', lift, { capture: true, once: true })
  else lift()
}
