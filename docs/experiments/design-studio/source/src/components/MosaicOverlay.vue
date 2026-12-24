<script setup>
import { Check, Lock, LockOpen } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { startAssetDrag } from '../drag.js'
import { clone } from '../engine/design.js'
import { TILE, mosaicKeys, mosaicLayout, mosaicSize, parseKey, tileAt, tilePosition } from '../engine/mosaic/tiles.js'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'

// Real buttons over the poster, so every tile can be reached by mouse, touch, and keyboard.
const studio = useStudio()
const ui = useUi()
const root = ref(null)
const current = ref('0,0')
const size = computed(() => mosaicSize(studio.mosaic))
// CSS applies the frame rotation and the stage zoom to the same hit targets
// the browser uses for keyboard navigation. Clip the grid at the frame edges.
const frame = computed(() => studio.editingTiles && studio.tileView === 'canvas' ? studio.placedMosaic : null)
const frameStyle = computed(() => {
  const layer = frame.value
  if (!layer) return {}
  const { width, height } = studio.design
  return {
    left: `${100 * layer.x / width}%`, top: `${100 * layer.y / height}%`,
    width: `${100 * layer.w / width}%`, height: `${100 * layer.h / height}%`,
    transform: `translate(-50%, -50%) rotate(${layer.rotation}deg)`,
  }
})
const bounds = computed(() => {
  const layer = frame.value
  if (!layer) return { x: 0, y: 0, w: 1, h: 1 }
  const crop = layer.crop ?? { x: 0, y: 0, w: 1, h: 1 }
  const box = mosaicLayout(studio.mosaic, layer.w / crop.w, layer.h / crop.h, layer.sizing)
  return { x: box.x / layer.w - crop.x / crop.w, y: box.y / layer.h - crop.y / crop.h, w: box.w / layer.w, h: box.h / layer.h }
})
const cells = computed(() => mosaicKeys(studio.mosaic).map(key => {
  const { x, y } = tilePosition(studio.mosaic, key)
  const [row, col] = parseKey(key)
  const { width, height } = size.value
  const box = bounds.value
  const left = box.x + x / width * box.w
  const top = box.y + y / height * box.h
  const w = TILE / width * box.w
  const h = TILE / height * box.h
  if (left + w <= 0 || top + h <= 0 || left >= 1 || top >= 1) return null
  return {
    key, row, col, locked: Boolean(studio.mosaic.locks[key]), chosen: studio.chosenTiles.includes(key),
    style: { left: `${left * 100}%`, top: `${top * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` },
  }
}).filter(Boolean))
const focusable = computed(() => (cells.value.some(cell => cell.key === current.value) ? current.value : cells.value[0]?.key))

let painting = null
function press(event, cell) {
  current.value = cell.key
  if (!ui.choosingTiles) {
    startAssetDrag(event, { id: `lock:${cell.key}`, kind: 'tile', name: 'Mosaic tile', tile: clone(tileAt(studio.mosaic, cell.key)), tileKey: cell.key, from: studio.mosaicLayer.id }, { axis: null })
    return
  }
  if (event.button !== 0) return
  // Drag across tiles to choose several at once.
  event.currentTarget.releasePointerCapture?.(event.pointerId)
  painting = !cell.chosen
  studio.chooseTile(cell.key)
  window.addEventListener('pointerup', () => { painting = null }, { once: true })
}
function enter(event, cell) {
  if (painting === null || !ui.choosingTiles || !event.buttons) return
  if (cell.chosen !== painting) studio.chooseTile(cell.key)
}
function click(event, cell) {
  if (!ui.choosingTiles) ui.tileOpen = cell.key
  else if (event.detail === 0) studio.chooseTile(cell.key)
}
function keys(event, cell) {
  if (event.key.toLowerCase() === 'l' && !event.ctrlKey && !event.metaKey) {
    studio.toggleLock(cell.key)
    return
  }
  const by = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key]
  if (!by) return
  event.preventDefault()
  event.stopPropagation()
  const next = `${cell.row + by[0]},${cell.col + by[1]}`
  const target = root.value.querySelector(`[data-tile="${next}"]`)
  if (!target) return
  if (event.shiftKey) studio.swapTiles(cell.key, next)
  current.value = next
  target.focus()
}
</script>

