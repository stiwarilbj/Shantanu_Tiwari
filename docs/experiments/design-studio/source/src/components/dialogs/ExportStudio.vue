<script setup>
import { X } from 'lucide-vue-next'
import { motion } from 'motion-v'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { layerLabel } from '../../engine/design.js'
import { copyCanvas } from '../../engine/studio-engine.js'
import { loadFonts } from '../../export/raster.js'
import { findSubject } from '../../export/subjects.js'
import { useAssets } from '../../stores/assets.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import BundleTab from '../export/BundleTab.vue'
import CopyTab from '../export/CopyTab.vue'
import ImageTab from '../export/ImageTab.vue'
import MotionTab from '../export/MotionTab.vue'
import PackTab from '../export/PackTab.vue'
import SegmentedField from '../fields/SegmentedField.vue'
import ModalShell from '../ModalShell.vue'

const studio = useStudio()
const assets = useAssets()
const ui = useUi()
const preview = ref(null)
const clear = ref(false)
const loop = ref(0)
const open = computed(() => Boolean(ui.exporting))
const target = computed(() => ui.exporting?.target ?? 'design')
const tab = computed({ get: () => ui.exporting?.tab ?? 'image', set: value => { ui.exporting.tab = value } })
const tabs = [['image', 'Image'], ['motion', 'Motion'], ['pack', 'Style Pack'], ['bundle', 'Kits'], ['copy', 'Copy']]
const subject = computed(() => open.value && findSubject(target.value, { studio, assets }))
// Packs, kits, and colors always describe a whole design, even when one tile or layer is the target.
const design = computed(() => {
  if (!open.value) return null
  if (target.value.startsWith('wallpaper:') || !studio.design) return subject.value.design
  return studio.design
})
const choices = computed(() => {
  if (!open.value) return []
  const list = []
  if (studio.design) {
    list.push(['design', `Whole design: ${studio.design.name}`])
    if (studio.chosenTiles.length && (studio.mode === 'mosaic' || studio.placedMosaic)) list.push(['cluster', `${studio.chosenTiles.length} chosen tiles`])
    for (const layer of [...studio.design.layers].reverse()) {
      if (studio.design.layers.length > 1) list.push([`layer:${layer.id}`, `Layer: ${layerLabel(layer)}`])
      if (layer.pattern) list.push([`pattern:${layer.id}`, `Seamless tile: ${layerLabel(layer)}`])
    }
  }
  if (!list.some(([id]) => id === target.value)) list.unshift([target.value, subject.value.name])
  return list
})
const close = () => { ui.exporting = null }

let frame = 0
let started = 0
function paint(now) {
  frame = 0
  if (!preview.value || !subject.value) return
  const k = Math.min(1, (loop.value ? 420 : 900) / Math.max(subject.value.width, subject.value.height))
  const phase = loop.value ? (((now - started) / 1000 / loop.value) % 1) : 0
  try {
    copyCanvas(subject.value.draw({ width: subject.value.width * k, height: subject.value.height * k, transparent: clear.value, phase }), preview.value)
  } catch {
    // The stage already explains drawing problems.
  }
  if (loop.value && tab.value === 'motion') frame = requestAnimationFrame(paint)
}
watch([subject, preview, clear, loop, tab], async () => {
  cancelAnimationFrame(frame)
  if (!subject.value) return
  await loadFonts(subject.value.design)
  started = performance.now()
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(paint)
}, { flush: 'post' })
watch(tab, next => { if (next !== 'motion') loop.value = 0; if (next !== 'image') clear.value = false })
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <ModalShell :open="open" label="Export Studio" @close="close">
    <motion.div class="export glass" :initial="{ y: 30, scale: 0.97 }" :animate="{ y: 0, scale: 1 }" :exit="{ y: 14, scale: 0.98, transition: { duration: 0.18 } }" :transition="{ type: 'spring', stiffness: 360, damping: 32 }">
      <div class="preview">
        <canvas ref="preview" :class="{ checker: subject.alwaysClear || clear || subject.shaped }" role="img" :aria-label="`Preview of ${subject.name}`" />
      </div>
      <div class="side">
        <header>
          <h2>Export Studio</h2>
          <button type="button" class="icon-button" aria-label="Close" @click="close"><X :size="20" /></button>
        </header>
        <SegmentedField v-model="tab" label="Export type" hide-label :options="tabs" class="tabs" />
        <div :key="tab" class="body scroll">
          <label v-if="tab !== 'pack' && tab !== 'bundle' && choices.length > 1" class="stack">
            <span class="field-label">What to export</span>
            <select :value="target" @change="ui.exporting.target = $event.target.value"><option v-for="[id, name] in choices" :key="id" :value="id">{{ name }}</option></select>
          </label>
          <ImageTab v-if="tab === 'image'" :subject="subject" @transparent="clear = $event" />
          <MotionTab v-else-if="tab === 'motion'" :subject="subject" :current="!target.startsWith('wallpaper:') && Boolean(studio.design)" @loop="loop = $event" />
          <PackTab v-else-if="tab === 'pack'" :design="design" @close="close" />
          <BundleTab v-else-if="tab === 'bundle'" :design="design" :picked="ui.exporting.picked" />
          <CopyTab v-else :subject="subject" :design="design" />
        </div>
      </div>
    </motion.div>
  </ModalShell>
</template>

<style scoped>
.export { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(24rem, 1fr); inline-size: min(68rem, 100%); block-size: min(44rem, 100%); border-radius: 2rem; background: var(--glass-solid); overflow: clip; }
.preview { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; min-block-size: 0; padding: clamp(1rem, 4vmin, 2.5rem); background: radial-gradient(ellipse at 50% 40%, white, #dfe7f3); }
.preview canvas { max-inline-size: 100%; max-block-size: 100%; min-block-size: 0; border-radius: 0.6rem; box-shadow: 0 26px 60px -20px rgb(14 30 70 / 45%); }
.preview canvas.checker { box-shadow: 0 0 0 1px rgb(24 52 104 / 8%); }
.side { display: flex; flex-direction: column; gap: 0.9rem; min-block-size: 0; min-inline-size: 0; padding: 1.4rem 0.6rem 0.6rem 1.4rem; }
header { display: flex; align-items: center; justify-content: space-between; padding-inline-end: 0.8rem; }
#app header h2 { font-size: 1.375rem; }
.tabs { margin-inline-end: 0.8rem; }
.tabs :deep(.segments) { flex-wrap: nowrap; }
.tabs :deep(label) { padding-inline: 0.4rem; }
.body { flex: 1; display: flex; flex-direction: column; gap: 1.15rem; min-block-size: 0; padding: 0.4rem 0.8rem 1.2rem 0.2rem; }
@media (width < 820px) {
  .export { grid-template-columns: 1fr; grid-template-rows: minmax(6rem, 24dvh) minmax(0, 1fr); block-size: 100%; }
  .side { padding: 1rem 0.4rem 0.2rem 1rem; }
  .preview { padding: 0.8rem; }
}
</style>
