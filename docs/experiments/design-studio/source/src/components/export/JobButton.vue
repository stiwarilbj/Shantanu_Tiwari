<script setup>
import { Download } from 'lucide-vue-next'

defineProps({ job: { type: Object, required: true }, label: { type: String, required: true }, disabled: Boolean, steps: Boolean })
defineEmits(['start', 'cancel'])
</script>

<template>
  <div class="job">
    <button type="button" class="solid-button" :disabled="disabled || job.running" @click="$emit('start')"><Download :size="17" aria-hidden="true" /> {{ job.running ? 'Making your file' : label }}</button>
    <template v-if="job.running && steps">
      <progress :value="job.progress" max="1" :aria-label="`${Math.round(job.progress * 100)}% done`" />
      <button type="button" class="chip-button" @click="$emit('cancel')">Cancel</button>
    </template>
  </div>
</template>

<style scoped>
.job { display: flex; align-items: center; gap: 0.75rem; min-block-size: 2.5rem; }
progress { flex: 1; block-size: 0.5rem; appearance: none; border: 0; border-radius: 1rem; background: rgb(24 52 104 / 12%); overflow: clip; }
progress::-webkit-progress-bar { background: transparent; }
progress::-webkit-progress-value { border-radius: 1rem; background: var(--accent); transition: inline-size 160ms; }
progress::-moz-progress-bar { background: var(--accent); }
</style>
