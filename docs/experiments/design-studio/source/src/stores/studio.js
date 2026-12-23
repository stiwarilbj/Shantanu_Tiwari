import { defineStore } from 'pinia'
import { toRaw } from 'vue'
import { curatedPalettes, sortByLightness } from '../engine/color.js'
import {
  clone, createDesign, createLayer, createText, defaultMix, defaultNodes, isBackground, layerLabel, patternLayer, readDesign, reframe, styleLayer,
} from '../engine/design.js'
import { createMosaic, isConnected, mosaicKeys, mosaicSize, tileAt, tilePosition } from '../engine/mosaic/tiles.js'
import { composeWallpaper } from '../engine/prompt.js'
import { newId, newSeed } from '../engine/random.js'
import { workingSize } from '../engine/samples.js'
import { alignBoxes, distributeBoxes } from '../engine/snapping.js'
import { styleById } from '../engine/styles/index.js'
import { useAssets } from './assets.js'
import { readState, writeState } from './database.js'
import { useUi } from './ui.js'

const HISTORY_LIMIT = 80
const POSTER_SCALE = 2

function mosaicDesign(mosaic) {
  const { width, height } = mosaicSize(mosaic)
  const design = createDesign({ name: 'Mosaic poster', kind: 'mosaic', seed: mosaic.seed, palette: mosaic.palette, width: width * POSTER_SCALE, height: height * POSTER_SCALE })
  design.layers.push(createLayer('mosaic', design, { name: 'Mosaic tiles', mosaic, fill: true }))
  return design
}

function starterCanvas() {
  const palette = curatedPalettes[1].colors
  const design = createDesign({ name: 'My composition', seed: 'airmail-orbit-318', palette, ...workingSize(16 / 9), light: { x: 0.28, y: 0.16 } })
  design.layers.push(styleLayer(design, 'silky-fluid-flow'), styleLayer(design, 'floating-glass-orbs'))
  return design
}

const snapshotOf = state => JSON.stringify({ mode: state.mode, docs: state.docs, draft: state.draft })

