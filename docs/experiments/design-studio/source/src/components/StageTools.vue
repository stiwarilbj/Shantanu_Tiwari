<script setup>
import { Images, Minus, Plus, Settings2 } from 'lucide-vue-next'
import { computed } from 'vue'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'

const studio = useStudio()
const ui = useUi()
const selected = computed(() => studio.mode === 'canvas' && studio.layer?.visible && !studio.layer.locked && studio.layer.type !== 'text' && !ui.compare.on && ui.tool === 'move')
</script>

<template>
  <div v-if="studio.context !== 'gallery'" class="stage-tools" data-panel>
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
.zoom button { padding-inline: 0.45rem; font-variant-numeric: tabular-nums; }
@container studio (width < 760px) {
  .stage-tools { inset-inline: 3.4rem; }
}
@container tools (width < 410px) {
  .bar > * + .zoom { display: none; }
}
@container tools (width < 290px) {
  button, #app .group select { padding-inline: 0.36rem; font-size: 0.74rem; }
}
@container tools (width < 235px) {
  button, #app .group select { padding-inline: 0.18rem; font-size: 0.68rem; }
}
</style>
