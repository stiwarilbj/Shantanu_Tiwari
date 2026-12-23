<script setup>
import { AnimatePresence, motion } from 'motion-v'
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import Toasts from './Toasts.vue'

// A native dialog keeps focus and Escape working, and Motion handles how it comes and goes.
const props = defineProps({ open: Boolean, label: { type: String, required: true }, bare: Boolean })
const emit = defineEmits(['close'])
const dialog = ref(null)
let element = null
let opener = null

/** Hand the page back right away. The panel only has to fade, and nothing in it should still answer. */
function release() {
  if (!element) return
  element.close()
  element.inert = true
  element = null
  if (opener?.isConnected) opener.focus({ preventScroll: true })
  opener = null
}
watch(() => props.open, async open => {
  if (!open) return release()
  opener = document.activeElement
  await nextTick()
  const shell = dialog.value?.$el
  if (!shell || shell.open || !props.open) return
  element = shell
  element.showModal()
  // Focusing the main button can scroll a short panel, so bring its title back into view.
  for (const panel of element.querySelectorAll('.scroll')) panel.scrollTop = 0
}, { immediate: true, flush: 'post' })
onBeforeUnmount(release)
</script>

<template>
  <AnimatePresence>
    <motion.dialog
      v-if="open" ref="dialog" class="shell" :class="{ bare }" :aria-label="label" :initial="{ opacity: 0 }" :animate="{ opacity: 1 }" :exit="{ opacity: 0 }" :transition="{ duration: 0.18 }"
      @cancel.prevent="emit('close')" @click.self="emit('close')" @keydown.stop="$event.key === 'Escape' && !$event.defaultPrevented && ($event.preventDefault(), emit('close'))">
      <slot />
      <Toasts active />
    </motion.dialog>
  </AnimatePresence>
</template>

<style scoped>
.shell {
  position: fixed; z-index: 30; inset: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; inline-size: 100dvw; block-size: 100dvh; max-inline-size: none; max-block-size: none; margin: 0; padding: clamp(0.5rem, 2.5vmin, 2rem);
  border: 0; background: rgb(206 219 241 / 52%); color: var(--ink); overflow: clip; -webkit-backdrop-filter: blur(16px) saturate(140%); backdrop-filter: blur(16px) saturate(140%);
}
.shell:not([open]) { pointer-events: none; }
.shell :deep(.toasts) { inset-block-start: 1rem; }
.shell::backdrop { background: none; }
.shell.bare { padding: 0; background: rgb(12 22 44 / 72%); }
</style>
