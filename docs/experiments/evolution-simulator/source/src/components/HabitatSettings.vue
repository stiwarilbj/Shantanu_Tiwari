<script setup>
import { computed, ref, watch, watchEffect } from 'vue'
import { Trash2 } from 'lucide-vue-next'
import { FOOD_SEASON_FIELDS, foodSupplyForDay, huntingOnDay, rulesFor, usesHabitatDesign, usesHabitatRules, validate } from '../engine/config.js'
import { clamp, FIELD } from '../engine/geometry.js'
import { automaticPatches, habitatPreviewIssue, openingHabitat } from '../engine/habitat.js'
import { DEFAULT_PATCH_RADIUS, MAX_FOOD_PATCHES, MAX_PATCH_RADIUS, MIN_PATCH_RADIUS, patchBounds,
  placePatch, plantMargin, refugeWidthFor } from '../engine/habitat-design.js'
import { DEFAULT_PLANT_FOODS, PLANT_FOOD_TYPES, withPlantFoodsEnabled } from '../engine/plant-food.js'
import { format } from '../engine/stats.js'
import NumberField from './NumberField.vue'

const { topic, draft, fork, run, issue } = defineProps({
  topic: { type: String, required: true }, draft: { type: Object, required: true }, fork: Number, run: Object, issue: Object,
})
const previewDay = defineModel('day')
const map = ref(null)
const custom = computed(() => usesHabitatRules(draft))
const errors = computed(() => validate(draft))
const design = computed(() => draft.habitatDesigner)
const designer = computed(() => topic === 'habitat' && usesHabitatDesign(draft))
const firstEditableDay = (fork ?? 0) + 1
const savedDay = computed(() => fork != null && Number.isInteger(previewDay.value) && previewDay.value <= fork)
const editing = computed(() => designer.value && !savedDay.value)
const margin = computed(() => plantMargin(refugeWidthFor(draft.refugePercent)))
const selectedIndex = ref(0)
const selected = computed(() => design.value?.patches[selectedIndex.value])
const foods = computed(() => draft.plantFoods ?? DEFAULT_PLANT_FOODS)

watch(() => design.value?.patches.length, length => {
  selectedIndex.value = Math.max(0, Math.min(selectedIndex.value, (length ?? 1) - 1))
})
watch(margin, value => {
  if (!usesHabitatDesign(draft) || !Number.isFinite(value)) return
  draft.habitatDesigner.patches = design.value.patches.map(patch => placePatch(patch, value))
})

function toggleDesign(event) {
  if (!event.target.checked) {
    design.value.enabled = false
    return
  }
  if (savedDay.value || !Number.isInteger(previewDay.value) || previewDay.value > draft.days) {
    previewDay.value = firstEditableDay
  }
  const autoIssues = ['seed', 'patchCount', 'patchRadius', 'patchRelocation', 'patchInterval']
  const initial = draft.foodPlacement === 'patches' && !autoIssues.some(key => errors.value[key])
    ? automaticPatches(draft, previewDay.value, margin.value)
    : [FIELD / 4, 3 * FIELD / 4].map(x => ({ x, y: FIELD / 2, radius: DEFAULT_PATCH_RADIUS }))
  const patches = design.value.patches.length ? design.value.patches : initial.map(patch => ({ ...patch, types: null }))
  design.value.patches = patches.map(patch => placePatch(patch, margin.value))
  design.value.enabled = true
}

function addPatch() {
  const patches = design.value.patches
  patches.push(placePatch({ x: FIELD / 2, y: FIELD / 2, radius: DEFAULT_PATCH_RADIUS, types: null }, margin.value))
  selectedIndex.value = patches.length - 1
}

function removePatch() {
  design.value.patches.splice(selectedIndex.value, 1)
  selectedIndex.value = Math.min(selectedIndex.value, design.value.patches.length - 1)
}

