<script setup>
import { computed } from 'vue'

const props = defineProps({
  label: { type: String, required: true },
  modelValue: { type: Number, required: true },
  min: { type: Number, default: 0 },
  max: { type: Number, default: 1 },
  step: { type: Number, default: 0.01 },
  // Shown value = stored value * factor, such as 0.5 shown as 50 with a factor of 100.
  factor: { type: Number, default: 1 },
  unit: { type: String, default: '' },
  reset: { type: Number, default: undefined },
  disabled: Boolean,
  mixed: Boolean,
})
const emit = defineEmits(['update:modelValue'])
const digits = computed(() => Math.max(0, Math.ceil(-Math.log10(props.step * props.factor) - 1e-6)))
const shown = computed(() => Number((props.modelValue * props.factor).toFixed(digits.value)))
const filled = computed(() => `${((props.modelValue - props.min) / (props.max - props.min)) * 100}%`)
function set(value) {
  const number = Number(value)
  if (Number.isFinite(number)) emit('update:modelValue', Math.min(props.max, Math.max(props.min, number)))
}
function type(event) {
  if (event.target.value.trim() !== '') set(Number(event.target.value) / props.factor)
  event.target.value = props.mixed ? '' : shown.value
}
</script>

<template>
  <div class="slider-field" :class="{ disabled }">
    <label>
      <span class="field-label">{{ label }}</span>
      <input
        type="range" :min="min" :max="max" :step="step" :value="modelValue" :disabled="disabled" :aria-label="label"
        :aria-valuetext="mixed ? 'Mixed' : `${shown}${unit}`" :style="{ '--filled': filled }"
        @click="mixed && set($event.target.value)" @input="set($event.target.value)" @dblclick="reset !== undefined && set(reset)">
    </label>
    <span class="slider-value">
      <input type="text" inputmode="decimal" :value="mixed ? '' : shown" :placeholder="mixed ? 'Mixed' : undefined" :disabled="disabled" :aria-label="`${label} value`" @change="type" @keydown.enter="$event.target.blur()">{{ mixed ? '' : unit }}
    </span>
  </div>
</template>

<style scoped>
.slider-field { position: relative; display: block; }
.slider-field.disabled { opacity: 0.45; }
label { display: grid; gap: 0.3rem; }
.field-label { padding-inline-end: 4rem; }
.slider-value {
  position: absolute; inset: 0 0 auto auto; display: flex; align-items: baseline;
  color: var(--ink-soft); font-size: 0.8125rem; font-variant-numeric: tabular-nums;
}
.slider-value input {
  inline-size: 3.2em; padding: 0.05rem 0.2rem; border: 0; border-radius: 0.35rem; background: transparent;
  color: inherit; font: inherit; text-align: end;
}
.slider-value input:placeholder-shown { inline-size: 4em; }
.slider-value input:hover, .slider-value input:focus { background: rgb(255 255 255 / 75%); }
input[type="range"] {
  --size: 1rem;
  inline-size: 100%; block-size: 1.5rem; margin: 0; border-radius: 0.6rem; background: none; appearance: none; cursor: pointer; touch-action: pan-y;
}
input[type="range"]::-webkit-slider-runnable-track {
  block-size: 0.3rem; border-radius: 1rem;
  background: linear-gradient(90deg, var(--accent) var(--filled), rgb(20 45 90 / 16%) var(--filled));
}
input[type="range"]::-moz-range-track { block-size: 0.3rem; border-radius: 1rem; background: rgb(20 45 90 / 16%); }
input[type="range"]::-moz-range-progress { block-size: 0.3rem; border-radius: 1rem; background: var(--accent); }
input[type="range"]::-webkit-slider-thumb {
  inline-size: var(--size); block-size: var(--size); margin-block-start: -0.35rem; appearance: none; border-radius: 50%;
  background: white; box-shadow: 0 1px 5px rgb(16 40 90 / 38%), 0 0 0 0.5px rgb(16 40 90 / 20%); transition: scale 140ms;
}
input[type="range"]::-moz-range-thumb {
  inline-size: var(--size); block-size: var(--size); border: 0; border-radius: 50%; background: white; box-shadow: 0 1px 5px rgb(16 40 90 / 38%);
}
input[type="range"]:active::-webkit-slider-thumb { scale: 1.18; }
@media (pointer: coarse) { input[type="range"] { --size: 1.4rem; block-size: 2.1rem; } input[type="range"]::-webkit-slider-thumb { margin-block-start: -0.55rem; } }
</style>
