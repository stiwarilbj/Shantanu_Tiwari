import { defineStore } from 'pinia'
import { toRaw } from 'vue'
import { curatedPalettes, shades } from '../engine/color.js'
import {
  addedStyle, clone, createDesign, createLayer, createText, defaultMix, defaultNodes, isBackground, layerLabel, readDesign, reframe, styleLayer,
} from '../engine/design.js'
import { addedPattern, colorsUnder, pickInk, settleInk, showsUp } from '../engine/ink.js'
import { createMosaic, isConnected, mosaicKeys, mosaicSize, tileAt, tilePosition } from '../engine/mosaic/tiles.js'
import { composeWallpaper } from '../engine/prompt.js'
import { newId, newSeed } from '../engine/random.js'
import { canRecolor, recolor } from '../engine/recolor.js'
import { workingSize } from '../engine/samples.js'
import { alignBoxes, cropBox, distributeBoxes, hitLayer, uncropBox } from '../engine/snapping.js'
import { createCompositor, images } from '../engine/studio-engine.js'
import { styleById } from '../engine/styles/index.js'
import { editText } from '../engine/text.js'
import { useAssets } from './assets.js'
import { readState, writeState } from './database.js'
import { projectOf, rescueProjects } from './projects.js'
import { useUi } from './ui.js'

const HISTORY_LIMIT = 80
const POSTER_SCALE = 2

function mosaicDesign(mosaic) {
  const { width, height } = mosaicSize(mosaic)
  const design = createDesign({ name: 'Mosaic poster', kind: 'mosaic', seed: mosaic.seed, palette: mosaic.palette, width: width * POSTER_SCALE, height: height * POSTER_SCALE })
  design.layers.push(createLayer('mosaic', design, { name: 'Mosaic tiles', mosaic, fill: true }))
  return design
}

function blankCanvas() {
  return createDesign({ name: 'My composition', palette: curatedPalettes[1].colors, ...workingSize(16 / 9), background: '#ffffff' })
}

// Recognize the old unedited example during migration only.
function starterCanvas() {
  const palette = curatedPalettes[1].colors
  const design = createDesign({ name: 'My composition', seed: 'airmail-orbit-318', palette, ...workingSize(16 / 9), light: { x: 0.28, y: 0.16 } })
  design.layers.push(styleLayer(design, 'silky-fluid-flow'), styleLayer(design, 'floating-glass-orbs'))
  return design
}

/** What a design looks like, without the ids that change with every copy. */
const contentOf = design => JSON.stringify(readDesign(design), (key, value) => (key === 'id' ? undefined : value))
/** Put a tile in a square. A tile that isn't locked stays until the next regenerate. */
function setTile(mosaic, key, { seed, palette, weight, motif, opacity }, locked = true) {
  delete mosaic.locks[key]
  delete mosaic.overrides[key]
  const look = { seed, opacity, ...(motif && { motif }) }
  if (locked) mosaic.locks[key] = { ...look, palette: [...palette], weight }
  else mosaic.overrides[key] = { ...look, ...(palette.join() !== mosaic.palette.join() && { palette: [...palette] }) }
}
const lockTile = (mosaic, key) => setTile(mosaic, key, tileAt(mosaic, key))

let sampler
/** Colors of the artwork behind a layer that sits at position `index` in the design. */
const under = (design, layer, index) => colorsUnder(sampler ??= createCompositor(), toRaw(design), layer, index)
const seeThrough = layer => layer.type === 'pattern' || layer.type === 'text' || (layer.type === 'style' && !styleById.get(layer.style).base)

// Move the tile's opacity onto the layer so a faded tile can be made opaque again.
function tileProps({ opacity = 1, ...tile }) {
  return { name: 'Mosaic tile', tile: clone(tile), opacity }
}

const snapshotOf = state => JSON.stringify({ mode: state.mode, docs: state.docs, draft: state.draft })

