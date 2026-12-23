<script setup>
defineProps({ label: { type: String, required: true }, modelValue: Boolean, hint: { type: String, default: '' }, disabled: Boolean })
defineEmits(['update:modelValue'])
</script>

<template>
  <label class="switch-field" :class="{ disabled }">
    <span><span class="field-label">{{ label }}</span><span v-if="hint" class="field-hint">{{ hint }}</span></span>
    <input type="checkbox" role="switch" :checked="modelValue" :disabled="disabled" @change="$emit('update:modelValue', $event.target.checked)">
  </label>
</template>

<style scoped>
.switch-field { display: flex; align-items: center; justify-content: space-between; gap: 1rem; cursor: pointer; min-block-size: 1.75rem; }
.switch-field.disabled { opacity: 0.5; cursor: default; }
.field-hint { display: block; margin-block-start: 0.15rem; }
input {
  flex: none; position: relative; inline-size: 2.5rem; block-size: 1.5rem; margin: 0; appearance: none; border-radius: 1rem;
  background: rgb(20 45 90 / 20%); cursor: inherit; transition: background-color 180ms;
}
input::after {
  position: absolute; inset: 0.17rem auto auto 0.17rem; inline-size: 1.16rem; block-size: 1.16rem; border-radius: 50%; background: white;
  box-shadow: 0 1px 4px rgb(16 40 90 / 35%); content: ""; transition: translate 180ms cubic-bezier(0.3, 1.4, 0.5, 1);
}
input:checked { background: var(--accent); }
input:checked::after { translate: 1rem 0; }
input:focus-visible { outline: 2.5px solid var(--accent); outline-offset: 2px; }
</style>
