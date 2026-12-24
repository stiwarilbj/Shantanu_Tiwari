<script setup>
import { Trash2 } from 'lucide-vue-next'
import { computed } from 'vue'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'

// Takes the place of the zoom buttons while a layer of the open design is being dragged.
const studio = useStudio()
const ui = useUi()
const shown = computed(() => ui.drag?.asset.kind === 'layer' && studio.design?.layers.some(layer => ui.drag.asset.ids.includes(layer.id)))
const over = computed(() => ui.drag?.target === 'trash')
</script>

<template>
  <div v-if="shown" class="drop-bar" data-panel>
    <p class="glass" :class="{ over }" data-drop="trash"><Trash2 :size="17" aria-hidden="true" /> Drop here to delete</p>
  </div>
</template>

<style scoped>
.drop-bar { position: absolute; z-index: 10; inset: auto var(--right) calc(var(--dock-lift) + 0.75rem) var(--left); display: grid; justify-items: center; pointer-events: none; }
p { display: flex; align-items: center; justify-content: center; gap: 0.5rem; min-block-size: 3rem; padding-inline: 2.2rem; border-radius: 2rem; background: var(--glass-solid); font-size: 0.875rem; font-weight: 600; pointer-events: auto; transition: scale 140ms, background 140ms, color 140ms; }
.over { background: var(--alert); color: white; scale: 1.06; }
</style>
