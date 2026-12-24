<script setup>
import { computed } from 'vue'
import { harmonies } from '../../engine/color.js'
import { promptPalette, readPrompt } from '../../engine/prompt.js'
import { useStudio } from '../../stores/studio.js'
import PaletteEditor from '../fields/PaletteEditor.vue'
import SeedField from '../fields/SeedField.vue'
import SwitchField from '../fields/SwitchField.vue'

const studio = useStudio()
const draft = computed(() => studio.draft)
const suggested = computed(() => promptPalette(readPrompt(draft.value.prompt), `${draft.value.prompt.trim().toLowerCase()}/${draft.value.seed}`, draft.value.harmony))
function setOwn(on) {
  if (on) studio.applyPalette(suggested.value, 'Use my palette')
  else studio.usePromptColors()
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
    <p class="field-hint">{{ draft.pinned.length ? 'New wallpapers will use the styles under your prompt. Drag one away to unpin it.' : 'Drag up to four styles onto the prompt, or select them in the sidebar, to use them in every new wallpaper.' }}</p>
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
.preview { display: flex; block-size: 2.6rem; border-radius: 0.95rem; overflow: clip; box-shadow: 0 5px 14px rgb(24 52 104 / 14%); }
.preview i { flex: 1; }
</style>
