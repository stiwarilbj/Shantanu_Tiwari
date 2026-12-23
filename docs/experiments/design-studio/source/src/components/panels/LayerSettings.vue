<script setup>
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical,
  AlignVerticalSpaceAround, Download, FoldHorizontal, FoldVertical, Save, TextAlignCenter, TextAlignEnd, TextAlignStart,
} from 'lucide-vue-next'
import { computed } from 'vue'
import { sortByLightness } from '../../engine/color.js'
import { blendModes, clone, textFonts } from '../../engine/design.js'
import { patternKinds } from '../../engine/patterns.js'
import { maskShapes } from '../../engine/shapes.js'
import { styleById, styles } from '../../engine/styles/index.js'
import { editText, textHeight } from '../../engine/text.js'
import { useAssets } from '../../stores/assets.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import ColorField from '../fields/ColorField.vue'
import SegmentedField from '../fields/SegmentedField.vue'
import SliderField from '../fields/SliderField.vue'
import SwitchField from '../fields/SwitchField.vue'
import MixSettings from './MixSettings.vue'

const studio = useStudio()
const assets = useAssets()
const ui = useUi()
const layer = computed(() => studio.layer)
const set = (field, value, label = 'Edit layer') => {
  layer.value[field] = value
  studio.record(label, `${layer.value.id}-${field}`)
}
const setIn = (group, field, value) => {
  layer.value[group][field] = value
  studio.record('Edit layer', `${layer.value.id}-${group}-${field}`)
}
const setText = (field, value) => {
  editText(layer.value, ({ text }) => { text[field] = value })
  studio.record('Edit text', `${layer.value.id}-text-${field}`)
}
const placed = computed(() => studio.selectedLayers.filter(item => !item.fill && !item.locked))
const aligns = [
  ['left', 'Align left', AlignStartVertical], ['center', 'Center horizontally', AlignCenterVertical], ['right', 'Align right', AlignEndVertical],
  ['top', 'Align top', AlignStartHorizontal], ['middle', 'Center vertically', AlignCenterHorizontal], ['bottom', 'Align bottom', AlignEndHorizontal],
]
const swatches = computed(() => sortByLightness(studio.design.palette))
function setFill(on) {
  const { design } = studio
  Object.assign(layer.value, on
    ? { fill: true, x: design.width / 2, y: design.height / 2, w: design.width, h: design.height, rotation: 0 }
    : { fill: false, w: design.width * 0.6, h: design.height * 0.6 })
  studio.record(on ? 'Fill the canvas' : 'Unpin from canvas')
}
function setSize(field, event) {
  const value = Math.min(20000, Math.max(4, Number(event.target.value) || layer.value[field]))
  const other = field === 'w' ? 'h' : 'w'
  if (['tile', 'image', 'design'].includes(layer.value.type)) layer.value[other] *= value / layer.value[field]
  if (layer.value.type !== 'text') return set(field, value, 'Resize layer')
  if (field === 'w') editText(layer.value, target => { target.w = value })
  else layer.value.h = Math.max(value, textHeight(layer.value.text, layer.value.w))
  event.target.value = Math.round(layer.value[field])
  studio.record('Resize layer', `${layer.value.id}-${field}`)
}
function savePatch() {
  assets.add('patch', { name: layer.value.name || 'Layer', layer: clone({ ...layer.value, opacity: 1, blend: 'normal', rotation: 0, fill: false }) })
  ui.toast('Layer saved to your tray')
}
</script>

