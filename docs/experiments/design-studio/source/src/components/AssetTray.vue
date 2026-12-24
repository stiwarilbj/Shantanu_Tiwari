<script setup>
import { Archive, Check, FolderOpen, ImagePlus, PanelLeftClose, PanelLeftOpen, Save, Trash2 } from 'lucide-vue-next'
import { AnimatePresence, motion } from 'motion-v'
import { computed, ref } from 'vue'
import { applyAsset, startAssetDrag } from '../drag.js'
import { clone } from '../engine/design.js'
import { useAssets } from '../stores/assets.js'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'
import { openFiles } from '../open-files.js'
import { useTray } from '../tray.js'
import SegmentedField from './fields/SegmentedField.vue'
import PatternLibrary from './PatternLibrary.vue'
import StyleLibrary from './StyleLibrary.vue'
import Thumb from './Thumb.vue'

const studio = useStudio()
const assets = useAssets()
const ui = useUi()
const sections = useTray()
const picking = ref(false)
const picked = ref([])
const exportable = item => !['palette', 'image', 'project'].includes(item.kind)
const total = computed(() => sections.value.reduce((sum, section) => sum + section.items.length, 0))
const urls = new Map()
const imageUrl = item => {
  if (!urls.has(item.id)) urls.set(item.id, URL.createObjectURL(item.blob))
  return urls.get(item.id)
}

function use(item) {
  if (picking.value) {
    if (exportable(item)) picked.value = picked.value.includes(item.id) ? picked.value.filter(id => id !== item.id) : [...picked.value, item.id]
    return
  }
  applyAsset(item)
  if (ui.compact) ui.panels.tray = false
}
function press(event, item) {
  if (!picking.value) startAssetDrag(event, item)
}
function remove(item) {
  if (item.lock) studio.toggleLock(item.lock)
  else if (item.kind === 'wallpaper') assets.toggleFavorite(item.id)
  else {
    const gone = assets.items.find(entry => entry.id === item.id)
    assets.remove(gone.id)
    ui.toast(`${gone.name} removed`, 'good', { label: 'Undo', run: () => assets.restore(gone) })
  }
}
function save() {
  studio.saveSoon()
  const design = clone(studio.design)
  if (studio.mode === 'wallpaper') assets.add('wallpaper', { design, favorite: true, resolution: studio.draft.resolution })
  else assets.add('canvas', { name: design.name, design })
  ui.toast('Design saved to your tray')
}
function open(event) {
  openFiles([...event.target.files])
  event.target.value = ''
}
function exportPicked() {
  ui.openExport({ tab: 'bundle', picked: [...picked.value] })
  picking.value = false
  picked.value = []
}
</script>

<template>
  <aside class="tray" data-panel aria-label="Asset tray">
    <button v-if="!ui.panels.tray" type="button" class="glass opener" aria-expanded="false" aria-label="Open asset tray" title="Styles, patterns, and assets" data-drop="open-tray" @click="ui.toggle('tray')">
      <PanelLeftOpen :size="19" /><b v-if="total">{{ total }}</b>
    </button>
    <AnimatePresence>
      <motion.div
        v-if="ui.panels.tray" key="tray" class="tray-body glass" :initial="ui.compact ? { y: '105%' } : { x: '-110%' }" :animate="{ x: 0, y: 0 }" :exit="ui.compact ? { y: '105%' } : { x: '-110%' }"
        :transition="{ type: 'spring', stiffness: 320, damping: 35 }">
        <header>
          <SegmentedField v-model="ui.trayTab" label="Library" hide-label drops="tray" :options="[['styles', 'Styles'], ['patterns', 'Patterns'], ['assets', 'Assets']]" />
          <button v-if="ui.trayTab === 'assets'" type="button" class="icon-button" :aria-pressed="picking" aria-label="Choose items to export together" title="Choose items to export together" @click="picking = !picking; picked = []"><Archive :size="18" /></button>
          <button type="button" class="icon-button" aria-label="Close asset tray" title="Close" aria-expanded="true" @click="ui.toggle('tray')"><PanelLeftClose :size="19" /></button>
        </header>
        <StyleLibrary v-if="ui.trayTab === 'styles'" />
        <PatternLibrary v-else-if="ui.trayTab === 'patterns'" />
        <template v-else>
          <div class="tray-scroll scroll" data-drop="assets" :class="{ landing: ui.drag?.target === 'assets' && ui.drag.lands }">
            <p class="field-hint">{{ picking ? 'Pick tiles, wallpapers, designs, or patches to export in one folder.' : 'Drag anything onto the canvas, or select it to add it. Drop layers here to keep them.' }}</p>
            <section v-for="section in sections" :key="section.id">
              <h3>{{ section.title }}</h3>
              <p v-if="!section.items.length" class="field-hint">{{ section.empty }}</p>
              <ul v-else :class="section.id">
                <li v-for="item in section.items" :key="item.id" :class="{ faded: picking && !exportable(item) }">
                  <button
                    type="button" class="asset" :aria-label="picking ? `Choose ${item.name}` : `Use ${item.name}`" :title="item.name" :aria-pressed="picking ? picked.includes(item.id) : undefined"
                    @pointerdown="press($event, item)" @click="use(item)">
                    <span v-if="item.kind === 'palette'" class="colors"><i v-for="(color, i) in item.colors" :key="i" :style="{ background: color }" /></span>
                    <img v-else-if="item.kind === 'image'" :src="imageUrl(item)" alt="" draggable="false">
                    <Thumb v-else-if="item.kind === 'tile'" :tile="item.tile" :size="132" />
                    <Thumb v-else-if="item.kind === 'patch'" :source="item.layer" :ratio="item.layer.w / item.layer.h" :size="200" />
                    <Thumb v-else :design="item.design" :size="240" />
                    <span v-if="picking && picked.includes(item.id)" class="tick"><Check :size="14" /></span>
                  </button>
                  <button v-if="!picking && item.kind !== 'project'" type="button" class="remove" :aria-label="item.lock ? `Unlock ${item.name}` : `Remove ${item.name}`" @click="remove(item)"><Trash2 :size="13" /></button>
                </li>
              </ul>
            </section>
          </div>
          <footer>
            <button v-if="picking" type="button" class="solid-button" :disabled="!picked.length" @click="exportPicked">Export {{ picked.length || '' }} {{ picked.length === 1 ? 'item' : 'items' }}</button>
            <template v-else>
              <label class="chip-button file"><ImagePlus :size="15" aria-hidden="true" /> Add image<input type="file" accept="image/*" multiple @change="open"></label>
              <label class="chip-button file"><FolderOpen :size="15" aria-hidden="true" /> Open recipe<input type="file" accept=".json,.zip,application/json,application/zip" @change="open"></label>
              <button type="button" class="chip-button" :disabled="!studio.design" @click="save"><Save :size="15" aria-hidden="true" /> Save design</button>
            </template>
          </footer>
        </template>
      </motion.div>
    </AnimatePresence>
  </aside>
