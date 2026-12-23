<script setup>
import { Code, Wind } from 'lucide-vue-next'
import { computed, reactive, ref, watch, watchEffect } from 'vue'
import { findCodec, gifSizes, motionFormats, motionSize, motionSizes, renderMotion } from '../../export/animation.js'
import { copyText } from '../../export/clipboard.js'
import { slug } from '../../export/files.js'
import { useJob } from '../../export/job.js'
import { webBackground } from '../../export/snippets.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import SegmentedField from '../fields/SegmentedField.vue'
import SliderField from '../fields/SliderField.vue'
import JobButton from './JobButton.vue'

const props = defineProps({ subject: { type: Object, required: true }, current: Boolean })
const emit = defineEmits(['loop'])
const studio = useStudio()
const ui = useUi()
const { job, run, cancel } = useJob()
const options = reactive({ format: 'mp4', size: '1080', gifSize: '480', fps: 30, seconds: 6 })
const usable = reactive({ mp4: true, webm: true, gif: true })
const checked = ref(false)
const still = computed(() => props.current && !studio.design?.motion.on)
const size = computed(() => {
  const [, , longest] = options.format === 'gif' ? gifSizes.find(([id]) => id === options.gifSize) : motionSizes.find(([id]) => id === options.size)
  return motionSize(props.subject, options.format, longest)
})
watch(() => options.format, format => { if (!motionFormats[format].rates.includes(options.fps)) options.fps = motionFormats[format].rates[1] ?? 30 })
watchEffect(() => emit('loop', still.value || !props.subject.animated ? 0 : options.seconds))
// Ask the browser what it can really encode instead of guessing from its name.
Promise.all(['mp4', 'webm'].map(async format => { usable[format] = Boolean(await findCodec(format, { width: 1920, height: 1080, fps: 30 })) })).then(() => {
  checked.value = true
  if (!usable[options.format]) options.format = usable.webm ? 'webm' : 'gif'
})
const missing = computed(() => ['mp4', 'webm'].filter(format => !usable[format]).map(format => motionFormats[format].name))
const save = () => run(async progress => ({
  blob: await renderMotion(props.subject, { ...size.value, ...progress, format: options.format, fps: options.fps, seconds: options.seconds }),
  name: `${slug(props.subject.name)}-loop-${size.value.width}x${size.value.height}.${options.format}`,
}))
async function copySnippet() {
  try {
    await copyText(webBackground(props.subject.design, options.seconds < 8 ? 14 : options.seconds))
    ui.toast('Web background copied')
  } catch (error) {
    ui.toast(error.message, 'bad')
  }
}
function turnOn() {
  studio.change('Turn on Ambient Motion', design => { design.motion.on = true })
}
</script>

<template>
  <p v-if="!subject.animated" class="field-hint">Nothing in this design moves yet. Add a style such as Aurora Glow or Liquid Color Flow, then come back.</p>
  <template v-else-if="still">
    <p>Ambient Motion is off for this design. Turn it on to preview and export a seamless loop.</p>
    <button type="button" class="solid-button" @click="turnOn"><Wind :size="17" aria-hidden="true" /> Turn on Ambient Motion</button>
  </template>
  <template v-else>
    <SegmentedField v-model="options.format" label="Format" :options="Object.entries(motionFormats).filter(([id]) => usable[id]).map(([id, { name }]) => [id, name])" />
    <p v-if="checked && missing.length" class="field-hint">{{ missing.join(' and ') }} {{ missing.length > 1 ? 'aren’t' : 'isn’t' }} available because this browser has no encoder for {{ missing.length > 1 ? 'them' : 'it' }}.</p>
    <SegmentedField v-if="options.format === 'gif'" v-model="options.gifSize" label="Longest side" :options="gifSizes.map(([id, name]) => [id, name])" />
    <SegmentedField v-else v-model="options.size" label="Size" :options="motionSizes.map(([id, name]) => [id, name])" />
    <SegmentedField v-model="options.fps" label="Frames per second" :options="motionFormats[options.format].rates.map(rate => [rate, `${rate}`])" />
    <p v-if="options.format === 'gif'" class="field-hint">GIF tops out at 50 frames per second and 256 colors a frame. MP4 and WebM look smoother and are smaller.</p>
    <SliderField v-model="options.seconds" label="Loop length" :min="2" :max="20" :step="1" unit=" s" :reset="6" />
    <p class="final"><b>{{ size.width }} × {{ size.height }} pixels, {{ Math.round(options.fps * options.seconds) }} frames</b></p>
    <JobButton :job="job" steps :label="`Download ${motionFormats[options.format].name}`" @start="save" @cancel="cancel" />
  </template>
  <div v-if="subject.design" class="stack snippet">
    <h3>Light web background</h3>
    <p class="field-hint">HTML and CSS that drift this design’s colors behind a web page. No video, image, or script needed.</p>
    <button type="button" class="chip-button" @click="copySnippet"><Code :size="15" aria-hidden="true" /> Copy HTML and CSS</button>
  </div>
</template>

<style scoped>
.final b { font-variant-numeric: tabular-nums; }
.snippet { margin-block-start: 0.6rem; }
.snippet .chip-button { justify-self: start; }
</style>