export const useStudio = defineStore('studio', {
  state: () => ({
    mode: 'mosaic',
    docs: {
      mosaic: mosaicDesign(createMosaic({ seed: 'palm-sparrow-204', palette: curatedPalettes[0].colors })),
      wallpaper: null,
      canvas: starterCanvas(),
    },
    draft: { prompt: '', seed: 'lagoon-kite-507', palette: null, harmony: 'auto', pinned: [], aspect: '16:9', resolution: '4k' },
    selected: [],
    chosenTiles: [],
    history: [],
    step: -1,
    // Bumped whenever a stored picture arrives, so the stage draws it.
    revision: 0,
  }),
  getters: {
    design: state => state.docs[state.mode],
    context: state => (state.mode === 'wallpaper' && !state.docs.wallpaper ? 'gallery' : state.mode),
    mosaicLayer: state => state.docs.mosaic.layers.find(layer => layer.type === 'mosaic'),
    mosaic() { return this.mosaicLayer?.mosaic },
    layer() { return this.selected.length === 1 ? this.design?.layers.find(layer => layer.id === this.selected[0]) : undefined },
    selectedLayers() { return this.design?.layers.filter(layer => this.selected.includes(layer.id)) ?? [] },
    canUndo: state => state.step > 0,
    canRedo: state => state.step < state.history.length - 1,
    clusterConnected: state => isConnected(state.chosenTiles),
    lockedTiles() {
      return Object.keys(this.mosaic.locks).filter(key => {
        const [row, col] = key.split(',').map(Number)
        return row < this.mosaic.rows && col < this.mosaic.cols
      }).map(key => ({ key, tile: tileAt(this.mosaic, key) }))
    },
  },
  actions: {
    // ---- History ------------------------------------------------------------------------
    /** Save a step. Repeated changes with the same key, such as a slider drag, share one step. */
    record(label, key = null) {
      const last = this.history[this.step]
      const state = snapshotOf(this)
      if (last?.state === state) return
      const now = Date.now()
      const entry = { id: newId('step'), label, key, time: now, mode: this.mode, state }
      if (key && last?.key === key && this.step === this.history.length - 1 && now - last.time < 1200 && this.step > 0) {
        this.history.splice(this.step, 1, { ...entry, id: last.id })
      } else {
        this.history.splice(this.step + 1)
        this.history.push(entry)
        if (this.history.length > HISTORY_LIMIT) this.history.splice(1, 1)
        this.step = this.history.length - 1
      }
      this.saveSoon()
    },
    goTo(step) {
      const entry = this.history[step]
      if (!entry) return
      const { mode, docs, draft } = JSON.parse(entry.state)
      this.step = step
      this.mode = mode
      this.docs = docs
      this.draft = draft
      this.selected = this.selected.filter(id => this.design?.layers.some(layer => layer.id === id))
      this.saveSoon()
    },
    undo() { if (this.canUndo) this.goTo(this.step - 1) },
    redo() { if (this.canRedo) this.goTo(this.step + 1) },
    change(label, edit, key) {
      if (!this.design) return
      edit(this.design)
      this.record(label, key)
    },
    saveSoon() {
      clearTimeout(this.saveTimer)
      this.saveTimer = setTimeout(() => this.save(), 500)
    },
    save() {
      clearTimeout(this.saveTimer)
      writeState('workspace', snapshotOf(this)).catch(() => { useAssets().saves = false })
    },
    async restore() {
      const saved = await readState('workspace').catch(() => null)
      try {
        const { mode, docs, draft } = JSON.parse(saved)
        const mosaic = readDesign(docs.mosaic)
        const canvas = readDesign(docs.canvas)
        if (mosaic?.layers.some(layer => layer.type === 'mosaic')) this.docs.mosaic = mosaic
        if (canvas) this.docs.canvas = canvas
        this.docs.wallpaper = docs.wallpaper ? readDesign(docs.wallpaper) : null
        this.draft = { ...this.draft, ...draft }
        if (['mosaic', 'wallpaper', 'canvas'].includes(mode)) this.mode = mode
      } catch {
        // Nothing saved yet, so keep the starting designs.
      }
      this.record('Start')
    },

    // ---- Modes ----------------------------------------------------------------------------
    setMode(mode) {
      if (mode === this.mode) return
      this.mode = mode
      this.selected = []
      useUi().tool = 'move'
      useUi().zoom = 1
      this.saveSoon()
    },
    openDesign(design, mode = 'canvas', label = 'Open design') {
      this.docs[mode] = { ...clone(design), id: newId('design'), kind: mode }
      this.mode = mode
      this.selected = []
      this.record(label)
    },
    closeWallpaper() {
      this.docs.wallpaper = null
      this.selected = []
      this.record('Back to gallery')
    },

    // ---- Mosaic ---------------------------------------------------------------------------
    changeMosaic(label, edit, key) {
      const design = this.docs.mosaic
      edit(this.mosaic)
      design.palette = [...this.mosaic.palette]
      design.seed = this.mosaic.seed
      const { width, height } = mosaicSize(this.mosaic)
      const size = { width: width * POSTER_SCALE, height: height * POSTER_SCALE }
      if (design.width !== size.width || design.height !== size.height) Object.assign(design, reframe(design, size.width, size.height))
      this.chosenTiles = this.chosenTiles.filter(tile => mosaicKeys(this.mosaic).includes(tile))
      this.record(label, key)
    },
    regenerateMosaic() {
      this.changeMosaic('Regenerate mosaic', mosaic => {
        mosaic.seed = newSeed()
        mosaic.overrides = {}
      })
    },
    toggleLock(key) {
      const locked = Boolean(this.mosaic.locks[key])
      this.changeMosaic(locked ? 'Unlock tile' : 'Lock tile', mosaic => {
        if (locked) {
          // Keep the tile on screen the same until the next regenerate.
          const { seed, palette, motif } = mosaic.locks[key]
          mosaic.overrides[key] = { seed, ...(motif && { motif }), ...(palette.join() !== mosaic.palette.join() && { palette }) }
          delete mosaic.locks[key]
        } else {
          const { seed, palette, weight, motif } = tileAt(mosaic, key)
          mosaic.locks[key] = { seed, palette: [...palette], weight, ...(motif && { motif }) }
        }
      })
      return !locked
    },
    rerollTile(key) {
      this.changeMosaic('Reroll tile', mosaic => {
        const seed = `${newSeed()}/${key}`
        if (mosaic.locks[key]) mosaic.locks[key] = { ...mosaic.locks[key], seed, motif: undefined }
        else mosaic.overrides[key] = { seed }
      })
    },
    editTile(key, changes, label = 'Edit tile') {
      this.changeMosaic(label, mosaic => {
        const { seed, palette, weight, motif } = tileAt(mosaic, key)
        mosaic.locks[key] = { seed, palette: [...palette], weight, ...(motif && { motif }), ...changes }
      })
    },
    chooseTile(key) {
      this.chosenTiles = this.chosenTiles.includes(key) ? this.chosenTiles.filter(other => other !== key) : [...this.chosenTiles, key]
    },
    /** Put tiles on the canvas as separate layers that keep their poster arrangement. */
    tilesToCanvas(keys) {
      const cells = keys.map(key => ({ key, ...tilePosition(this.mosaic, key) }))
      const left = Math.min(...cells.map(cell => cell.x))
      const top = Math.min(...cells.map(cell => cell.y))
      const wide = Math.max(...cells.map(cell => cell.x)) + 100 - left
      const tall = Math.max(...cells.map(cell => cell.y)) + 100 - top
      const design = this.docs.canvas
      const scale = Math.min((design.width * 0.62) / wide, (design.height * 0.7) / tall, 3.4)
      const layers = cells.map(cell => createLayer('tile', design, {
        name: 'Mosaic tile', tile: clone(tileAt(this.mosaic, cell.key)), w: 100 * scale, h: 100 * scale,
        x: design.width / 2 + (cell.x + 50 - left - wide / 2) * scale, y: design.height / 2 + (cell.y + 50 - top - tall / 2) * scale,
      }))
      this.mode = 'canvas'
      design.layers.push(...layers)
      this.selected = layers.map(layer => layer.id)
      this.record(keys.length > 1 ? `Add ${keys.length} tiles` : 'Add tile')
    },

    // ---- Wallpapers -----------------------------------------------------------------------
    generateWallpapers(count = 4) {
      const { prompt, seed, palette, harmony, pinned, aspect } = this.draft
      const ratio = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1 }[aspect]
      const created = Array.from({ length: count }, (_, i) => {
        const design = composeWallpaper({ prompt, seed: i ? `${seed}-${i + 1}` : seed, palette, harmony, pinned, ...workingSize(ratio) })
        return useAssets().add('wallpaper', { design, favorite: false, created: Date.now() + (count - i), resolution: this.draft.resolution })
      })
      this.draft.seed = newSeed()
      this.record('Create wallpapers')
      return created
    },

    // ---- Layers ---------------------------------------------------------------------------
    select(id, extend = false) {
      if (!id) this.selected = []
      else if (extend) this.selected = this.selected.includes(id) ? this.selected.filter(other => other !== id) : [...this.selected, id]
      else this.selected = [id]
    },
    addLayer(layer, label = `Add ${layerLabel(layer).toLowerCase()}`) {
      this.design.layers.push(layer)
      this.selected = [layer.id]
      useUi().tab[this.mode] = 'layers'
      this.record(label)
      return layer
    },
    addStyle(id) {
      const style = styleById.get(id)
      if (this.context === 'gallery') {
        const pinned = this.draft.pinned
        this.draft.pinned = pinned.includes(id) ? pinned.filter(other => other !== id) : [...pinned, id].slice(-4)
        this.record('Pin style')
        return
      }
      const { design } = this
      const back = design.layers.findIndex(isBackground)
      // An opaque style replaces the current background instead of hiding everything above it.
      if (style.base && !style.backdrop && this.mode !== 'mosaic') {
        const layer = styleLayer(design, id)
        if (back === 0) design.layers.splice(0, 1, layer)
        else design.layers.unshift(layer)
        this.selected = [layer.id]
        if (style.light) Object.assign(design.light, { x: style.light[0], y: style.light[1] })
        this.record(`Set background to ${style.name}`)
        return
      }
      const layer = styleLayer(design, id, style.base && !style.backdrop ? { opacity: 0.6, blend: 'soft-light' } : {})
      if (style.text) {
        design.layers.push(layer)
        this.addText()
        return
      }
      this.addLayer(layer, `Add ${style.name}`)
    },
    addPattern(kind, variant) {
      if (this.context === 'gallery') return
      const { design } = this
      const color = kind === 'grain' ? '#ffffff' : sortByLightness(design.palette).at(this.mode === 'mosaic' ? 0 : -1)
      this.addLayer(patternLayer(design, kind, color, variant ? { pattern: { variant } } : {}))
    },
    addText(value) {
      const { design } = this
      const text = { ...createText(value), size: Math.round(design.width * 0.07) }
      this.addLayer(createLayer('text', design, { text, x: design.width / 2, y: design.height / 2, w: design.width * 0.7, h: text.size * 1.5 }))
    },
    /** Place a tile, wallpaper, patch, image, or whole canvas, centered on a point in design units. */
    place(asset, at) {
      this.setMode('canvas')
      const { design } = this
      const x = at?.x ?? design.width / 2
      const y = at?.y ?? design.height / 2
      const fit = (ratio, share) => {
        const w = Math.min(design.width * share, design.height * share * ratio)
        return { x, y, w, h: w / ratio }
      }
      if (asset.kind === 'tile') return this.addLayer(createLayer('tile', design, { name: 'Mosaic tile', tile: clone(asset.tile), ...fit(1, 0.38) }))
      if (asset.kind === 'image') return this.addLayer(createLayer('image', design, { name: asset.name, assetId: asset.id, ...fit(asset.width / asset.height, 0.62) }))
      if (asset.kind === 'patch') {
        const { w, h } = asset.layer
        const scale = Math.min(1, (design.width * 0.7) / w, (design.height * 0.7) / h)
        return this.addLayer({ ...clone(asset.layer), id: newId('layer'), x, y, w: w * scale, h: h * scale }, 'Add patch')
      }
      const nested = clone(asset.design)
      const empty = !design.layers.length
      return this.addLayer(createLayer('design', design, {
        name: nested.name, design: nested, fill: empty, ...(empty ? {} : fit(nested.width / nested.height, 0.6)),
      }))
    },
    applyPalette(colors, label = 'Change palette', key) {
      if (this.context === 'gallery') {
        this.draft.palette = [...colors]
        this.record(label, key)
      } else if (this.mode === 'mosaic') {
        this.changeMosaic(label, mosaic => { mosaic.palette = [...colors] }, key)
      } else {
        this.change(label, design => {
          design.palette = [...colors]
          // Deepened copies made for glow styles would otherwise keep the old colors.
          for (const layer of design.layers) if (layer.type === 'style' && layer.fill) layer.palette = null
        }, key)
      }
    },
    applySeed(seed, key = 'seed') {
      if (this.context === 'gallery') {
        this.draft.seed = seed
        this.record('Change seed', key)
      } else if (this.mode === 'mosaic') {
        this.changeMosaic('Change seed', mosaic => { mosaic.seed = seed; mosaic.overrides = {} }, key)
      } else {
        this.change('Change seed', design => {
          design.seed = seed
          design.nodes = defaultNodes(seed)
          for (const layer of design.layers) if (layer.type === 'style') layer.seed = `${seed}/${layer.style}`
        }, key)
      }
    },
    duplicate() {
      const copies = this.selectedLayers.map(layer => ({ ...clone(layer), id: newId('layer'), ...(layer.fill ? {} : { x: layer.x + this.design.width * 0.02, y: layer.y + this.design.width * 0.02 }) }))
      if (!copies.length) return
      this.design.layers.push(...copies)
      this.selected = copies.map(layer => layer.id)
      this.record('Duplicate')
    },
    removeSelected() {
      const gone = this.selectedLayers.filter(layer => !layer.locked && layer.type !== 'mosaic')
      if (!gone.length) return
      this.design.layers = this.design.layers.filter(layer => !gone.includes(layer))
      this.selected = []
      this.record(gone.length > 1 ? `Delete ${gone.length} layers` : `Delete ${layerLabel(gone[0]).toLowerCase()}`)
    },
    moveLayer(id, by) {
      const { layers } = this.design
      const from = layers.findIndex(layer => layer.id === id)
      const to = Math.min(layers.length - 1, Math.max(0, from + by))
      if (from < 0 || from === to) return
      layers.splice(to, 0, layers.splice(from, 1)[0])
      this.record('Reorder layers')
    },
    align(how) {
      const layers = this.selectedLayers.filter(layer => !layer.locked && !layer.fill)
      alignBoxes(layers, how, this.design).forEach((spot, i) => Object.assign(layers[i], spot))
      this.record('Align')
    },
    distribute(axis) {
      const layers = this.selectedLayers.filter(layer => !layer.locked && !layer.fill)
      if (layers.length < 3) return
      distributeBoxes(layers, axis).forEach((spot, i) => Object.assign(layers[i], spot))
      this.record('Space evenly')
    },
    resizeCanvas(width, height) {
      this.change('Resize canvas', design => Object.assign(design, reframe(toRaw(design), width, height)), 'resize')
    },

    // ---- Patching -------------------------------------------------------------------------
    /** Cut a region out of the finished picture. The patch stays editable because it is a cropped copy, not pixels. */
    cutPatch(region) {
      const design = clone(this.design)
      const crop = { x: region.x / design.width, y: region.y / design.height, w: region.w / design.width, h: region.h / design.height }
      const layer = createLayer('design', design, { name: 'Patch', design, crop, x: region.x + region.w / 2, y: region.y + region.h / 2, w: region.w, h: region.h })
      return useAssets().add('patch', { name: `Patch of ${design.name}`, layer })
    },
    cropLayer(region) {
      const { layer } = this
      if (!layer || layer.type === 'text') return false
      const old = layer.crop ?? { x: 0, y: 0, w: 1, h: 1 }
      const left = Math.max(region.x, layer.x - layer.w / 2)
      const top = Math.max(region.y, layer.y - layer.h / 2)
      const right = Math.min(region.x + region.w, layer.x + layer.w / 2)
      const bottom = Math.min(region.y + region.h, layer.y + layer.h / 2)
      if (right - left < 4 || bottom - top < 4) return false
      const within = { x: (left - layer.x) / layer.w + 0.5, y: (top - layer.y) / layer.h + 0.5, w: (right - left) / layer.w, h: (bottom - top) / layer.h }
      Object.assign(layer, {
        crop: { x: old.x + within.x * old.w, y: old.y + within.y * old.h, w: within.w * old.w, h: within.h * old.h },
        fill: false, x: (left + right) / 2, y: (top + bottom) / 2, w: right - left, h: bottom - top,
      })
      this.record('Crop layer')
      return true
    },
    slice(direction) {
      const { layer, design } = this
      if (!layer || layer.type === 'text') return
      const crop = layer.crop ?? { x: 0, y: 0, w: 1, h: 1 }
      const across = direction === 'vertical'
      const angle = (layer.rotation * Math.PI) / 180
      const halves = [-1, 1].map(side => {
        const shift = across ? [(side * layer.w) / 4, 0] : [0, (side * layer.h) / 4]
        const second = side > 0 ? 0.5 : 0
        return {
          ...clone(layer), id: newId('layer'), fill: false,
          w: across ? layer.w / 2 : layer.w, h: across ? layer.h : layer.h / 2,
          x: layer.x + shift[0] * Math.cos(angle) - shift[1] * Math.sin(angle), y: layer.y + shift[0] * Math.sin(angle) + shift[1] * Math.cos(angle),
          crop: across ? { ...crop, x: crop.x + crop.w * second, w: crop.w / 2 } : { ...crop, y: crop.y + crop.h * second, h: crop.h / 2 },
        }
      })
      design.layers.splice(design.layers.indexOf(layer), 1, ...halves)
      this.selected = halves.map(half => half.id)
      this.record('Slice layer')
    },

    // ---- Dual-Concept Mixer -----------------------------------------------------------------
    addMix(a, b, settings) {
      const { design } = this
      return this.addLayer(createLayer('mix', design, { name: 'Dual-Concept mix', seed: design.seed, mix: { ...defaultMix, ...settings, a: clone(a), b: clone(b) }, fill: true }), 'Mix two ideas')
    },
  },
})
