<script setup>
import { computed } from 'vue'
import { clone } from '../../engine/design.js'
import { resizeBox, snapAngle } from '../../engine/snapping.js'
import { textHeight } from '../../engine/text.js'
import { followPointer } from '../../pointer.js'
import { useStudio } from '../../stores/studio.js'

const props = defineProps({
  layer: { type: Object, required: true }, design: { type: Object, required: true }, solo: Boolean,
  scale: { type: Number, required: true }, toDesign: { type: Function, required: true },
})
const studio = useStudio()
// Text is as tall as its lines, so it has no top and bottom handles.
const handles = computed(() => (props.layer.type === 'text' ? ['nw', 'ne', 'e', 'se', 'sw', 'w'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']))
// Pictures look wrong when squashed, so these keep their shape unless Shift is held.
const keepsShape = computed(() => ['tile', 'image', 'design'].includes(props.layer.type))
const style = computed(() => ({
  left: `${(props.layer.x / props.design.width) * 100}%`, top: `${(props.layer.y / props.design.height) * 100}%`,
  width: `${(props.layer.w / props.design.width) * 100}%`, height: `${(props.layer.h / props.design.height) * 100}%`,
  transform: `translate(-50%, -50%) rotate(${props.layer.rotation}deg)`,
  // On a small layer the handles move outward, which leaves room in the middle to grab the layer itself.
  '--out-x': `${Math.min(0, (props.layer.w * props.scale - 44) / 2)}px`, '--out-y': `${Math.min(0, (props.layer.h * props.scale - 44) / 2)}px`,
}))
function follow(event, onMove, label) {
  const { layer } = props
  const start = clone(layer)
  let moved = false
  followPointer(event, event.currentTarget, {
    move(next) { moved = true; onMove(props.toDesign(next.clientX, next.clientY), next) },
    end: () => { if (moved) studio.record(label) },
    cancel: () => Object.assign(layer, start),
  })
}
function resize(event, handle) {
  const { x, y, w, h, rotation, text } = props.layer
  const start = { x, y, w, h, rotation }
  const size = text?.size
  const snug = text && h <= textHeight(text, w) * 1.02
  const from = props.toDesign(event.clientX, event.clientY)
  follow(event, (now, next) => {
    const corner = handle.length === 2
    const keep = keepsShape.value ? !next.shiftKey : next.shiftKey || (Boolean(text) && corner)
    const smallest = 14 / props.scale
    const box = resizeBox(start, handle, now.x - from.x, now.y - from.y, keep, smallest, text && !corner ? textHeight(text, start.w) : smallest)
    if (!text) return Object.assign(props.layer, box)
    if (corner) props.layer.text.size = Math.max(6, size * (box.w / start.w))
    Object.assign(props.layer, box)
    // The words wrap again as the box narrows or widens, so the height follows them.
    const needed = textHeight(props.layer.text, box.w)
    if (snug || box.h < needed) props.layer.h = needed
  }, 'Resize layer')
}
function rotate(event) {
  const { x, y } = props.layer
  follow(event, (now, next) => {
    const angle = (Math.atan2(now.y - y, now.x - x) * 180) / Math.PI + 90
    props.layer.rotation = Math.round((next.shiftKey ? Math.round(angle / 15) * 15 : snapAngle(angle)) * 10) / 10
  }, 'Rotate layer')
}
</script>

<template>
  <div class="selection" :class="{ fill: layer.fill }" :style="style">
    <template v-if="solo && !layer.fill && !layer.locked">
      <button type="button" class="rotate" tabindex="-1" aria-label="Rotate layer" @pointerdown.stop="rotate" />
      <button v-for="handle in handles" :key="handle" type="button" class="handle" :class="handle" tabindex="-1" :aria-label="`Resize from ${handle}`" @pointerdown.stop="resize($event, handle)" />
    </template>
  </div>
</template>

<style scoped>
.selection { position: absolute; z-index: 3; border-radius: 2px; box-shadow: 0 0 0 1.5px white, 0 0 0 3px var(--accent); pointer-events: none; }
.selection.aimed { background: rgb(35 85 212 / 18%); }
.selection.fill { box-shadow: inset 0 0 0 1.5px white, inset 0 0 0 3px rgb(35 85 212 / 70%); }
button { position: absolute; padding: 0; border: 0; background: white; box-shadow: 0 0 0 1.5px var(--accent), 0 2px 6px rgb(14 28 60 / 30%); pointer-events: auto; touch-action: none; }
button::before { position: absolute; inset: -0.55rem; content: ""; }
.handle { inline-size: 0.7rem; block-size: 0.7rem; margin: -0.35rem; border-radius: 50%; }
.n, .s { inset-inline-start: 50%; inline-size: 1.3rem; margin-inline: -0.65rem; border-radius: 0.4rem; block-size: 0.45rem; margin-block: -0.225rem; cursor: ns-resize; }
.e, .w { inset-block-start: 50%; block-size: 1.3rem; margin-block: -0.65rem; border-radius: 0.4rem; inline-size: 0.45rem; margin-inline: -0.225rem; cursor: ew-resize; }
.n, .nw, .ne { top: var(--out-y); }
.s, .sw, .se { bottom: var(--out-y); }
.w, .nw, .sw { left: var(--out-x); }
.e, .ne, .se { right: var(--out-x); }
.nw, .se { cursor: nwse-resize; }
.ne, .sw { cursor: nesw-resize; }
.rotate { inset: calc(var(--out-y) - 2.1rem) auto auto calc(50% - 0.5rem); inline-size: 1rem; block-size: 1rem; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 2px white, 0 2px 8px rgb(14 28 60 / 35%); cursor: grab; }
.rotate::after { position: absolute; inset: 100% auto auto calc(50% - 0.75px); inline-size: 1.5px; block-size: 1.1rem; background: var(--accent); content: ""; pointer-events: none; }
</style>