<template>
  <div ref="root" class="tiles" :style="frameStyle" :class="{ choosing: ui.choosingTiles, placed: frame }" role="group" aria-label="Mosaic tiles. Arrow keys move between tiles, Shift with an arrow key swaps two, Enter opens one, and L locks it.">
    <div v-for="cell in cells" :key="cell.key" class="cell" :class="{ locked: cell.locked, chosen: cell.chosen, landing: ui.drag?.lands && ui.drag.target === `tile-${cell.key}`, lifted: ui.drag?.asset.tileKey === cell.key }" :style="cell.style" :data-drop="`tile-${cell.key}`">
      <button
        type="button" class="tile" :data-tile="cell.key" :tabindex="cell.key === focusable ? 0 : -1" :aria-pressed="ui.choosingTiles ? cell.chosen : undefined"
        :aria-label="`Tile in row ${cell.row + 1}, column ${cell.col + 1}${cell.locked ? ', locked' : ''}`" @focus="current = cell.key"
        @pointerdown="press($event, cell)" @pointerenter="enter($event, cell)" @click="click($event, cell)" @keydown="keys($event, cell)" />
      <span v-if="ui.choosingTiles && cell.chosen" class="badge check"><Check :size="14" aria-hidden="true" /></span>
      <button v-else-if="!ui.choosingTiles" type="button" class="badge" tabindex="-1" :aria-label="`${cell.locked ? 'Unlock' : 'Lock'} tile in row ${cell.row + 1}, column ${cell.col + 1}`" :title="cell.locked ? 'Unlock tile' : 'Lock tile'" @pointerdown.stop @click.stop="studio.toggleLock(cell.key)">
        <Lock v-if="cell.locked" :size="13" /><LockOpen v-else :size="13" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.tiles { position: absolute; z-index: 1; inset: 0; }
.tiles.placed { overflow: clip; box-shadow: 0 0 0 2px var(--accent); }
.cell { position: absolute; container-type: inline-size; }
.tile { position: absolute; inset: 0; padding: 0; border: 0; border-radius: 3px; background: none; cursor: pointer; transition: box-shadow 140ms; touch-action: none; }
.cell:hover .tile { box-shadow: 0 0 0 2.5px white, 0 8px 22px rgb(14 28 60 / 34%); }
.landing .tile { box-shadow: 0 0 0 3.5px var(--accent), 0 8px 22px rgb(14 28 60 / 34%); }
.lifted .tile { background: rgb(233 240 250 / 55%); }
.choosing .cell:not(.chosen) .tile { background: rgb(233 240 250 / 42%); }
.choosing .chosen .tile { box-shadow: 0 0 0 3px var(--accent); }
.badge {
  position: absolute; inset: 6% 6% auto auto; display: grid; place-items: center; inline-size: clamp(1.1rem, 30cqw, 1.85rem); block-size: clamp(1.1rem, 30cqw, 1.85rem); padding: 0; border: 0; border-radius: 50%;
  background: rgb(255 255 255 / 92%); color: var(--ink); box-shadow: 0 2px 8px rgb(14 28 60 / 30%); opacity: 0; cursor: pointer; transition: opacity 120ms, scale 120ms;
}
.badge :deep(svg) { inline-size: 55%; block-size: 55%; }
.cell:is(:hover, :focus-within, .locked) .badge, .badge.check { opacity: 1; }
.cell:not(.locked, :hover, :focus-within) button.badge { pointer-events: none; }
.locked .badge { background: var(--accent); color: white; }
.badge.check { background: var(--accent); color: white; pointer-events: none; }
.badge:hover { scale: 1.12; }
@media (hover: none) { .cell:not(.locked) button.badge { display: none; } }
</style>
