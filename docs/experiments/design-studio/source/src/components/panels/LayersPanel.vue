<script setup>
import { ChevronDown, ChevronUp, Copy, Eye, EyeOff, Grid2x2, ImagePlus, Lock, LockOpen, Scissors, Trash2, Type } from 'lucide-vue-next'
import { Reorder } from 'motion-v'
import { computed, ref } from 'vue'
import { layerLabel } from '../../engine/design.js'
import { patternKinds } from '../../engine/patterns.js'
import { useAssets } from '../../stores/assets.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import { styleById } from '../../engine/styles/index.js'
import { stylePictures } from '../../style-pictures.js'
import SelectionOpacity from '../fields/SelectionOpacity.vue'
import Thumb from '../Thumb.vue'
import LayerSettings from './LayerSettings.vue'

const studio = useStudio()
const assets = useAssets()
const ui = useUi()
// The top layer comes first in the list, like most design tools.
const order = computed(() => [...studio.design.layers].reverse())
const pending = ref(null)
const shown = computed(() => pending.value ?? order.value)
function drop() {
  if (!pending.value) return
  const next = [...pending.value].reverse()
  pending.value = null
  if (next.some((layer, i) => layer.id !== studio.design.layers[i].id)) studio.change('Reorder layers', design => { design.layers = next })
}
function toggle(layer, field) {
  layer[field] = !layer[field]
  studio.record({ visible: layer.visible ? 'Show layer' : 'Hide layer', locked: layer.locked ? 'Lock layer' : 'Unlock layer' }[field])
}
async function addImage(event) {
  const [file] = event.target.files
  event.target.value = ''
  if (!file) return
  try {
    studio.place(await assets.addImage(file, file.name.replace(/\.[^.]+$/, '').slice(0, 60)))
  } catch {
    ui.toast('That file isn’t an image this browser can open. Try a PNG, JPG, or WebP.', 'bad')
  }
}
function addPattern(event) {
  studio.addPattern(event.target.value)
  event.target.value = ''
}
const thumbSource = layer => (['tile', 'image', 'design', 'mix', 'mosaic'].includes(layer.type) || (layer.type === 'style' && styleById.get(layer.style).base && !styleById.get(layer.style).backdrop) ? layer : null)
// A background shows its own colors. See-through styles use the dock picture, because alone they look empty.
const picture = layer => (['style', 'pattern'].includes(layer.type) && !thumbSource(layer) ? stylePictures[layer.style ?? layer.pattern.kind] : null)
</script>

<template>
  <div class="section">
    <div class="adders">
      <button type="button" class="chip-button" @click="studio.addText()"><Type :size="15" aria-hidden="true" /> Text</button>
      <label class="chip-button file"><ImagePlus :size="15" aria-hidden="true" /> Image<input type="file" accept="image/*" @change="addImage"></label>
      <label class="chip-button file">Pattern <ChevronDown :size="14" aria-hidden="true" />
        <select aria-label="Add a pattern layer" @change="addPattern"><option value="" /><option v-for="(kind, id) in patternKinds" :key="id" :value="id">{{ kind.name }}</option></select>
      </label>
      <button type="button" class="chip-button" :aria-pressed="ui.tool === 'cut'" @click="ui.tool = ui.tool === 'cut' ? 'move' : 'cut'"><Scissors :size="15" aria-hidden="true" /> {{ ui.tool === 'cut' ? 'Cancel cut' : 'Cut patch' }}</button>
    </div>

    <p v-if="!shown.length" class="field-hint">Nothing here yet. Choose a style or drag in an asset.</p>
    <Reorder.Group v-else as="ul" axis="y" :values="shown" class="layers" aria-label="Layers, top first" @update:values="pending = $event">
      <Reorder.Item v-for="layer in shown" :key="layer.id" :value="layer" class="layer" :class="{ on: studio.selected.includes(layer.id), off: !layer.visible }" @drag-end="drop">
        <span class="mini checker">
          <i v-if="picture(layer)" :style="picture(layer)" />
          <Thumb v-else-if="thumbSource(layer)" :source="layer" :palette="studio.design.palette" :size="72" />
          <Type v-else-if="layer.type === 'text'" :size="16" aria-hidden="true" />
          <Grid2x2 v-else :size="16" aria-hidden="true" />
        </span>
        <button type="button" class="layer-name" :aria-pressed="studio.selected.includes(layer.id)" @click="studio.select(layer.id, $event.shiftKey || $event.metaKey || $event.ctrlKey)">{{ layerLabel(layer) }}</button>
        <small v-if="layer.opacity < 1" class="field-hint">{{ Math.round(layer.opacity * 100) }}%</small>
        <button type="button" class="icon-button small" :aria-label="`${layer.visible ? 'Hide' : 'Show'} ${layerLabel(layer)}`" @click="toggle(layer, 'visible')"><Eye v-if="layer.visible" :size="15" /><EyeOff v-else :size="15" /></button>
        <button type="button" class="icon-button small" :aria-label="`${layer.locked ? 'Unlock' : 'Lock'} ${layerLabel(layer)}`" @click="toggle(layer, 'locked')"><Lock v-if="layer.locked" :size="15" /><LockOpen v-else :size="15" class="faint" /></button>
      </Reorder.Item>
    </Reorder.Group>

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
.layer:hover { background: rgb(255 255 255 / 45%); }
.layer.on { background: white; box-shadow: 0 2px 10px rgb(24 52 104 / 12%); }
.layer.off .layer-name, .layer.off .mini { opacity: 0.45; }
.mini { flex: none; display: grid; place-items: center; inline-size: 2.5rem; block-size: 2rem; border-radius: 0.6rem; overflow: clip; }
.mini :deep(canvas) { object-fit: cover; }
.mini i { inline-size: 100%; block-size: 100%; }
.layer-name { flex: 1; min-inline-size: 0; padding: 0.35rem 0.5rem; border: 0; background: none; color: inherit; font-size: 0.8125rem; font-weight: 520; text-align: start; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: inherit; }
.faint { opacity: 0.4; }
.layer-actions { display: flex; align-items: center; gap: 0.1rem; }
.layer-actions .field-hint { margin-inline-start: auto; }
</style>
