<script setup>
import { useIntersectionObserver } from '@vueuse/core'
import { onBeforeUnmount, ref, toRaw, watch } from 'vue'
import { createDesign, createLayer } from '../engine/design.js'
import { drawTile } from '../engine/mosaic/tiles.js'
import { drawSample } from '../sample-pictures.js'
import { copyCanvas, createCanvas, thumbnail, whenIdle } from '../engine/studio-engine.js'

// Draws a design, a mosaic tile, or one layer source at thumbnail size once it scrolls into view.
const props = defineProps({
  design: { type: Object, default: null },
  tile: { type: Object, default: null },
  source: { type: Object, default: null },
  palette: { type: Array, default: () => ['#1f3b4d', '#d9573f', '#f0a04b', '#7fb7a6', '#f6ead2'] },
  size: { type: Number, default: 240 },
  ratio: { type: Number, default: 1 },
  label: { type: String, default: '' },
})
const canvas = ref(null)
const visible = ref(false)
const drawn = ref(false)
let cancel = () => {}
const { stop } = useIntersectionObserver(canvas, ([entry]) => { if (entry?.isIntersecting) { visible.value = true; stop() } }, { rootMargin: '200px' })

function paint() {
  if (!canvas.value) return
  if (props.tile) {
    const picture = createCanvas(props.size, props.size)
    drawTile(picture.getContext('2d'), props.tile, props.size)
    copyCanvas(picture, canvas.value)
  } else {
    let design = props.design
    if (props.source) {
      design = createDesign({ palette: props.palette, seed: props.source.seed || 'thumb', width: 640 * Math.min(1, props.ratio), height: 640 * Math.min(1, props.ratio) / props.ratio })
      design.layers.push(createLayer(props.source.type, design, {
        ...toRaw(props.source), x: design.width / 2, y: design.height / 2, w: design.width, h: design.height, fill: true, visible: true, opacity: 1, blend: 'normal', rotation: 0,
      }))
    }
    copyCanvas(thumbnail(toRaw(design), props.size), canvas.value)
  }
  drawn.value = true
}
watch([visible, () => props.design, () => props.tile, () => props.source, () => props.palette, () => props.size], () => {
  if (!visible.value) return
  cancel()
  const { design } = props
  const wait = () => { cancel = whenIdle(() => { try { paint() } catch { /* the stage reports drawing problems */ } }) }
  if (!design?.id?.startsWith('sample-')) return wait()
  let stopped = false
  cancel = () => { stopped = true }
  drawSample(canvas.value, design, props.size).then(done => {
    if (stopped) return
    if (done) drawn.value = true
    else wait()
  })
}, { deep: true })
onBeforeUnmount(() => cancel())
</script>

<template><canvas ref="canvas" class="thumb" :class="{ drawn }" :role="label ? 'img' : undefined" :aria-label="label || undefined" :aria-hidden="label ? undefined : true" /></template>

<style scoped>
.thumb { display: block; inline-size: 100%; block-size: 100%; opacity: 0; transition: opacity 300ms; }
.thumb.drawn { opacity: 1; }
</style>