export const useStudio = defineStore('studio', {
  state: () => ({
    mode: 'canvas',
    tileView: null,
    saveTimer: null,
    docs: {
      mosaic: mosaicDesign(createMosaic({ seed: 'palm-sparrow-204', palette: curatedPalettes[0].colors })),
      wallpaper: null,
      canvas: blankCanvas(),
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
    placedMosaic() { return this.mode === 'canvas' && this.layer?.type === 'mosaic' ? this.layer : null },
    mosaicLayer() { return this.placedMosaic ?? this.docs.mosaic.layers.find(layer => layer.type === 'mosaic') },
    editingTiles() { return Boolean(this.tileView && this.placedMosaic?.visible && !this.placedMosaic.locked) },
    gridDesign() { return this.editingTiles && this.tileView === 'full' ? mosaicDesign(this.mosaic) : null },
    mosaic() { return this.mosaicLayer?.mosaic },
    layer() { return this.selected.length === 1 ? this.design?.layers.find(layer => layer.id === this.selected[0]) : undefined },
    selectedLayers() { return this.design?.layers.filter(layer => this.selected.includes(layer.id)) ?? [] },
    editableLayers() { return this.selectedLayers.filter(layer => !layer.locked) },
    selectionOpacity() {
      const first = this.editableLayers[0]?.opacity
      return this.editableLayers.every(layer => layer.opacity === first) ? first : null
    },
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
    record(label, key = null, mode = this.mode) {
      const last = this.history[this.step]
      if (last && mode === this.mode) this.settlePatterns()
      const state = snapshotOf(this)
      if (last?.state === state) return
      const now = Date.now()
      const entry = { id: newId('step'), label, key, time: now, mode, state }
      if (key && last?.key === key && this.step === this.history.length - 1 && now - last.time < 1200 && this.step > 0) {
        this.history.splice(this.step, 1, { ...entry, id: last.id })
      } else {
        this.history.splice(this.step + 1)
        this.history.push(entry)
        if (this.history.length > HISTORY_LIMIT) this.history.splice(1, 1)
        this.step = this.history.length - 1
      }
      if (!last) return
      // Unlocking a poster tile in Assets can edit a different project than the one on screen.
      if (mode === this.mode) this.saveSoon()
      else useAssets().saveProject(projectOf(this.docs[mode]))
    },
    /** `mode` is where to show the step, which is normally where it was made. */
    goTo(step, mode = this.history[step]?.mode) {
      const entry = this.history[step]
      if (!entry) return
      if (mode !== this.mode || JSON.parse(entry.state).docs[mode]?.id !== this.design?.id) this.save()
      const { docs, draft } = JSON.parse(entry.state)
      this.step = step
      this.mode = mode
      this.docs = docs
      // Typing a prompt or picking a size isn't a step of its own, so moving through the steps leaves them alone.
      const { prompt, aspect, resolution } = this.draft
      this.draft = { ...draft, prompt, aspect, resolution }
      this.selected = this.selected.filter(id => this.design?.layers.some(layer => layer.id === id))
      this.dropMissingTiles()
      this.saveSoon()
    },
    /** Stay where the change was made, so you can see it being taken back. */
    undo() { if (this.canUndo) this.goTo(this.step - 1, this.history[this.step].mode) },
    redo() { if (this.canRedo) this.goTo(this.step + 1) },
    change(label, edit, key) {
      if (!this.design) return
      edit(this.design)
      this.record(label, key)
    },
    setOpacity(value, layers = this.editableLayers) {
      const targets = layers.filter(layer => !layer.locked)
      if (!targets.length || !Number.isFinite(value)) return
      for (const layer of targets) layer.opacity = Math.min(1, Math.max(0, value))
      this.record('Change opacity', 'opacity-' + targets.map(layer => layer.id).join(','))
    },
    saveSoon() {
      clearTimeout(this.saveTimer)
      this.saveTimer = setTimeout(() => this.save(), 500)
    },
    save(leaving = false) {
      if (this.saveTimer) {
        clearTimeout(this.saveTimer)
        this.saveTimer = null
        const assets = useAssets()
        if (this.design) assets.saveProject(projectOf(this.design))
        if (this.mode === 'wallpaper') writeState('draft', clone(this.draft)).catch(() => { assets.saves = false })
      }
      if (leaving) rescueProjects()
    },
    resetHistory() {
      this.selected = []
      this.chosenTiles = []
      this.tileView = null
      this.history = []
      this.step = -1
      this.record('Start')
    },
    async restore() {
      await useAssets().load({ ...this.docs, canvas: starterCanvas() })
      const draft = await readState('draft').catch(() => null)
      if (draft) Object.assign(this.draft, draft)
      this.resetHistory()
    },
    openProject(item) {
      this.save()
      const design = item ? clone(item.design) : blankCanvas()
      if (!design) return useUi().toast('This design could not be opened.', 'bad')
      if (item) design.id = item.id
      this.mode = design.kind
      this.docs[this.mode] = design
      this.resetHistory()
      useUi().projectsOpen = false
    },
    async deleteProject(item) {
      this.save()
      if (!await useAssets().deleteProject(item.id)) return useUi().toast('Could not delete this project.', 'bad')
      const mode = item.design.kind
      if (this.docs[mode]?.id === item.id) {
        this.docs[mode] = mode === 'canvas' ? blankCanvas() : mode === 'mosaic' ? mosaicDesign(createMosaic({ palette: curatedPalettes[0].colors })) : null
      }
      // A history entry must never restore a deleted project under its old ID.
      if (this.history.some(entry => entry.state.includes(item.id))) this.resetHistory()
    },
    renameProject(item, name) {
      const design = this.docs[item.design.kind]
      if (design?.id === item.id) design.name = name
      // The project title belongs to the gallery, outside the artwork's undo history.
      for (const entry of this.history) {
        const state = JSON.parse(entry.state)
        const previous = state.docs[item.design.kind]
        if (previous?.id !== item.id) continue
        previous.name = name
        entry.state = JSON.stringify(state)
      }
      useAssets().saveProject(projectOf({ ...item.design, name }))
    },

    // ---- Modes ----------------------------------------------------------------------------
    setMode(mode) {
      if (mode === this.mode) return
      this.save()
      this.mode = mode
      this.selected = []
    },
    openDesign(design, mode = 'canvas', label = 'Open design') {
      this.save()
      if (mode === 'wallpaper') this.keepWallpaper()
      this.docs[mode] = { ...clone(design), id: newId('design'), kind: mode }
      this.mode = mode
      this.selected = []
      this.record(label)
    },
    closeWallpaper() {
      this.save()
      const kept = this.keepWallpaper()
      this.docs.wallpaper = null
      this.selected = []
      this.record('Back to gallery')
      if (!kept) return
      const { id } = this.history[this.step]
      useUi().toast('Your edited wallpaper is saved under Yours', 'good', { label: 'Undo', run: () => {
        useAssets().remove(kept.id)
        if (this.history[this.step].id === id) this.undo()
      } })
    },
    /** Save the open wallpaper to the gallery if it differs from everything already there. */
    keepWallpaper() {
      const design = this.docs.wallpaper
      if (!design) return null
      const content = contentOf(design)
      if (useAssets().wallpapers.some(item => contentOf(item.design) === content)) return null
      return useAssets().add('wallpaper', { design: { ...clone(design), id: newId('design') }, favorite: false, resolution: this.draft.resolution })
    },

    // ---- Mosaic ---------------------------------------------------------------------------
    changeMosaic(label, edit, key) {
      const design = this.docs.mosaic
      edit(this.mosaic)
      if (this.placedMosaic) {
        this.dropMissingTiles()
        this.record(label, key && this.placedMosaic.id + '-' + key)
        return
      }
      design.palette = [...this.mosaic.palette]
      design.seed = this.mosaic.seed
      const { width, height } = mosaicSize(this.mosaic)
      const size = { width: width * POSTER_SCALE, height: height * POSTER_SCALE }
      if (design.width !== size.width || design.height !== size.height) Object.assign(design, reframe(design, size.width, size.height))
      this.dropMissingTiles()
      this.record(label, key, 'mosaic')
    },
    dropMissingTiles() {
      const keys = mosaicKeys(this.mosaic)
      this.chosenTiles = this.chosenTiles.filter(tile => keys.includes(tile))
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
          setTile(mosaic, key, mosaic.locks[key], false)
        } else {
          lockTile(mosaic, key)
        }
      })
      return !locked
    },
    lockTiles(keys) {
      this.changeMosaic(keys.length > 1 ? `Lock ${keys.length} tiles` : 'Lock tile', mosaic => {
        for (const key of keys) if (!mosaic.locks[key]) lockTile(mosaic, key)
      })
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
        lockTile(mosaic, key)
        Object.assign(mosaic.locks[key], changes)
      }, 'opacity' in changes ? 'tile-opacity-' + key : null)
    },
    /** Trade two squares. A lock moves with its tile. */
    swapTiles(from, to) {
      this.changeMosaic('Swap tiles', mosaic => {
        const [one, two] = [from, to].map(key => ({ tile: tileAt(mosaic, key), locked: Boolean(mosaic.locks[key]) }))
        setTile(mosaic, to, one.tile, one.locked)
        setTile(mosaic, from, two.tile, two.locked)
      })
    },
    /** Put a saved tile in a square and keep it there. */
    putTile(key, tile) {
      this.changeMosaic('Place tile', mosaic => setTile(mosaic, key, clone({ weight: mosaic.weight, ...tile })))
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
        ...tileProps(tileAt(this.mosaic, cell.key)), w: 100 * scale, h: 100 * scale,
        x: design.width / 2 + (cell.x + 50 - left - wide / 2) * scale, y: design.height / 2 + (cell.y + 50 - top - tall / 2) * scale,
      }))
      this.setMode('canvas')
      design.layers.push(...layers)
      this.selected = layers.map(layer => layer.id)
      this.record(keys.length > 1 ? `Add ${keys.length} tiles` : 'Add tile')
    },

    // ---- Wallpapers -----------------------------------------------------------------------
    usePromptColors() {
      this.draft.palette = null
      this.record('Use prompt colors')
    },
    generateWallpapers(count = 4) {
      const { prompt, seed, palette, harmony, pinned, aspect } = this.draft
      const ratio = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1 }[aspect]
      const now = Date.now()
      // The gallery shows the newest first, so the one that matches the seed exactly is made last.
      for (let i = count - 1; i >= 0; i--) {
        const design = composeWallpaper({ prompt, seed: i ? `${seed}-${i + 1}` : seed, palette, harmony, pinned, ...workingSize(ratio) })
        useAssets().add('wallpaper', { design, favorite: false, created: now - i, resolution: this.draft.resolution })
      }
      this.draft.seed = newSeed()
      this.record('Create wallpapers')
    },

    // ---- Layers ---------------------------------------------------------------------------
    select(id, extend = false) {
      if (!id) this.selected = []
      else if (extend) this.selected = this.selected.includes(id) ? this.selected.filter(other => other !== id) : [...this.selected, id]
      else this.selected = [id]
    },
    /**
     * `at` is where the layer was dropped, if it was. A drop off the canvas slides back onto it, and a drop
     * in the layer list goes above or below the row it landed on.
     */
    addLayer(layer, label = `Add ${layerLabel(layer).toLowerCase()}`, at = null) {
      const { layers, width, height } = this.design
      if (at?.outside && !layer.fill) {
        const keepIn = (value, size, whole) => Math.min(Math.max(value, Math.min(size, whole) / 2), whole - Math.min(size, whole) / 2)
        Object.assign(layer, { x: keepIn(layer.x, layer.w, width), y: keepIn(layer.y, layer.h, height) })
      }
      const row = at?.beside ? layers.findIndex(other => other.id === at.beside) : -1
      layers.splice(row < 0 ? layers.length : row + (at.above ? 1 : 0), 0, layer)
      this.selected = [layer.id]
      useUi().tab[this.mode] = 'layers'
      this.record(label)
      return layer
    },
    placement(at, ratio = this.design.width / this.design.height, share = 0.6) {
      const { width, height } = this.design
      const w = Math.min(width * share, height * share * ratio)
      const h = w / ratio
      return { fill: false, w, h, x: at?.x ?? width / 2, y: at?.y ?? height / 2 }
    },
    addMosaic(at) {
      this.setMode('canvas')
      const mosaic = clone(this.docs.mosaic.layers.find(layer => layer.type === 'mosaic').mosaic)
      const { width, height } = mosaicSize(mosaic)
      return this.addLayer(createLayer('mosaic', this.design, {
        name: 'Mosaic', mosaic, sizing: 'fit', ...this.placement(at, width / height, 0.68),
      }), undefined, at)
    },
    setFill(on) {
      const { width, height } = this.design
      Object.assign(this.layer, on
        ? { fill: true, x: width / 2, y: height / 2, w: width, h: height, rotation: 0 }
        : this.placement())
      this.record(on ? 'Fill the canvas' : 'Unpin from canvas')
    },
    setSizing(sizing) {
      if (!this.placedMosaic || this.layer.locked) return
      this.layer.sizing = sizing
      this.record('Change mosaic sizing')
    },
    addStyle(id, at) {
      const style = styleById.get(id)
      if (this.context === 'gallery') {
        const pinned = this.draft.pinned
        this.draft.pinned = pinned.includes(id) ? pinned.filter(other => other !== id) : [...pinned, id].slice(-4)
        this.record('Pin style')
        return
      }
      if (this.mode === 'wallpaper' && style.base && !style.backdrop) {
        const { design } = this
        const layer = addedStyle(design, id)
        if (design.layers.length && isBackground(design.layers[0])) design.layers.splice(0, 1, layer)
        else design.layers.unshift(layer)
        this.selected = [layer.id]
        if (style.light) Object.assign(design.light, { x: style.light[0], y: style.light[1] })
        this.record(`Set background to ${style.name}`)
        return
      }
      const options = this.mode === 'canvas' ? { ...this.placement(at), blend: 'normal' }
        : style.base && !style.backdrop ? { opacity: 0.6, blend: 'soft-light' } : {}
      this.addLayer(addedStyle(this.design, id, options), `Add ${style.name}`, at)
    },
    /** Patterns have no background of their own, so they go straight onto the open design in colors that suit it. */
    addPattern(kind, variant, at) {
      if (this.context === 'gallery') this.setMode('canvas')
      const { design } = this
      const box = this.mode === 'canvas' ? this.placement(at) : { fill: true }
      this.addLayer(addedPattern(design, kind, variant, under(design, box), box), undefined, at)
    },
    /** Patterns pick new colors after anything under them changes, but only when the old ones stop showing up. */
    settlePatterns() {
      const { design } = this
      design?.layers.forEach((layer, index) => {
        if (!layer.pattern?.auto || !layer.visible) return
        // Without its picture, the artwork below isn't what the person sees.
        if (design.layers.slice(0, index).some(other => other.type === 'image' && !images.has(other.assetId))) return
        settleInk(layer.pattern, under(design, layer, index), design.palette)
      })
    },
    addText(value, at) {
      if (this.context === 'gallery') this.setMode('canvas')
      const { design } = this
      const text = { ...createText(value), size: Math.round(design.width * 0.07) }
      const layer = createLayer('text', design, { text, x: at?.x ?? design.width / 2, y: at?.y ?? design.height / 2, w: design.width * 0.7, h: 0 })
      editText(layer)
      const behind = under(design, layer)
      if (!showsUp(text.color, behind)) text.color = pickInk(behind, design.palette).color
      this.addLayer(layer, undefined, at)
    },
    /** Place a tile, wallpaper, patch, image, or whole design, centered on a point in design units. */
    place(asset, at) {
      this.setMode('canvas')
      const { design } = this
      const x = at?.x ?? design.width / 2
      const y = at?.y ?? design.height / 2
      const fit = (ratio, share) => {
        const w = Math.min(design.width * share, design.height * share * ratio)
        return { x, y, w, h: w / ratio }
      }
      if (asset.kind === 'tile') return this.addLayer(createLayer('tile', design, { ...tileProps(asset.tile), ...fit(1, 0.38) }), undefined, at)
      if (asset.kind === 'image') return this.addLayer(createLayer('image', design, { name: asset.name, assetId: asset.id, ...fit(asset.width / asset.height, 0.62) }), undefined, at)
      if (asset.kind === 'patch') {
        const { w, h } = asset.layer
        const scale = Math.min(1, (design.width * 0.7) / w, (design.height * 0.7) / h)
        return this.addLayer({ ...clone(asset.layer), id: newId('layer'), x, y, w: w * scale, h: h * scale }, 'Add patch', at)
      }
      const nested = clone(asset.design)
      return this.addLayer(createLayer('design', design, {
        name: nested.name, design: nested, ...fit(nested.width / nested.height, 0.6),
      }), undefined, at)
    },
    applyPalette(colors, label = 'Change palette', key) {
      if (this.context === 'gallery') {
        this.draft.palette = [...colors]
        this.record(label, key)
      } else if (this.mode === 'mosaic' || this.editingTiles) {
        this.changeMosaic(label, mosaic => { mosaic.palette = [...colors] }, key)
      } else {
        this.change(label, design => {
          design.palette = [...colors]
          // In a wallpaper, the deepened copies made for glow styles would otherwise keep the old colors.
          if (this.mode === 'wallpaper') for (const layer of design.layers) if (layer.type === 'style' && layer.fill) layer.palette = null
        }, key)
      }
    },
    /** The layer that takes a color dropped on this spot. See-through layers that cover everything don't get in the way. */
    layerAt({ x, y }) {
      return [...this.design.layers].reverse().find(layer => layer.visible && layer.opacity > 0 && !layer.locked && !(layer.fill && seeThrough(layer)) && hitLayer(layer, x, y))
    },
    /** Change one layer's colors and leave the rest of the design alone. Takes one color or a whole palette. */
    recolorLayer(id, colors, key) {
      const { design } = this
      const index = design.layers.findIndex(layer => layer.id === id)
      const layer = design.layers[index]
      if (!layer || !canRecolor(layer)) return
      // The poster keeps its palette in two places, so it has its own way to change.
      if (this.mode === 'mosaic' && layer.type === 'mosaic') return this.applyPalette(colors.length > 1 ? colors : shades(colors[0]), 'Change palette', key)
      recolor(layer, colors, under(design, layer, index))
      this.record(`Recolor ${layerLabel(layer)}`, key && `${id}-${key}`)
    },
    /** Let a style follow the design's palette again. */
    clearColors(id) {
      this.change('Use the design colors', design => { design.layers.find(layer => layer.id === id).palette = null })
    },
    setBackground(color) {
      this.change('Change background', design => {
        design.background = color
        design.backgroundOpacity ||= 1
      })
    },
    applySeed(seed, key = 'seed') {
      if (this.context === 'gallery') {
        this.draft.seed = seed
        this.record('Change seed', key)
      } else if (this.mode === 'mosaic' || this.editingTiles) {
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
    /** The poster itself and locked layers can't be deleted. */
    canRemove(layer) { return !layer.locked && (this.mode !== 'mosaic' || layer.type !== 'mosaic') },
    removeSelected() { this.removeLayers(this.selected) },
    removeLayers(ids) {
      const gone = this.design.layers.filter(layer => ids.includes(layer.id) && this.canRemove(layer))
      if (!gone.length) return
      this.design.layers = this.design.layers.filter(layer => !gone.includes(layer))
      this.selected = this.selected.filter(id => !gone.some(layer => layer.id === id))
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
    /** Move a layer right above or below another one. */
    moveLayerBeside(id, other, above) {
      const { layers } = this.design
      const from = layers.findIndex(layer => layer.id === id)
      const beside = layers.findIndex(layer => layer.id === other)
      if (from < 0 || beside < 0 || from === beside) return
      this.moveLayer(id, beside + (above ? 1 : 0) - (beside > from ? 1 : 0) - from)
    },
    /** Center a layer on a spot. A layer that filled the canvas shrinks to a size that can be moved. */
    moveLayerTo(id, at) {
      const layer = this.design.layers.find(item => item.id === id)
      Object.assign(layer, layer.fill ? this.placement(at) : { x: at.x, y: at.y })
      this.selected = [id]
      this.record('Move layer')
    },
    /** A copy of a layer that can leave this design. Without a palette of its own, it would change color. */
    portable(layer) {
      const copy = clone(layer)
      if (['style', 'mix', 'text'].includes(copy.type)) copy.palette ??= [...this.design.palette]
      return copy
    },
    /** Keep a copy of a layer in the tray. */
    saveLayer(layer) {
      return useAssets().add('patch', { name: layerLabel(layer), layer: { ...this.portable(layer), blend: 'normal', rotation: 0, fill: false } })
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
      const part = layer && layer.type !== 'text' && cropBox(layer, region)
      if (!part) return false
      Object.assign(layer, part)
      this.record('Crop layer')
      return true
    },
    uncropLayer() {
      const { layer, design } = this
      if (!layer?.crop) return
      Object.assign(layer, uncropBox(layer))
      const near = (a, b) => Math.abs(a - b) < 0.5
      // A layer that filled the canvas before the crop goes back to filling it.
      layer.fill = !layer.rotation && near(layer.w, design.width) && near(layer.h, design.height) && near(layer.x, design.width / 2) && near(layer.y, design.height / 2)
      this.record('Remove crop')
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
