<script setup>
import { ChevronLeft, ChevronRight, Copy, Download, Heart, Layers, Link, PanelRightClose, PanelRightOpen, Pencil, SlidersHorizontal, Trash2, X } from 'lucide-vue-next'
import { AnimatePresence, motion } from 'motion-v'
import { computed, ref, toRaw, watch } from 'vue'
import { layerLabel } from '../../engine/design.js'
import { outputSize, resolutions } from '../../engine/samples.js'
import { shareLink } from '../../engine/share.js'
import { copyCanvas, createCompositor } from '../../engine/studio-engine.js'
import { useAssets } from '../../stores/assets.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import SegmentedField from '../fields/SegmentedField.vue'
import ModalShell from '../ModalShell.vue'

const studio = useStudio()
const assets = useAssets()
const ui = useUi()
const canvas = ref(null)
const busy = ref(false)
const details = ref(true)
const compositor = createCompositor()
const item = computed(() => ui.wallpaperOpen && assets.findWallpaper(ui.wallpaperOpen))
const design = computed(() => item.value?.design)
const resolution = ref('4k')
const size = computed(() => design.value && outputSize(design.value, resolution.value))
const styleList = computed(() => design.value?.layers.map(layerLabel).join(', '))
const close = () => { ui.wallpaperOpen = null }
watch(item, next => { if (next) resolution.value = next.resolution ?? studio.draft.resolution }, { immediate: true })
watch([design, canvas], () => {
  const target = canvas.value?.$el
  if (!target || !design.value) return
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const scale = Math.min((innerWidth * ratio) / design.value.width, (innerHeight * ratio) / design.value.height, 2200 / Math.max(design.value.width, design.value.height))
  copyCanvas(compositor.render(toRaw(design.value), { width: design.value.width * scale, height: design.value.height * scale }), target)
}, { flush: 'post' })

// Move through what the gallery is showing. The open wallpaper may have just left that list, so its place comes from the full one.
const listed = computed(() => new Set(assets.wallpapersIn(ui.wallpaperFilter).map(entry => entry.id)))
const others = computed(() => [...listed.value].some(id => id !== item.value?.id))
function step(by) {
  if (!item.value || !others.value) return
  const all = assets.wallpapers
  let at = all.findIndex(entry => entry.id === item.value.id)
  do at = (at + by + all.length) % all.length
  while (!listed.value.has(all[at].id))
  ui.wallpaperOpen = all[at].id
}
async function download() {
  busy.value = true
  try {
    const { saveDesignImage } = await import('../../export/quick.js')
    await saveDesignImage(design.value, size.value)
    ui.toast('Wallpaper downloaded')
  } catch (error) {
    ui.toast(`The download didn’t work: ${error.message}`, 'bad')
  }
  busy.value = false
}
async function copyLink() {
  try {
    await navigator.clipboard.writeText(shareLink(design.value))
    ui.toast('Link copied. It opens this exact wallpaper.')
  } catch {
    ui.toast('This browser blocked the clipboard. Allow copying for this site and try again.', 'bad')
  }
}
function edit() {
  const { design } = item.value
  close()
  studio.openDesign(design, 'wallpaper', `Edit ${design.name}`)
}
function toCanvas() {
  const { design } = item.value
  close()
  studio.place({ kind: 'wallpaper', design })
}
function moreExports() {
  const { id } = item.value
  close()
  ui.openExport({ target: `wallpaper:${id}` })
}
function remove() {
  const gone = assets.items.find(entry => entry.id === item.value.id)
  close()
  assets.remove(gone.id)
  ui.toast('Wallpaper deleted', 'good', { label: 'Undo', run: () => assets.restore(gone) })
}
function keys(event) {
  if (event.target.closest('input')) return
  if (event.key === 'ArrowLeft') step(-1)
  else if (event.key === 'ArrowRight') step(1)
}
</script>

