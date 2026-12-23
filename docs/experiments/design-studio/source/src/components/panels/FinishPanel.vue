<script setup>
import { usePreferredReducedMotion } from '@vueuse/core'
import { Plus, RotateCcw, Trash2 } from 'lucide-vue-next'
import { computed } from 'vue'
import { isNeutral } from '../../engine/gl.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import SegmentedField from '../fields/SegmentedField.vue'
import SliderField from '../fields/SliderField.vue'
import SwitchField from '../fields/SwitchField.vue'

const studio = useStudio()
const ui = useUi()
const reducedMotion = usePreferredReducedMotion()
const design = computed(() => studio.design)
const mesh = computed(() => design.value.layers.some(layer => layer.style === 'mesh-gradients'))
const setLight = (field, value) => studio.change('Adjust light', target => { target.light[field] = value }, `light-${field}`)
const setMotion = (field, value) => studio.change('Adjust motion', target => { target.motion[field] = value }, `motion-${field}`)
const setFinish = (field, value) => studio.change('Adjust finishing', target => { target.finishing[field] = value }, `finish-${field}`)
const finishing = [['hue', 'Hue', -180, 180, '°'], ['saturation', 'Saturation', -100, 100, ''], ['contrast', 'Contrast', -100, 100, ''], ['temperature', 'Temperature', -100, 100, '']]
const nodeColor = node => node.color ?? design.value.palette[node.index % design.value.palette.length]
function addNode() {
  studio.change('Add color node', target => target.nodes.push({ x: 0.5, y: 0.3 + 0.4 * ((target.nodes.length * 0.37) % 1), index: target.nodes.length % target.palette.length, color: null }))
}
</script>

<template>
  <div class="section">
    <h3>Light</h3>
    <SwitchField label="Light source" hint="Drag the orb to move highlights, beams, and refraction." :model-value="design.light.on" @update:model-value="setLight('on', $event)" />
    <SliderField label="Brightness" :model-value="design.light.intensity" :max="2" :factor="100" unit="%" :reset="1" :disabled="!design.light.on" @update:model-value="setLight('intensity', $event)" />
    <SwitchField v-model="ui.showLight" label="Show the orb" />
  </div>
  <div v-if="mesh" class="section">
    <h3>Mesh color nodes</h3>
    <ul class="nodes">
      <li v-for="(node, i) in design.nodes" :key="i">
        <label :style="{ background: nodeColor(node) }"><input type="color" :value="nodeColor(node)" :aria-label="`Node ${i + 1} color`" @input="studio.change('Change node color', target => { target.nodes[i].color = $event.target.value }, `node-${i}`)"></label>
        <button v-if="design.nodes.length > 2" type="button" class="icon-button small" :aria-label="`Remove node ${i + 1}`" @click="studio.change('Remove color node', target => target.nodes.splice(i, 1))"><Trash2 :size="14" /></button>
      </li>
      <li v-if="design.nodes.length < 8"><button type="button" class="icon-button add" aria-label="Add color node" @click="addNode"><Plus :size="17" /></button></li>
    </ul>
    <SwitchField v-model="ui.showNodes" label="Show nodes on the artwork" />
  </div>
  <div class="section">
    <h3>Motion</h3>
    <SwitchField
      label="Ambient Motion" :hint="reducedMotion === 'reduce' ? 'Your device asks for less motion, so cursor tilt stays off.' : 'Moves flows, particles, and glows in a seamless loop.'"
      :model-value="design.motion.on" @update:model-value="setMotion('on', $event)" />
    <template v-if="design.motion.on">
      <SliderField label="Speed" :model-value="design.motion.speed" :min="0.1" :max="3" :step="0.1" unit="×" :reset="1" @update:model-value="setMotion('speed', $event)" />
      <SliderField label="Cursor tilt" :model-value="design.motion.parallax" :factor="100" unit="%" :reset="0.5" @update:model-value="setMotion('parallax', $event)" />
    </template>
  </div>
  <div class="section">
    <div class="title-row">
      <h3>Finishing</h3>
      <button v-if="!isNeutral(design.finishing)" type="button" class="chip-button" @click="studio.change('Reset finishing', target => { target.finishing = { hue: 0, saturation: 0, contrast: 0, temperature: 0 } })"><RotateCcw :size="14" aria-hidden="true" /> Reset</button>
    </div>
    <SliderField v-for="[id, name, min, max, unit] in finishing" :key="id" :label="name" :model-value="design.finishing[id]" :min="min" :max="max" :step="1" :unit="unit" :reset="0" @update:model-value="setFinish(id, $event)" />
  </div>
  <div class="section">
    <h3>Preview</h3>
    <SegmentedField v-model="ui.safeZone" label="Safe zones" :options="[['none', 'Off'], ['phone', 'Lock screen'], ['desktop', 'Desktop']]" />
    <SwitchField v-model="ui.snapping" label="Snap to guides" hint="Hold Alt while dragging to skip it once." />
  </div>
</template>

<style scoped>
.title-row { display: flex; align-items: center; justify-content: space-between; min-block-size: 2rem; }
.nodes { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0; padding: 0; list-style: none; }
.nodes li { display: grid; justify-items: center; }
.nodes label { position: relative; inline-size: 2.1rem; block-size: 2.1rem; border-radius: 50%; box-shadow: 0 0 0 2.5px white, 0 2px 8px rgb(14 28 60 / 30%); }
.nodes label:focus-within { outline: 2.5px solid var(--accent); outline-offset: 4px; }
.nodes input { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; opacity: 0; cursor: pointer; }
.add { background: rgb(255 255 255 / 60%); }
</style>
