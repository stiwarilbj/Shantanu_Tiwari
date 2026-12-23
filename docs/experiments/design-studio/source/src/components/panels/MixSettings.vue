<script setup>
import { blendModes } from '../../engine/design.js'
import SegmentedField from '../fields/SegmentedField.vue'
import SliderField from '../fields/SliderField.vue'

defineProps({ mix: { type: Object, required: true } })
const emit = defineEmits(['change'])
const set = (field, value) => emit('change', field, value)
</script>

<template>
  <div class="section">
    <h3>Combine</h3>
    <SegmentedField label="How to combine" hide-label :model-value="mix.mode" :options="[['blend', 'Cross-blend'], ['stack', 'Stack']]" @update:model-value="set('mode', $event)" />
    <template v-if="mix.mode === 'blend'">
      <SegmentedField label="Seam" :model-value="mix.shape" :options="[['linear', 'Straight'], ['radial', 'Round']]" @update:model-value="set('shape', $event)" />
      <SliderField label="Seam position" :model-value="mix.position" :factor="100" unit="%" :reset="0.5" @update:model-value="set('position', $event)" />
      <SliderField label="Feather" :model-value="mix.softness" :factor="100" unit="%" :reset="0.35" @update:model-value="set('softness', $event)" />
      <SliderField v-if="mix.shape === 'linear'" label="Seam angle" :model-value="mix.angle" :min="-180" :max="180" :step="1" unit="°" :reset="0" @update:model-value="set('angle', $event)" />
    </template>
    <SliderField label="First idea opacity" :model-value="mix.opacityA" :factor="100" unit="%" :reset="1" @update:model-value="set('opacityA', $event)" />
    <SliderField label="Second idea opacity" :model-value="mix.opacityB" :factor="100" unit="%" :reset="1" @update:model-value="set('opacityB', $event)" />
    <SegmentedField label="Blend the second idea" :model-value="mix.blend" :options="blendModes" @update:model-value="set('blend', $event)" />
  </div>
</template>
