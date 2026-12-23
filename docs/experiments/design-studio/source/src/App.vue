<script setup>
import { useElementSize, useEventListener } from '@vueuse/core'
import { X } from 'lucide-vue-next'
import { AnimatePresence, MotionConfig, motion } from 'motion-v'
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue'
import AssetTray from './components/AssetTray.vue'
import DragGhost from './components/DragGhost.vue'
import Inspector from './components/Inspector.vue'
import ModePill from './components/ModePill.vue'
import MosaicOverlay from './components/MosaicOverlay.vue'
import StageView from './components/stage/StageView.vue'
import StyleDock from './components/StyleDock.vue'
import TileDialog from './components/dialogs/TileDialog.vue'
import Toasts from './components/Toasts.vue'
import WallpaperDialog from './components/dialogs/WallpaperDialog.vue'
import WallpaperGallery from './components/WallpaperGallery.vue'
import { setStage } from './drag.js'
import { decodeDesign } from './engine/share.js'
import { renderer } from './engine/studio-engine.js'
import { openFiles } from './open-files.js'
import { useAssets } from './stores/assets.js'
import { useStudio } from './stores/studio.js'
import { useUi } from './stores/ui.js'

const ExportStudio = defineAsyncComponent(() => import('./components/dialogs/ExportStudio.vue'))
const studio = useStudio()
const assets = useAssets()
const ui = useUi()
const ready = ref(false)
const stage = ref(null)
const exportUsed = ref(false)
const hiddenNotes = ref([])

const { width, height } = useElementSize(() => document.getElementById('app'))
watch(width, (now, before) => {
  if (!now) return
  // On a short screen the open dock would leave almost no room for the artwork, so it waits behind its button.
  if (!before && height.value < 600) ui.panels.dock = false
  const { compact, narrow } = ui
  ui.compact = now < 760
  ui.narrow = now < 1080
  if (ui.compact && !compact) ui.panels.tray = ui.panels.inspector = false
  else if (ui.narrow && !narrow && ui.panels.inspector) ui.panels.tray = false
})
// Leave space beside the mode pill for the round button that opens a closed panel. With room to spare, do it on both sides so the pill stays centered.
const buttonRoom = (open, otherOpen) => (!ui.compact && (!open || (!ui.narrow && !otherOpen)) ? '3.6rem' : '0rem')
// Floating zones read these to stay clear of each other.
const room = computed(() => ({
  '--left-button': buttonRoom(ui.panels.tray, ui.panels.inspector),
  '--right-button': buttonRoom(ui.panels.inspector, ui.panels.tray),
  '--left': ui.panels.tray && !ui.compact ? '19.5rem' : '0rem',
  '--right': ui.panels.inspector && !ui.compact ? '20rem' : '0rem',
  '--dock-lift': ui.panels.dock ? `${ui.dockHeight - 36}px` : '0rem',
}))
// Poster tiles are buttons, except while the Layers panel is open and the layers above them can be moved.
const editable = computed(() => studio.mode !== 'mosaic' || (ui.panels.inspector && ui.tab.mosaic === 'layers'))
const modal = computed(() => Boolean(ui.exporting || ui.tileOpen || ui.wallpaperOpen))
const stageLabel = computed(() => `${studio.design?.name}, ${studio.design?.layers.filter(layer => layer.visible).length} layers`)
const notes = computed(() => [
  !renderer.available && ['webgl', 'This browser can’t run WebGL 2, so styles like glass and aurora stay blank. Mosaic tiles, patterns, text, and palettes still work.'],
  assets.ready && !assets.saves && ['storage', 'This browser is blocking storage, so your work only lasts for this visit. Export anything you want to keep.'],
].filter(note => note && !hiddenNotes.value.includes(note[0])))

setStage((x, y) => stage.value?.toDesign(x, y))
watch(() => ui.exporting, open => { if (open) exportUsed.value = true })
watch([() => studio.mode, () => studio.design?.id], () => {
  ui.compare.on = false
  Object.assign(ui, { guides: [], tool: 'move', zoom: 1, choosingTiles: false })
})

/** A shared link carries the whole design in its hash. */
function openLink() {
  if (!location.hash.startsWith('#design=')) return
  const design = decodeDesign(location.hash.slice(8))
  history.replaceState(null, '', location.pathname + location.search)
  if (!design) return ui.toast('That link is incomplete, so the design couldn’t open. Ask for a fresh one.', 'bad')
  const mode = design.kind === 'mosaic' && design.layers.some(layer => layer.type === 'mosaic') ? 'mosaic' : design.kind === 'wallpaper' ? 'wallpaper' : 'canvas'
  studio.openDesign(design, mode, 'Open shared design')
  ui.toast('Shared design opened. Undo brings yours back.')
}
onMounted(async () => {
  await Promise.all([assets.load(), studio.restore()])
  ready.value = true
  studio.revision++
  openLink()
})
useEventListener(window, 'hashchange', openLink)
useEventListener(window, 'pagehide', () => { if (ready.value) studio.save(true) })

