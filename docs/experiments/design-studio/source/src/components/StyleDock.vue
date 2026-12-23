<script setup>
import { useElementSize } from '@vueuse/core'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Images, Minus, Plus } from 'lucide-vue-next'
import { AnimatePresence, motion } from 'motion-v'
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
const dock = ref(null)
const { height } = useElementSize(dock)
watch(height, now => { if (now && ui.panels.dock) ui.dockHeight = now })
const all = [
  ...styles.map(style => ({ kind: 'style', id: style.id, name: style.name, group: style.group })),
  ...Object.entries(patternKinds).map(([id, { name }]) => ({ kind: 'pattern', id, name, group: 'pattern' })),
].map(item => ({ ...item, picture: stylePictures[item.id] }))
const groups = [['all', 'All'], ...styleGroups, ['pattern', 'Patterns']]
const shown = computed(() => all.filter(item => (ui.dockGroup === 'all' || item.group === ui.dockGroup) && !(item.kind === 'pattern' && studio.context === 'gallery')))
const pinned = item => studio.context === 'gallery' && studio.draft.pinned.includes(item.id)
watch(() => ui.dockGroup, () => strip.value?.scrollTo({ left: 0 }))
const scroll = by => strip.value.scrollBy({ left: by * strip.value.clientWidth * 0.8, behavior: 'smooth' })
function wheel(event) {
  if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
    strip.value.scrollLeft += event.deltaY
    event.preventDefault()
  }
}
function add(item) {
  applyAsset(item)
  if (studio.context === 'gallery') ui.toast(pinned(item) ? `${item.name} will be in your next wallpapers` : `${item.name} removed from your next wallpapers`)
}
</script>

<template>
  <section ref="dock" class="dock" data-panel aria-label="Styles and effects">
    <div class="dock-row">
      <button v-if="studio.context === 'wallpaper'" type="button" class="dock-toggle glass" @click="studio.closeWallpaper()"><Images :size="15" aria-hidden="true" /> All wallpapers</button>
      <button type="button" class="dock-toggle glass" :aria-expanded="ui.panels.dock" @click="ui.toggle('dock')">
        Styles <ChevronDown v-if="ui.panels.dock" :size="15" aria-hidden="true" /><ChevronUp v-else :size="15" aria-hidden="true" />
      </button>
      <div v-if="studio.context !== 'gallery'" class="dock-toggle zoom glass" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoom out" @click="ui.zoom = Math.max(0.3, ui.zoom / 1.25)"><Minus :size="14" /></button>
        <button type="button" aria-label="Fit to screen" title="Fit to screen" @click="ui.zoom = 1">{{ Math.round(ui.zoom * 100) }}%</button>
        <button type="button" aria-label="Zoom in" @click="ui.zoom = Math.min(6, ui.zoom * 1.25)"><Plus :size="14" /></button>
      </div>
    </div>
    <AnimatePresence>
      <motion.div
        v-if="ui.panels.dock" key="dock" class="dock-body glass" :initial="{ y: 150, opacity: 0 }" :animate="{ y: 0, opacity: 1 }" :exit="{ y: 150, opacity: 0 }"
        :transition="{ type: 'spring', stiffness: 330, damping: 34 }">
        <div class="groups scroll-x" role="group" aria-label="Style groups">
          <button v-for="[id, name] in groups" v-show="!(id === 'pattern' && studio.context === 'gallery')" :key="id" type="button" :aria-pressed="ui.dockGroup === id" @click="ui.dockGroup = id">{{ name }}</button>
        </div>
        <div class="strip-row">
          <button type="button" class="icon-button small arrow" aria-label="Scroll styles left" @click="scroll(-1)"><ChevronLeft :size="17" /></button>
          <div ref="strip" class="strip scroll-x" @wheel="wheel">
            <button
              v-for="item in shown" :key="item.id" type="button" class="style" :aria-pressed="studio.context === 'gallery' ? pinned(item) : undefined" :title="item.name"
              @pointerdown="startAssetDrag($event, item, { axis: 'x', preview: item.picture })" @click="add(item)">
              <i :style="item.picture" /><span>{{ item.name }}</span>
            </button>
          </div>
          <button type="button" class="icon-button small arrow" aria-label="Scroll styles right" @click="scroll(1)"><ChevronRight :size="17" /></button>
        </div>
      </motion.div>
    </AnimatePresence>
  </section>
