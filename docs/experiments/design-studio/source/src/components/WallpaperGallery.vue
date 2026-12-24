<script setup>
import { useElementSize } from '@vueuse/core'
import { Heart, Sparkles, X } from 'lucide-vue-next'
import { motion } from 'motion-v'
import { computed, ref } from 'vue'
import { startAssetDrag } from '../drag.js'
import { promptPalette, readPrompt } from '../engine/prompt.js'
import { aspects, resolutions } from '../engine/samples.js'
import { holdThumbnails } from '../engine/studio-engine.js'
import { styleById } from '../engine/styles/index.js'
import { useAssets } from '../stores/assets.js'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'
import { stylePictures } from '../style-pictures.js'
import SegmentedField from './fields/SegmentedField.vue'
import Thumb from './Thumb.vue'

const studio = useStudio()
const assets = useAssets()
const ui = useUi()
const wall = ref(null)
const scroller = ref(null)
const making = ref(false)
const { width } = useElementSize(wall)
const reading = computed(() => readPrompt(studio.draft.prompt))
// The room takes on the colors your words will make, before anything is generated.
const room = computed(() => studio.draft.palette ?? promptPalette(reading.value, `${studio.draft.prompt.trim().toLowerCase()}/${studio.draft.seed}`, studio.draft.harmony))
const roomStyle = computed(() => {
  const [a, b, c, d] = room.value
  return { '--a': a, '--b': b, '--c': c, '--d': d ?? a }
})
const filters = computed(() => [['all', 'All'], ['mine', 'Yours'], ['samples', 'Samples'], ['favorites', 'Favorites']].map(([id, name]) => [id, name, assets.wallpapersIn(id).length]))
const shown = computed(() => assets.wallpapersIn(ui.wallpaperFilter))

// The view fades in first, and then the pictures arrive.
holdThumbnails(300)

const GAP = 18
const CAPTION = 34
/** Masonry: each picture goes to the shortest column, so they stay close to newest first. */
const layout = computed(() => {
  const columns = Math.max(2, Math.min(5, Math.round(width.value / 250)))
  const w = (width.value - GAP * (columns - 1)) / columns
  const heights = Array(columns).fill(0)
  const cards = shown.value.map(item => {
    const column = heights.indexOf(Math.min(...heights))
    const picture = w * (item.design.height / item.design.width)
    const spot = { x: column * (w + GAP), y: heights[column], width: w, height: picture + CAPTION }
    heights[column] += picture + CAPTION + GAP
    // No sharper than the screen can show, in steps so a small change in width doesn't draw everything again.
    const size = Math.min(520, Math.ceil((Math.max(w, picture) * Math.min(window.devicePixelRatio || 1, 2)) / 60) * 60)
    return { item, spot, size }
  })
  return { cards, height: Math.max(0, ...heights) }
})

function create() {
  if (making.value) return
  making.value = true
  // Let the button show its state before the shaders start.
  requestAnimationFrame(() => setTimeout(() => {
    studio.generateWallpapers(4)
    if (ui.wallpaperFilter !== 'mine') ui.wallpaperFilter = 'all'
    scroller.value?.scrollTo({ top: 0, behavior: 'smooth' })
    making.value = false
  }))
}
</script>