function resizePatch(patch, value) {
  const edge = margin.value
  const max = Math.min(MAX_PATCH_RADIUS, patch.x - edge, patch.y - edge, FIELD - edge - patch.x, FIELD - edge - patch.y)
  patch.radius = clamp(Math.round(value), MIN_PATCH_RADIUS, max)
}

function editPatch(key, event) {
  const value = event.target.valueAsNumber
  const patch = selected.value
  if (Number.isFinite(value)) {
    if (key === 'radius') resizePatch(patch, value)
    else Object.assign(patch, placePatch({ ...patch, [key]: value }, margin.value))
  }
  event.target.value = patch[key]
}

function changePatchMix(event) {
  if (event.target.value === 'overall') {
    selected.value.types = null
    return
  }
  const growing = PLANT_FOOD_TYPES.filter((_, index) => foods.value.weights[index] > 0)
  selected.value.types = (growing.length ? growing : PLANT_FOOD_TYPES).map(type => type.id)
}

function changePatchType(type, checked) {
  const types = selected.value.types
  selected.value.types = PLANT_FOOD_TYPES.filter(({ id }) => id === type ? checked : types.includes(id)).map(({ id }) => id)
}

const resizeOffset = 12
let drag = null
function pointOnMap(event) {
  const bounds = event.currentTarget.getBoundingClientRect()
  return { x: (event.clientX - bounds.left) * FIELD / bounds.width,
    y: (event.clientY - bounds.top) * FIELD / bounds.height }
}

function startDrag(event) {
  if (!editing.value || drag || event.button !== 0) return
  const { x, y } = pointOnMap(event)
  let patch = selected.value
  const resize = patch && Math.hypot(x - patch.x - patch.radius - resizeOffset, y - patch.y) <= 16
  if (!resize) {
    const patches = design.value.patches
    const index = patches.reduce((closest, candidate, i) => {
      const distance = Math.hypot(candidate.x - x, candidate.y - y)
      return distance <= Math.max(17, candidate.radius) && distance < closest.distance
        ? { index: i, distance } : closest
    }, { index: -1, distance: Infinity }).index
    if (index < 0) return
    selectedIndex.value = index
    patch = selected.value
  }
  event.preventDefault()
  event.currentTarget.setPointerCapture(event.pointerId)
  drag = { id: event.pointerId, patch, resize, x, y, original: { ...patch } }
}

function moveDrag(event) {
  if (drag?.id !== event.pointerId) return
  const { x, y } = pointOnMap(event)
  const { patch, original } = drag
  if (drag.resize) resizePatch(patch, original.radius + x - drag.x)
  else Object.assign(patch, placePatch({ ...patch, x: original.x + x - drag.x, y: original.y + y - drag.y }, margin.value))
}

function finishDrag(event) {
  if (drag?.id !== event.pointerId) return
  if (event.type !== 'pointerup') Object.assign(drag.patch, drag.original)
  drag = null
}

