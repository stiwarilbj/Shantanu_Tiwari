<script setup>
import { FileJson, Folder, FolderOpen } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { slug, textBlob } from '../../export/files.js'
import { useJob } from '../../export/job.js'
import { packTiles, stylePack } from '../../export/pack.js'
import { recipeFor } from '../../export/recipe.js'
import { openFiles } from '../../open-files.js'
import { useAssets } from '../../stores/assets.js'
import { useStudio } from '../../stores/studio.js'
import SegmentedField from '../fields/SegmentedField.vue'
import JobButton from './JobButton.vue'

const props = defineProps({ design: { type: Object, required: true } })
const emit = defineEmits(['close'])
const studio = useStudio()
const assets = useAssets()
const { job, run, cancel } = useJob()
const size = ref('4k')
const tiles = computed(() => packTiles(props.design, studio))
const layers = computed(() => props.design.layers.filter(layer => layer.visible && layer.opacity > 0).length)
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`
const folders = computed(() => [
  ['Wallpapers', 'Desktop 16:9, ultrawide 21:9, mobile 9:16, and square 1:1'],
  ['Individual_Tiles', `${{ kept: `${plural(tiles.value.keys.length, 'locked or chosen tile')}`, all: `All ${tiles.value.keys.length} tiles`, matching: `${tiles.value.keys.length} new tiles in this design’s colors` }[tiles.value.source]} and the poster`],
  ['Separated_Layers', `${plural(layers.value, 'transparent PNG')} for Figma, Photoshop, or Canva`],
  ['Color_Palettes', 'Swatch card, CSS, Tailwind, JSON tokens, and .ase'],
  ['Project_Recipe', 'A file that opens this design here again, layers and all'],
])
const save = () => run(progress => stylePack(props.design, { studio, assets, large: size.value === '4k', ...progress }))
const saveRecipe = () => run(async () => ({ blob: textBlob(JSON.stringify(await recipeFor(props.design), null, 2), 'application/json'), name: `${slug(props.design.name)}-recipe.json` }))
async function open(event) {
  await openFiles([...event.target.files])
  emit('close')
}
</script>

<template>
  <ul class="folders" aria-label="What is in the folder">
    <li v-for="[name, about] in folders" :key="name"><Folder :size="20" aria-hidden="true" /><span><b>{{ name }}</b><span class="field-hint">{{ about }}</span></span></li>
  </ul>
  <SegmentedField v-model="size" label="Wallpaper size" :options="[['2k', '2K'], ['4k', '4K']]" />
  <JobButton :job="job" steps label="Download Style Pack" @start="save" @cancel="cancel" />
  <div class="stack recipe">
    <h3>Recipe</h3>
    <p class="field-hint">Opening a recipe or a Style Pack brings back every layer, seed, and setting so you can keep editing.</p>
    <div class="row">
      <button type="button" class="chip-button" :disabled="job.running" @click="saveRecipe"><FileJson :size="15" aria-hidden="true" /> Download recipe</button>
      <label class="chip-button file"><FolderOpen :size="15" aria-hidden="true" /> Open recipe<input type="file" accept=".json,.zip,application/json,application/zip" @change="open"></label>
    </div>
  </div>
</template>

<style scoped>
.folders { display: grid; gap: 0.75rem; margin: 0; padding: 0; list-style: none; }
.folders li { display: grid; grid-template-columns: auto 1fr; gap: 0.7rem; align-items: start; }
.folders svg { margin-block-start: 0.1rem; color: var(--accent); }
.folders b { display: block; font-weight: 600; }
.recipe { margin-block-start: 0.6rem; }
.row { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.file { position: relative; }
.file input { position: absolute; inset: 0; inline-size: 100%; opacity: 0; cursor: pointer; }
.file:focus-within { outline: 2.5px solid var(--accent); outline-offset: 1px; }
</style>