</template>

<style scoped>
.opener { position: absolute; z-index: 7; inset: 1rem auto auto 1rem; display: grid; place-items: center; inline-size: 3.1rem; block-size: 3.1rem; padding: 0; border: 0; border-radius: 50%; color: var(--ink); cursor: pointer; }
.opener b { position: absolute; inset: -0.15rem -0.15rem auto auto; min-inline-size: 1.2rem; padding: 0.1rem 0.3rem; border-radius: 1rem; background: var(--accent); color: white; font-size: 0.7rem; line-height: 1.3; }
.tray-body { position: absolute; z-index: 9; inset: 1rem auto 1rem 1rem; display: flex; flex-direction: column; inline-size: 18.5rem; padding: 0.9rem; }
header { display: flex; align-items: center; gap: 0.2rem; padding-inline-start: 0.35rem; }
header .segmented-field { flex: 1; }
header .segmented-field :deep(.segments) { flex-wrap: nowrap; }
header .segmented-field :deep(label) { padding-inline: 0.35rem; }
.tray-scroll { flex: 1; display: grid; align-content: start; gap: 1.35rem; margin: 0.4rem -0.4rem 0; padding: 0.2rem 0.75rem 1rem; }
.landing { border-radius: 1.2rem; box-shadow: inset 0 0 0 2.5px var(--accent); background: rgb(255 255 255 / 45%); }
section { display: grid; gap: 0.5rem; }
ul { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.55rem; margin: 0; padding: 0; list-style: none; }
ul.wallpapers, ul.canvases, ul.projects, ul.patches, ul.images { grid-template-columns: repeat(2, minmax(0, 1fr)); }
ul.palettes { grid-template-columns: 1fr; }
li { position: relative; min-inline-size: 0; }
li.faded { opacity: 0.35; }
.asset { position: relative; display: block; inline-size: 100%; block-size: 5rem; padding: 0; border: 0; border-radius: 0.9rem; background: rgb(255 255 255 / 40%); overflow: clip; cursor: grab; touch-action: pan-y; transition: scale 160ms; }
.asset:hover { scale: 1.03; }
.asset :deep(canvas), .asset img { inline-size: 100%; block-size: 100%; object-fit: cover; }
.tiles .asset { background: none; border-radius: 0; }
.tiles .asset :deep(canvas) { object-fit: contain; }
.patches .asset :deep(canvas) { object-fit: contain; }
.palettes .asset { block-size: 2.2rem; }
.colors { display: flex; block-size: 100%; }
.colors i { flex: 1; }
.asset[aria-pressed="true"] { outline: 3px solid var(--accent); outline-offset: 1px; }
.tick { position: absolute; inset: 0.3rem 0.3rem auto auto; display: grid; place-items: center; inline-size: 1.35rem; block-size: 1.35rem; border-radius: 50%; background: var(--accent); color: white; }
.remove { position: absolute; inset: 0.25rem 0.25rem auto auto; display: grid; place-items: center; inline-size: 1.6rem; block-size: 1.6rem; padding: 0; border: 0; border-radius: 50%; background: rgb(255 255 255 / 92%); color: var(--ink); opacity: 0; cursor: pointer; }
li:hover .remove, .remove:focus-visible { opacity: 1; }
@media (hover: none) { .remove { opacity: 1; } }
footer { display: flex; flex-wrap: wrap; gap: 0.4rem; padding-block-start: 0.6rem; }
footer > * { flex: 1; white-space: nowrap; }
.file { position: relative; }
.file input { position: absolute; inset: 0; inline-size: 100%; opacity: 0; cursor: pointer; }
.file:focus-within { outline: 2.5px solid var(--accent); outline-offset: 1px; }
@container studio (width < 760px) {
  .opener { inset: auto auto calc(var(--dock-lift) + 1rem) 0.5rem; inline-size: 2.75rem; block-size: 2.75rem; z-index: 7; }
  .tray-body { inset: auto 0.5rem 0.5rem; inline-size: auto; block-size: var(--dock-lift); background: var(--glass-solid); }
  .tray-body { padding: 0.55rem; }
  footer { gap: 0.2rem; }
  footer > * { font-size: 0.71rem; padding-inline: 0.35rem; }
  ul.wallpapers, ul.canvases, ul.projects, ul.patches, ul.images { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .tiles { grid-template-columns: repeat(5, minmax(0, 1fr)); }
}
</style>
