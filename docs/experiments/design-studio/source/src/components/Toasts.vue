<script setup>
import { AnimatePresence, motion } from 'motion-v'
import { useUi } from '../stores/ui.js'

// An open dialog covers the page, so it shows the messages itself.
defineProps({ active: Boolean })
const ui = useUi()
</script>

<template>
  <div class="toasts" :class="{ through: ui.drag }" role="status" aria-live="polite">
    <AnimatePresence>
      <motion.p v-for="toast in active ? ui.toasts : []" :key="toast.id" layout class="toast" :class="toast.tone" :initial="{ opacity: 0, y: -14, scale: 0.95 }" :animate="{ opacity: 1, y: 0, scale: 1 }" :exit="{ opacity: 0, scale: 0.95 }" :transition="{ type: 'spring', stiffness: 460, damping: 34 }">
        {{ toast.message }}
        <button v-if="toast.action" type="button" @click="toast.action.run(); ui.dismiss(toast.id)">{{ toast.action.label }}</button>
      </motion.p>
    </AnimatePresence>
  </div>
</template>

<style scoped>
.toasts { position: absolute; z-index: 20; inset: 5.25rem 1rem auto; display: grid; justify-items: center; gap: 0.4rem; pointer-events: none; }
.toast { display: flex; align-items: center; gap: 0.8rem; max-inline-size: 30rem; padding: 0.6rem 1.1rem; border-radius: 1.4rem; background: rgb(20 35 59 / 92%); color: white; font-size: 0.875rem; font-weight: 520; box-shadow: var(--float); pointer-events: auto; }
/* A message shouldn't catch something dropped on what is under it. */
.through .toast { pointer-events: none; }
.toast.bad { background: var(--alert); }
.toast button { padding: 0.15rem 0.6rem; border: 0; border-radius: 1rem; background: white; color: var(--ink); font-weight: 600; cursor: pointer; }
</style>
