<script setup>
import { ChevronLeft, ChevronRight, Dices, Download, Layers, Lock, LockOpen, Palette, X } from 'lucide-vue-next'
import { motion } from 'motion-v'
import { computed, ref, watch } from 'vue'
import { motifNames } from '../../engine/mosaic/motifs.js'
import { TILE, drawTile, mosaicKeys, parseKey, tileAt, tileShapes } from '../../engine/mosaic/tiles.js'
import { createCanvas } from '../../engine/studio-engine.js'
import { useTray } from '../../tray.js'
import { paletteFromCanvas } from '../../palette-image.js'
import { useAssets } from '../../stores/assets.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import SliderField from '../fields/SliderField.vue'
import ModalShell from '../ModalShell.vue'
import Thumb from '../Thumb.vue'

const studio = useStudio()
const assets = useAssets()
const ui = useUi()
const tray = useTray()
const canvas = ref(null)
const key = computed(() => ui.tileOpen)
const tile = computed(() => key.value && tileAt(studio.mosaic, key.value))
const locked = computed(() => Boolean(key.value && studio.mosaic.locks[key.value]))
const place = computed(() => key.value && parseKey(key.value).map(n => n + 1))
const saved = computed(() => tray.value.find(section => section.id === 'tiles').items.filter(item => item.lock !== key.value))
const close = () => { ui.tileOpen = null }

watch([tile, canvas], () => {
  if (!canvas.value || !tile.value) return
  const ctx = canvas.value.getContext('2d')
  ctx.clearRect(0, 0, 900, 900)
  drawTile(ctx, tile.value, 900)
}, { flush: 'post' })
function step(by) {
  const keys = mosaicKeys(studio.mosaic)
  ui.tileOpen = keys[(keys.indexOf(key.value) + by + keys.length) % keys.length]
}
function setColor(index, color) {
  studio.editTile(key.value, { palette: tile.value.palette.map((old, i) => (i === index ? color : old)) }, 'Recolor tile')
}
function takePalette() {
  // Read the colors that are actually visible in this tile, not the whole poster palette.
  const picture = createCanvas(TILE, TILE)
  drawTile(picture.getContext('2d'), { ...tile.value, border: false, opacity: 1 }, TILE)
  const colors = paletteFromCanvas(picture)
  assets.savePalette(colors, `Tile ${place.value.join('-')}`)
  studio.applyPalette(colors, 'Palette from tile')
  ui.toast('Tile colors applied and saved to your tray')
}
function toCanvas() {
  const from = key.value
  close()
  studio.tilesToCanvas([from])
}
function exportTile() {
  const from = key.value
  close()
  ui.openExport({ target: `tile:${from}` })
}
function keys(event) {
  if (event.target.closest('input, select')) return
  if (event.key === 'ArrowLeft') step(-1)
  else if (event.key === 'ArrowRight') step(1)
}
</script>

