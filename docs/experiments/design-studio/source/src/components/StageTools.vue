<script setup>
import { Blend, Check, Expand, Grid3x3, Images, Minus, PanelLeftOpen, PencilRuler, Plus, Proportions, Shrink, SlidersHorizontal, Square, Trash2 } from 'lucide-vue-next'
import { computed, nextTick, ref, watch } from 'vue'
import { onClickOutside } from '@vueuse/core'
import SelectionOpacity from './fields/SelectionOpacity.vue'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'
import { useTray } from '../tray.js'

const studio = useStudio()
const ui = useUi()
const sections = useTray()
const kept = computed(() => sections.value.reduce((sum, section) => sum + section.items.length, 0))
const gallery = computed(() => studio.context === 'gallery')
const selected = computed(() => studio.mode === 'canvas' && studio.layer?.visible && !studio.layer.locked && studio.layer.type !== 'text' && !ui.compare.on && ui.tool === 'move')
const opacityButton = ref(null)
const opacityPanel = ref(null)
const opacityOpen = ref(false)
const canFade = computed(() => !ui.compare.on && ui.tool === 'move' && !studio.editingTiles && studio.editableLayers.length > 0)
// While a layer of the open design is being dragged, the whole strip is the place to delete it.
const deleting = computed(() => ui.drag?.asset.kind === 'layer' && Boolean(studio.design?.layers.some(layer => ui.drag.asset.ids.includes(layer.id))))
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
  <div v-if="ui.compact || !gallery || !ui.panels.inspector" class="strip-zone" :class="{ hug: ui.compact || gallery, gallery, squeezed: ui.sheetHeight > 0 }">
    <div class="strip glass" :class="{ deleting }" role="group" aria-label="Canvas tools" data-panel>
      <p v-if="deleting" class="delete" :class="{ over: ui.drag.target === 'trash' }" data-drop="trash"><Trash2 :size="20" aria-hidden="true" /><span>Drop to delete</span></p>
      <template v-else>
        <button v-if="ui.compact && !ui.panels.tray" type="button" class="tool" aria-expanded="false" aria-label="Open asset tray" title="Styles, patterns, and assets" data-drop="open-tray" @click="ui.toggle('tray')">
          <PanelLeftOpen :size="19" aria-hidden="true" /><b v-if="kept">{{ kept }}</b><span class="name">Styles</span>
        </button>
        <button v-if="!ui.panels.inspector" type="button" class="tool" aria-expanded="false" :aria-label="studio.editingTiles ? 'Mosaic settings' : 'Open inspector'" :title="studio.editingTiles ? 'Mosaic settings' : gallery ? 'Settings' : 'Layers and settings'" data-drop="open-inspector" @click="ui.toggle('inspector')">
          <SlidersHorizontal :size="19" aria-hidden="true" /><span class="name">Settings</span>
        </button>
        <template v-if="!gallery">
          <button v-if="studio.context === 'wallpaper'" type="button" class="tool" aria-label="All wallpapers" title="All wallpapers" @click="studio.closeWallpaper()"><Images :size="19" aria-hidden="true" /><span class="name">All</span></button>
          <template v-if="studio.editingTiles">
            <button type="button" class="tool" aria-label="On canvas" title="Edit tiles on the canvas" :aria-pressed="studio.tileView === 'canvas'" @click="studio.tileView = 'canvas'"><Square :size="19" aria-hidden="true" /><span class="name">Canvas</span></button>
            <button type="button" class="tool" aria-label="Full grid" title="Edit tiles in the full grid" :aria-pressed="studio.tileView === 'full'" @click="studio.tileView = 'full'"><Grid3x3 :size="19" aria-hidden="true" /><span class="name">Grid</span></button>
            <button type="button" class="tool done" title="Done" @click="studio.tileView = null"><Check :size="19" aria-hidden="true" /><span class="name">Done</span></button>
          </template>
          <template v-else-if="selected">
            <template v-if="studio.placedMosaic">
              <button type="button" class="tool" aria-label="Edit tiles" title="Edit tiles" @click="studio.tileView = 'canvas'"><PencilRuler :size="19" aria-hidden="true" /><span class="name">Edit</span></button>
              <label class="tool" title="How the mosaic fits its box">
                <Proportions :size="19" aria-hidden="true" /><span class="name">Sizing</span>
                <select aria-label="Mosaic sizing" :value="studio.layer.sizing" @change="studio.setSizing($event.target.value)">
                  <option value="fit">Fit</option>
                  <option value="fill">Fill</option>
                  <option value="stretch">Stretch</option>
                </select>
              </label>
            </template>
            <button type="button" class="tool" :aria-label="studio.layer.fill ? 'Unpin' : 'Fill canvas'" :title="studio.layer.fill ? 'Unpin from the canvas edges' : 'Fill canvas'" @click="studio.setFill(!studio.layer.fill)">
              <component :is="studio.layer.fill ? Shrink : Expand" :size="19" aria-hidden="true" /><span class="name">{{ studio.layer.fill ? 'Unpin' : 'Fill' }}</span>
            </button>
          </template>
          <div v-if="canFade" class="opacity">
            <button ref="opacityButton" type="button" class="tool" title="Opacity" aria-label="Opacity" :aria-expanded="opacityOpen" @click="toggleOpacity">
              <Blend :size="19" aria-hidden="true" /><span class="name">Opacity</span>
              <span class="value">{{ studio.selectionOpacity === null ? 'Mixed' : Math.round(studio.selectionOpacity * 100) + '%' }}</span>
            </button>
            <div v-if="opacityOpen" ref="opacityPanel" class="glass opacity-panel" @keydown.esc.stop.prevent="toggleOpacity">
              <SelectionOpacity />
            </div>
          </div>
          <div v-if="!studio.gridDesign" class="zoom" role="group" aria-label="Zoom">
            <button type="button" class="tool" aria-label="Zoom in" title="Zoom in" @click="ui.zoom = Math.min(6, ui.zoom * 1.25)"><Plus :size="17" aria-hidden="true" /></button>
            <button type="button" class="tool value" aria-label="Fit to screen" title="Fit to screen" @click="ui.zoom = 1">{{ Math.round(ui.zoom * 100) }}%</button>
            <button type="button" class="tool" aria-label="Zoom out" title="Zoom out" @click="ui.zoom = Math.max(0.3, ui.zoom / 1.25)"><Minus :size="17" aria-hidden="true" /></button>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped>
