<script setup>
import { useEventListener } from '@vueuse/core'
import { ArrowLeftRight, Blend, Sparkles, Type } from 'lucide-vue-next'
import { computed, reactive, ref } from 'vue'
import { layerAsset } from '../../drag.js'
import { addedStyle, clone, createText, defaultMix, patchDesign } from '../../engine/design.js'
import { addedPattern } from '../../engine/ink.js'
import { patternCards } from '../../engine/patterns.js'
import { composeWallpaper } from '../../engine/prompt.js'
import { styles } from '../../engine/styles/index.js'
import { newSeed } from '../../engine/random.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import { useTray } from '../../tray.js'
import PatternSwatch from '../PatternSwatch.vue'
import Thumb from '../Thumb.vue'
import MixSettings from './MixSettings.vue'

const studio = useStudio()
const ui = useUi()
const tray = useTray()
const slots = reactive({ a: { words: '', source: null }, b: { words: '', source: null } })
const settings = reactive({ ...defaultMix })
const choosing = ref('a')
const choices = computed(() => [
  ...[...studio.design.layers].reverse().map(layer => layerAsset(layer)),
  ...tray.value.filter(section => section.id !== 'palettes').flatMap(section => section.items),
])
const ready = computed(() => slots.a.source && slots.b.source)
const ratio = computed(() => studio.design.width / studio.design.height)
const preview = computed(() => ready.value && { type: 'mix', seed: studio.design.seed, mix: { ...settings, a: slots.a.source, b: slots.b.source } })

/** Anything from the library or the canvas can be one side of a mix. */
function toSource(asset) {
  if (asset.kind === 'style') return addedStyle(studio.design, asset.id)
  if (asset.kind === 'pattern') return addedPattern(studio.design, asset.pattern, asset.variant, [studio.design.background ?? '#ffffff'])
  if (asset.kind === 'text') return { type: 'text', name: 'Text', text: { ...createText(), color: studio.design.palette[0], size: Math.round(studio.design.width * 0.12) } }
  // A simple layer mixes as itself. Anything cropped, shaped, or placed goes in as a small picture of its own.
  if (asset.kind === 'layer' && ['style', 'pattern'].includes(asset.layer.type) && !asset.layer.crop && asset.layer.mask === 'none') return clone(asset.layer)
  if (asset.kind === 'layer') return { type: 'design', design: patchDesign(asset.layer, asset.name, studio.design), name: asset.name }
  if (asset.kind === 'tile') return { type: 'tile', tile: clone(asset.tile), name: asset.name }
  if (asset.kind === 'image') return { type: 'image', assetId: asset.id, name: asset.name }
  // As a design of its own, a patch keeps its crop, shape, and proportions inside the mix.
  if (asset.kind === 'patch') return { type: 'design', design: patchDesign(asset.layer, asset.name, studio.design), name: asset.name }
  if (asset.design) return { type: 'design', design: clone(asset.design), name: asset.name ?? asset.design.name }
  return null
}
function put(slot, asset) {
  const source = toSource(asset)
  if (!source) return ui.toast('That can’t be mixed. Try a style, pattern, tile, or layer.', 'bad')
  slots[slot].source = source
  choosing.value = slot === 'a' ? 'b' : 'a'
}
function pickLook(slot, value) {
  const [pattern, variant] = value.split(':')
  put(slot, variant ? { kind: 'pattern', pattern, variant } : { kind: 'style', id: value })
}
function imagine(slot) {
  const { width, height } = studio.design
  const design = composeWallpaper({ prompt: slots[slot].words, seed: newSeed(), width, height })
  slots[slot].source = { type: 'design', design, name: design.name }
}
function swap() {
  [slots.a, slots.b] = [slots.b, slots.a]
}
function add() {
  studio.addMix(slots.a.source, slots.b.source, settings)
  ui.tab.canvas = 'layers'
}
useEventListener(window, 'mix-drop', event => put(event.detail.slot, event.detail.asset))
</script>

