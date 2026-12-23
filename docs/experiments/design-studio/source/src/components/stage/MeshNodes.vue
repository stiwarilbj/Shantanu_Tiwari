<script setup>
import { useStudio } from '../../stores/studio.js'

const props = defineProps({ design: { type: Object, required: true }, toDesign: { type: Function, required: true } })
const studio = useStudio()
const colorOf = node => node.color ?? props.design.palette[node.index % props.design.palette.length]
const limit = value => Math.min(1, Math.max(0, value))
function drag(event, node) {
  const target = event.currentTarget
  target.setPointerCapture(event.pointerId)
  let moved = false
  const move = next => {
    moved = true
    const at = props.toDesign(next.clientX, next.clientY)
    Object.assign(node, { x: limit(at.x / props.design.width), y: limit(at.y / props.design.height) })
  }
  target.addEventListener('pointermove', move)
  target.addEventListener('lostpointercapture', () => {
    target.removeEventListener('pointermove', move)
    if (moved) studio.record('Move color node')
  }, { once: true })
}
function nudge(event, node) {
  const step = event.shiftKey ? 0.08 : 0.02
  const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
  if (!by) return
  event.preventDefault()
  event.stopPropagation()
  Object.assign(node, { x: limit(node.x + by[0]), y: limit(node.y + by[1]) })
  studio.record('Move color node', 'node')
}
</script>

<template>
  <button
    v-for="(node, i) in design.nodes" :key="i" type="button" class="node" title="Color node"
    :aria-label="`Color node ${i + 1}, ${colorOf(node)}. Drag it or use the arrow keys.`"
    :style="{ left: `${node.x * 100}%`, top: `${node.y * 100}%`, background: colorOf(node) }"
    @pointerdown.stop="drag($event, node)" @keydown="nudge($event, node)" />
</template>

<style scoped>
.node {
  position: absolute; z-index: 3; inline-size: 1.4rem; block-size: 1.4rem; margin: -0.7rem 0 0 -0.7rem; padding: 0; border: 0; border-radius: 50%; cursor: grab; touch-action: none;
  box-shadow: 0 0 0 2.5px white, 0 3px 12px rgb(14 28 60 / 45%); transition: scale 160ms;
}
.node:hover { scale: 1.18; }
.node:active { scale: 1.3; cursor: grabbing; }
.node::before { position: absolute; inset: -0.6rem; border-radius: 50%; content: ""; }
</style>
