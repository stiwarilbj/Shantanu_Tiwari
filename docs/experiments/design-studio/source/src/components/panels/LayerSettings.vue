<script setup>
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical,
  AlignVerticalSpaceAround, Download, FoldHorizontal, FoldVertical, Save, TextAlignCenter, TextAlignEnd, TextAlignStart,
} from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { sortByLightness } from '../../engine/color.js'
import { blendModes, layerTones, textFonts } from '../../engine/design.js'
import { patternKinds, patternName, usesAccent } from '../../engine/patterns.js'
import { layerPalette } from '../../engine/recolor.js'
import { maskShapes } from '../../engine/shapes.js'
import { adapts, styleById, styles } from '../../engine/styles/index.js'
import { editText, textHeight } from '../../engine/text.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import ColorField from '../fields/ColorField.vue'
import PaletteEditor from '../fields/PaletteEditor.vue'
import SegmentedField from '../fields/SegmentedField.vue'
import SliderField from '../fields/SliderField.vue'
import SwitchField from '../fields/SwitchField.vue'
import MixSettings from './MixSettings.vue'

const studio = useStudio()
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
/** A picked color stays, so the pattern stops choosing its own. */
const setInk = (field, value) => {
  delete layer.value.pattern.auto
  setIn('pattern', field, value)
}
function setVariant(variant) {
  const { pattern, name } = layer.value
  if (name === patternName(pattern)) layer.value.name = patternName({ ...pattern, variant })
  setIn('pattern', 'variant', variant)
}
function setTone(tone) {
  // Screen can only brighten, so on a pale canvas it would hide the darker look.
  if (layer.value.blend === 'screen') layer.value.blend = 'normal'
  set('tone', tone, 'Change what it shows up on')
}
const showColors = ref(false)
const colors = computed(() => (studio.mode === 'mosaic' && layer.value.type === 'mosaic' ? null : layerPalette(layer.value, studio.design.palette)))
const recolor = (next, _, key) => studio.recolorLayer(layer.value.id, next, key)
const placed = computed(() => studio.selectedLayers.filter(item => !item.fill && !item.locked))
const aligns = [
  ['left', 'Align left', AlignStartVertical], ['center', 'Center horizontally', AlignCenterVertical], ['right', 'Align right', AlignEndVertical],
  ['top', 'Align top', AlignStartHorizontal], ['middle', 'Center vertically', AlignCenterHorizontal], ['bottom', 'Align bottom', AlignEndHorizontal],
]
const swatches = computed(() => sortByLightness(studio.design.palette))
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
function saveLayer() {
  studio.saveLayer(layer.value)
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
    <div v-if="studio.placedMosaic" class="section">
      <SegmentedField label="Mosaic sizing" :model-value="layer.sizing" :options="[['fit', 'Fit'], ['fill', 'Fill'], ['stretch', 'Stretch']]" @update:model-value="studio.setSizing" />
    </div>
    <div v-else-if="layer.type === 'style'" class="section">
      <h3>{{ styleById.get(layer.style).name }}</h3>
      <SegmentedField v-if="adapts(styleById.get(layer.style)) && !styleById.get(layer.style).base" label="Show up on" :model-value="layer.tone" :options="layerTones" @update:model-value="setTone" />
      <SliderField label="Scale" :model-value="layer.params.scale" :min="0.3" :max="3" :factor="100" unit="%" :reset="1" @update:model-value="setIn('params', 'scale', $event)" />
      <SliderField label="Strength" :model-value="layer.params.intensity" :max="2" :factor="100" unit="%" :reset="1" @update:model-value="setIn('params', 'intensity', $event)" />
      <SliderField label="Softness" :model-value="layer.params.soft" :factor="100" unit="%" :reset="0.5" @update:model-value="setIn('params', 'soft', $event)" />
      <SliderField label="Detail" :model-value="layer.params.detail" :factor="100" unit="%" :reset="0.5" @update:model-value="setIn('params', 'detail', $event)" />
      <SliderField label="Angle" :model-value="layer.params.angle" :min="-180" :max="180" :step="1" unit="°" :reset="0" @update:model-value="setIn('params', 'angle', $event)" />
    </div>

    <div v-else-if="layer.type === 'pattern'" class="section">
      <h3>{{ patternKinds[layer.pattern.kind].name }}</h3>
      <SegmentedField label="Pattern" hide-label :model-value="layer.pattern.variant" :options="patternKinds[layer.pattern.kind].variants" @update:model-value="setVariant" />
      <SliderField label="Scale" :model-value="layer.pattern.scale" :min="0.25" :max="5" :factor="100" unit="%" :reset="1" @update:model-value="setIn('pattern', 'scale', $event)" />
      <SliderField label="Spacing" :model-value="layer.pattern.spacing" :min="layer.pattern.kind === 'grain' ? 1 : 6" :max="layer.pattern.kind === 'grain' ? 8 : 240" :step="1" @update:model-value="setIn('pattern', 'spacing', $event)" />
      <SliderField :label="layer.pattern.kind === 'grain' || layer.pattern.kind === 'flutes' ? 'Strength' : 'Thickness'" :model-value="layer.pattern.weight" :min="0.2" :max="layer.pattern.kind === 'grain' || layer.pattern.kind === 'flutes' ? 2 : 24" :step="0.1" @update:model-value="setIn('pattern', 'weight', $event)" />
      <SliderField label="Rotation" :model-value="layer.pattern.rotation" :min="-180" :max="180" :step="1" unit="°" :reset="0" @update:model-value="setIn('pattern', 'rotation', $event)" />
      <template v-if="layer.pattern.kind !== 'grain'">
        <SwitchField label="Match what is under it" :hint="layer.pattern.auto ? 'Picks colors from your palette that show up.' : ''" :model-value="Boolean(layer.pattern.auto)" @update:model-value="setIn('pattern', 'auto', $event)" />
        <ColorField label="Color" :model-value="layer.pattern.color" @update:model-value="setInk('color', $event)" />
        <ColorField v-if="usesAccent(layer.pattern)" label="Second color" :model-value="layer.pattern.accent ?? layer.pattern.color" @update:model-value="setInk('accent', $event)" />
      </template>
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

    <div v-if="colors && layer.type === 'style'" class="section">
      <h3>Colors</h3>
      <SwitchField label="Own colors" :hint="layer.palette ? '' : 'This layer follows the colors of the design.'" :model-value="Boolean(layer.palette)" @update:model-value="$event ? recolor(studio.design.palette) : studio.clearColors(layer.id)" />
      <PaletteEditor v-if="layer.palette" :colors="layer.palette" @change="recolor" />
    </div>
    <details v-else-if="colors" class="section" :open="showColors" @toggle="showColors = $event.target.open">
      <summary>Colors</summary>
      <PaletteEditor v-if="showColors" :colors="colors" @change="recolor" />
    </details>

    <div class="section">
      <h3>Blending</h3>
      <SegmentedField label="Blend mode" :model-value="layer.blend" :options="blendModes" @update:model-value="set('blend', $event, 'Change blend mode')" />
    </div>
    <div class="section">
      <h3>Shape</h3>
      <SwitchField v-if="layer.type !== 'text' && (layer.type !== 'mosaic' || studio.placedMosaic)" label="Fill the whole canvas" :model-value="layer.fill" @update:model-value="studio.setFill" />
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
        <button v-if="studio.mode !== 'mosaic' || layer.type !== 'mosaic'" type="button" class="chip-button" @click="saveLayer"><Save :size="15" aria-hidden="true" /> Save to tray</button>
        <button type="button" class="chip-button" @click="ui.openExport({ target: `layer:${layer.id}` })"><Download :size="15" aria-hidden="true" /> Export layer</button>
      </div>
    </div>
  </template>
</template>

<style scoped>
summary { font-weight: 600; cursor: pointer; }
.aligns { display: flex; flex-wrap: wrap; gap: 0.1rem; }
.sides { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }
.actions, .swatches { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.swatches button { inline-size: 1.7rem; block-size: 1.7rem; padding: 0; border: 0; border-radius: 50%; box-shadow: 0 0 0 2px white, 0 2px 6px rgb(14 28 60 / 25%); cursor: pointer; }
</style>