<template>
  <div ref="scroller" class="gallery scroll" :style="roomStyle" data-drop="gallery" @scroll.passive="holdThumbnails()">
    <div class="room" aria-hidden="true" />
    <form class="prompt-bar glass" data-drop="prompt" :class="{ landing: ui.drag?.lands && ui.drag.target === 'prompt' }" @submit.prevent="create">
      <div class="prompt">
        <label class="sr-only" for="wallpaper-prompt">Describe a wallpaper</label>
        <input id="wallpaper-prompt" v-model="studio.draft.prompt" type="text" maxlength="400" placeholder="Misty teal dawn behind fluted glass" autocomplete="off" @change="studio.saveSoon()">
        <button type="submit" class="solid-button" :disabled="making"><Sparkles :size="16" aria-hidden="true" /> {{ making ? 'Creating' : 'Create' }}</button>
      </div>
      <div class="choices">
        <SegmentedField label="Shape" hide-label :model-value="studio.draft.aspect" :options="aspects.map(({ id, name }) => [id, `${name} ${id}`])" @update:model-value="studio.draft.aspect = $event; studio.saveSoon()" />
        <SegmentedField label="Resolution" hide-label :model-value="studio.draft.resolution" :options="resolutions.map(({ id, name }) => [id, name])" @update:model-value="studio.draft.resolution = $event; studio.saveSoon()" />
        <p class="field-hint" aria-live="polite">
          <template v-if="reading.chips.length">Understood: <b v-for="chip in reading.chips" :key="chip.word">{{ chip.word }}</b></template>
          <template v-else-if="studio.draft.prompt.trim()">No color, mood, or place words found, so these words set the seed instead.</template>
          <template v-else>Name colors, weather, places, moods, or materials.</template>
        </p>
      </div>
      <div v-if="studio.draft.pinned.length || studio.draft.palette" class="pins">
        <button v-if="studio.draft.palette" type="button" class="chip-button" aria-label="Go back to colors from the prompt" title="Go back to colors from the prompt" @click="studio.usePromptColors()"><span class="strip"><i v-for="(color, i) in studio.draft.palette" :key="i" :style="{ background: color }" /></span><X :size="14" /></button>
        <button
          v-for="id in studio.draft.pinned" :key="id" type="button" class="chip-button pin" :aria-label="`Unpin ${styleById.get(id).name}`" title="Drag this off the bar to unpin it, or select it"
          @pointerdown="startAssetDrag($event, { kind: 'pin', id, name: styleById.get(id).name }, { axis: null, preview: stylePictures[id] })" @click="studio.addStyle(id)">{{ styleById.get(id).name }} <X :size="14" /></button>
      </div>
    </form>

    <div class="filters" role="group" aria-label="Filter wallpapers">
      <button v-for="[id, name, count] in filters" :key="id" type="button" class="chip-button" :aria-pressed="ui.wallpaperFilter === id" @click="ui.wallpaperFilter = id">{{ name }} <span>{{ count }}</span></button>
    </div>

    <p v-if="!shown.length" class="empty glass">{{ ui.wallpaperFilter === 'favorites' ? 'Select the heart on a wallpaper and it stays here and in your tray.' : 'Nothing here yet. Describe a wallpaper above and select Create.' }}</p>
    <!-- Reserve space for the absolute cards without changing the content box measured by useElementSize. -->
    <ul ref="wall" class="wall" :style="{ paddingBottom: `${layout.height}px` }" aria-label="Wallpapers">
      <motion.li
        v-for="{ item, spot, size } in layout.cards" :key="item.id" class="card" :initial="{ ...spot, opacity: 0, scale: 0.92 }" :animate="{ ...spot, opacity: width ? 1 : 0, scale: 1 }"
        :transition="{ type: 'spring', stiffness: 260, damping: 32, opacity: { duration: 0.3 } }">
        <button type="button" class="open" :style="{ '--wait': `linear-gradient(160deg, ${item.design.palette.join(', ')})` }" :aria-label="`Open ${item.design.name}`" @pointerdown="startAssetDrag($event, { id: item.id, kind: 'wallpaper', name: item.design.name, design: item.design })" @click="ui.wallpaperOpen = item.id">
          <Thumb v-if="width" :design="item.design" :size="size" />
        </button>
        <p :title="item.design.name">{{ item.design.name }}</p>
        <button type="button" class="heart" :aria-pressed="item.favorite" :aria-label="`${item.favorite ? 'Remove' : 'Add'} ${item.design.name} ${item.favorite ? 'from' : 'to'} favorites`" @click="assets.toggleFavorite(item.id)"><Heart :size="16" :fill="item.favorite ? 'currentColor' : 'none'" /></button>
      </motion.li>
    </ul>
  </div>
</template>

