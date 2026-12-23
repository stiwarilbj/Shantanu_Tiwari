<script setup>
import { useElementSize, usePreferredReducedMotion } from '@vueuse/core'
import { Crop, Scissors, SquareDashed } from 'lucide-vue-next'
import { computed, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { LOOP_SECONDS } from '../../engine/motion.js'
import { hitLayer, snapMove } from '../../engine/snapping.js'
import { createCompositor, renderer } from '../../engine/studio-engine.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import LightOrb from './LightOrb.vue'
import MeshNodes from './MeshNodes.vue'
import SafeZones from './SafeZones.vue'
import SelectionBox from './SelectionBox.vue'

const props = defineProps({ design: { type: Object, required: true }, editable: Boolean, label: { type: String, required: true } })
const studio = useStudio()
const ui = useUi()
const root = ref(null)
const frame = ref(null)
const main = ref(null)
const before = ref(null)
const ambient = ref(null)
const failed = ref('')
const pan = ref({ x: 0, y: 0 })
const region = ref(null)
const settling = ref(false)
let settleTimer
const { width: rootWidth, height: rootHeight } = useElementSize(root)
const reducedMotion = usePreferredReducedMotion()
const compositor = createCompositor()
const beforeCompositor = createCompositor()

const area = computed(() => {
  const side = open => (open && !ui.compact ? 332 : 24)
  const short = rootHeight.value < 560
  const sheet = ui.compact && (ui.panels.tray || ui.panels.inspector)
  return {
    left: side(ui.panels.tray),
    right: side(ui.panels.inspector),
    top: ui.compact ? 72 : 88,
    bottom: sheet ? Math.min(rootHeight.value * (ui.panels.tray ? 0.62 : 0.56), ui.panels.tray ? 480 : 448) + 24 : ui.panels.dock ? (short ? 140 : 190) : 72,
  }
})
const box = computed(() => {
  const w = Math.max(80, rootWidth.value - area.value.left - area.value.right)
  const h = Math.max(80, rootHeight.value - area.value.top - area.value.bottom)
  const scale = Math.min(w / props.design.width, h / props.design.height) * ui.zoom
  const width = props.design.width * scale
  const height = props.design.height * scale
  return { scale, width, height, left: area.value.left + (w - width) / 2 + pan.value.x, top: area.value.top + (h - height) / 2 + pan.value.y }
})
const frameStyle = computed(() => ({ left: `${box.value.left}px`, top: `${box.value.top}px`, width: `${box.value.width}px`, height: `${box.value.height}px` }))
const pixels = computed(() => {
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const cap = Math.min(1, 1800 / Math.max(box.value.width * ratio, box.value.height * ratio))
  return { width: Math.round(box.value.width * ratio * cap), height: Math.round(box.value.height * ratio * cap) }
})
const moving = computed(() => props.design.motion.on)
const hasMesh = computed(() => props.design.layers.some(layer => layer.visible && layer.style === 'mesh-gradients'))
const lit = computed(() => props.design.layers.some(layer => layer.visible && ['style', 'mix'].includes(layer.type)))
const selection = computed(() => (props.editable ? studio.selectedLayers : []))

// ---- Drawing -----------------------------------------------------------------------------
let request = 0
let phase = 0
let last = 0
let quality = 1
let slow = 0
const pointer = { x: 0, y: 0, tx: 0, ty: 0 }

function draw(now) {
  request = 0
  if (!main.value || !rootWidth.value) return
  if (moving.value) {
    const gap = last ? Math.min(now - last, 200) : 16
    phase = (phase + (gap / 1000 / LOOP_SECONDS) * props.design.motion.speed) % 1
    pointer.x += (pointer.tx - pointer.x) * 0.12
    pointer.y += (pointer.ty - pointer.y) * 0.12
    // Lower the shader resolution while moving if this device can't keep up, and raise it again if it can.
    slow = slow * 0.85 + gap * 0.15
    if (slow > 42) quality = Math.max(0.25, quality * 0.92)
    else if (slow < 22) quality = Math.min(1, quality * 1.03)
  }
  last = moving.value ? now : 0
  try {
    const picture = compositor.render(toRaw(props.design), {
      ...pixels.value,
      phase: moving.value ? phase : 0,
      pointer: moving.value ? [pointer.x, pointer.y] : [0, 0],
      quality: moving.value ? Math.round(quality * 8) / 8 || 0.25 : 1,
    })
    const canvas = main.value
    if (canvas.width !== picture.width || canvas.height !== picture.height) Object.assign(canvas, { width: picture.width, height: picture.height })
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(picture, 0, 0)
    // The room picks up the artwork's colors.
    const glow = ambient.value.getContext('2d')
    glow.imageSmoothingQuality = 'high'
    glow.clearRect(0, 0, 32, 20)
    glow.drawImage(canvas, 0, 0, 32, 20)
    failed.value = ''
  } catch (error) {
    failed.value = error.message
  }
  if (moving.value) schedule()
}
function schedule() {
  if (!request) request = requestAnimationFrame(draw)
}
watch([() => props.design, pixels, moving, () => studio.revision], schedule, { deep: true })
onMounted(() => {
  schedule()
  document.fonts.addEventListener('loadingdone', fontsReady)
  root.value.addEventListener('wheel', wheel, { passive: false })
})
onBeforeUnmount(() => {
  cancelAnimationFrame(request)
  document.fonts.removeEventListener('loadingdone', fontsReady)
})
function fontsReady() {
  compositor.clear()
  schedule()
}
renderer.onRestored = () => { compositor.clear(); schedule() }

// ---- Before and after ----------------------------------------------------------------------
const earlier = computed(() => {
  if (!ui.compare.on) return null
  const entry = studio.history[Math.min(ui.compare.step, studio.history.length - 1)]
  return entry ? JSON.parse(entry.state).docs[studio.mode] : null
})
watch([earlier, pixels, before], () => {
  if (!earlier.value || !before.value) return
  const scale = Math.min(pixels.value.width / earlier.value.width, pixels.value.height / earlier.value.height)
  const picture = beforeCompositor.render(earlier.value, { width: earlier.value.width * scale, height: earlier.value.height * scale })
  Object.assign(before.value, { width: pixels.value.width, height: pixels.value.height })
  const ctx = before.value.getContext('2d')
  ctx.fillStyle = '#dfe6f0'
  ctx.fillRect(0, 0, before.value.width, before.value.height)
  ctx.drawImage(picture, (before.value.width - picture.width) / 2, (before.value.height - picture.height) / 2)
}, { flush: 'post' })
function dragDivider(event) {
  const target = event.currentTarget
  target.setPointerCapture(event.pointerId)
  const move = next => {
    const bounds = frame.value.getBoundingClientRect()
    ui.compare.at = Math.min(0.98, Math.max(0.02, (next.clientX - bounds.left) / bounds.width))
  }
  target.addEventListener('pointermove', move)
  target.addEventListener('lostpointercapture', () => target.removeEventListener('pointermove', move), { once: true })
}

// ---- Pointer work ----------------------------------------------------------------------------
function toDesign(clientX, clientY) {
  const bounds = frame.value.getBoundingClientRect()
  return { x: ((clientX - bounds.left) / bounds.width) * props.design.width, y: ((clientY - bounds.top) / bounds.height) * props.design.height }
}
function wheel(event) {
  if (event.target.closest('[data-panel]')) return
  event.preventDefault()
  if (event.ctrlKey || event.metaKey) ui.zoom = Math.min(6, Math.max(0.3, ui.zoom * Math.exp(-event.deltaY * 0.0045)))
  else if (ui.zoom > 1.02) pan.value = { x: pan.value.x - event.deltaX, y: pan.value.y - event.deltaY }
}
watch(() => ui.zoom, zoom => { if (zoom <= 1) pan.value = { x: 0, y: 0 } })
watch(() => [area.value.left, area.value.right, area.value.bottom, props.design.id, props.design.width, props.design.height], () => {
  settling.value = true
  clearTimeout(settleTimer)
  settleTimer = setTimeout(() => { settling.value = false }, 420)
})
function hover(event) {
  if (!moving.value || reducedMotion.value === 'reduce' || event.pointerType === 'touch') return
  const bounds = root.value.getBoundingClientRect()
  pointer.tx = ((event.clientX - bounds.left) / bounds.width) * 2 - 1
  pointer.ty = ((event.clientY - bounds.top) / bounds.height) * 2 - 1
}

const pinch = new Map()
function press(event) {
  if (event.pointerType === 'touch') {
    pinch.set(event.pointerId, event)
    if (pinch.size === 2) return startPinch()
  }
  if (event.button !== 0) return
  const start = toDesign(event.clientX, event.clientY)
  if (ui.tool === 'cut') return drawRegion(event, start)
  if (!props.editable) return
  const hit = [...props.design.layers].reverse().find(layer => layer.visible && !layer.locked && hitLayer(layer, start.x, start.y))
  const extend = event.shiftKey || event.metaKey || event.ctrlKey
  if (!hit) return studio.select(null)
  if (extend || !studio.selected.includes(hit.id)) studio.select(hit.id, extend)
  const layers = studio.selectedLayers.filter(layer => !layer.fill && !layer.locked)
  if (!layers.length || !studio.selected.includes(hit.id)) return
  const origins = layers.map(layer => ({ layer, x: layer.x, y: layer.y }))
  const lead = origins.find(({ layer }) => layer.id === hit.id) ?? origins[0]
  const others = props.design.layers.filter(layer => layer.visible && !layer.fill && !studio.selected.includes(layer.id))
  let moved = false
  track(event, (now, next) => {
    let dx = now.x - start.x
    let dy = now.y - start.y
    if (!moved && Math.hypot(dx, dy) * box.value.scale < 4) return
    moved = true
    if (next.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0)
    ui.guides = []
    if (ui.snapping && !next.altKey) {
      const snapped = snapMove({ ...toRaw(lead.layer), x: lead.x + dx, y: lead.y + dy }, others, props.design, 7 / box.value.scale)
      dx = snapped.x - lead.x
      dy = snapped.y - lead.y
      ui.guides = snapped.guides
    }
    for (const { layer, x, y } of origins) Object.assign(layer, { x: x + dx, y: y + dy })
  }, () => {
    ui.guides = []
    if (moved) studio.record(layers.length > 1 ? 'Move layers' : 'Move layer')
  })
}
function track(event, onMove, onEnd) {
  const target = root.value
  target.setPointerCapture(event.pointerId)
  const move = next => { if (next.pointerId === event.pointerId) onMove(toDesign(next.clientX, next.clientY), next) }
  const end = () => {
    target.removeEventListener('pointermove', move)
    onEnd?.()
  }
  target.addEventListener('pointermove', move)
  target.addEventListener('lostpointercapture', end, { once: true })
}
function startPinch() {
  const spread = () => { const [a, b] = [...pinch.values()]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }
  const first = spread()
  const zoom = ui.zoom
  const move = next => {
    if (!pinch.has(next.pointerId)) return
    pinch.set(next.pointerId, next)
    if (pinch.size === 2) ui.zoom = Math.min(6, Math.max(0.3, (zoom * spread()) / first))
  }
  const end = () => { if (pinch.size < 2) window.removeEventListener('pointermove', move) }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', end)
}
function release(event) { pinch.delete(event.pointerId) }

function drawRegion(event, start) {
  region.value = null
  const { width, height } = props.design
  const inside = point => ({ x: Math.min(width, Math.max(0, point.x)), y: Math.min(height, Math.max(0, point.y)) })
  const from = inside(start)
  track(event, now => {
    const to = inside(now)
    region.value = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y), done: false }
  }, () => {
    if (!region.value) return
    if (region.value.w * box.value.scale < 12 || region.value.h * box.value.scale < 12) region.value = null
    else region.value.done = true
  })
}
watch(() => ui.tool, tool => {
  // A ready-made region means the tool also works from the keyboard.
  region.value = tool === 'cut'
    ? { x: props.design.width * 0.3, y: props.design.height * 0.3, w: props.design.width * 0.4, h: props.design.height * 0.4, done: true }
    : null
})
function nudgeRegion(event) {
  const step = props.design.width * (event.shiftKey ? 0.05 : 0.01)
  const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
  if (!by) return
  event.preventDefault()
  event.stopPropagation()
  const r = region.value
  if (event.altKey) {
    r.w = Math.min(props.design.width - r.x, Math.max(20, r.w + by[0]))
    r.h = Math.min(props.design.height - r.y, Math.max(20, r.h + by[1]))
  } else {
    r.x = Math.min(props.design.width - r.w, Math.max(0, r.x + by[0]))
    r.y = Math.min(props.design.height - r.h, Math.max(0, r.y + by[1]))
  }
}
function usePatch(place) {
  const patch = studio.cutPatch(region.value)
  ui.tool = 'move'
  if (place) studio.place(patch)
  else ui.toast('Patch saved to your tray')
}
function crop() {
  if (studio.cropLayer(region.value)) ui.tool = 'move'
  else ui.toast('Draw the box over the layer you selected, then crop it', 'bad')
}
const percent = (value, whole) => `${(value / whole) * 100}%`
const regionStyle = computed(() => region.value && {
  left: percent(region.value.x, props.design.width), top: percent(region.value.y, props.design.height),
  width: percent(region.value.w, props.design.width), height: percent(region.value.h, props.design.height),
})
defineExpose({ toDesign, frame })
</script>

