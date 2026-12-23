<script setup>
import { Dices } from 'lucide-vue-next'
import { newSeed } from '../../engine/random.js'

const props = defineProps({ modelValue: { type: String, required: true }, label: { type: String, default: 'Master seed' }, hint: { type: String, default: '' } })
const emit = defineEmits(['update:modelValue'])
function type(event) {
  const seed = event.target.value.trim()
  if (seed) emit('update:modelValue', seed)
  event.target.value = seed || props.modelValue
}
</script>

<template>
  <div class="seed">
    <label class="stack">
      <span class="field-label">{{ label }}</span>
      <input type="text" :value="modelValue" maxlength="60" spellcheck="false" autocomplete="off" @change="type" @keydown.enter="$event.target.blur()">
    </label>
    <button type="button" class="icon-button" aria-label="New random seed" title="New random seed" @click="emit('update:modelValue', newSeed())"><Dices :size="18" /></button>
    <p v-if="hint" class="field-hint">{{ hint }}</p>
  </div>
</template>

<style scoped>
.seed { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 0.4rem; }
.seed p { grid-column: 1 / -1; }
</style>
