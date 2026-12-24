<script setup>
import { computed } from 'vue'
import { applyAsset } from '../drag.js'
import { curatedPalettes } from '../engine/color.js'
import { pickInk } from '../engine/ink.js'
import { boldPattern, patternCards, patternGroups } from '../engine/patterns.js'
import { useStudio } from '../stores/studio.js'
import { useUi } from '../stores/ui.js'
import CardLibrary from './CardLibrary.vue'
import PatternSwatch from './PatternSwatch.vue'

const studio = useStudio()
const ui = useUi()
// The cards use the open design's colors, picked to show up on the checkerboard behind them.
const ink = computed(() => pickInk(['#ffffff', '#dfe5ee'], studio.design?.palette ?? studio.draft.palette ?? curatedPalettes[1].colors))
const all = computed(() => patternCards.map(({ kind, variant, name, group }) => ({
  kind: 'pattern', id: `${kind}-${variant}`, pattern: kind, variant, name, group, look: { kind, ...boldPattern(kind, variant), variant, ...ink.value, auto: true },
})))
const shown = computed(() => all.value.filter(item => ui.patternGroup === 'all' || item.group === ui.patternGroup))
</script>

<template>
  <CardLibrary v-model:group="ui.patternGroup" label="Patterns" group-label="Pattern category" :groups="[['all', 'All patterns'], ...patternGroups]" :items="shown" @use="applyAsset">
    <template #head><p class="field-hint">No backgrounds here. Whatever you put a pattern on shows through it.</p></template>
    <template #picture="{ item }"><i class="card-picture checker"><PatternSwatch :pattern="item.look" /></i></template>
  </CardLibrary>
</template>

<style scoped>
.card-picture { pointer-events: none; }
</style>
