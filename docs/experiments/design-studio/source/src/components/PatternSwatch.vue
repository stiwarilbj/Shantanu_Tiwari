<script setup>
import { computed, onMounted, ref, toRaw, watch } from 'vue'
import { luminance } from '../engine/color.js'
import { createPattern, drawPattern } from '../engine/patterns.js'

// A see-through piece of a pattern. `view` is how much of the design it shows, in design units.
const props = defineProps({ pattern: { type: Object, required: true }, view: { type: Array, default: () => [480, 300] }, size: { type: Number, default: 280 } })
const canvas = ref(null)
const pale = computed(() => props.pattern.kind !== 'grain' && luminance(props.pattern.color) > 0.6)
function paint() {
  const [width, height] = props.view
  const scale = props.size / width
  Object.assign(canvas.value, { width: props.size, height: Math.round(height * scale) })
  const ctx = canvas.value.getContext('2d')
  ctx.scale(scale, scale)
  drawPattern(ctx, { ...createPattern(props.pattern.kind), ...toRaw(props.pattern) }, width, height)
}
onMounted(paint)
watch(() => [props.pattern, props.view, props.size], paint, { deep: true })
</script>

<template><canvas ref="canvas" class="pattern-swatch" :class="{ pale }" aria-hidden="true" /></template>

<style scoped>
.pattern-swatch { display: block; inline-size: 100%; block-size: 100%; object-fit: cover; }
</style>
