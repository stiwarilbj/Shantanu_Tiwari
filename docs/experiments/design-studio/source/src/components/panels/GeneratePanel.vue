<script setup>
import { X } from 'lucide-vue-next'
import { computed } from 'vue'
import { harmonies } from '../../engine/color.js'
import { promptPalette, readPrompt } from '../../engine/prompt.js'
import { styleById } from '../../engine/styles/index.js'
import { useStudio } from '../../stores/studio.js'
import PaletteEditor from '../fields/PaletteEditor.vue'
import SeedField from '../fields/SeedField.vue'
import SwitchField from '../fields/SwitchField.vue'

const studio = useStudio()
const draft = computed(() => studio.draft)
const suggested = computed(() => promptPalette(readPrompt(draft.value.prompt), `${draft.value.prompt.trim().toLowerCase()}/${draft.value.seed}`, draft.value.harmony))
function setOwn(on) {
  draft.value.palette = on ? [...suggested.value] : null
  studio.record(on ? 'Use my palette' : 'Use prompt colors')
}
function setHarmony(event) {
  draft.value.harmony = event.target.value
  studio.record('Change color relationship')
}
</script>

<template>
  <div class="section">
    <SeedField :model-value="draft.seed" label="Seed" hint="The same prompt and seed always make the same wallpaper." @update:model-value="studio.applySeed($event)" />
  </div>
  <div class="section">
    <h3>Pinned styles</h3>
    <p v-if="!draft.pinned.length" class="field-hint">Select styles in the sidebar to use them in every new wallpaper.</p>
    <ul v-else class="pins">
      <li v-for="id in draft.pinned" :key="id"><button type="button" class="chip-button" :aria-label="`Unpin ${styleById.get(id).name}`" @click="studio.addStyle(id)">{{ styleById.get(id).name }} <X :size="14" /></button></li>
    </ul>
  </div>
  <div class="section">
    <h3>Colors</h3>
    <SwitchField label="Use my own palette" :hint="draft.palette ? '' : 'Colors come from your prompt.'" :model-value="Boolean(draft.palette)" @update:model-value="setOwn" />
    <PaletteEditor v-if="draft.palette" :colors="draft.palette" @change="studio.applyPalette" />
    <template v-else>
      <div class="preview" aria-label="Colors from your prompt"><i v-for="color in suggested" :key="color" :style="{ background: color }" /></div>
      <label class="stack">
        <span class="field-label">Color relationship</span>
        <select :value="draft.harmony" @change="setHarmony"><option v-for="[id, name] in harmonies" :key="id" :value="id">{{ name }}</option></select>
      </label>
    </template>
  </div>
</template>

<style scoped>
.pins { display: flex; flex-wrap: wrap; gap: 0.35rem; margin: 0; padding: 0; list-style: none; }
.preview { display: flex; block-size: 2.6rem; border-radius: 0.95rem; overflow: clip; box-shadow: 0 5px 14px rgb(24 52 104 / 14%); }
.preview i { flex: 1; }
</style>
