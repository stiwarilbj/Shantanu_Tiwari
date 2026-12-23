<script setup>
import { BoxSelect, Download, Layers, Lock, RefreshCw, X } from 'lucide-vue-next'
import { computed } from 'vue'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import PaletteEditor from '../fields/PaletteEditor.vue'
import SeedField from '../fields/SeedField.vue'
import SliderField from '../fields/SliderField.vue'
import SwitchField from '../fields/SwitchField.vue'

const studio = useStudio()
const ui = useUi()
const mosaic = computed(() => studio.mosaic)
const set = (field, label) => value => studio.changeMosaic(label, target => { target[field] = value }, field)
const locks = computed(() => studio.lockedTiles.length)
</script>

<template>
  <div class="section">
    <button type="button" class="solid-button" @click="studio.regenerateMosaic()"><RefreshCw :size="16" aria-hidden="true" /> {{ locks ? 'Regenerate the rest' : 'Regenerate' }}</button>
    <p class="field-hint">{{ locks ? `${locks} locked ${locks === 1 ? 'tile stays' : 'tiles stay'} put.` : 'Lock the tiles you like and they stay put when you regenerate.' }}</p>
    <SeedField :model-value="mosaic.seed" @update:model-value="studio.applySeed($event)" />
  </div>
  <div class="section">
    <SliderField v-if="!studio.gridDesign" label="Mosaic opacity" :model-value="studio.mosaicLayer.opacity" :disabled="studio.mosaicLayer.locked" :factor="100" unit="%" :reset="1" @update:model-value="studio.setOpacity($event, [studio.mosaicLayer])" />
    <SliderField label="Columns" :model-value="mosaic.cols" :min="1" :max="16" :step="1" @update:model-value="set('cols', 'Change columns')($event)" />
    <SliderField label="Rows" :model-value="mosaic.rows" :min="1" :max="16" :step="1" @update:model-value="set('rows', 'Change rows')($event)" />
    <div>
      <SliderField label="Geometric shapes" :model-value="mosaic.weight" :factor="100" unit="%" :reset="0.5" @update:model-value="set('weight', 'Change shape mix')($event)" />
      <p class="ends field-hint"><span>Organic</span><span>Geometric</span></p>
    </div>
    <SwitchField label="Perforated stamp border" :model-value="mosaic.border" @update:model-value="set('border', 'Change stamp border')($event)" />
    <SliderField v-if="mosaic.border" label="Space between stamps" :model-value="mosaic.gap" :min="0" :max="30" :step="1" @update:model-value="set('gap', 'Change spacing')($event)" />
  </div>
  <div class="section">
    <h3>Connect tiles</h3>
    <button type="button" class="chip-button" :aria-pressed="ui.choosingTiles" @click="ui.choosingTiles = !ui.choosingTiles">
      <BoxSelect :size="15" aria-hidden="true" /> {{ ui.choosingTiles ? 'Done choosing' : 'Choose tiles' }}
    </button>
    <p class="field-hint">
      {{ studio.chosenTiles.length ? `${studio.chosenTiles.length} chosen. ${studio.clusterConnected ? 'They connect into one shape.' : 'Some of them don’t touch, so the export keeps the gaps.'}` : 'Pick neighboring squares to export a strip or shape, or to rearrange them on the canvas.' }}
    </p>
    <div v-if="studio.chosenTiles.length" class="actions">
      <button type="button" class="chip-button" @click="studio.tilesToCanvas(studio.chosenTiles)"><Layers :size="15" aria-hidden="true" /> To canvas</button>
      <button type="button" class="chip-button" @click="ui.openExport({ target: 'cluster' })"><Download :size="15" aria-hidden="true" /> Export</button>
      <button type="button" class="chip-button" @click="studio.lockTiles(studio.chosenTiles)"><Lock :size="15" aria-hidden="true" /> Lock</button>
      <button type="button" class="chip-button" @click="studio.chosenTiles = []"><X :size="15" aria-hidden="true" /> Clear</button>
    </div>
  </div>
  <div class="section">
    <h3>Colors</h3>
    <PaletteEditor :colors="mosaic.palette" @change="studio.applyPalette" />
  </div>
</template>

<style scoped>
.ends { display: flex; justify-content: space-between; margin-block-start: -0.15rem; }
.actions { display: flex; flex-wrap: wrap; gap: 0.4rem; }
</style>
