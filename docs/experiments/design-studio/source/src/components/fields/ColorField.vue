<script setup>
import { normalizeHex } from '../../engine/color.js'

const props = defineProps({ label: { type: String, required: true }, modelValue: { type: String, default: '#ffffff' }, hideLabel: Boolean })
const emit = defineEmits(['update:modelValue'])
function type(event) {
  const hex = normalizeHex(event.target.value)
  if (hex) emit('update:modelValue', hex)
  event.target.value = hex ?? props.modelValue
}
</script>

<template>
  <div class="color-field">
    <span :class="hideLabel ? 'sr-only' : 'field-label'">{{ label }}</span>
    <span class="color-control">
      <label class="well" :style="{ background: modelValue }">
        <input type="color" :value="modelValue" :aria-label="label" @input="emit('update:modelValue', $event.target.value)">
      </label>
      <input type="text" :value="modelValue" :aria-label="`${label} hex code`" maxlength="7" spellcheck="false" @change="type" @keydown.enter="$event.target.blur()">
    </span>
  </div>
</template>

<style scoped>
.color-field { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
.color-control { display: flex; align-items: center; gap: 0.5rem; }
.well { position: relative; inline-size: 2rem; block-size: 2rem; border-radius: 0.7rem; box-shadow: inset 0 0 0 1px rgb(16 40 90 / 16%); cursor: pointer; }
.well input { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; opacity: 0; cursor: pointer; }
.well:focus-within { outline: 2.5px solid var(--accent); outline-offset: 2px; }
input[type="text"] { inline-size: 5.1rem; padding: 0.4rem 0.5rem; }
</style>
