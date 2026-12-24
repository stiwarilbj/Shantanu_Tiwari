<script setup>
import { ChevronDown, ChevronUp, Copy, Eye, EyeOff, Grid2x2, GripVertical, ImagePlus, Lock, LockOpen, Scissors, Trash2, Type } from 'lucide-vue-next'
import { computed } from 'vue'
import { layerAsset, startAssetDrag } from '../../drag.js'
import { layerLabel } from '../../engine/design.js'
import { patternCards, patternGroups } from '../../engine/patterns.js'
import { openFiles } from '../../open-files.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import { styleById } from '../../engine/styles/index.js'
import { stylePictures } from '../../style-pictures.js'
import SelectionOpacity from '../fields/SelectionOpacity.vue'
import PatternSwatch from '../PatternSwatch.vue'
import Thumb from '../Thumb.vue'
import LayerSettings from './LayerSettings.vue'

const studio = useStudio()
const ui = useUi()
// The top layer comes first in the list, like most design tools.
const shown = computed(() => [...studio.design.layers].reverse())
// What a dragged item would do to this row
const dropping = layer => (ui.drag?.lands && ui.drag.target === `layer-${layer.id}` ? ui.drag.edge ?? 'recolor' : '')
function toggle(layer, field) {
  layer[field] = !layer[field]
  studio.record({ visible: layer.visible ? 'Show layer' : 'Hide layer', locked: layer.locked ? 'Lock layer' : 'Unlock layer' }[field])
}
function addImage(event) {
  openFiles([...event.target.files], { place: true })
  event.target.value = ''
}
function addPattern(event) {
  studio.addPattern(...event.target.value.split(':'))
  event.target.value = ''
}
const thumbSource = layer => (['tile', 'image', 'design', 'mix', 'mosaic'].includes(layer.type) || (layer.type === 'style' && styleById.get(layer.style).base && !styleById.get(layer.style).backdrop) ? layer : null)
// A background shows its own colors. See-through styles use the library picture, because alone they look empty.
const picture = layer => (layer.type === 'style' && !thumbSource(layer) ? stylePictures[layer.style] : null)
</script>

<template>
  <div class="section">
    <div class="adders">
      <button type="button" class="chip-button drags" @pointerdown="startAssetDrag($event, { kind: 'text', name: 'Text' }, { axis: null })" @click="studio.addText()"><Type :size="15" aria-hidden="true" /> Text</button>
      <label class="chip-button file drags" @pointerdown="startAssetDrag($event, { kind: 'upload', name: 'Image' }, { axis: null })"><ImagePlus :size="15" aria-hidden="true" /> Image<input type="file" accept="image/*" @change="addImage"></label>
      <label class="chip-button file">Pattern <ChevronDown :size="14" aria-hidden="true" />
        <select aria-label="Add a pattern layer" @change="addPattern"><option value="" /><optgroup v-for="[group, name] in patternGroups" :key="group" :label="name"><option v-for="card in patternCards.filter(card => card.group === group)" :key="card.variant" :value="`${card.kind}:${card.variant}`">{{ card.name }}</option></optgroup></select>
      </label>
      <button type="button" class="chip-button" :aria-pressed="ui.tool === 'cut'" @click="ui.tool = ui.tool === 'cut' ? 'move' : 'cut'"><Scissors :size="15" aria-hidden="true" /> {{ ui.tool === 'cut' ? 'Cancel cut' : 'Cut patch' }}</button>
    </div>

    <p v-if="!shown.length" class="field-hint">Nothing here yet. Choose a style or drag in an asset.</p>
    <TransitionGroup v-else tag="ul" name="row" class="layers" aria-label="Layers, top first">
      <li
        v-for="layer in shown" :key="layer.id" class="layer" :class="[dropping(layer), { on: studio.selected.includes(layer.id), off: !layer.visible, lifted: ui.drag?.asset.id === layer.id }]"
        :data-drop="`layer-${layer.id}`" @pointerdown="startAssetDrag($event, layerAsset(layer))">
        <span class="mini checker">
          <i v-if="picture(layer)" :style="picture(layer)" />
          <PatternSwatch v-else-if="layer.type === 'pattern'" :pattern="layer.pattern" :view="[250, 200]" :size="80" />
          <Thumb v-else-if="thumbSource(layer)" :source="layer" :palette="studio.design.palette" :size="72" />
          <Type v-else-if="layer.type === 'text'" :size="16" aria-hidden="true" />
          <Grid2x2 v-else :size="16" aria-hidden="true" />
        </span>
        <button type="button" class="layer-name" :aria-pressed="studio.selected.includes(layer.id)" @click="studio.select(layer.id, $event.shiftKey || $event.metaKey || $event.ctrlKey)">{{ layerLabel(layer) }}</button>
        <small v-if="layer.opacity < 1" class="field-hint">{{ Math.round(layer.opacity * 100) }}%</small>
        <button type="button" class="icon-button small" :aria-label="`${layer.visible ? 'Hide' : 'Show'} ${layerLabel(layer)}`" @click="toggle(layer, 'visible')"><Eye v-if="layer.visible" :size="15" /><EyeOff v-else :size="15" /></button>
        <button type="button" class="icon-button small" :aria-label="`${layer.locked ? 'Unlock' : 'Lock'} ${layerLabel(layer)}`" @click="toggle(layer, 'locked')"><Lock v-if="layer.locked" :size="15" /><LockOpen v-else :size="15" class="faint" /></button>
        <span class="grip" aria-hidden="true" @pointerdown.stop="startAssetDrag($event, layerAsset(layer), { axis: null })"><GripVertical :size="16" /></span>
      </li>
    </TransitionGroup>

    <div v-if="studio.selected.length" class="layer-actions">
      <template v-if="studio.layer">
        <button type="button" class="icon-button small" aria-label="Move layer up" title="Move up" @click="studio.moveLayer(studio.layer.id, 1)"><ChevronUp :size="17" /></button>
        <button type="button" class="icon-button small" aria-label="Move layer down" title="Move down" @click="studio.moveLayer(studio.layer.id, -1)"><ChevronDown :size="17" /></button>
      </template>
      <button type="button" class="icon-button small" aria-label="Duplicate" title="Duplicate (Ctrl+D)" @click="studio.duplicate()"><Copy :size="15" /></button>
      <button type="button" class="icon-button small" aria-label="Delete" title="Delete" :disabled="studio.selectedLayers.every(layer => layer.locked || (studio.mode === 'mosaic' && layer.type === 'mosaic'))" @click="studio.removeSelected()"><Trash2 :size="15" /></button>
      <span v-if="studio.selected.length > 1" class="field-hint">{{ studio.selected.length }} selected</span>
    </div>
    <SelectionOpacity v-if="studio.editableLayers.length" />
    <p v-if="studio.selectedLayers.length > studio.editableLayers.length" class="field-hint">Locked layers keep their opacity.</p>
  </div>
  <LayerSettings v-if="studio.selected.length" />
