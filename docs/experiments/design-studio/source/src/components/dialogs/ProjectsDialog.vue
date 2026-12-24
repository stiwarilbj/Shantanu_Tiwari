<script setup>
import { Copy, Pencil, Plus, Trash2, X } from 'lucide-vue-next'
import { nextTick, ref } from 'vue'
import { startAssetDrag } from '../../drag.js'
import { useAssets } from '../../stores/assets.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import ModalShell from '../ModalShell.vue'
import Thumb from '../Thumb.vue'

const assets = useAssets()
const studio = useStudio()
const ui = useUi()
const editing = ref(null)
const deleting = ref(null)
const name = ref('')
const inputs = ref([])
function cancel() {
  editing.value = deleting.value = null
}
async function rename(item) {
  cancel()
  editing.value = item.id
  name.value = item.design.name
  await nextTick()
  inputs.value[0]?.select()
}
/** The window covers the canvas, so it steps aside once a card is picked up. */
function pickUp(event, { id, design }) {
  startAssetDrag(event, { id, kind: 'project', name: design.name, design }, { onStart() { cancel(); ui.projectsOpen = false } })
}
function saveName(item) {
  if (!name.value.trim()) return
  studio.renameProject(item, name.value.trim())
  cancel()
}
</script>

<template>
  <ModalShell :open="ui.projectsOpen" label="Projects" @close="cancel(); ui.projectsOpen = false">
    <section class="projects glass">
      <header>
        <h2>Projects</h2>
        <button type="button" class="solid-button" @click="cancel(); studio.openProject()"><Plus :size="16" /> New canvas</button>
        <button type="button" class="icon-button" aria-label="Close projects" @click="cancel(); ui.projectsOpen = false"><X :size="19" /></button>
      </header>
      <p class="field-hint">{{ assets.saves ? 'Designs save automatically in this browser. Open one, or drag it onto the canvas to use it as a layer. Download a recipe to keep a backup.' : 'Storage unavailable. Download a recipe before leaving.' }}</p>
      <div v-if="assets.projects.length" class="cards scroll">
        <article v-for="item in assets.projects" :key="item.id">
          <button type="button" class="open" :aria-label="'Open ' + item.design.name" @pointerdown="pickUp($event, item)" @click="cancel(); studio.openProject(item)">
            <Thumb :design="item.design" :size="400" />
            <strong>{{ item.design.name }}</strong>
          </button>
          <form v-if="editing === item.id" @submit.prevent="saveName(item)" @keydown.esc.prevent="cancel">
            <input type="text" ref="inputs" v-model="name" aria-label="Project name" maxlength="80" required>
            <button class="chip-button" :disabled="!name.trim()">Save</button>
            <button type="button" class="icon-button small" aria-label="Cancel" @click="cancel"><X :size="15" /></button>
          </form>
          <footer v-else-if="deleting === item.id">
            <span>Delete?</span>
            <button type="button" class="chip-button" @click="cancel">Cancel</button>
            <button type="button" class="chip-button danger" @click="studio.deleteProject(item); cancel()">Delete</button>
          </footer>
          <footer v-else>
            <span>{{ item.design.kind }}</span>
            <button type="button" class="icon-button small" aria-label="Rename" title="Rename" @click="rename(item)"><Pencil :size="15" /></button>
            <button type="button" class="icon-button small" aria-label="Duplicate" title="Duplicate" @click="cancel(); assets.duplicateProject(item)"><Copy :size="15" /></button>
            <button type="button" class="icon-button small" aria-label="Delete project" title="Delete project" @click="cancel(); deleting = item.id"><Trash2 :size="15" /></button>
          </footer>
        </article>
      </div>
      <p v-else class="empty">Your first edit will appear here</p>
    </section>
  </ModalShell>
</template>

<style scoped>
.projects { display: flex; flex-direction: column; inline-size: min(51rem, 100%); max-block-size: 100%; padding: clamp(0.75rem, 3vw, 1.5rem); gap: 0.9rem; background: var(--glass-solid); }
header, form, footer { display: flex; align-items: center; gap: 0.25rem; }
form input { min-inline-size: 0; }
header h2 { flex: 1; font-size: 1.3rem; }
header .solid-button { padding-inline: 0.8rem; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(14rem, 100%), 1fr)); gap: 1rem; padding: 0.3rem; }
article { padding: 0.55rem; background: rgb(255 255 255 / 78%); border-radius: 1rem; min-inline-size: 0; }
.open { display: block; inline-size: 100%; padding: 0; border: none; border-radius: 0.7rem; background: none; color: inherit; text-align: start; cursor: grab; touch-action: pan-y; }
.open:hover { color: var(--accent); }
.open canvas { aspect-ratio: 16 / 10; block-size: auto; border-radius: inherit; object-fit: contain; background: #e5ecf6; }
strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0.65rem 0.35rem 0.2rem; font-size: 0.94rem; }
footer span { flex: 1; padding-inline-start: 0.35rem; color: var(--ink-soft); text-transform: capitalize; font-size: 0.8rem; }
.danger { color: #ae2338; }
.empty { text-align: center; padding-block: 3.5rem; color: var(--ink-soft); }
</style>