<template>
  <div
    ref="root" class="stage" :class="{ cutting: ui.tool === 'cut', receiving: ui.drag }" data-drop="stage"
    @pointerdown="press" @pointermove="hover" @pointerup="release" @pointercancel="release">
    <canvas ref="ambient" class="ambient" width="32" height="20" aria-hidden="true" />
    <div ref="frame" class="frame" :class="{ settling, transparent: !design.background }" :style="frameStyle">
      <canvas ref="main" class="picture" role="img" :aria-label="label" />
      <template v-if="earlier">
        <canvas ref="before" class="picture before" aria-hidden="true" :style="{ clipPath: `inset(0 ${(1 - ui.compare.at) * 100}% 0 0)` }" />
        <span class="side-label left">Before</span>
        <span class="side-label right">Now</span>
        <button
          type="button" class="divider" role="slider" aria-label="Compare before and now" aria-valuemin="0" aria-valuemax="100"
          :aria-valuenow="Math.round(ui.compare.at * 100)" :style="{ left: `${ui.compare.at * 100}%` }"
          @pointerdown.stop="dragDivider"
          @keydown.left.prevent.stop="ui.compare.at = Math.max(0.02, ui.compare.at - 0.05)"
          @keydown.right.prevent.stop="ui.compare.at = Math.min(0.98, ui.compare.at + 0.05)"><i /></button>
      </template>
      <SafeZones v-if="ui.safeZone !== 'none'" :kind="ui.safeZone" />
      <slot />
      <template v-if="!earlier && ui.tool === 'move'">
        <SelectionBox v-for="layer in selection" :key="layer.id" :layer="layer" :design="design" :solo="selection.length === 1" :scale="box.scale" :to-design="toDesign" />
        <MeshNodes v-if="hasMesh && ui.showNodes" :design="design" :to-design="toDesign" />
        <LightOrb v-if="ui.showLight && lit" :design="design" :to-design="toDesign" />
      </template>
      <i v-for="guide in ui.guides" :key="`${guide.axis}${guide.at}`" class="guide" :class="guide.axis" :style="{ [guide.axis === 'x' ? 'left' : 'top']: percent(guide.at, guide.axis === 'x' ? design.width : design.height) }" />
      <div v-if="region" class="region" :style="regionStyle" tabindex="0" role="group" aria-label="Cut box. Arrow keys move it, Alt with arrow keys resizes it." @keydown="nudgeRegion">
        <div v-if="region.done" class="region-actions glass" @pointerdown.stop>
          <button type="button" class="chip-button" @click="usePatch(true)"><Scissors :size="15" aria-hidden="true" /> Place on canvas</button>
          <button type="button" class="chip-button" @click="usePatch(false)"><SquareDashed :size="15" aria-hidden="true" /> Save patch</button>
          <button v-if="studio.layer && studio.layer.type !== 'mosaic' && studio.layer.type !== 'text'" type="button" class="chip-button" @click="crop"><Crop :size="15" aria-hidden="true" /> Crop layer</button>
        </div>
      </div>
    </div>
    <p v-if="failed" class="failure glass" role="alert">This design couldn’t be drawn. Undo the last change to get it back. ({{ failed }})</p>
  </div>