useEventListener(window, 'dragover', event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault() })
useEventListener(window, 'drop', event => {
  if (!event.dataTransfer?.files.length) return
  event.preventDefault()
  openFiles([...event.dataTransfer.files], { place: true, at: studio.mode === 'canvas' ? stage.value?.toDesign(event.clientX, event.clientY) : undefined })
})
useEventListener(window, 'paste', event => {
  if (event.target.closest?.('input, textarea') || !event.clipboardData?.files.length) return
  event.preventDefault()
  openFiles([...event.clipboardData.files], { place: true })
})

useEventListener(window, 'keydown', event => {
  if (event.defaultPrevented || !ready.value || event.target.closest?.('input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"]), textarea, dialog, [data-site-navbar]')) return
  const command = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  const done = run => { event.preventDefault(); run() }
  if (command && key === 'z') return done(() => (event.shiftKey ? studio.redo() : studio.undo()))
  if (command && key === 'y') return done(() => studio.redo())
  if (event.key === 'Escape') {
    if (ui.tool === 'cut') return done(() => { ui.tool = 'move' })
    if (ui.choosingTiles) return done(() => { ui.choosingTiles = false })
    if (studio.selected.length) return done(() => studio.select(null))
    return
  }
  if (studio.context === 'gallery' || !studio.selected.length || event.target.closest?.('select')) return
  if (command && key === 'd') return done(() => studio.duplicate())
  if (event.key === 'Delete' || event.key === 'Backspace') return done(() => studio.removeSelected())
  if (key === ']' || key === '[') return done(() => studio.moveLayer(studio.selected.at(-1), key === ']' ? 1 : -1))
  const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
  if (by && !command && !event.target.closest?.('[role="slider"], [type="radio"], [type="range"]')) {
    const layers = studio.selectedLayers.filter(layer => !layer.fill && !layer.locked)
    if (!layers.length) return
    done(() => {
      const step = event.shiftKey ? 20 : 2
      for (const layer of layers) Object.assign(layer, { x: layer.x + by[0] * step, y: layer.y + by[1] * step })
      studio.record('Nudge', 'nudge')
    })
  }
})
</script>

<template>
  <MotionConfig reduced-motion="user">
    <div class="studio" :style="room">
      <h1 class="sr-only">Design Studio</h1>
      <template v-if="ready">
        <AnimatePresence>
          <motion.div v-if="studio.context === 'gallery'" key="gallery" class="view" :initial="{ opacity: 0, scale: 0.985 }" :animate="{ opacity: 1, scale: 1 }" :exit="{ opacity: 0, scale: 1.015 }" :transition="{ duration: 0.28 }"><WallpaperGallery /></motion.div>
          <motion.div v-else key="stage" class="view" :initial="{ opacity: 0, scale: 0.985 }" :animate="{ opacity: 1, scale: 1 }" :exit="{ opacity: 0, scale: 1.015 }" :transition="{ duration: 0.28 }">
            <StageView ref="stage" :design="studio.design ?? studio.docs.canvas" :editable="editable" :label="stageLabel">
              <MosaicOverlay v-if="studio.mode === 'mosaic' && !editable && !ui.compare.on && ui.tool === 'move'" />
            </StageView>
          </motion.div>
        </AnimatePresence>
        <ModePill />
        <AssetTray />
        <Inspector />
        <StyleDock />
        <div v-if="notes.length" class="notes">
          <p v-for="[id, text] in notes" :key="id" class="glass">{{ text }}<button type="button" class="icon-button small" aria-label="Dismiss" @click="hiddenNotes.push(id)"><X :size="16" /></button></p>
        </div>
        <TileDialog />
        <WallpaperDialog />
        <ExportStudio v-if="exportUsed" />
        <DragGhost v-if="ui.drag" />
      </template>
      <Toasts :active="!modal" />
    </div>
  </MotionConfig>
</template>

<style scoped>
.studio { position: absolute; inset: 0; overflow: clip; }
.view { position: absolute; inset: 0; }
.notes { position: absolute; z-index: 10; inset: auto 1rem calc(var(--dock-lift) + 3.5rem); display: grid; justify-items: center; gap: 0.5rem; pointer-events: none; }
.notes p { display: flex; align-items: center; gap: 0.6rem; max-inline-size: 38rem; padding: 0.6rem 0.6rem 0.6rem 1.1rem; background: var(--glass-solid); pointer-events: auto; }
</style>
