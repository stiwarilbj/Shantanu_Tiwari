<script setup>
import { Dices, ImagePlus, Lock, LockOpen, Save, Sparkles } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { startAssetDrag } from '../../drag.js'
import { curatedPalettes, harmonies, readableOn } from '../../engine/color.js'
import { promptPalette, readPrompt } from '../../engine/prompt.js'
import { newSeed } from '../../engine/random.js'
import { paletteFromImage } from '../../palette-image.js'
import { useAssets } from '../../stores/assets.js'
import { useUi } from '../../stores/ui.js'
import SegmentedField from './SegmentedField.vue'

const props = defineProps({ colors: { type: Array, required: true } })
const emit = defineEmits(['change'])
const assets = useAssets()
const ui = useUi()
const words = ref('')
const harmony = ref('auto')
const locked = ref([])
const file = ref(null)
const tab = ref('curated')
const understood = computed(() => readPrompt(words.value).chips.filter(chip => chip.kind !== 'pattern' && chip.kind !== 'style'))

watch(() => props.colors.length, () => { locked.value = [] })
function setColor(index, color) {
  emit('change', props.colors.map((old, i) => (i === index ? color : old)), 'Edit color', `color-${index}`)
}
function toggleLock(index) {
  locked.value = locked.value.includes(index) ? locked.value.filter(other => other !== index) : [...locked.value, index]
}
function generate() {
  const keep = props.colors.slice(0, 5).map((color, i) => (locked.value.includes(i) ? color : undefined))
  emit('change', promptPalette(readPrompt(words.value), newSeed(), harmony.value, keep), 'Generate palette')
}
async function fromImage(event) {
  const [image] = event.target.files
  event.target.value = ''
  if (!image) return
  try {
    emit('change', await paletteFromImage(image), 'Palette from image')
    ui.toast('Palette taken from your image')
  } catch {
    ui.toast('That file isn’t an image this browser can open. Try a PNG or JPG.', 'bad')
  }
}
function save() {
  assets.savePalette(props.colors, words.value.trim() || 'Saved palette')
  ui.toast('Palette saved to your tray')
}
</script>

<template>
  <div class="palette-editor">
    <div class="swatches">
      <div v-for="(color, i) in colors" :key="i" class="swatch" :style="{ background: color, color: readableOn(color) }" @pointerdown="startAssetDrag($event, { kind: 'color', name: color, color }, { axis: null })">
        <input type="color" :value="color" :aria-label="`Color ${i + 1}, ${color}`" @input="setColor(i, $event.target.value)">
        <button type="button" :aria-pressed="locked.includes(i)" :aria-label="`Keep color ${i + 1} when generating`" @click="toggleLock(i)">
          <Lock v-if="locked.includes(i)" :size="13" /><LockOpen v-else :size="13" />
        </button>
      </div>
    </div>

    <div class="row">
      <label class="chip-button file"><ImagePlus :size="15" aria-hidden="true" /> From image<input ref="file" type="file" accept="image/*" @change="fromImage"></label>
      <button type="button" class="chip-button whole" title="Save these colors, or drag them onto a layer" @pointerdown="startAssetDrag($event, { kind: 'palette', name: 'Saved palette', colors: [...colors] }, { axis: null })" @click="save"><Save :size="15" aria-hidden="true" /> Save</button>
    </div>

    <SegmentedField v-model="tab" label="Palette source" hide-label :options="[['curated', 'Curated'], ['generate', 'AI Palette']]" />

    <div v-if="tab === 'curated'" class="curated">
      <button
        v-for="palette in curatedPalettes" :key="palette.name" type="button" :aria-label="`Use ${palette.name}`"
        :aria-pressed="palette.colors.join() === colors.join()" @pointerdown="startAssetDrag($event, { kind: 'palette', name: palette.name, colors: palette.colors })" @click="emit('change', palette.colors, `Palette: ${palette.name}`)">
        <span class="strip"><i v-for="color in palette.colors" :key="color" :style="{ background: color }" /></span>
        {{ palette.name }}
      </button>
    </div>
    <form v-else class="generator" @submit.prevent="generate">
      <label class="stack">
        <span class="field-label">AI Palette Generator</span>
        <input v-model="words" type="text" placeholder="Mossy forest at dusk" maxlength="120">
      </label>
      <p v-if="understood.length" class="field-hint">Reads: {{ understood.map(chip => chip.word).join(', ') }}</p>
      <p v-else class="field-hint">Describe a color, place, mood, or time of day. Lock swatches to keep them.</p>
      <label class="stack">
        <span class="field-label">Color relationship</span>
        <select v-model="harmony"><option v-for="[id, name] in harmonies" :key="id" :value="id">{{ name }}</option></select>
      </label>
      <button type="submit" class="solid-button"><Sparkles v-if="words" :size="16" aria-hidden="true" /><Dices v-else :size="16" aria-hidden="true" /> Generate palette</button>
    </form>
  </div>
</template>

<style scoped>
.palette-editor { display: grid; gap: 0.8rem; }
.swatches { display: flex; block-size: 4.2rem; border-radius: 1.1rem; overflow: clip; box-shadow: 0 6px 18px rgb(24 52 104 / 16%); }
.swatch, .whole { touch-action: none; }
.swatch { position: relative; flex: 1; transition: flex 240ms cubic-bezier(0.3, 1.2, 0.4, 1); }
.swatch:hover, .swatch:focus-within { flex: 1.5; }
.swatch input { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; opacity: 0; cursor: pointer; }
.swatch:has(input:focus-visible) { box-shadow: inset 0 0 0 3px white, inset 0 0 0 5px var(--accent); }
.swatch button {
  position: absolute; inset: auto 0 0.2rem; display: grid; place-items: center; inline-size: 1.65rem; block-size: 1.65rem; margin-inline: auto; padding: 0;
  border: 0; border-radius: 50%; background: none; color: inherit; opacity: 0.5; cursor: pointer;
}
.swatch button:hover, .swatch button[aria-pressed="true"], .swatch button:focus-visible { opacity: 1; }
.row { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.file { position: relative; }
.file input { position: absolute; inset: 0; inline-size: 100%; opacity: 0; cursor: pointer; }
.file:focus-within { outline: 2.5px solid var(--accent); outline-offset: 1px; }
.curated { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.65rem 0.6rem; }
.curated button { display: grid; gap: 0.3rem; padding: 0.3rem; border: 0; border-radius: 0.85rem; background: none; color: var(--ink-soft); font: 500 0.78rem/1.2 var(--ui); text-align: start; cursor: grab; touch-action: pan-y; }
.curated button:hover { background: rgb(255 255 255 / 55%); color: var(--ink); }
.curated button[aria-pressed="true"] { background: white; color: var(--ink); }
.strip { display: flex; block-size: 1.6rem; border-radius: 0.6rem; overflow: clip; }
.strip i { flex: 1; }
.generator { display: grid; gap: 0.7rem; }
</style>
