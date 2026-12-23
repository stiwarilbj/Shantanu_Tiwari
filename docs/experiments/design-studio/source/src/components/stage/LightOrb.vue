<script setup>
import { useStudio } from '../../stores/studio.js'

const props = defineProps({ design: { type: Object, required: true }, toDesign: { type: Function, required: true } })
const studio = useStudio()
const limit = value => Math.min(1.08, Math.max(-0.08, value))
const place = (x, y) => Object.assign(props.design.light, { x: limit(x), y: limit(y), on: true })
function drag(event) {
  const target = event.currentTarget
  target.setPointerCapture(event.pointerId)
  let moved = false
  const move = next => {
    moved = true
    const at = props.toDesign(next.clientX, next.clientY)
    place(at.x / props.design.width, at.y / props.design.height)
  }
  target.addEventListener('pointermove', move)
  target.addEventListener('lostpointercapture', () => {
    target.removeEventListener('pointermove', move)
    if (moved) studio.record('Move light')
  }, { once: true })
}
function nudge(event) {
  const step = event.shiftKey ? 0.08 : 0.02
  const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
  if (!by) return
  event.preventDefault()
  event.stopPropagation()
  place(props.design.light.x + by[0], props.design.light.y + by[1])
  studio.record('Move light', 'light')
}
</script>

<template>
  <button
    type="button" class="orb" :class="{ off: !design.light.on }" aria-label="Light source. Drag it or use the arrow keys." title="Light source"
    :style="{ left: `${design.light.x * 100}%`, top: `${design.light.y * 100}%` }" @pointerdown.stop="drag" @keydown="nudge" />
</template>

<style scoped>
.orb {
  position: absolute; z-index: 4; inline-size: 1.9rem; block-size: 1.9rem; margin: -0.95rem 0 0 -0.95rem; padding: 0; border: 0; border-radius: 50%;
  background: radial-gradient(circle at 36% 32%, white 8%, #ffe2a8 34%, var(--glow) 74%); cursor: grab; touch-action: none;
  box-shadow: 0 0 0 2.5px rgb(255 255 255 / 85%), 0 0 26px 8px rgb(255 190 90 / 60%), 0 4px 14px rgb(60 30 0 / 35%); transition: scale 160ms;
}
.orb:hover { scale: 1.12; }
.orb:active { scale: 1.2; cursor: grabbing; }
.orb.off { background: #b9c4d4; box-shadow: 0 0 0 2.5px rgb(255 255 255 / 85%); }
.orb::before { position: absolute; inset: -0.5rem; border-radius: 50%; content: ""; }
</style>
