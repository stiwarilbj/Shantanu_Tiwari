<script setup>
import { GripVertical, Plus } from 'lucide-vue-next'
import Thumb from './Thumb.vue'
import { computed, ref, watch } from 'vue'
import { applyAsset, startAssetDrag } from '../drag.js'
import { patternKinds } from '../engine/patterns.js'
import { styleGroups, styles } from '../engine/styles/index.js'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'
import { stylePictures } from '../style-pictures.js'

const studio = useStudio()
const ui = useUi()
const strip = ref(null)
const mosaic = computed(() => ({ kind: 'mosaic', name: 'Mosaic', design: studio.docs.mosaic }))
const all = [
  ...styles.map(style => ({ kind: 'style', id: style.id, name: style.name, group: style.group })),
  ...Object.entries(patternKinds).map(([id, { name }]) => ({ kind: 'pattern', id, name, group: 'pattern' })),
].map(item => ({ ...item, picture: stylePictures[item.id] }))
const groups = [['all', 'All'], ...styleGroups, ['pattern', 'Patterns']]
const shown = computed(() => all.filter(item => (ui.dockGroup === 'all' || item.group === ui.dockGroup) && !(item.kind === 'pattern' && studio.context === 'gallery')))
const pinned = item => studio.context === 'gallery' && studio.draft.pinned.includes(item.id)
watch(() => ui.dockGroup, () => strip.value?.scrollTo({ top: 0 }))
function add(item) {
  applyAsset(item)
  if (studio.context === 'gallery') ui.toast(pinned(item) ? `${item.name} will be in your next wallpapers` : `${item.name} removed from your next wallpapers`)
}
</script>

<template>
  <section class="dock" aria-label="Styles and effects">
    <div class="library-head">
      <button v-if="studio.mode === 'canvas'" class="mosaic" type="button" @pointerdown="startAssetDrag($event, mosaic)" @click="add(mosaic)">
        <Thumb :design="mosaic.design" :size="160" />
        Add mosaic
        <Plus :size="16" aria-hidden="true" />
        <span class="grip" @pointerdown.stop="startAssetDrag($event, mosaic, { axis: null })"><GripVertical :size="17" /></span>
      </button>
      <select v-model="ui.dockGroup" aria-label="Style category">
        <option v-for="[id, name] in groups" :key="id" :value="id" :disabled="id === 'pattern' && studio.context === 'gallery'">{{ id === 'all' ? 'All styles' : name }}</option>
      </select>
    </div>
    <div ref="strip" class="strip scroll">
      <button
        v-for="item in shown" :key="item.id" type="button" class="style" :aria-pressed="studio.context === 'gallery' ? pinned(item) : undefined" :title="item.name"
        @pointerdown="startAssetDrag($event, item, { preview: item.picture })" @click="add(item)">
        <i :style="item.picture" />
        <span>{{ item.name }}</span>
        <span class="grip" @pointerdown.stop="startAssetDrag($event, item, { axis: null, preview: item.picture })"><GripVertical :size="17" /></span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.dock { display: flex; flex: 1; min-block-size: 0; flex-direction: column; gap: 0.65rem; margin-block-start: 0.85rem; }
.library-head { display: grid; gap: 0.65rem; }
button { position: relative; display: grid; align-items: center; gap: 0.45rem; padding: 0; border: 0; border-radius: 0.85rem; color: var(--ink); background: transparent; cursor: grab; touch-action: pan-y; }
.mosaic { grid-template-columns: 4.3rem auto min-content; padding: 0.4rem 0.9rem 0.4rem 0.4rem; background: rgb(255 255 255 / 76%); font-size: 0.86rem; font-weight: 640; text-align: left; box-shadow: 0 2px 6px rgb(21 52 92 / 7%); }
.mosaic:hover { background: white; }
.mosaic canvas { block-size: 2.7rem; object-fit: contain; border-radius: 0.45rem; }
.strip { flex: 1; display: grid; align-content: start; align-items: start; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.9rem 0.65rem; margin: 0 -0.45rem; padding: 0.36rem 0.45rem 0.65rem; }
.style { font-size: 0.76rem; line-height: 1.18; font-weight: 560; }
.style i { display: block; aspect-ratio: 8 / 5; border-radius: 0.75rem; box-shadow: 0 3px 10px rgb(24 52 104 / 14%); transition: translate 180ms; }
.style:hover i { translate: 0 -3px; }
.style[aria-pressed="true"] i { box-shadow: 0 0 0 2.5px var(--accent); }
.grip { display: none; position: absolute; top: 0.22rem; right: 0.22rem; place-items: center; background: rgb(255 255 255 / 88%); border-radius: 0.55rem; padding: 0.35rem; touch-action: none; }
@media (pointer: coarse) {
  .grip { display: grid; }
  .mosaic > svg { visibility: hidden; }
}
@container studio (width < 760px) {
  .dock { margin-block-start: 0.4rem; gap: 0.25rem; }
  .library-head { display: flex; gap: 0.5rem; }
  .library-head > * { flex: 1; min-inline-size: 0; font-size: 0.75rem; }
  .mosaic { grid-template-columns: 1fr; padding: 0 1.9rem 0 0.55rem; min-block-size: 2.35rem; }
  .mosaic canvas, .mosaic > svg { display: none; }
  .strip { grid-template-columns: repeat(auto-fit, minmax(5rem, 1fr)); margin: 0; gap: 0.6rem; }
  .style { font-size: 0.7rem; }
}
</style>