.strip-zone { position: absolute; z-index: 9; inset: var(--gap) calc(var(--right) + var(--gap)) var(--gap) auto; display: flex; flex-direction: column; inline-size: var(--strip); pointer-events: none; transition: inset 300ms; }
.strip { flex: 1; display: flex; flex-direction: column; gap: 0.2rem; padding: 0.3rem; pointer-events: auto; }
.hug .strip { flex: none; }
.tool {
  position: relative; flex: none; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.2rem; inline-size: 100%; min-block-size: 2.95rem; padding: 0.2rem 0;
  border: 0; border-radius: var(--round-inside); background: none; color: var(--ink); font-size: 0.6875rem; line-height: 1.1; font-weight: 580; white-space: nowrap; cursor: pointer; transition: background-color 140ms;
}
.tool:hover, .tool[aria-pressed="true"], .tool[aria-expanded="true"] { background: white; }
.tool[aria-pressed="true"], .tool[aria-expanded="true"] { color: var(--accent-deep); box-shadow: 0 2px 8px rgb(24 52 104 / 14%); }
.tool:has(select:focus-visible) { outline: 2.5px solid var(--accent); outline-offset: 1px; }
.tool b { position: absolute; inset: 0.1rem 0.1rem auto auto; min-inline-size: 1.05rem; padding: 0.1rem 0.25rem; border-radius: 1rem; background: var(--accent); color: white; font-size: 0.625rem; line-height: 1.3; text-align: center; }
/* The menu covers its button, so the whole button opens it. */
#app .tool select { position: absolute; inset: 0; inline-size: 100%; padding: 0; opacity: 0; cursor: pointer; }
.done, .done:hover { background: var(--accent); color: white; }
.value { color: var(--accent-deep); font-variant-numeric: tabular-nums; }
.opacity { position: relative; }
.opacity-panel { position: absolute; inset: 50% calc(100% + 0.8rem) auto auto; inline-size: min(15rem, calc(100cqw - var(--strip) - 3rem)); padding: 0.8rem 1rem; border-radius: 1.1rem; background: var(--glass-solid); translate: 0 -50%; }
.zoom { display: grid; margin-block-start: auto; }
.zoom .tool { min-block-size: 2.1rem; }
.delete { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.5rem; min-block-size: 8rem; border-radius: 0.95rem; box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--alert) 45%, transparent); color: var(--alert); font-size: 0.75rem; line-height: 1.2; font-weight: 620; text-align: center; transition: background-color 140ms, color 140ms; }
.delete.over { background: var(--alert); color: white; }
.strip.deleting { background: var(--glass-solid); }

@container studio (width < 600px) or ((width < 760px) and (orientation: portrait)) {
  .strip-zone { inset: 4.4rem 0.5rem calc(var(--dock-lift) + 0.5rem) auto; justify-content: center; }
  .strip-zone.gallery { justify-content: flex-end; }
  .strip { gap: 0.1rem; padding: 0.2rem; border-radius: 1.2rem; }
  .tool { min-block-size: 2.4rem; gap: 0.1rem; }
  .tool > .name { display: none; }
  .delete span { display: none; }
}
/* An open sheet leaves little height on a small phone, where two fingers zoom anyway. */
@container studio (height < 660px) {
  .squeezed .zoom { display: none; }
  .squeezed .tool { min-block-size: 2.1rem; }
}
/* Short windows keep every button by leaving out the words under the pictures. */
@container studio (height < 430px) {
  .tool { min-block-size: 2.2rem; gap: 0.05rem; }
  .tool > .name { display: none; }
  .zoom .tool { min-block-size: 1.75rem; }
}
</style>