<template>
  <ModalShell :open="Boolean(item)" :label="design?.name ?? 'Wallpaper'" bare @close="close">
    <motion.div class="inspect" :initial="{ scale: 0.94 }" :animate="{ scale: 1 }" :exit="{ scale: 0.97, transition: { duration: 0.18 } }" :transition="{ type: 'spring', stiffness: 320, damping: 34 }" @keydown="keys">
      <AnimatePresence>
        <motion.canvas :key="item.id" ref="canvas" class="picture" role="img" :aria-label="design.name" :initial="{ opacity: 0 }" :animate="{ opacity: 1 }" :exit="{ opacity: 0 }" :transition="{ duration: 0.18 }" />
      </AnimatePresence>
      <button type="button" class="icon-button float previous" aria-label="Previous wallpaper" :disabled="!others" @click="step(-1)"><ChevronLeft :size="24" /></button>
      <button type="button" class="icon-button float next" :class="{ shifted: details }" aria-label="Next wallpaper" :disabled="!others" @click="step(1)"><ChevronRight :size="24" /></button>
      <div class="corner">
        <button type="button" class="icon-button float" :aria-expanded="details" :aria-label="details ? 'Hide details' : 'Show details'" @click="details = !details"><PanelRightClose v-if="details" :size="20" /><PanelRightOpen v-else :size="20" /></button>
        <button type="button" class="icon-button float" aria-label="Close" @click="close"><X :size="21" /></button>
      </div>
      <AnimatePresence>
        <motion.div v-if="details" key="details" class="details glass scroll" :initial="{ x: 40, opacity: 0 }" :animate="{ x: 0, opacity: 1 }" :exit="{ x: 40, opacity: 0, transition: { duration: 0.18 } }" :transition="{ type: 'spring', stiffness: 360, damping: 34 }">
          <h2>{{ design.name }}</h2>
          <dl>
            <div v-if="design.prompt"><dt>Prompt</dt><dd>{{ design.prompt }}</dd></div>
            <div><dt>Seed</dt><dd>{{ design.seed }}</dd></div>
            <div><dt>Styles</dt><dd>{{ styleList }}</dd></div>
            <div><dt>Size</dt><dd>{{ size.width }} × {{ size.height }}</dd></div>
            <div v-if="!item.sample"><dt>Created</dt><dd>{{ new Date(item.created).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) }}</dd></div>
          </dl>
          <div class="colors" aria-label="Palette"><i v-for="color in design.palette" :key="color" :style="{ background: color }" :title="color" /></div>
          <div class="stack">
            <SegmentedField v-model="resolution" label="Resolution" :options="resolutions.map(({ id, name }) => [id, name])" />
            <button type="button" class="solid-button" autofocus :disabled="busy" @click="download"><Download :size="16" aria-hidden="true" /> {{ busy ? 'Drawing' : 'Download PNG' }}</button>
          </div>
          <div class="actions">
            <button type="button" class="chip-button" :aria-pressed="item.favorite" @click="assets.toggleFavorite(item.id)"><Heart :size="15" :fill="item.favorite ? 'currentColor' : 'none'" aria-hidden="true" /> Favorite</button>
            <button type="button" class="chip-button" @click="edit"><Pencil :size="15" aria-hidden="true" /> Edit</button>
            <button type="button" class="chip-button" @click="toCanvas"><Layers :size="15" aria-hidden="true" /> Add to canvas</button>
            <button type="button" class="chip-button" @click="copyLink"><Link :size="15" aria-hidden="true" /> Copy link</button>
            <button type="button" class="chip-button" @click="moreExports"><SlidersHorizontal :size="15" aria-hidden="true" /> More formats</button>
            <button v-if="!item.sample" type="button" class="chip-button" @click="remove"><Trash2 :size="15" aria-hidden="true" /> Delete</button>
          </div>
        </motion.div>
      </AnimatePresence>
    </motion.div>
  </ModalShell>
</template>

<style scoped>
.inspect { position: relative; inline-size: 100%; block-size: 100%; }
.picture { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; object-fit: contain; }
.float { background: rgb(255 255 255 / 88%); box-shadow: 0 4px 16px rgb(10 20 50 / 30%); inline-size: 2.75rem; block-size: 2.75rem; }
.float:hover:not(:disabled) { background: white; }
.previous, .next { position: absolute; inset-block-start: calc(50% - 1.4rem); }
.previous { inset-inline-start: 1rem; }
.next { inset-inline-end: 1rem; transition: inset-inline-end 260ms; }
.next.shifted { inset-inline-end: 22rem; }
.corner { position: absolute; z-index: 2; inset: 1rem 1rem auto auto; display: flex; gap: 0.5rem; }
.details { position: absolute; inset: auto 1rem 1rem auto; display: grid; gap: 1.15rem; inline-size: 20rem; max-block-size: calc(100% - 5.75rem); padding: 1.35rem; background: rgb(247 250 255 / 84%); }
dl { display: grid; gap: 0.6rem; margin: 0; font-size: 0.8125rem; }
dt { color: var(--ink-soft); }
dd { margin: 0; font-weight: 550; overflow-wrap: anywhere; }
.colors { display: flex; block-size: 2rem; border-radius: 0.8rem; overflow: clip; }
.colors i { flex: 1; }
.actions { display: flex; flex-wrap: wrap; gap: 0.4rem; }
@media (width < 720px) {
  .details { inset: auto 0.5rem 0.5rem; inline-size: auto; max-block-size: 52dvh; gap: 0.9rem; }
  .picture { block-size: 46dvh; inset-block-start: 0; }
  .inspect:not(:has(.details)) .picture { block-size: 100%; }
  .previous, .next, .next.shifted { inset-block-start: 20dvh; inset-inline-end: 0.5rem; }
  .previous { inset-inline-end: auto; inset-inline-start: 0.5rem; }
}
</style>
