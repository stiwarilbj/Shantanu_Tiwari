<script setup>
import { ref } from 'vue'
import { sortByLightness } from '../../engine/color.js'
import { useStudio } from '../../stores/studio.js'
import ColorField from '../fields/ColorField.vue'
import PaletteEditor from '../fields/PaletteEditor.vue'
import SeedField from '../fields/SeedField.vue'
import SliderField from '../fields/SliderField.vue'
import SwitchField from '../fields/SwitchField.vue'

const studio = useStudio()
const sizes = [
  ['1920x1080', 'Desktop, 16:9'], ['1080x1920', 'Phone, 9:16'], ['1440x1440', 'Square, 1:1'], ['2520x1080', 'Ultrawide, 21:9'],
  ['1536x2048', 'Tablet, 3:4'], ['1080x1350', 'Post, 4:5'], ['1500x500', 'Banner, 3:1'],
]
const custom = ref(false)
const current = () => `${Math.round(studio.design.width)}x${Math.round(studio.design.height)}`
function resize(event) {
  if (event.target.value === 'custom') { custom.value = true; return }
  custom.value = false
  studio.resizeCanvas(...event.target.value.split('x').map(Number))
}
function setSide(side, event) {
  const value = Math.round(Math.min(8000, Math.max(64, Number(event.target.value) || studio.design[side])))
  event.target.value = value
  studio.resizeCanvas(side === 'width' ? value : studio.design.width, side === 'height' ? value : studio.design.height)
}
function rename(event) {
  const name = event.target.value.trim()
  if (name) studio.change('Rename design', design => { design.name = name })
  event.target.value = studio.design.name
}
</script>

<template>
  <div class="section">
    <label class="stack"><span class="field-label">Name</span><input type="text" :value="studio.design.name" maxlength="80" @change="rename" @keydown.enter="$event.target.blur()"></label>
    <label class="stack">
      <span class="field-label">Canvas size</span>
      <select :value="!custom && sizes.some(([id]) => id === current()) ? current() : 'custom'" @change="resize">
        <option v-for="[id, name] in sizes" :key="id" :value="id">{{ name }}</option>
        <option value="custom">Custom</option>
      </select>
    </label>
    <div v-if="custom || !sizes.some(([id]) => id === current())" class="sides">
      <label class="stack"><span class="field-label">Width</span><input type="number" min="64" max="8000" :value="Math.round(studio.design.width)" @change="setSide('width', $event)"></label>
      <label class="stack"><span class="field-label">Height</span><input type="number" min="64" max="8000" :value="Math.round(studio.design.height)" @change="setSide('height', $event)"></label>
    </div>
    <SwitchField label="Background color" :model-value="Boolean(studio.design.background)" @update:model-value="on => studio.change('Change background', design => { design.background = on ? sortByLightness(design.palette).at(-1) : null })" />
    <ColorField v-if="studio.design.background" label="Color" :model-value="studio.design.background" @update:model-value="color => studio.change('Change background', design => { design.background = color }, 'background')" />
    <SliderField v-if="studio.design.background" label="Background opacity" :model-value="studio.design.backgroundOpacity ?? 1" :factor="100" unit="%" :reset="1" @update:model-value="value => studio.change('Change background opacity', design => { design.backgroundOpacity = value }, 'background-opacity')" />
  </div>
  <div class="section">
    <SeedField :model-value="studio.design.seed" hint="Reshapes every style in this design." @update:model-value="studio.applySeed($event)" />
  </div>
  <div class="section">
    <h3>Colors</h3>
    <PaletteEditor :colors="studio.design.palette" @change="studio.applyPalette" />
  </div>
</template>

<style scoped>
.sides { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }
</style>
