<script setup>
import { AnimatePresence, motion } from 'motion-v'
import { nextTick, ref, watch } from 'vue'

// A native dialog keeps focus and Escape working, and Motion handles how it comes and goes.
const props = defineProps({ open: Boolean, label: { type: String, required: true }, bare: Boolean })
const emit = defineEmits(['close'])
const dialog = ref(null)
let opener = null

watch(() => props.open, async open => {
  if (!open) return
  opener = document.activeElement
  await nextTick()
  const element = dialog.value?.$el
  if (!element || element.open) return
  element.showModal()
  // Focusing the main button can scroll a short panel, so bring its title back into view.
  for (const panel of element.querySelectorAll('.scroll')) panel.scrollTop = 0
}, { immediate: true, flush: 'post' })
function finish() {
  if (opener?.isConnected) opener.focus({ preventScroll: true })
  opener = null
}
</script>

<template>
  <AnimatePresence @exit-complete="finish">
    <motion.dialog
      v-if="open" ref="dialog" class="shell" :class="{ bare }" :aria-label="label" :initial="{ opacity: 0 }" :animate="{ opacity: 1 }" :exit="{ opacity: 0 }" :transition="{ duration: 0.18 }"
      @cancel.prevent="emit('close')" @click.self="emit('close')" @keydown.stop="$event.key === 'Escape' && !$event.defaultPrevented && ($event.preventDefault(), emit('close'))">
      <slot />
    </motion.dialog>
  </AnimatePresence>
</template>

<style scoped>
.shell {
  position: fixed; inset: 0; display: grid; place-items: center; inline-size: 100dvw; block-size: 100dvh; max-inline-size: none; max-block-size: none; margin: 0; padding: clamp(0.5rem, 2.5vmin, 2rem);
  border: 0; background: rgb(206 219 241 / 52%); color: var(--ink); overflow: clip; -webkit-backdrop-filter: blur(16px) saturate(140%); backdrop-filter: blur(16px) saturate(140%);
}
.shell::backdrop { background: none; }
.shell.bare { padding: 0; background: rgb(12 22 44 / 72%); }
</style>