</template>

<style scoped>
.dock { position: absolute; z-index: 6; inset: auto var(--right) 1rem var(--left); transition: inset 300ms; display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; gap: 0.5rem; pointer-events: none; }
.dock > * { pointer-events: auto; }
.dock-row { display: flex; gap: 0.4rem; }
.dock-toggle.zoom { gap: 0; padding-inline: 0.25rem; }
.zoom button { display: grid; place-items: center; min-inline-size: 1.75rem; min-block-size: 1.5rem; padding: 0; border: 0; border-radius: 1rem; background: none; color: inherit; font: inherit; font-variant-numeric: tabular-nums; cursor: pointer; }
.zoom button:nth-child(2) { min-inline-size: 2.9rem; }
.zoom button:hover { background: rgb(255 255 255 / 80%); }
.dock-toggle { display: flex; align-items: center; gap: 0.3rem; min-block-size: 1.75rem; padding: 0.2rem 0.85rem; border: 0; border-radius: 1rem; color: var(--ink); font-size: 0.8rem; font-weight: 600; cursor: pointer; }
.dock-body { inline-size: min(62rem, calc(100% - 2rem)); padding: 0.55rem 0.5rem 0.6rem; }
.scroll-x { overflow: auto hidden; overscroll-behavior: contain; scrollbar-width: none; }
.scroll-x::-webkit-scrollbar { display: none; }
.groups { display: flex; gap: 0.15rem; padding-inline: 0.5rem; }
.groups button { flex: none; min-block-size: 1.6rem; padding: 0.2rem 0.7rem; border: 0; border-radius: 1rem; background: none; color: var(--ink-soft); font-size: 0.8rem; font-weight: 550; cursor: pointer; }
.groups button:hover { color: var(--ink); }
.groups [aria-pressed="true"] { background: white; color: var(--ink); box-shadow: 0 1px 6px rgb(24 52 104 / 12%); }
.strip-row { display: flex; align-items: center; gap: 0.15rem; margin-block-start: 0.35rem; }
.strip { flex: 1; display: flex; gap: 0.35rem; padding: 0.2rem; touch-action: pan-x; mask-image: linear-gradient(90deg, transparent, black 0.8rem calc(100% - 0.8rem), transparent); }
.style { flex: none; display: grid; gap: 0.25rem; inline-size: 5.4rem; padding: 0.2rem; border: 0; border-radius: 1rem; background: none; color: var(--ink); cursor: grab; }
.style i { display: block; aspect-ratio: 8 / 5; border-radius: 0.8rem; box-shadow: 0 3px 10px rgb(24 52 104 / 18%); transition: translate 200ms cubic-bezier(0.3, 1.5, 0.5, 1); }
.style:hover i { translate: 0 -3px; }
.style span { display: -webkit-box; overflow: hidden; block-size: 2.1em; font-size: 0.6875rem; font-weight: 520; line-height: 1.05; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
.style[aria-pressed="true"] { background: white; }
.style[aria-pressed="true"] i { box-shadow: 0 0 0 2.5px var(--accent); }
@media (pointer: coarse) { .groups button, .dock-toggle, .zoom button { min-block-size: 2rem; } }
@container studio (width < 760px) {
  .dock { inset-block-end: 0.5rem; }
  .dock-body { inline-size: calc(100% - 1rem); }
  .arrow { display: none; }
}
@container studio (height < 560px) {
  .groups { display: none; }
  .style span { -webkit-line-clamp: 1; line-clamp: 1; block-size: 1.1em; }
  .style { inline-size: 4.4rem; }
  .dock-body { padding-block: 0.2rem; }
}
</style>