const supplyIssue = computed(() => {
  const issues = errors.value
  return issues.food || (draft.scheduleMode !== 'constant' && issues.schedule) ||
    Object.entries(issues).find(([key]) => key.startsWith('foodSeasons.'))?.[1]
})
const season = computed(() => draft.foodSeasons)
const cycleLength = computed(() => {
  if (errors.value['foodSeasons.decline'] || errors.value['foodSeasons.recovery']) return null
  return season.value.decline + season.value.recovery
})
const rulesAt = day => fork != null && day <= fork ? rulesFor(run.setup, run.revisions, day) : draft
const preview = computed(() => {
  const day = previewDay.value
  if (day === '') return { text: 'Enter a day to see its plant count' }
  if (!Number.isInteger(draft.days) || draft.days < 1) return { text: 'Set the run length first' }
  if (!Number.isInteger(day) || day < 1 || day > draft.days) return { text: `Enter a whole day from 1 to ${draft.days}` }
  const saved = fork != null && day <= fork
  const rules = rulesAt(day)
  const issues = saved ? {} : errors.value
  const error = habitatPreviewIssue(rules, issues)
  if (error) return { text: error }
  const habitat = openingHabitat(rules, day)
  const hunting = issues.firstHuntingDay || issues.huntingAdvantage ? 'Check hunting settings' :
    huntingOnDay(rules, day) ? 'Hunting active' : 'Hunting off'
  const refuge = habitat.refugeWidth ? `Refuge covers ${100 * habitat.refugeWidth / FIELD}% from each edge` : 'No refuge border'
  return { habitat, supply: foodSupplyForDay(rules, day), text: `Day ${day} · ${habitat.plants.length.toLocaleString('en-US')} plants at dawn${saved ? ' (saved)' : ''}`,
    details: `${refuge} · ${hunting}` }
})
const seasonPlot = computed(() => {
  const { supply } = preview.value
  if (topic !== 'seasons' || !supply?.phase) return null
  const day = previewDay.value
  const peak = day - supply.offset
  const first = Math.max(1, peak)
  const last = Math.min(draft.days, peak + supply.cycleLength)
  const samples = []
  for (let d = first; d <= last; d++) {
    const rules = rulesAt(d)
    if (rules === draft && supplyIssue.value) break
    samples.push(foodSupplyForDay(rules, d))
  }
  if (samples.length <= day - first) return null
  const high = Math.max(...samples.flatMap(sample => [sample.count, sample.base]))
  const low = Math.min(...samples.flatMap(sample => [sample.count, sample.base]))
  const x = index => samples.length === 1 ? 160 : 8 + index * 304 / (samples.length - 1)
  const y = value => high === low ? 42 : 74 - (value - low) * 64 / (high - low)
  const points = key => samples.map((sample, index) => x(index) + ',' + y(sample[key])).join(' ')
  return { first, last: first + samples.length - 1, count: points('count'), base: points('base'),
    x: x(day - first), y: y(supply.count) }
})
watchEffect(() => {
  const canvas = map.value
  const habitat = preview.value.habitat
  if (!canvas || !habitat) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const scale = canvas.width / FIELD
  const edge = habitat.refugeWidth
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.fillStyle = '#79847f'
  ctx.fillRect(0, 0, FIELD, FIELD)
  ctx.fillStyle = '#edeee2'
  ctx.fillRect(edge, edge, FIELD - 2 * edge, FIELD - 2 * edge)
  function circle(x, y, radius) {
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, 2 * Math.PI)
    ctx.fill()
  }
  ctx.fillStyle = '#cbdbbe'
  for (const patch of habitat.patches) circle(patch.x, patch.y, patch.radius)
  for (const plant of habitat.plants) {
    ctx.fillStyle = PLANT_FOOD_TYPES.find(type => type.id === plant.type)?.color ?? '#486337'
    circle(plant.x, plant.y, 3.5)
  }
  for (const [index, patch] of habitat.patches.entries()) {
    if (patch.count === undefined) break
    const active = editing.value && selectedIndex.value === index
    ctx.lineWidth = active ? 4 : 2
    ctx.strokeStyle = active ? '#205c54' : '#507a63'
    ctx.beginPath()
    ctx.arc(patch.x, patch.y, patch.radius, 0, 2 * Math.PI)
    ctx.stroke()
    ctx.fillStyle = active ? '#205c54' : '#355849'
    circle(patch.x, patch.y, 12)
    ctx.fillStyle = '#fff'
    ctx.font = 'bold 16px system-ui'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(index + 1, patch.x, patch.y)
  }
  if (editing.value && selected.value) {
    const { x, y, radius } = selected.value
    const handleX = x + radius + resizeOffset
    ctx.strokeStyle = '#205c54'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(x + radius, y)
    ctx.lineTo(handleX, y)
    ctx.stroke()
    ctx.fillStyle = '#205c54'
    circle(handleX, y, 11)
    ctx.fillStyle = '#fff'
    ctx.fillRect(handleX - 5, y - 1, 10, 2)
  }
}, { flush: 'post' })

