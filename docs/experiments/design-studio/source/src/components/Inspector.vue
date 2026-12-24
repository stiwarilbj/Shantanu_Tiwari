<script setup>
import { PanelRightClose, SlidersHorizontal } from 'lucide-vue-next'
import { AnimatePresence, motion } from 'motion-v'
import { computed } from 'vue'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'
import DesignPanel from './panels/DesignPanel.vue'
import FinishPanel from './panels/FinishPanel.vue'
import GeneratePanel from './panels/GeneratePanel.vue'
import LayersPanel from './panels/LayersPanel.vue'
import MixPanel from './panels/MixPanel.vue'
import MosaicPanel from './panels/MosaicPanel.vue'
import SegmentedField from './fields/SegmentedField.vue'

const studio = useStudio()
const ui = useUi()
const panels = { mosaic: MosaicPanel, generate: GeneratePanel, design: DesignPanel, layers: LayersPanel, mix: MixPanel, finish: FinishPanel }
const tabs = {
  mosaic: [['mosaic', 'Mosaic'], ['layers', 'Layers'], ['finish', 'Finish']],
  gallery: [['generate', 'Generate']],
  wallpaper: [['design', 'Design'], ['layers', 'Layers'], ['finish', 'Finish']],
  canvas: [['design', 'Design'], ['layers', 'Layers'], ['mix', 'Mix'], ['finish', 'Finish']],
}
const tab = computed(() => studio.editingTiles ? 'mosaic' : ui.tab[studio.context])
</script>

<template>
  <aside class="inspector" data-panel aria-label="Inspector">
    <button v-if="!ui.panels.inspector" type="button" class="glass opener" aria-expanded="false" aria-label="Open inspector" :title="studio.editingTiles ? 'Mosaic settings' : 'Layers and settings'" data-drop="open-inspector" @click="ui.toggle('inspector')"><SlidersHorizontal :size="19" /></button>
    <AnimatePresence>
      <motion.div
        v-if="ui.panels.inspector" key="inspector" class="inspector-body glass" :initial="ui.compact ? { y: '105%' } : { x: '110%' }" :animate="{ x: 0, y: 0 }" :exit="ui.compact ? { y: '105%' } : { x: '110%' }"
        :transition="{ type: 'spring', stiffness: 320, damping: 35 }">
        <header>
          <h2 v-if="studio.editingTiles">Mosaic settings</h2>
          <SegmentedField v-else-if="tabs[studio.context].length > 1" label="Inspector section" hide-label class="tabs" drops="inspector" :model-value="tab" :options="tabs[studio.context]" @update:model-value="ui.tab[studio.context] = $event" />
          <h2 v-else>New wallpapers</h2>
          <button type="button" class="icon-button" aria-label="Close inspector" title="Close" aria-expanded="true" @click="ui.toggle('inspector')"><PanelRightClose :size="19" /></button>
        </header>
        <div :key="`${studio.context}-${tab}`" class="inspector-scroll scroll" :data-drop="{ generate: 'prompt', layers: 'layers' }[tab]"><component :is="panels[tab]" /></div>
      </motion.div>
    </AnimatePresence>
  </aside>
</template>

<style scoped>
.opener { position: absolute; z-index: 7; inset: 1rem 1rem auto auto; display: grid; place-items: center; inline-size: 3.1rem; block-size: 3.1rem; padding: 0; border: 0; border-radius: 50%; color: var(--ink); cursor: pointer; }
.inspector-body { position: absolute; z-index: 9; inset: 1rem 1rem 1rem auto; display: flex; flex-direction: column; inline-size: 19rem; padding: 0.8rem; }
header { display: flex; align-items: center; justify-content: space-between; gap: 0.3rem; }
header h2 { padding-inline-start: 0.45rem; }
.tabs { flex: 1; min-inline-size: 0; }
.tabs :deep(.segments) { flex-wrap: nowrap; }
.tabs :deep(label) { padding-inline: 0.35rem; }
.inspector-scroll { flex: 1; display: flex; flex-direction: column; gap: 1.75rem; margin: 0.7rem -0.4rem 0; padding: 0.3rem 0.85rem 1.2rem; }
@container studio (width < 760px) {
  .opener { inset: auto 0.5rem calc(var(--dock-lift) + 1rem) auto; inline-size: 2.75rem; block-size: 2.75rem; }
  .inspector-body { inset: auto 0.5rem 0.5rem; inline-size: auto; block-size: var(--dock-lift); background: var(--glass-solid); }
}
</style>
