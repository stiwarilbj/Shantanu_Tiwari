<script setup>
import { Check, Lock, LockOpen } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { startAssetDrag } from '../drag.js'
import { clone } from '../engine/design.js'
import { TILE, mosaicKeys, mosaicSize, parseKey, tileAt, tilePosition } from '../engine/mosaic/tiles.js'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'

// Real buttons over the poster, so every tile can be reached by mouse, touch, and keyboard.
const studio = useStudio()
const ui = useUi()
const root = ref(null)
const current = ref('0,0')
const size = computed(() => mosaicSize(studio.mosaic))
const cells = computed(() => mosaicKeys(studio.mosaic).map(key => {
  const { x, y } = tilePosition(studio.mosaic, key)
  const [row, col] = parseKey(key)
  const { width, height } = size.value
  return {
    key, row, col, locked: Boolean(studio.mosaic.locks[key]), chosen: studio.chosenTiles.includes(key),
    style: { left: `${(x / width) * 100}%`, top: `${(y / height) * 100}%`, width: `${(TILE / width) * 100}%`, height: `${(TILE / height) * 100}%` },
  }
}))
const focusable = computed(() => (cells.value.some(cell => cell.key === current.value) ? current.value : '0,0'))

let painting = null
function press(event, cell) {
  current.value = cell.key
  if (!ui.choosingTiles) {
    startAssetDrag(event, { id: `lock:${cell.key}`, kind: 'tile', name: 'Mosaic tile', tile: clone(tileAt(studio.mosaic, cell.key)) }, { axis: null })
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
  current.value = next
  target.focus()
}
</script>

<template>
  <div ref="root" class="tiles" :class="{ choosing: ui.choosingTiles }" role="group" aria-label="Mosaic tiles. Arrow keys move between tiles, Enter opens one, and L locks it.">
    <div v-for="cell in cells" :key="cell.key" class="cell" :class="{ locked: cell.locked, chosen: cell.chosen }" :style="cell.style">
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
.cell { position: absolute; container-type: inline-size; }
.tile { position: absolute; inset: 0; padding: 0; border: 0; border-radius: 3px; background: none; cursor: pointer; transition: box-shadow 140ms; touch-action: none; }
.cell:hover .tile { box-shadow: 0 0 0 2.5px white, 0 8px 22px rgb(14 28 60 / 34%); }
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