</template>

<style scoped>
.stage { position: absolute; inset: 0; overflow: clip; touch-action: none; user-select: none; -webkit-user-select: none; }
.ambient { position: absolute; inset: -12%; inline-size: 124%; block-size: 124%; opacity: 0.62; filter: blur(46px) saturate(1.25); pointer-events: none; }
.stage::after { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 42%, rgb(255 255 255 / 34%), rgb(236 243 252 / 46%)); content: ""; pointer-events: none; }
.frame { position: absolute; z-index: 1; border-radius: 0.5rem; box-shadow: 0 40px 90px -30px rgb(14 30 70 / 55%), 0 10px 30px rgb(14 30 70 / 16%); }
.frame.transparent { background: repeating-conic-gradient(#dfe5ee 0 25%, #f7f9fc 0 50%) 0 0 / 1.1rem 1.1rem; }
.frame.settling { transition: left 380ms cubic-bezier(0.25, 0.9, 0.3, 1), top 380ms cubic-bezier(0.25, 0.9, 0.3, 1), width 380ms cubic-bezier(0.25, 0.9, 0.3, 1), height 380ms cubic-bezier(0.25, 0.9, 0.3, 1); }
.picture { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; border-radius: inherit; pointer-events: none; }
.receiving .frame { outline: 3px solid white; outline-offset: 5px; }
.cutting { cursor: crosshair; }
.divider { position: absolute; z-index: 3; inset-block: 0; inline-size: 2.5rem; padding: 0; margin-inline-start: -1.25rem; border: 0; background: none; cursor: ew-resize; touch-action: none; }
.divider::before { position: absolute; inset: 0 auto; inset-inline-start: calc(50% - 1px); inline-size: 2px; background: white; box-shadow: 0 0 10px rgb(10 25 60 / 45%); content: ""; }
.divider i { position: absolute; inset: calc(50% - 1.1rem) auto auto calc(50% - 1.1rem); inline-size: 2.2rem; block-size: 2.2rem; border-radius: 50%; background: white; box-shadow: 0 4px 14px rgb(10 25 60 / 35%); }
.divider i::before { position: absolute; inset: 0; display: grid; place-items: center; color: var(--ink); font: 600 1rem/1 var(--ui); content: "‹ ›"; }
.side-label { position: absolute; z-index: 2; inset-block-start: 0.75rem; padding: 0.25rem 0.65rem; border-radius: 1rem; background: rgb(14 28 60 / 62%); color: white; font-size: 0.75rem; font-weight: 600; }
.side-label.left { inset-inline-start: 0.75rem; }
.side-label.right { inset-inline-end: 0.75rem; }
.guide { position: absolute; z-index: 4; background: #ff3d7f; pointer-events: none; }
.guide.x { inset-block: -1.5rem; inline-size: 1.5px; margin-inline-start: -0.75px; }
.guide.y { inset-inline: -1.5rem; block-size: 1.5px; margin-block-start: -0.75px; }
.region { position: absolute; z-index: 5; border-radius: 0.3rem; box-shadow: 0 0 0 2px white, 0 0 0 4px rgb(35 85 212 / 80%), 0 0 0 200vmax rgb(14 28 60 / 34%); clip-path: none; }
.region-actions { position: absolute; inset-block-start: calc(100% + 0.75rem); inset-inline-start: 50%; display: flex; gap: 0.35rem; padding: 0.4rem; border-radius: 1.4rem; translate: -50% 0; white-space: nowrap; cursor: default; }
.failure { position: absolute; z-index: 6; inset: auto 1rem 9rem; inline-size: fit-content; max-inline-size: 30rem; margin-inline: auto; padding: 0.8rem 1.1rem; }
</style>
