<script setup>
import { motion } from 'motion-v'
import { useId } from 'vue'

defineProps({
  label: { type: String, required: true },
  modelValue: { type: [String, Number, Boolean], default: '' },
  // [value, name] pairs, with an optional icon component third
  options: { type: Array, required: true },
  hideLabel: Boolean,
  // A dragged item can rest on a segment to open it. This names the segments for drag.js.
  drops: { type: String, default: '' },
})
defineEmits(['update:modelValue'])
const id = useId()
</script>

<template>
  <div class="segmented-field" role="radiogroup" :aria-labelledby="`${id}-label`">
    <span :id="`${id}-label`" :class="hideLabel ? 'sr-only' : 'field-label'">{{ label }}</span>
    <div class="segments">
      <label v-for="[value, name, icon] in options" :key="value" :class="{ on: value === modelValue }" :title="icon ? name : undefined" :data-drop="drops ? `${drops}-${value}` : undefined">
        <motion.span v-if="value === modelValue" class="segment-pill" :layout-id="`${id}-pill`" :transition="{ type: 'spring', stiffness: 520, damping: 40 }" />
        <input type="radio" :name="id" :checked="value === modelValue" :aria-label="name" @change="$emit('update:modelValue', value)">
        <component :is="icon" v-if="icon" :size="17" aria-hidden="true" />
        <span v-else class="segment-name">{{ name }}</span>
      </label>
    </div>
  </div>
</template>

<style scoped>
.segmented-field { display: grid; gap: 0.45rem; }
.segments { display: flex; flex-wrap: wrap; gap: 0.15rem; padding: 0.2rem; border-radius: var(--round-inside); background: rgb(24 52 104 / 8%); }
label {
  position: relative; flex: 1 1 auto; display: flex; align-items: center; justify-content: center; min-block-size: 1.95rem; padding-inline: 0.65rem;
  border-radius: 0.78rem; color: var(--ink-soft); font-size: 0.8125rem; font-weight: 550; cursor: pointer; text-align: center;
}
label:hover, label.on { color: var(--ink); }
.segment-pill { position: absolute; inset: 0; border-radius: inherit; background: white; box-shadow: 0 2px 8px rgb(24 52 104 / 16%); }
input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
label:has(input:focus-visible) { outline: 2.5px solid var(--accent); outline-offset: 1px; }
.segment-name { white-space: nowrap; }
.segment-name, svg { position: relative; pointer-events: none; }
@media (pointer: coarse) { label { min-block-size: 2.5rem; } }
</style>
