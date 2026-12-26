<script setup>
import { GripVertical, Plus } from 'lucide-vue-next'
import { computed } from 'vue'
import { applyAsset, startAssetDrag } from '../drag.js'
import { prepareStyle } from '../engine/studio-engine.js'
import { styleGroups, styles } from '../engine/styles/index.js'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'
import { stylePictures } from '../style-pictures.js'
import CardLibrary from './CardLibrary.vue'
import Thumb from './Thumb.vue'

const studio = useStudio()
const ui = useUi()
const mosaic = computed(() => ({ kind: 'mosaic', name: 'Mosaic', design: studio.docs.mosaic }))
const all = styles.map(({ id, name, group }) => ({ kind: 'style', id, name, group, picture: stylePictures[id] }))
const shown = computed(() => all.filter(item => ui.dockGroup === 'all' || item.group === ui.dockGroup))
const pinned = item => (studio.context === 'gallery' ? studio.draft.pinned.includes(item.id) : undefined)
function add(item) {
  applyAsset(item)
  if (studio.context === 'gallery') ui.toast(pinned(item) ? `${item.name} will be in your next wallpapers` : `${item.name} removed from your next wallpapers`)
}
</script>

<template>
  <CardLibrary v-model:group="ui.dockGroup" label="Styles and effects" group-label="Style category" :groups="[['all', 'All styles'], ...styleGroups]" :items="shown" :pressed="pinned" @use="add" @aim="prepareStyle($event.id)">
    <template #head>
      <button v-if="studio.mode === 'canvas'" class="mosaic" type="button" @pointerdown="startAssetDrag($event, mosaic)" @click="add(mosaic)">
        <Thumb :design="mosaic.design" :size="160" />
        Add mosaic
        <Plus :size="16" aria-hidden="true" />
        <span class="grip" @pointerdown.stop="startAssetDrag($event, mosaic, { axis: null })"><GripVertical :size="17" /></span>
      </button>
    </template>
    <template #picture="{ item }"><i class="card-picture" :style="item.picture" /></template>
  </CardLibrary>
</template>

<style scoped>
.mosaic { position: relative; display: grid; grid-template-columns: 4.3rem auto min-content; align-items: center; gap: 0.45rem; padding: 0.4rem 0.9rem 0.4rem 0.4rem; border: 0; border-radius: 0.85rem; color: var(--ink); background: rgb(255 255 255 / 76%); font-size: 0.86rem; font-weight: 640; text-align: left; box-shadow: 0 2px 6px rgb(21 52 92 / 7%); cursor: grab; touch-action: pan-y; }
.mosaic:hover { background: white; }
.mosaic canvas { block-size: 2.7rem; object-fit: contain; border-radius: 0.45rem; }
@media (pointer: coarse) { .mosaic > svg { visibility: hidden; } }
@container studio (width < 600px) or ((width < 760px) and (orientation: portrait)) {
  .mosaic { grid-template-columns: 1fr; padding: 0 1.9rem 0 0.55rem; min-block-size: 2.35rem; }
  .mosaic canvas, .mosaic > svg { display: none; }
}
</style>
