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
import StageTools from './components/StageTools.vue'
import ProjectsDialog from './components/dialogs/ProjectsDialog.vue'
import TileDialog from './components/dialogs/TileDialog.vue'
import Toasts from './components/Toasts.vue'
import WallpaperDialog from './components/dialogs/WallpaperDialog.vue'
import WallpaperGallery from './components/WallpaperGallery.vue'
import { setStage } from './drag.js'
import { decodeDesign } from './engine/share.js'
import { renderer } from './engine/studio-engine.js'
import { openFiles } from './open-files.js'
import { EDGE, INSPECTOR, isCompact, PHONE_STRIP, STRIP, TRAY } from './room.js'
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
watch([width, height], ([now, tall]) => {
  if (!now) return
  const { compact, narrow } = ui
  ui.compact = isCompact(now, tall)
  ui.narrow = now < 1080
  if (ui.compact && !compact) ui.panels.tray = ui.panels.inspector = false
  else if (ui.narrow && !narrow && ui.panels.inspector) ui.panels.tray = false
})
watch([height, () => ui.compact, () => ui.panels.tray, () => ui.panels.inspector], ([h, compact, tray, inspector]) => {
  ui.sheetHeight = compact && (tray || inspector) ? Math.min(h * (tray ? 0.4 : 0.48), tray ? 320 : 400) : 0
})
// Floating zones read these to stay clear of each other.
const room = computed(() => {
  const side = (open, size) => `${open && !ui.compact ? EDGE + size : 0}rem`
  const strip = ui.compact ? PHONE_STRIP : STRIP
  return {
    '--gap': `${EDGE}rem`,
    '--tray': `${TRAY}rem`,
    '--inspector': `${INSPECTOR}rem`,
    '--strip': `${strip}rem`,
    '--left': side(ui.panels.tray, TRAY),
    '--right': side(ui.panels.inspector, INSPECTOR),
    // The round button that opens a closed tray, and the strip of tools
    '--left-button': side(!ui.panels.tray, STRIP),
    '--right-button': side(studio.context !== 'gallery' || !ui.panels.inspector, STRIP),
    '--dock-lift': ui.sheetHeight + 'px',
  }
})
// Poster tiles are buttons, except while the Layers panel is open and the layers above them can be moved.
const editable = computed(() => !studio.editingTiles && (studio.mode !== 'mosaic' || (ui.panels.inspector && ui.tab.mosaic === 'layers')))
const modal = computed(() => Boolean(ui.projectsOpen || ui.exporting || ui.tileOpen || ui.wallpaperOpen))
const stageLabel = computed(() => {
  const count = studio.design?.layers.filter(layer => layer.visible).length ?? 0
  return `${studio.design?.name}, ${count} ${count === 1 ? 'layer' : 'layers'}`
})
const notes = computed(() => [
  !renderer.available && ['webgl', 'This browser can’t run WebGL 2, so styles like glass and aurora stay blank. Mosaic tiles, patterns, text, and palettes still work.'],
  assets.ready && !assets.saves && ['storage', 'Changes couldn’t be saved in this browser. Download a recipe to keep your work.'],
].filter(note => note && !hiddenNotes.value.includes(note[0])))

setStage((x, y) => {
  const at = stage.value?.toDesign(x, y)
  const grid = studio.gridDesign
  if (!at || !grid) return at
  // Dropping an asset exits Full grid. Preserve the relative point on the canvas.
  return { x: at.x * studio.design.width / grid.width, y: at.y * studio.design.height / grid.height }
})
watch(() => ui.exporting, open => { if (open) exportUsed.value = true })
watch([() => studio.mode, () => studio.design?.id], () => {
  ui.compare.on = false
  Object.assign(ui, { guides: [], tool: 'move', zoom: 1, choosingTiles: false })
})

watch(() => studio.mosaicLayer?.id, () => {
  studio.chosenTiles = []
  studio.tileView = null
  ui.tileOpen = null
  ui.choosingTiles = false
})
watch(() => studio.editingTiles, editing => {
  ui.choosingTiles = false
  if (editing) { ui.compare.on = false; ui.tool = 'move' }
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
  await studio.restore()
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
    if (studio.editingTiles) return done(() => { studio.tileView = null })
    if (studio.selected.length) return done(() => studio.select(null))
    return
  }
  if (studio.editingTiles || studio.context === 'gallery' || !studio.selected.length || event.target.closest?.('select')) return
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
    <div class="studio" :class="{ 'plain-room': ui.plainRoom && studio.context !== 'gallery' }" :style="room">
      <h1 class="sr-only">Design Studio</h1>
      <template v-if="ready">
        <AnimatePresence>
          <motion.div v-if="studio.context === 'gallery'" key="gallery" class="view" :initial="{ opacity: 0, scale: 0.985 }" :animate="{ opacity: 1, scale: 1 }" :exit="{ opacity: 0, scale: 1.015 }" :transition="{ duration: 0.28 }"><WallpaperGallery /></motion.div>
          <motion.div v-else key="stage" class="view" :initial="{ opacity: 0, scale: 0.985 }" :animate="{ opacity: 1, scale: 1 }" :exit="{ opacity: 0, scale: 1.015 }" :transition="{ duration: 0.28 }">
            <StageView ref="stage" :design="studio.gridDesign ?? studio.design ?? studio.docs.canvas" :editable="editable" :label="stageLabel">
              <MosaicOverlay v-if="(studio.mode === 'mosaic' || studio.editingTiles) && !editable && !ui.compare.on && ui.tool === 'move'" />
            </StageView>
          </motion.div>
        </AnimatePresence>
        <ModePill />
        <AssetTray />
        <Inspector />
        <StageTools />
        <ProjectsDialog />
        <div v-if="notes.length" class="notes">
          <p v-for="[id, text] in notes" :key="id" class="glass">{{ text }}<button v-if="id === 'storage' && studio.design" type="button" class="chip-button" @click="ui.openExport({ tab: 'pack' })">Style Pack</button><button type="button" class="icon-button small" aria-label="Dismiss" @click="hiddenNotes.push(id)"><X :size="16" /></button></p>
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
.studio { position: absolute; inset: 0; overflow: clip; background: radial-gradient(ellipse at 70% 0%, #d9e9ff, transparent 66%), radial-gradient(ellipse at 20% 100%, #e2e3fa, transparent 70%); }
.view { position: absolute; inset: 0; }
.notes { position: absolute; z-index: 10; inset: auto calc(var(--right) + var(--right-button) + 1rem) calc(var(--dock-lift) + 1.5rem) calc(var(--left) + 1rem); display: grid; justify-items: center; gap: 0.5rem; pointer-events: none; }
.notes p { display: flex; align-items: center; gap: 0.6rem; max-inline-size: 38rem; padding: 0.6rem 0.6rem 0.6rem 1.1rem; background: var(--glass-solid); pointer-events: auto; }
</style>