</template>

<style scoped>
.adders { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.file { position: relative; }
.file input, .file select { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; opacity: 0; cursor: pointer; }
.file:focus-within { outline: 2.5px solid var(--accent); outline-offset: 1px; }
.layers { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.2rem; margin: 0; padding: 0; list-style: none; }
.layer { position: relative; display: flex; align-items: center; gap: 0.1rem; padding: 0.3rem; border-radius: 0.95rem; cursor: grab; touch-action: pan-y; }
.drags { cursor: grab; touch-action: none; }
.row-move { transition: transform 200ms; }
.layer:hover { background: rgb(255 255 255 / 45%); }
.layer.on { background: white; box-shadow: 0 2px 10px rgb(24 52 104 / 12%); }
.layer.lifted { opacity: 0.45; }
.layer.recolor { box-shadow: 0 0 0 2.5px var(--accent); }
.layer:is(.above, .below)::after { position: absolute; inset-inline: 0.4rem; block-size: 3px; border-radius: 2px; background: var(--accent); content: ""; }
.layer.above::after { inset-block-start: -0.2rem; }
.layer.below::after { inset-block-end: -0.2rem; }
.grip { display: none; padding: 0.45rem 0.2rem; color: var(--ink-soft); touch-action: none; }
@media (pointer: coarse) { .grip { display: block; } }
@media (prefers-reduced-motion: reduce) { .row-move { transition: none; } }
.layer.off .layer-name, .layer.off .mini { opacity: 0.45; }
.mini { flex: none; display: grid; place-items: center; inline-size: 2.5rem; block-size: 2rem; border-radius: 0.6rem; overflow: clip; }
.mini :deep(canvas) { object-fit: cover; }
.mini :deep(.pale) { background: #53627c; }
.mini i { inline-size: 100%; block-size: 100%; }
.layer-name { flex: 1; min-inline-size: 0; padding: 0.35rem 0.5rem; border: 0; background: none; color: inherit; font-size: 0.8125rem; font-weight: 520; text-align: start; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: inherit; }
.faint { opacity: 0.4; }
.layer-actions { display: flex; align-items: center; gap: 0.1rem; }
.layer-actions .field-hint { margin-inline-start: auto; }
</style>
