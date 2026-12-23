<script setup>
import { computed, reactive, watch } from 'vue'
import { slug } from '../../export/files.js'
import { useJob } from '../../export/job.js'
import { capSize, formats, renderImage } from '../../export/raster.js'
import SegmentedField from '../fields/SegmentedField.vue'
import SliderField from '../fields/SliderField.vue'
import SwitchField from '../fields/SwitchField.vue'
import JobButton from './JobButton.vue'

const props = defineProps({ subject: { type: Object, required: true } })
const emit = defineEmits(['transparent'])
const { job, run } = useJob()
const options = reactive({ format: 'png', quality: 0.92, transparent: false, size: '4k', width: 1920, height: 1080 })
const sizes = [['1x', '1x'], ['2x', '2x'], ['3x', '3x'], ['2k', '2K'], ['4k', '4K'], ['custom', 'Custom']]
const ratio = computed(() => props.subject.width / props.subject.height)
const wanted = computed(() => {
  const { width, height } = props.subject
  if (options.size === 'custom') return { width: options.width, height: options.height }
  if (options.size.endsWith('x')) return { width: width * Number(options.size[0]), height: height * Number(options.size[0]) }
  const k = (options.size === '4k' ? 3840 : 2560) / Math.max(width, height)
  return { width: width * k, height: height * k }
})
const size = computed(() => capSize(Math.max(1, wanted.value.width), Math.max(1, wanted.value.height)))
const transparent = computed(() => formats[options.format].transparent && (props.subject.alwaysClear || (props.subject.clear && options.transparent)))
watch(transparent, on => emit('transparent', Boolean(on)), { immediate: true })
watch(() => props.subject, subject => {
  options.width = Math.round(subject.width)
  options.height = Math.round(subject.height)
}, { immediate: true })
function setSide(side, event) {
  const value = Math.round(Math.min(8192, Math.max(16, Number(event.target.value) || options[side])))
  event.target.value = options[side] = value
  // Designs redraw for any shape. Everything else keeps its own proportions.
  if (props.subject.reframes) return
  if (side === 'width') options.height = Math.max(1, Math.round(value / ratio.value))
  else options.width = Math.max(1, Math.round(value * ratio.value))
}
const vectorNote = computed(() => ({
  full: 'Everything here saves as crisp shapes you can edit in a design app.',
  mixed: 'Mosaics, patterns, and text save as crisp shapes. Shaded styles and photos are placed inside as pictures.',
  none: 'This has shading that shapes can’t hold, so the SVG contains it as a picture. PNG gives the same quality in a simpler file.',
})[props.subject.vector])
const save = () => run(async () => ({
  blob: await renderImage(props.subject, { ...size.value, format: options.format, quality: options.quality, transparent: transparent.value }),
  name: `${slug(props.subject.name)}-${size.value.width}x${size.value.height}.${options.format}`,
}))
</script>

<template>
  <SegmentedField v-model="options.format" label="Format" :options="Object.entries(formats).map(([id, { name }]) => [id, name])" />
  <p v-if="options.format === 'svg'" class="field-hint">{{ vectorNote }}</p>
  <SliderField v-if="formats[options.format].quality" v-model="options.quality" label="Quality" :min="0.3" :max="1" :factor="100" unit="%" :reset="0.92" />
  <template v-if="formats[options.format].transparent">
    <p v-if="subject.alwaysClear" class="field-hint">Saves with a transparent background.</p>
    <SwitchField v-else-if="subject.clear" v-model="options.transparent" label="Transparent background" hint="Keeps the objects and leaves out what fills the back." />
  </template>
  <SegmentedField v-model="options.size" label="Size" :options="sizes" />
  <div v-if="options.size === 'custom'" class="sides">
    <label class="stack"><span class="field-label">Width</span><input type="number" min="16" max="8192" :value="options.width" @change="setSide('width', $event)"></label>
    <label class="stack"><span class="field-label">Height</span><input type="number" min="16" max="8192" :value="options.height" @change="setSide('height', $event)"></label>
  </div>
  <p class="final"><b>{{ size.width }} × {{ size.height }} pixels</b><span v-if="size.capped && options.format !== 'svg'" class="field-hint"> This is the largest size this browser can draw.</span></p>
  <JobButton :job="job" :label="`Download ${formats[options.format].name}`" @start="save" />
</template>

<style scoped>
.sides { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }
.final b { font-variant-numeric: tabular-nums; }
</style>
