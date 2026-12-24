<script setup>
import { Columns2, FolderOpen, Grid2x2, History, Image, Layers, PackageOpen, Redo2, Undo2 } from 'lucide-vue-next'
import { AnimatePresence, motion } from 'motion-v'
import { computed, nextTick, ref } from 'vue'
import { onClickOutside } from '@vueuse/core'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'

const studio = useStudio()
const ui = useUi()
const modes = [
  ['mosaic', 'Mosaic', 'Mosaic Workstation', Grid2x2],
  ['wallpaper', 'Wallpaper', 'Wallpaper Studio', Image],
  ['canvas', 'Canvas', 'Compositing Canvas', Layers],
]
const timelineOpen = ref(false)
const timeline = ref(null)
const trigger = ref(null)
onClickOutside(timeline, () => { timelineOpen.value = false }, { ignore: [trigger] })
const steps = computed(() => studio.history.map((entry, index) => ({ ...entry, index })).reverse())
const clock = time => new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
async function openTimeline() {
  timelineOpen.value = !timelineOpen.value
  await nextTick()
  timeline.value?.$el.querySelector('[aria-current]')?.focus()
}
function closeTimeline() {
  timelineOpen.value = false
  trigger.value?.focus()
}
function toggleCompare() {
  ui.compare.on = !ui.compare.on
  if (ui.compare.on) {
    // Compare with the first step that had this mode's design open.
    ui.compare.step = Math.max(0, studio.history.findIndex(entry => JSON.parse(entry.state).docs[studio.mode]?.id === studio.design?.id))
    ui.compare.at = 0.5
  }
}
function compareWith(index) {
  ui.compare.step = index
  ui.compare.on = true
}
</script>

<template>
  <div class="top-zone">
  <div class="mode-pill glass" data-panel>
    <button type="button" class="chip-button projects" aria-label="Projects" title="Projects" @click="studio.save(); ui.projectsOpen = true"><FolderOpen :size="17" /><span>Projects</span></button>
    <nav class="modes" aria-label="Studio modes">
      <button
        v-for="[id, short, name, icon] in modes" :key="id" type="button" :aria-current="studio.mode === id ? 'page' : undefined" :aria-label="name" :title="name"
        :data-drop="`mode-${id}`" @click="studio.setMode(id)">
        <motion.span v-if="studio.mode === id" class="mode-marker" layout-id="mode-marker" :transition="{ type: 'spring', stiffness: 420, damping: 36 }" />
        <component :is="icon" :size="17" aria-hidden="true" /><span class="mode-name">{{ short }}</span>
      </button>
    </nav>
    <div class="tools">
      <button type="button" class="icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" :disabled="!studio.canUndo" @click="studio.undo()"><Undo2 :size="18" /></button>
      <button ref="trigger" type="button" class="icon-button" aria-label="History" title="History" :aria-expanded="timelineOpen" @click="openTimeline"><History :size="18" /></button>
      <button type="button" class="icon-button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" :disabled="!studio.canRedo" @click="studio.redo()"><Redo2 :size="18" /></button>
      <button type="button" class="icon-button" aria-label="Compare before and now" title="Compare before and now" :aria-pressed="ui.compare.on" :disabled="!studio.design || studio.editingTiles" @click="toggleCompare"><Columns2 :size="18" /></button>
    </div>
    <button type="button" class="solid-button export" aria-label="Export" title="Export" @click="ui.openExport()"><PackageOpen :size="17" aria-hidden="true" /><span>Export</span></button>

    <AnimatePresence>
      <motion.div
        v-if="timelineOpen" ref="timeline" key="timeline" class="timeline glass" role="dialog" aria-label="History"
        :initial="{ opacity: 0, y: -10, scale: 0.97 }" :animate="{ opacity: 1, y: 0, scale: 1 }" :exit="{ opacity: 0, y: -8, scale: 0.98 }"
        :transition="{ type: 'spring', stiffness: 460, damping: 36 }" @keydown.esc.stop="closeTimeline">
        <h2>History</h2>
        <ol class="scroll">
          <li v-for="entry in steps" :key="entry.id" :class="{ undone: entry.index > studio.step }">
            <button type="button" :aria-current="entry.index === studio.step ? 'step' : undefined" @click="studio.goTo(entry.index)">
              <i /><span>{{ entry.label }}</span><time>{{ clock(entry.time) }}</time>
            </button>
            <button type="button" class="icon-button small" :aria-label="`Compare with ${entry.label}`" title="Compare with this step" @click="compareWith(entry.index)"><Columns2 :size="15" /></button>
          </li>
        </ol>
      </motion.div>
    </AnimatePresence>
  </div>
  </div>