<template>
  <div class="section">
    <h3>Dual-Concept Mixer</h3>
    <p class="field-hint">Describe two ideas, or drag in styles, patterns, tiles, and layers. Then stack them or fade one into the other.</p>
    <div class="slots">
      <form v-for="(slot, id) in slots" :key="id" class="slot" @submit.prevent="imagine(id)">
        <button type="button" class="picture" :data-drop="`mix-${id}`" :aria-pressed="choosing === id" :aria-label="`${id === 'a' ? 'First' : 'Second'} idea${slot.source ? `: ${slot.source.name}` : ', empty'}`" @click="choosing = id">
          <Thumb v-if="slot.source" :source="slot.source" :palette="studio.design.palette" :ratio="ratio" :size="260" />
          <span v-else>{{ id === 'a' ? 'First idea' : 'Second idea' }}</span>
        </button>
        <select :aria-label="id === 'a' ? 'First style' : 'Second style'" :value="slot.source?.style ?? (slot.source?.pattern ? `${slot.source.pattern.kind}:${slot.source.pattern.variant}` : '')" @change="pickLook(id, $event.target.value)">
          <option value="" disabled>Pick a style</option>
          <optgroup label="Styles"><option v-for="style in styles" :key="style.id" :value="style.id">{{ style.name }}</option></optgroup>
          <optgroup label="Patterns"><option v-for="card in patternCards" :key="card.variant" :value="`${card.kind}:${card.variant}`">{{ card.name }}</option></optgroup>
        </select>
        <span class="prompt">
          <input v-model="slot.words" type="text" maxlength="200" :aria-label="`${id === 'a' ? 'First' : 'Second'} idea prompt`" :placeholder="id === 'a' ? 'Stormy ocean' : 'Golden sunset'">
          <button type="submit" class="icon-button small" :aria-label="`Create the ${id === 'a' ? 'first' : 'second'} idea`"><Sparkles :size="16" /></button>
        </span>
      </form>
    </div>
    <button type="button" class="chip-button" :disabled="!ready" @click="swap"><ArrowLeftRight :size="15" aria-hidden="true" /> Swap ideas</button>
    <div v-if="choices.length" class="stack">
      <span class="field-label">Pick the {{ choosing === 'a' ? 'first' : 'second' }} idea from your layers and tray</span>
      <div class="choices">
        <button v-for="item in choices" :key="item.id" type="button" :aria-label="`Use ${item.name}`" :title="item.name" @click="put(choosing, item)">
          <Thumb v-if="item.kind === 'tile'" :tile="item.tile" :size="96" />
          <Thumb v-else-if="item.kind === 'image'" :source="{ type: 'image', assetId: item.id }" :size="96" />
          <PatternSwatch v-else-if="item.layer?.type === 'pattern'" class="checker" :pattern="item.layer.pattern" :view="[250, 250]" :size="110" />
          <span v-else-if="item.layer?.type === 'text'" class="words"><Type :size="20" aria-hidden="true" /></span>
          <Thumb v-else-if="item.layer" :palette="studio.design.palette" :source="item.layer" :ratio="item.layer.w / item.layer.h" :size="140" />
          <Thumb v-else :design="item.design" :size="140" />
        </button>
      </div>
    </div>
  </div>
  <template v-if="ready">
    <div class="result"><Thumb :source="preview" :palette="studio.design.palette" :ratio="ratio" :size="560" label="Preview of the mix" /></div>
    <MixSettings :mix="settings" @change="(field, value) => { settings[field] = value }" />
    <button type="button" class="solid-button" @click="add"><Blend :size="16" aria-hidden="true" /> Add mix to canvas</button>
  </template>
</template>

<style scoped>
.slots { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }
.slot { display: grid; gap: 0.4rem; min-inline-size: 0; }
.picture { display: grid; place-items: center; block-size: 5.5rem; padding: 0; border: 0; border-radius: 1.1rem; background: rgb(255 255 255 / 55%); color: var(--ink-soft); font-size: 0.8rem; font-weight: 550; overflow: clip; cursor: pointer; }
.picture[aria-pressed="true"] { outline: 2.5px solid var(--accent); outline-offset: 1px; }
.picture :deep(canvas) { object-fit: cover; }
.prompt { position: relative; display: flex; }
.prompt input { inline-size: 100%; padding: 0.5rem 2.1rem 0.5rem 0.65rem; font-size: 0.8125rem !important; }
.prompt button { position: absolute; inset: 0 0.1rem 0 auto; margin-block: auto; }
.choices { display: flex; gap: 0.4rem; margin-inline: -0.3rem; padding: 0.3rem; overflow: auto hidden; scrollbar-width: thin; }
.choices button { flex: none; inline-size: 3.4rem; block-size: 3.4rem; padding: 0; border: 0; border-radius: 0.8rem; background: none; overflow: clip; cursor: pointer; }
.words { display: grid; place-items: center; block-size: 100%; background: rgb(255 255 255 / 70%); color: var(--ink); }
.choices :deep(canvas) { object-fit: cover; }
.result { border-radius: 1.2rem; overflow: clip; box-shadow: 0 8px 24px rgb(24 52 104 / 18%); }
.result :deep(canvas) { block-size: auto; }
</style>