<template>
  <div v-if="placed.length" class="section">
    <h3>Arrange</h3>
    <div class="aligns" role="group" aria-label="Alignment">
      <button v-for="[id, name, icon] in aligns" :key="id" type="button" class="icon-button small" :aria-label="name" :title="name" @click="studio.align(id)"><component :is="icon" :size="17" /></button>
      <button type="button" class="icon-button small" aria-label="Space evenly across" title="Space evenly across" :disabled="placed.length < 3" @click="studio.distribute('x')"><AlignHorizontalSpaceAround :size="17" /></button>
      <button type="button" class="icon-button small" aria-label="Space evenly down" title="Space evenly down" :disabled="placed.length < 3" @click="studio.distribute('y')"><AlignVerticalSpaceAround :size="17" /></button>
    </div>
    <p v-if="placed.length < 3" class="field-hint">{{ placed.length === 1 ? 'Aligns to the canvas. Shift-click another layer to line them up together.' : 'Select three or more to space them evenly.' }}</p>
  </div>

  <template v-if="layer">
    <div v-if="layer.type === 'style'" class="section">
      <h3>{{ styleById.get(layer.style).name }}</h3>
      <SliderField label="Scale" :model-value="layer.params.scale" :min="0.3" :max="3" :factor="100" unit="%" :reset="1" @update:model-value="setIn('params', 'scale', $event)" />
      <SliderField label="Strength" :model-value="layer.params.intensity" :max="2" :factor="100" unit="%" :reset="1" @update:model-value="setIn('params', 'intensity', $event)" />
      <SliderField label="Softness" :model-value="layer.params.soft" :factor="100" unit="%" :reset="0.5" @update:model-value="setIn('params', 'soft', $event)" />
      <SliderField label="Detail" :model-value="layer.params.detail" :factor="100" unit="%" :reset="0.5" @update:model-value="setIn('params', 'detail', $event)" />
      <SliderField label="Angle" :model-value="layer.params.angle" :min="-180" :max="180" :step="1" unit="°" :reset="0" @update:model-value="setIn('params', 'angle', $event)" />
    </div>

    <div v-else-if="layer.type === 'pattern'" class="section">
      <h3>{{ patternKinds[layer.pattern.kind].name }}</h3>
      <SegmentedField label="Pattern" hide-label :model-value="layer.pattern.variant" :options="patternKinds[layer.pattern.kind].variants" @update:model-value="setIn('pattern', 'variant', $event)" />
      <SliderField label="Scale" :model-value="layer.pattern.scale" :min="0.25" :max="5" :factor="100" unit="%" :reset="1" @update:model-value="setIn('pattern', 'scale', $event)" />
      <SliderField label="Spacing" :model-value="layer.pattern.spacing" :min="layer.pattern.kind === 'grain' ? 1 : 6" :max="layer.pattern.kind === 'grain' ? 8 : 240" :step="1" @update:model-value="setIn('pattern', 'spacing', $event)" />
      <SliderField :label="layer.pattern.kind === 'grain' || layer.pattern.kind === 'flutes' ? 'Strength' : 'Thickness'" :model-value="layer.pattern.weight" :min="0.2" :max="layer.pattern.kind === 'grain' || layer.pattern.kind === 'flutes' ? 2 : 24" :step="0.1" @update:model-value="setIn('pattern', 'weight', $event)" />
      <SliderField label="Rotation" :model-value="layer.pattern.rotation" :min="-180" :max="180" :step="1" unit="°" :reset="0" @update:model-value="setIn('pattern', 'rotation', $event)" />
      <ColorField v-if="layer.pattern.kind !== 'grain'" label="Color" :model-value="layer.pattern.color" @update:model-value="setIn('pattern', 'color', $event)" />
      <button type="button" class="chip-button" @click="ui.openExport({ target: `pattern:${layer.id}` })"><Download :size="15" aria-hidden="true" /> Export seamless tile</button>
    </div>

    <div v-else-if="layer.type === 'text'" class="section">
      <h3>Text</h3>
      <label class="stack"><span class="sr-only">Text</span><textarea rows="2" maxlength="600" :value="layer.text.value" @input="setText('value', $event.target.value)" /></label>
      <label class="stack"><span class="field-label">Font</span>
        <select :value="layer.text.font" @change="setText('font', $event.target.value)"><option v-for="[id, name] in textFonts" :key="id" :value="id">{{ name }}</option></select>
      </label>
      <SliderField label="Size" :model-value="layer.text.size" :min="10" :max="Math.max(600, Math.round(layer.text.size))" :step="1" @update:model-value="setText('size', $event)" />
      <SliderField v-if="layer.text.font !== 'young'" label="Weight" :model-value="layer.text.weight" :min="layer.text.font === 'josefin' ? 100 : layer.text.font === 'bricolage' ? 200 : 400" :max="layer.text.font === 'bricolage' ? 800 : 700" :step="10" @update:model-value="setText('weight', $event)" />
      <SliderField label="Letter spacing" :model-value="layer.text.spacing" :min="-0.1" :max="0.5" :factor="100" unit="%" :reset="0" @update:model-value="setText('spacing', $event)" />
      <SliderField label="Line spacing" :model-value="layer.text.leading" :min="0.7" :max="2" :factor="100" unit="%" :reset="1.1" @update:model-value="setText('leading', $event)" />
      <SegmentedField label="Alignment" :model-value="layer.text.align" :options="[['left', 'Left', TextAlignStart], ['center', 'Center', TextAlignCenter], ['right', 'Right', TextAlignEnd]]" @update:model-value="setText('align', $event)" />
      <label class="stack"><span class="field-label">Fill</span>
        <select :value="layer.text.fill ?? ''" @change="setText('fill', $event.target.value || null)"><option value="">Solid color</option><option v-for="style in styles.filter(style => style.base && !style.backdrop)" :key="style.id" :value="style.id">{{ style.name }}</option></select>
      </label>
      <template v-if="!layer.text.fill">
        <ColorField label="Color" :model-value="layer.text.color" @update:model-value="setText('color', $event)" />
        <div class="swatches"><button v-for="color in ['#ffffff', ...swatches, '#14213a']" :key="color" type="button" :style="{ background: color }" :aria-label="`Use ${color}`" @click="setText('color', color)" /></div>
      </template>
    </div>

    <MixSettings v-else-if="layer.type === 'mix'" :mix="layer.mix" @change="(field, value) => setIn('mix', field, value)" />

    <div class="section">
      <h3>Blending</h3>
      <SliderField label="Opacity" :model-value="layer.opacity" :factor="100" unit="%" :reset="1" @update:model-value="set('opacity', $event)" />
      <SegmentedField label="Blend mode" :model-value="layer.blend" :options="blendModes" @update:model-value="set('blend', $event, 'Change blend mode')" />
    </div>
    <div class="section">
      <h3>Shape</h3>
      <SwitchField v-if="layer.type !== 'text' && layer.type !== 'mosaic'" label="Fill the whole canvas" :model-value="layer.fill" @update:model-value="setFill" />
      <SegmentedField label="Mask" :model-value="layer.mask" :options="maskShapes" @update:model-value="set('mask', $event, 'Change mask')" />
      <SliderField label="Feathered edge" :model-value="layer.feather" :factor="100" unit="%" :reset="0" @update:model-value="set('feather', $event)" />
      <template v-if="!layer.fill">
        <SliderField label="Rotation" :model-value="layer.rotation" :min="-180" :max="180" :step="1" unit="°" :reset="0" @update:model-value="set('rotation', $event, 'Rotate layer')" />
        <div class="sides">
          <label class="stack"><span class="field-label">Width</span><input type="number" :value="Math.round(layer.w)" min="4" @change="setSize('w', $event)"></label>
          <label class="stack"><span class="field-label">Height</span><input type="number" :value="Math.round(layer.h)" min="4" @change="setSize('h', $event)"></label>
        </div>
      </template>
      <div class="actions">
        <template v-if="layer.type !== 'text' && layer.type !== 'mosaic'">
          <button type="button" class="chip-button" @click="studio.slice('vertical')"><FoldHorizontal :size="15" aria-hidden="true" /> Slice across</button>
          <button type="button" class="chip-button" @click="studio.slice('horizontal')"><FoldVertical :size="15" aria-hidden="true" /> Slice down</button>
        </template>
        <button v-if="layer.crop && layer.type !== 'design'" type="button" class="chip-button" @click="studio.uncropLayer()">Remove crop</button>
        <button v-if="layer.type !== 'mosaic'" type="button" class="chip-button" @click="savePatch"><Save :size="15" aria-hidden="true" /> Save to tray</button>
        <button type="button" class="chip-button" @click="ui.openExport({ target: `layer:${layer.id}` })"><Download :size="15" aria-hidden="true" /> Export layer</button>
      </div>
    </div>
  </template>
</template>

<style scoped>
.aligns { display: flex; flex-wrap: wrap; gap: 0.1rem; }
.sides { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }
.actions, .swatches { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.swatches button { inline-size: 1.7rem; block-size: 1.7rem; padding: 0; border: 0; border-radius: 50%; box-shadow: 0 0 0 2px white, 0 2px 6px rgb(14 28 60 / 25%); cursor: pointer; }
</style>
