<script setup>
import { ref } from 'vue'
import { ExternalLink } from 'lucide-vue-next'
import { referenceTarget } from '../reference-preferences.js'
import { useLab } from '../store.js'

defineProps({ short: Boolean })
const lab = useLab()
const saving = ref(false)

async function openReference(event) {
  if (referenceTarget.value === 'new' || event.type === 'auxclick' ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    if (event.type !== 'auxclick' || event.button === 1) void lab.saveProgress()
    return
  }
  event.preventDefault()
  if (saving.value) return
  saving.value = true
  try {
    if (await lab.saveProgress({ pause: true })) {
      const destination = new URL('./reference.html', location.href)
      destination.searchParams.set('return', location.hash)
      location.assign(destination)
    } else {
      lab.error = 'Could not save the current run. Try opening the reference again.'
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <a class="secondary reference-link" href="./reference.html"
    :target="referenceTarget === 'new' ? '_blank' : undefined" rel="noopener"
    aria-label="Controls &amp; settings reference"
    :aria-description="referenceTarget === 'new' ? 'Opens in a new tab' : undefined"
    :aria-busy="saving || undefined" @click="openReference" @auxclick="openReference">
    {{ short ? 'Reference' : 'Controls & settings reference' }}
    <ExternalLink v-if="referenceTarget === 'new'" :size="14" aria-hidden="true"/>
  </a>
</template>