</template>

<style scoped>
.top-zone { position: absolute; z-index: 8; inset: var(--gap) calc(var(--right) + var(--right-button) + var(--gap)) auto calc(var(--left) + var(--left-button) + var(--gap)); container: top-zone / inline-size; pointer-events: none; transition: inset 300ms; }
.mode-pill { position: relative; display: flex; align-items: center; gap: 0.75rem; inline-size: fit-content; margin-inline: auto; padding: 0.35rem; pointer-events: auto; }
.modes { display: flex; gap: 0.1rem; }
.modes button {
  position: relative; display: flex; align-items: center; gap: 0.45rem; min-block-size: 2.5rem; padding: 0.4rem 0.95rem; border: 0; border-radius: var(--round-inside); background: none;
  color: var(--ink-soft); font-size: 0.875rem; font-weight: 600; cursor: pointer;
}
.modes button:hover, .modes [aria-current] { color: var(--ink); }
.mode-marker { position: absolute; inset: 0; border-radius: inherit; background: white; box-shadow: 0 3px 12px rgb(24 52 104 / 16%); }
.modes button > :not(.mode-marker) { position: relative; pointer-events: none; }
.tools { display: flex; }
.export, .projects { min-block-size: 2.5rem; border-radius: var(--round-inside); }
.timeline { position: absolute; inset: calc(100% + 0.6rem) 0 auto; inline-size: min(21rem, 92cqw); margin-inline: auto; padding: 1.1rem 0.8rem 0.8rem; background: var(--glass-solid); }
.timeline h2 { padding-inline: 0.5rem; }
ol { display: grid; max-block-size: min(22rem, 50cqh); margin: 0.6rem 0 0; padding: 0; list-style: none; }
li { display: flex; align-items: center; }
li > button:first-child { flex: 1; display: flex; align-items: center; gap: 0.7rem; min-inline-size: 0; padding: 0.45rem 0.5rem; border: 0; border-radius: 0.8rem; background: none; color: inherit; font-size: 0.84rem; text-align: start; cursor: pointer; }
li > button:first-child:hover { background: rgb(255 255 255 / 80%); }
li i { flex: none; inline-size: 0.55rem; block-size: 0.55rem; border-radius: 50%; background: rgb(24 52 104 / 24%); }
li [aria-current] { font-weight: 640; }
li [aria-current] i { background: var(--accent); box-shadow: 0 0 0 4px rgb(35 85 212 / 18%); }
li span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
li time { color: var(--ink-soft); font-size: 0.75rem; font-variant-numeric: tabular-nums; }
li.undone { opacity: 0.55; }
@container studio (width < 600px) or ((width < 760px) and (orientation: portrait)) { .top-zone { inset: 0.6rem 0.5rem auto; } }
@container top-zone (width < 800px) {
  .mode-pill { gap: 0.35rem; }
  .modes button { padding-inline: 0.75rem; }
}
@container top-zone (width < 705px) {
  .mode-pill { gap: 0.15rem; }
  .mode-name { display: none; }
  .modes button { padding-inline: 0.7rem; }
  .export { padding-inline: 0.8rem; }
  .tools .icon-button { inline-size: 2.2rem; }
}
@container top-zone (width < 510px) {
  .projects span, .export span { display: none; }
  .projects, .export { padding-inline: 0.6rem; }
  .tools .icon-button { inline-size: 1.95rem; }
  .modes button { padding-inline: 0.58rem; }
}
@container top-zone (width < 360px) {
  .mode-pill { gap: 0; padding: 0.2rem; }
  .tools .icon-button, .modes button, .projects, .export { inline-size: calc((100cqw - 12px) / 9); padding: 0; justify-content: center; }
}
</style>
