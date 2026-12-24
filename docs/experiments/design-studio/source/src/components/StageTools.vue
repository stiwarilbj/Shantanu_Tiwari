<script setup>
import { Blend, Images, Minus, Plus, Settings2 } from 'lucide-vue-next'
import { computed, nextTick, ref, watch } from 'vue'
import { onClickOutside } from '@vueuse/core'
import SelectionOpacity from './fields/SelectionOpacity.vue'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'

const studio = useStudio()
const ui = useUi()
const selected = computed(() => studio.mode === 'canvas' && studio.layer?.visible && !studio.layer.locked && studio.layer.type !== 'text' && !ui.compare.on && ui.tool === 'move')
const opacityButton = ref(null)
const opacityPanel = ref(null)
const opacityOpen = ref(false)
const canFade = computed(() => !ui.compare.on && ui.tool === 'move' && !studio.editingTiles && studio.editableLayers.length > 0)
watch([canFade, () => studio.selected.join(',')], () => { opacityOpen.value = false })
onClickOutside(opacityPanel, () => { opacityOpen.value = false }, { ignore: [opacityButton] })

async function toggleOpacity() {
  opacityOpen.value = !opacityOpen.value
  await nextTick()
  if (opacityOpen.value) opacityPanel.value?.querySelector('input')?.focus()
  else opacityButton.value?.focus()
}
</script>

<template>
  <div v-if="studio.context !== 'gallery' && ui.drag?.asset.kind !== 'layer'" class="stage-tools" data-panel>
    <div class="bar">
      <button v-if="studio.context === 'wallpaper'" type="button" class="glass" @click="studio.closeWallpaper()"><Images :size="15" aria-hidden="true" /> All wallpapers</button>
      <div v-if="studio.editingTiles" class="glass group">
        <button v-for="[id, label] in [['canvas', 'On canvas'], ['full', 'Full grid']]" :key="id" type="button" :aria-pressed="studio.tileView === id" @click="studio.tileView = id">{{ label }}</button>
        <button type="button" title="Mosaic settings" aria-label="Mosaic settings" :aria-pressed="ui.panels.inspector" @click="ui.toggle('inspector')"><Settings2 :size="16" /></button>
        <button type="button" class="done" @click="studio.tileView = null">Done</button>
      </div>
      <div v-else-if="selected" class="glass group">
        <template v-if="studio.placedMosaic">
          <button type="button" @click="studio.tileView = 'canvas'">Edit tiles</button>
          <select aria-label="Mosaic sizing" :value="studio.layer.sizing" @change="studio.setSizing($event.target.value)">
            <option value="fit">Fit</option>
            <option value="fill">Fill</option>
            <option value="stretch">Stretch</option>
          </select>
        </template>
        <button type="button" @click="studio.setFill(!studio.layer.fill)">{{ studio.layer.fill ? 'Unpin' : 'Fill canvas' }}</button>
      </div>
      <template v-if="canFade">
        <button ref="opacityButton" type="button" class="glass opacity" title="Opacity" aria-label="Opacity" :aria-expanded="opacityOpen" @click="toggleOpacity">
          <Blend :size="16" aria-hidden="true" />
          <span class="opacity-label">Opacity</span>
          <span class="opacity-value">{{ studio.selectionOpacity === null ? 'Mixed' : Math.round(studio.selectionOpacity * 100) + '%' }}</span>
        </button>
        <div v-if="opacityOpen" ref="opacityPanel" class="glass opacity-panel" @keydown.esc.stop.prevent="toggleOpacity">
          <SelectionOpacity />
        </div>
      </template>
      <div v-if="!studio.gridDesign" class="zoom glass group" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoom out" @click="ui.zoom = Math.max(0.3, ui.zoom / 1.25)"><Minus :size="14" /></button>
        <button type="button" aria-label="Fit to screen" title="Fit to screen" @click="ui.zoom = 1">{{ Math.round(ui.zoom * 100) }}%</button>
        <button type="button" aria-label="Zoom in" @click="ui.zoom = Math.min(6, ui.zoom * 1.25)"><Plus :size="14" /></button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.stage-tools { position: absolute; z-index: 6; inset: auto var(--right) calc(var(--dock-lift) + 1.1rem) var(--left); container: tools / inline-size; pointer-events: none; transition: inset 300ms; }
.bar, .group, button { display: flex; align-items: center; justify-content: center; gap: 0.35rem; }
.bar > * { pointer-events: auto; }
.group { padding: 0.2rem; gap: 0.1rem; }
button, select { inline-size: auto; padding: 0.35rem 0.7rem; border: none; border-radius: 1rem; min-block-size: 2rem; font-weight: 610; color: var(--ink); font-size: 0.82rem; cursor: pointer; white-space: nowrap; }
.group button { background: transparent; }
.group select, .group button:hover, .group [aria-pressed="true"] { background: white; }
.group select { appearance: auto; }
.group .done, .group .done:hover { color: white; background: var(--accent); }
.opacity { min-block-size: 2.4rem; border-radius: 2rem; }
.opacity[aria-expanded="true"], .opacity:hover { background: white; }
.opacity-value { color: var(--accent); font-variant-numeric: tabular-nums; }
.opacity-panel { position: absolute; bottom: calc(100% + 0.55rem); width: min(16rem, 100%); border-radius: 1.2rem; padding: 0.8rem 1rem; }
.zoom button { padding-inline: 0.45rem; font-variant-numeric: tabular-nums; }
@container studio (width < 760px) {
  .stage-tools { inset-inline: 3.4rem; }
}
@container tools (width < 570px) {
  .bar > * + .opacity .opacity-label { display: none; }
}
@container tools (width < 500px) {
  .group ~ .opacity ~ .zoom { display: none; }
}
@container tools (width < 360px) {
  .bar > * + .opacity .opacity-value { display: none; }
  .bar > * + .opacity { min-inline-size: 2rem; padding-inline: 0.3rem; }
}
@container tools (width < 410px) {
  .bar > * + .zoom { display: none; }
}
@container tools (width < 310px) {
  button, #app .group select { padding-inline: 0.36rem; font-size: 0.74rem; }
}
@container tools (width < 258px) {
  button, #app .group select { padding-inline: 0.18rem; font-size: 0.68rem; }
}
@container tools (width < 225px) {
  .group:has(select) { padding-inline: 0; }
  .group:has(select) button, #app .group select { padding-inline: 0.12rem; }
}
</style>