<template>
  <ModalShell :open="Boolean(key)" label="Mosaic tile" @close="close">
    <motion.div class="tile-dialog glass" :initial="{ y: 24, scale: 0.96 }" :animate="{ y: 0, scale: 1 }" :exit="{ y: 12, scale: 0.98, transition: { duration: 0.18 } }" :transition="{ type: 'spring', stiffness: 380, damping: 32 }" @keydown="keys">
      <div class="picture">
        <canvas ref="canvas" width="900" height="900" role="img" :aria-label="`Tile in row ${place[0]}, column ${place[1]}`" />
        <button type="button" class="icon-button previous" aria-label="Previous tile" @click="step(-1)"><ChevronLeft :size="22" /></button>
        <button type="button" class="icon-button next" aria-label="Next tile" @click="step(1)"><ChevronRight :size="22" /></button>
      </div>
      <div class="details scroll">
        <header>
          <div><h2>Row {{ place[0] }}, column {{ place[1] }}</h2><p class="field-hint">{{ locked ? 'Locked. It stays when you regenerate.' : 'Lock it to keep it when you regenerate.' }}</p></div>
          <button type="button" class="icon-button" aria-label="Close" @click="close"><X :size="20" /></button>
        </header>
        <div class="row">
          <button type="button" class="solid-button" autofocus :aria-pressed="locked" @click="studio.toggleLock(key)"><Lock v-if="!locked" :size="16" aria-hidden="true" /><LockOpen v-else :size="16" aria-hidden="true" /> {{ locked ? 'Unlock tile' : 'Lock tile' }}</button>
          <button type="button" class="chip-button" @click="studio.rerollTile(key)"><Dices :size="16" aria-hidden="true" /> New version</button>
        </div>
        <label class="stack">
          <span class="field-label">Design</span>
          <select :value="tileShapes(tile).motif" @change="studio.editTile(key, { motif: $event.target.value }, 'Change tile design')">
            <option v-for="(name, id) in motifNames" :key="id" :value="id">{{ name }}</option>
          </select>
        </label>
        <SliderField label="Tile opacity" :model-value="tile.opacity ?? 1" :factor="100" unit="%" :reset="1" @update:model-value="studio.editTile(key, { opacity: $event }, 'Change tile opacity')" />
        <div class="stack">
          <span class="field-label">Tile colors</span>
          <div class="colors"><label v-for="(color, i) in tile.palette" :key="i" :style="{ background: color }"><input type="color" :value="color" :aria-label="`Tile color ${i + 1}`" @change="setColor(i, $event.target.value)"></label></div>
          <button type="button" class="chip-button" @click="takePalette"><Palette :size="15" aria-hidden="true" /> Make a palette from this tile</button>
        </div>
        <div v-if="saved.length" class="stack">
          <span class="field-label">Put a saved tile here</span>
          <div class="saved"><button v-for="item in saved" :key="item.id" type="button" :aria-label="`Put ${item.name} here`" :title="item.name" @click="studio.putTile(key, item.tile)"><Thumb :tile="item.tile" :size="110" /></button></div>
        </div>
        <dl><dt>Tile seed</dt><dd>{{ tile.seed }}</dd></dl>
        <div class="row end">
          <button type="button" class="chip-button" @click="toCanvas"><Layers :size="15" aria-hidden="true" /> Add to canvas</button>
          <button type="button" class="chip-button" @click="exportTile"><Download :size="15" aria-hidden="true" /> Export tile</button>
        </div>
      </div>
    </motion.div>
  </ModalShell>
</template>

<style scoped>
.tile-dialog { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1.25fr) minmax(16rem, 1fr); inline-size: min(56rem, 100%); max-block-size: 100%; border-radius: 2rem; background: var(--glass-solid); overflow: clip; }
.picture { position: relative; display: grid; place-items: center; padding: clamp(1.25rem, 5vmin, 3rem); }
.picture canvas { inline-size: 100%; max-block-size: 74dvh; object-fit: contain; filter: drop-shadow(0 18px 30px rgb(20 45 95 / 26%)); }
.previous, .next { position: absolute; inset-block-start: calc(50% - 1.1rem); background: white; box-shadow: 0 3px 12px rgb(24 52 104 / 18%); }
.previous { inset-inline-start: 0.75rem; }
.next { inset-inline-end: 0.75rem; }
.details { display: flex; flex-direction: column; gap: 1.35rem; padding: 1.5rem 1.5rem 1.5rem 0.75rem; }
header { display: flex; align-items: start; justify-content: space-between; gap: 0.5rem; }
header p { margin-block-start: 0.25rem; }
.row { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.row.end { margin-block-start: auto; }
.colors { display: flex; gap: 0.45rem; margin-block-end: 0.3rem; }
.colors label { position: relative; flex: 1; block-size: 2.4rem; border-radius: 0.8rem; box-shadow: inset 0 0 0 1px rgb(14 28 60 / 12%); }
.colors label:focus-within { outline: 2.5px solid var(--accent); outline-offset: 2px; }
.colors input { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; opacity: 0; cursor: pointer; }
.stack .chip-button { justify-self: start; }
.saved { display: flex; gap: 0.4rem; margin: -0.3rem; padding: 0.3rem; overflow: auto hidden; scrollbar-width: thin; }
.saved button { flex: none; inline-size: 3.4rem; block-size: 3.4rem; padding: 0; border: 0; background: none; cursor: pointer; }
dl { margin: 0; font-size: 0.8125rem; }
dt { font-weight: 550; }
dd { margin: 0.15rem 0 0; color: var(--ink-soft); overflow-wrap: anywhere; }
@media (width < 720px) {
  .tile-dialog { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr); }
  .picture { padding: 1.25rem 3.25rem 0.25rem; }
  .picture canvas { max-block-size: 36dvh; }
  .details { padding: 1rem 1.25rem 1.25rem; gap: 1.1rem; }
}
</style>
