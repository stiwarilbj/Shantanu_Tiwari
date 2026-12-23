<script setup>
import { Check } from 'lucide-vue-next'
import { computed, reactive, ref } from 'vue'
import { useJob } from '../../export/job.js'
import { bundlePack, kitPack, kits } from '../../export/pack.js'
import { useAssets } from '../../stores/assets.js'
import { useStudio } from '../../stores/studio.js'
import { useTray } from '../../tray.js'
import SegmentedField from '../fields/SegmentedField.vue'
import SwitchField from '../fields/SwitchField.vue'
import Thumb from '../Thumb.vue'
import JobButton from './JobButton.vue'

const props = defineProps({ design: { type: Object, required: true }, picked: { type: Array, default: () => [] } })
const studio = useStudio()
const assets = useAssets()
const { job, run, cancel } = useJob()
const tray = useTray()
const kit = ref('device')
const chosen = ref([...props.picked])
const options = reactive({ format: 'png', longest: 3840, palettes: true, recipes: true })
const items = computed(() => tray.value.filter(section => ['tiles', 'wallpapers', 'canvases', 'patches'].includes(section.id)).flatMap(section => section.items))
const ready = computed(() => items.value.filter(item => chosen.value.includes(item.id)))
const toggle = id => { chosen.value = chosen.value.includes(id) ? chosen.value.filter(other => other !== id) : [...chosen.value, id] }
const working = ref('')
async function saveKit() {
  working.value = 'kit'
  await run(progress => kitPack(kit.value, props.design, progress))
  working.value = ''
}
async function saveBundle() {
  working.value = 'bundle'
  await run(progress => bundlePack(ready.value, { studio, assets, ...options, ...progress }))
  working.value = ''
}
const idle = { running: false, progress: null }
const outline = (width, height) => { const k = 34 / Math.max(width, height); return { flexBasis: `${width * k}px`, aspectRatio: `${width} / ${height}` } }
</script>

<template>
  <section class="stack" aria-labelledby="kits-title">
    <h3 id="kits-title">Ready-made kits</h3>
    <div class="kits" role="radiogroup" aria-labelledby="kits-title">
      <label v-for="entry in kits" :key="entry.id" :class="{ on: kit === entry.id }">
        <input v-model="kit" type="radio" name="kit" :value="entry.id">
        <span class="shapes" aria-hidden="true"><i v-for="[name, w, h] in entry.files.slice(0, 5)" :key="name" :style="outline(w, h)" /></span>
        <b>{{ entry.name }}</b><span class="field-hint">{{ entry.about }}</span>
      </label>
    </div>
    <JobButton :job="working === 'kit' ? job : idle" steps :disabled="job.running" :label="`Download ${kits.find(entry => entry.id === kit).name}`" @start="saveKit" @cancel="cancel" />
  </section>
  <section class="stack" aria-labelledby="bundle-title">
    <h3 id="bundle-title">Mix and match from your tray</h3>
    <p v-if="!items.length" class="field-hint">Lock tiles, favorite wallpapers, or save designs, and they show up here to export together.</p>
    <template v-else>
      <div class="items">
        <button v-for="item in items" :key="item.id" type="button" :aria-pressed="chosen.includes(item.id)" :aria-label="item.name" :title="item.name" @click="toggle(item.id)">
          <Thumb v-if="item.kind === 'tile'" :tile="item.tile" :size="132" />
          <Thumb v-else-if="item.kind === 'patch'" :source="item.layer" :ratio="item.layer.w / item.layer.h" :size="200" />
          <Thumb v-else :design="item.design" :size="240" />
          <span v-if="chosen.includes(item.id)" class="tick"><Check :size="14" /></span>
        </button>
      </div>
      <button type="button" class="chip-button all" @click="chosen = ready.length === items.length ? [] : items.map(item => item.id)">{{ ready.length === items.length ? 'Clear all' : 'Choose all' }}</button>
      <div class="pair">
        <SegmentedField v-model="options.format" label="Format" :options="[['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']]" />
        <SegmentedField v-model="options.longest" label="Size" :options="[[2560, '2K'], [3840, '4K']]" />
      </div>
      <SwitchField v-model="options.palettes" label="Include color files" />
      <SwitchField v-model="options.recipes" label="Include recipes" />
      <JobButton :job="working === 'bundle' ? job : idle" steps :disabled="!ready.length || job.running" :label="ready.length ? `Download ${ready.length} ${ready.length === 1 ? 'item' : 'items'}` : 'Choose items to download'" @start="saveBundle" @cancel="cancel" />
    </template>
  </section>
</template>

<style scoped>
.stack { gap: 0.8rem; }
.kits { display: grid; grid-template-columns: repeat(auto-fit, minmax(8.25rem, 1fr)); gap: 0.6rem; }
.kits label { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 0.2rem; padding: 0.8rem; border-radius: 1.2rem; background: rgb(255 255 255 / 55%); cursor: pointer; }
.kits label.on { background: white; box-shadow: 0 0 0 2.5px var(--accent); }
.kits label:has(:focus-visible) { outline: 2.5px solid var(--ink); outline-offset: 3px; }
.kits input { position: absolute; opacity: 0; }
.kits b { font-weight: 600; }
.shapes { display: flex; align-items: end; gap: 0.25rem; block-size: 2.4rem; margin-block-end: 0.3rem; }
.shapes i { flex: 0 1 auto; min-inline-size: 0; border-radius: 3px; background: color-mix(in oklab, var(--accent) 30%, white); }
.items { display: grid; grid-template-columns: repeat(auto-fill, minmax(4.6rem, 1fr)); gap: 0.55rem; }
.items button { position: relative; block-size: 4.6rem; padding: 0; border: 0; border-radius: 0.9rem; background: rgb(255 255 255 / 45%); overflow: clip; cursor: pointer; }
.items :deep(canvas) { object-fit: cover; }
.items [aria-pressed="true"] { outline: 3px solid var(--accent); outline-offset: 1px; }
.tick { position: absolute; inset: 0.3rem 0.3rem auto auto; display: grid; place-items: center; inline-size: 1.35rem; block-size: 1.35rem; border-radius: 50%; background: var(--accent); color: white; }
.all { justify-self: start; }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 0.8rem; }
</style>