const validRunLength = computed(() => Number.isInteger(draft.days) && draft.days >= 10 && draft.days <= 1000)
const nextScheduleDay = computed(() => {
  if (!validRunLength.value) return null
  const used = new Set(draft.schedule.map(point => point.day)
    .filter(day => Number.isInteger(day) && day >= 2 && day <= draft.days))
  let day = Math.max(1, ...used) + 1
  if (day > draft.days) {
    day = 2
    while (day <= draft.days && used.has(day)) day++
  }
  return day <= draft.days ? day : null
})
function addAnchor() {
  if (nextScheduleDay.value !== null) draft.schedule.push({ day: nextScheduleDay.value, food: draft.food })
}
</script>

<template>
  <div v-if="topic === 'food'" class="advanced-block">
    <h3>Plant supply</h3>
    <label class="advanced-select">Food schedule
      <select id="schedule" v-model="draft.scheduleMode">
        <option value="constant">Constant (schedule off)</option><option value="ramp">Ramp</option><option value="step">Step</option>
      </select>
    </label>
    <template v-if="draft.scheduleMode !== 'constant'">
      <p class="quiet">Day 1 starts with {{ draft.food }} plants. Add a point for each day the supply should reach a new count.</p>
      <div v-for="(point, i) in draft.schedule" :key="i" class="schedule-row">
        <label>Day <input v-model.number="point.day" type="number" min="2" :max="draft.days"></label>
        <label>Plants <input v-model.number="point.food" type="number" min="10" max="1000"></label>
        <button type="button" class="icon" aria-label="Remove schedule point" @click="draft.schedule.splice(i, 1)"><Trash2 :size="17"/></button>
      </div>
      <p v-if="issue.schedule" class="issue">{{ issue.schedule }}</p>
      <div class="advanced-actions">
        <button type="button" class="secondary" :disabled="nextScheduleDay === null"
          :aria-describedby="nextScheduleDay === null ? 'schedule-capacity' : undefined" @click="addAnchor">Add point</button>
        <button v-if="draft.schedule.length" type="button" class="link" @click="draft.schedule = []">Clear</button>
      </div>
      <p v-if="nextScheduleDay === null" id="schedule-capacity" class="quiet">
        {{ validRunLength ? 'Every available day already has a schedule point.' : 'Set a valid run length before adding a point.' }}
      </p>
    </template>
    <p v-else-if="draft.schedule.length" class="quiet">Constant runs use the daily food count. Starting the run clears any invalid schedule points.</p>
  </div>
  <div v-else-if="topic === 'seasons'" class="advanced-block">
    <h3>Food seasons</h3>
    <template v-if="season">
      <label class="advanced-toggle">
        <input id="foodSeasons.enabled" v-model="season.enabled" type="checkbox"> Enable food seasons
      </label>
      <p class="quiet">A gradual cycle changes the base plant supply across the whole field. The plant count stays between 10 and 1,000.</p>
      <template v-if="season.enabled">
        <NumberField v-for="field in FOOD_SEASON_FIELDS" :key="field.key" :id="'foodSeasons.' + field.key"
          v-model="season[field.key]" :label="field.label" :min="field.min" :max="field.max"
          :error="errors['foodSeasons.' + field.key]"/>
        <p v-if="cycleLength" class="quiet">Cycle length · {{ cycleLength }} generations · Pick a first peak day from 1 to {{ cycleLength }}</p>
        <NumberField id="foodSeasons.peakDay" v-model="season.peakDay" label="First peak day in cycle" :min="1"
          :max="cycleLength ?? 200" :disabled="!cycleLength" :error="errors['foodSeasons.peakDay']"/>
      </template>
    </template>
    <p v-else class="quiet">This setup uses its original food rules.</p>
  </div>
  <div v-else class="advanced-block" :class="{ 'field-layout-designer': designer }">
    <h3>Field layout</h3>
    <template v-if="custom">
      <label v-if="design" class="advanced-toggle">
        <input id="habitatDesigner" type="checkbox" :checked="designer" @change="toggleDesign"> Habitat Designer
      </label>
      <label v-if="!designer" class="advanced-select">Food placement
        <select id="foodPlacement" v-model="draft.foodPlacement">
          <option value="scattered">Scattered (patches off)</option><option value="patches">Patches</option>
        </select>
      </label>
      <template v-if="!designer && draft.foodPlacement === 'patches'">
        <p class="quiet">The scheduled supply is divided as evenly as possible among the patches.</p>
        <NumberField id="patchCount" v-model="draft.patchCount" label="Number of patches" :min="1" :max="8" :error="issue.patchCount"/>
        <NumberField id="patchRadius" v-model="draft.patchRadius" label="Patch radius" :min="10" :max="60" :error="issue.patchRadius"/>
        <label class="advanced-select">Patch relocation
          <select id="patchRelocation" v-model="draft.patchRelocation">
            <option value="fixed">Fixed for the run</option><option value="interval">Move every N generations</option>
          </select>
        </label>
        <NumberField v-if="draft.patchRelocation === 'interval'" id="patchInterval" v-model="draft.patchInterval" label="Generations between moves"
          :min="1" :max="100" :error="issue.patchInterval"/>
        <small class="quiet">Radius is measured in field units. The board is {{ FIELD }} units wide.</small>
      </template>
      <label class="advanced-select">Refuge width
        <select id="refugePercent" v-model="draft.refugePercent">
          <option :value="10">Standard · 10%</option><option :value="15">Wide · 15%</option><option :value="20">Extra wide · 20%</option>
        </select>
      </label>
      <p v-if="!designer" class="quiet">Measure from each edge. A wider home border leaves less space for plants.</p>
    </template>
    <p v-else class="quiet">This setup uses its original field layout.</p>
  </div>
  <div class="advanced-block habitat-preview" :class="{ 'habitat-preview-designer': designer }">
    <h3>Dawn preview</h3>
    <div class="schedule-preview">
      <label>Preview day
        <input id="food-preview-day" v-model.number="previewDay" type="number" min="1" :max="draft.days"
          :aria-invalid="previewDay !== '' && (!Number.isInteger(previewDay) || previewDay < 1 || previewDay > draft.days) ? 'true' : undefined"
          aria-describedby="food-preview-result" @keydown.enter.prevent>
      </label>
      <output id="food-preview-result" for="food-preview-day">{{ preview.text }}</output>
      <output v-if="preview.supply?.phase" for="food-preview-day" class="season-preview-reading">
        {{ preview.supply.phase }} · {{ format(preview.supply.multiplier, Number.isInteger(preview.supply.multiplier) ? 0 : 2) }}% of {{ format(preview.supply.base, 0) }} base plants
        <template v-if="preview.supply.limit"> · {{ preview.supply.limit === 10 ? 'Minimum' : 'Maximum' }} of {{ format(preview.supply.limit, 0) }} applied</template>
      </output>
      <p v-if="preview.details" class="quiet">{{ preview.details }}</p>
      <p v-if="editing" id="habitat-map-help" class="quiet">Drag a patch to move it or drag its side handle to resize it. You can also use the position and radius fields.</p>
      <template v-else-if="designer">
        <p class="quiet">Saved days are read-only. Layout changes begin on Day {{ firstEditableDay }}.</p>
        <button type="button" class="secondary" @click="previewDay = firstEditableDay">Edit Day {{ firstEditableDay }}</button>
      </template>
    </div>
    <canvas v-if="preview.habitat" ref="map" width="500" height="500"
      :class="{ 'habitat-map-editable': editing }" aria-hidden="true"
      @pointerdown="startDrag" @pointermove="moveDrag" @pointerup="finishDrag"
      @pointercancel="finishDrag" @lostpointercapture="finishDrag"></canvas>
    <div v-if="editing && selected" class="habitat-editor">
      <label class="advanced-select">Patch
        <select v-model.number="selectedIndex" aria-describedby="habitat-map-help">
          <option v-for="(_, index) in design.patches" :key="index" :value="index">Patch {{ index + 1 }}</option>
        </select>
      </label>
      <div class="habitat-coordinates">
        <label v-for="axis in ['x', 'y']" :key="axis">Center {{ axis.toUpperCase() }}
          <input type="number" :value="selected[axis]" :min="patchBounds(margin, selected.radius).min"
            :max="patchBounds(margin, selected.radius).max" @change="editPatch(axis, $event)" @keydown.enter.prevent="$event.target.blur()">
        </label>
        <label>Radius
          <input type="number" :value="selected.radius" :min="MIN_PATCH_RADIUS" :max="MAX_PATCH_RADIUS"
            @change="editPatch('radius', $event)" @keydown.enter.prevent="$event.target.blur()">
        </label>
      </div>
      <div class="advanced-actions habitat-patch-actions">
        <button type="button" class="secondary" :disabled="design.patches.length >= MAX_FOOD_PATCHES" @click="addPatch">Add patch</button>
        <button type="button" class="secondary" :disabled="design.patches.length <= 1" @click="removePatch">Remove patch</button>
      </div>
      <label class="advanced-toggle">
        <input type="checkbox" role="switch" :checked="foods.enabled"
          @change="draft.plantFoods = withPlantFoodsEnabled(foods, $event.target.checked)"> Enable food types
      </label>
      <template v-if="foods.enabled">
        <label class="advanced-select">Patch food mix
          <select :value="selected.types ? 'custom' : 'overall'" @change="changePatchMix">
            <option value="overall">Overall mix</option>
            <option value="custom">Choose types</option>
          </select>
        </label>
        <fieldset v-if="selected.types" class="habitat-types">
          <legend>Split evenly among</legend>
          <label v-for="type in PLANT_FOOD_TYPES" :key="type.id" class="advanced-toggle">
            <input type="checkbox" :checked="selected.types.includes(type.id)"
              :disabled="selected.types.length === 1 && selected.types.includes(type.id)"
              @change="changePatchType(type.id, $event.target.checked)"> {{ type.label }}
          </label>
        </fieldset>
      </template>
    </div>
    <div v-if="preview.habitat?.patches[0]?.count !== undefined" class="habitat-patch-counts">
      <h4>Pellets by patch</h4>
      <ul aria-label="Dawn pellet counts">
        <li v-for="(patch, index) in preview.habitat.patches" :key="index">
          <strong>Patch {{ index + 1 }} · {{ patch.count }} {{ patch.count === 1 ? 'pellet' : 'pellets' }}</strong>
          <span v-if="patch.typeCounts" class="quiet">
            {{ PLANT_FOOD_TYPES.map((type, i) => patch.typeCounts[i] + ' ' + type.label.toLowerCase()).join(' · ') }}
          </span>
        </li>
      </ul>
    </div>
    <figure v-if="seasonPlot" class="season-plot">
      <figcaption>Food cycle · {{ seasonPlot.first === seasonPlot.last ? 'Day ' + seasonPlot.first : 'Days ' + seasonPlot.first + '–' + seasonPlot.last }}</figcaption>
      <svg viewBox="0 0 320 82" aria-hidden="true">
        <path :d="'M' + seasonPlot.x + ' 5V78'" class="season-cycle-marker"/>
        <polyline :points="seasonPlot.base" class="season-base-line"/>
        <polyline :points="seasonPlot.count" class="season-count-line"/>
        <circle :cx="seasonPlot.x" :cy="seasonPlot.y" r="3.5"/>
      </svg>
      <div class="season-plot-key"><span>Plants at dawn</span><span>Base schedule</span></div>
    </figure>
  </div>
</template>