<style scoped>
.gallery { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; gap: 1.1rem; padding: 5rem calc(var(--right) + 1rem) calc(var(--dock-lift) + 1.5rem) calc(var(--left) + 1rem); transition: padding 300ms; }
.room {
  position: fixed; inset: 0; z-index: -1; pointer-events: none; transition: background 500ms; opacity: 0.6;
  background:
    radial-gradient(ellipse 60% 55% at 8% 4%, color-mix(in oklab, var(--b) 70%, white), transparent 70%), radial-gradient(ellipse 55% 60% at 96% 12%, color-mix(in oklab, var(--c) 65%, white), transparent 70%),
    radial-gradient(ellipse 65% 60% at 84% 104%, color-mix(in oklab, var(--a) 55%, white), transparent 72%), radial-gradient(ellipse 60% 55% at 10% 100%, color-mix(in oklab, var(--d) 60%, white), transparent 72%);
}
.prompt-bar { position: sticky; inset-block-start: 0; z-index: 3; display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.6rem; inline-size: min(48rem, 100% - var(--left-button) - var(--right-button)); padding: 0.7rem; background: rgb(247 250 255 / 78%); }
/* Centered under the top bar, which leaves room for the buttons in the corners */
.prompt-bar, .filters { margin-inline: var(--left-button) var(--right-button); }
.prompt-bar.landing { box-shadow: 0 0 0 3px var(--accent), var(--float); }
.pins { display: flex; flex-wrap: wrap; gap: 0.35rem; padding-inline-start: 0.2rem; }
.pin { cursor: grab; touch-action: none; }
.strip { display: flex; inline-size: 4.5rem; block-size: 1.1rem; border-radius: 0.5rem; overflow: clip; }
.strip i { flex: 1; }
.prompt { display: flex; gap: 0.5rem; }
.prompt input { flex: 1; padding: 0.65rem 1.1rem; border-radius: 1.25rem; font-size: 1rem; }
.choices { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.9rem; padding-inline-start: 0.2rem; }
.choices p { flex: 1 1 14rem; min-inline-size: 0; min-block-size: 1.2em; }
.choices b { display: inline-block; margin: 0.1rem 0.3rem 0.1rem 0; padding: 0.1rem 0.5rem; border-radius: 1rem; background: white; color: var(--ink); font-weight: 550; }
.filters { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.35rem; }
.filters span { opacity: 0.65; font-variant-numeric: tabular-nums; }
.wall { position: relative; flex: none; inline-size: min(82rem, 100%); margin: 0; padding: 0; list-style: none; }
.card { position: absolute; inset: 0 auto auto 0; }
.open { display: block; inline-size: 100%; block-size: calc(100% - 34px); padding: 0; border: 0; border-radius: 1.25rem; background: var(--wait); overflow: clip; cursor: pointer; box-shadow: 0 14px 30px -14px rgb(20 45 95 / 38%); transition: box-shadow 200ms, translate 200ms; touch-action: pan-y; }
.open:hover { box-shadow: 0 24px 44px -16px rgb(20 45 95 / 50%); translate: 0 -3px; }
.open :deep(canvas) { object-fit: cover; }
.card p { padding: 0.45rem 0.3rem 0; font-size: 0.8125rem; font-weight: 520; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.heart { position: absolute; inset: 0.55rem 0.55rem auto auto; display: grid; place-items: center; inline-size: 2.1rem; block-size: 2.1rem; padding: 0; border: 0; border-radius: 50%; background: rgb(255 255 255 / 88%); color: var(--ink); opacity: 0; cursor: pointer; transition: opacity 140ms; }
.card:hover .heart, .heart:focus-visible, .heart[aria-pressed="true"] { opacity: 1; }
.heart[aria-pressed="true"] { color: #cf2f56; }
.empty { padding: 1.1rem 1.5rem; }
@media (hover: none) { .heart { opacity: 1; } }
@container studio (width < 600px) or ((width < 760px) and (orientation: portrait)) {
  .gallery { padding: 4.5rem 0.75rem calc(var(--dock-lift) + 4rem); }
  .prompt-bar { position: relative; }
  .choices { justify-content: center; }
  .choices p { flex-basis: 100%; }
}
</style>
