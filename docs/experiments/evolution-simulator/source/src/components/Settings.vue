<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, CircleX, Copy, Dices, Plus, Check } from 'lucide-vue-next'
import { useLab } from '../store.js'
import { breedingCanProduceOffspring, endsWhenSettled, FOOD_WEB_RULE_VERSION, LEGACY_RULE_VERSION, MAX_SEED, mutationEnabled, PLANT_FOOD_RULE_VERSION,
  mutationProducesSpread, SETTLED_RULE_VERSION, TRAITS,
  randomSeed, rulesFor, usesAgingRules, usesHabitatDesign, usesHabitatRules, usesReproductionRules,
  usesOptionalRules, usesStandardDeviation, usesTerritoryRules, usesWalkthroughForaging, validate } from '../engine/config.js'
import { copyDiet, dietFor, EMPTY_FOOD_WEB, setDiet } from '../engine/food-web.js'
import { DEFAULT_PLANT_FOODS } from '../engine/plant-food.js'
import { availableSpeciesIdentity, newSpecies, runSpecies, speciesWithEdits } from '../engine/species-actions.js'
import { cost, walkthroughStepCost } from '../engine/geometry.js'
import { boardSpeciesColor, speciesDisplayColor } from '../species-colors.js'
import AgingSettings from './AgingSettings.vue'
import FoodWebSettings from './FoodWebSettings.vue'
import FoodTypeSettings from './FoodTypeSettings.vue'
import ForagingSettings from './ForagingSettings.vue'
import HabitatSettings from './HabitatSettings.vue'
import NumberField from './NumberField.vue'
import SpeciesFields from './SpeciesFields.vue'
import StartingTerritories from './StartingTerritories.vue'
import { forecastPreferences, maxForecastCycles, setForecastPreferences, validForecastCycles } from '../forecast-preferences.js'
import { referenceTarget, setReferenceTarget } from '../reference-preferences.js'
import { boardStyles, boardStyleRange, defaultBoardColors, defaultBoardStyles, setBoardStyles, setSpeciesColorOverride } from '../board-styles.js'
import { generationLengthRange, generationPreferences, setGenerationLength } from '../generation-preferences.js'
import { replayPreferences, replayStepRange, setReplayStep } from '../replay-preferences.js'
import { closeOnDialogBackdrop } from '../dialog.js'

const lab = useLab()
const draft = lab.draft
const fork = lab.branchFrom
const standardDeviation = usesStandardDeviation(draft)
const customReproduction = usesReproductionRules(draft)
const optionalRules = usesOptionalRules(draft)
const refillEnergy = computed(() => draft.advanced?.mealRefills !== false)
const breeding = computed(() => draft.advanced?.breeding !== false)
const canBreed = computed(() => breedingCanProduceOffspring(draft))
const spreadKey = standardDeviation ? 'standardDeviation' : 'variance'
const dialog = ref(), tab = ref(draft.species[0].id), savedSpecies = ref(null)
const moveLeftButton = ref(null), moveRightButton = ref(null)
const newDraft = ref(null), newDiet = ref(null), newPlantDiet = ref(null), newSpeciesButton = ref(null)
const web = computed({
  get: () => draft.foodWeb ?? EMPTY_FOOD_WEB,
  set: value => { draft.foodWeb = value },
})
const plantFoods = computed({
  get: () => draft.plantFoods ?? DEFAULT_PLANT_FOODS,
  set: value => { draft.plantFoods = value },
})
const webSpecies = computed(() => {
  if (fork == null) return draft.species
  const founders = new Set(draft.species.map(item => item.id))
  const atFork = runSpecies(lab.run, fork)
  return [...draft.species.map(item => atFork.find(species => species.id === item.id) ?? item),
    ...atFork.filter(item => !founders.has(item.id))]
})
const creationIssue = computed(() => {
  if (!newDraft.value) return {}
  const id = newDraft.value.id
  return Object.fromEntries(Object.entries(validate({ ...draft, species: [...draft.species, newDraft.value] }))
    .filter(([key]) => key.startsWith(id + '.')))
})
const showValidation = ref(false), actionIssue = ref({})
const copied = ref(false), discarding = ref(false), applying = ref(false)
let copyAttempt = 0, copiedTimer
const agingSpecies = ref(null), previewAge = ref(8), foragingScenario = ref('memory')
const foragingSpecies = ref(null), territorySpecies = ref(null)
const body = ref(null), fields = ref(null), currentPage = ref('basic'), group = ref(null)
const categories = [
  { label: 'Field & food', topics: { food: 'Plant supply', plantFoods: 'Food types', seasons: 'Food seasons', habitat: 'Field layout', territory: 'Starting territories' } },
  { label: 'Creature behavior', topics: { movement: 'Movement and energy', foraging: 'Foraging decisions', hunting: 'Hunting', foodWeb: 'Species food web' } },
  { label: 'Life cycle', topics: { reproduction: 'Reproduction', inheritance: 'Inheritance & mutation', aging: 'Aging and lifespan' } },
  { label: 'Run & charts', topics: { duration: 'Day length', predictions: 'Graph predictions', reference: 'Controls & Settings Reference' } },
  { label: 'Styles', topics: { boardStyles: 'Board appearance', boardColors: 'Board colors', speciesColors: 'Species colors' } },
]
const category = computed(() => categories.find(item => Object.hasOwn(item.topics, group.value)))
const styleLabels = { blobSize: 'Blob size', foodSize: 'Food size' }
const boardColorLabels = {
  surfaceColor: 'Playing surface', refugeColor: 'Refuge border', baseColor: 'Board base',
  backdropColor: 'Backdrop', refugeOutlineColor: 'Refuge outline',
}
const appearanceSpecies = computed(() => {
  const { setup, revisions } = lab.run
  const frame = lab.frame
  return speciesWithEdits(rulesFor(setup, revisions, frame?.day ?? lab.viewing).species, frame?.speciesEdits)
})
const forecastCycles = ref(String(forecastPreferences.cycles))
const defaultGenerationSeconds = computed({
  get: () => generationPreferences.seconds,
  set: value => setGenerationLength(value),
})
const replayStepSeconds = computed({
  get: () => replayPreferences.seconds,
  set: value => setReplayStep(value),
})
const forecastCyclesValid = computed(() => validForecastCycles(Number(forecastCycles.value)))
function commitForecastCycles(event) {
  if (forecastCyclesValid.value) setForecastPreferences({ cycles: Number(forecastCycles.value) })
  if (forecastCyclesValid.value || event.type === 'blur') forecastCycles.value = String(forecastPreferences.cycles)
}
const advancedFields = {
  schedule: 'food', plantFoods: 'plantFoods', foodSeasons: 'seasons', foodPlacement: 'habitat', patchCount: 'habitat', patchRadius: 'habitat',
  patchRelocation: 'habitat', patchInterval: 'habitat', refugePercent: 'habitat', habitatDesigner: 'habitat',
  territories: 'territory', territory: 'territory',
  foodWeb: 'foodWeb', huntingAdvantage: 'hunting', firstHuntingDay: 'hunting',
  plantReward: 'movement', preyReward: 'movement', rules: 'movement', endMode: 'duration', duration: 'duration',
  parentMode: 'reproduction', minimumBreedingAge: 'reproduction', birthWait: 'reproduction',
  birthChance: 'reproduction', twinChance: 'reproduction',
  aging: 'aging', foragingDecisions: 'foraging', mutation: 'inheritance', mutationChance: 'inheritance', mutationPattern: 'inheritance',
}
const customHabitat = computed(() => usesHabitatRules(draft))
const previewDay = ref((fork ?? 0) + 1)
const huntingAdvantage = computed(() => customHabitat.value ? draft.huntingAdvantage : draft.version === LEGACY_RULE_VERSION ? 20 : 25)
const maxPrey = computed(() => (1000 / (100 + huntingAdvantage.value)).toLocaleString('en-US', { maximumFractionDigits: 2 }))
const rulesSummary = computed(() => {
  const patchCount = usesHabitatDesign(draft) ? draft.habitatDesigner.patches.length :
    customHabitat.value && draft.foodPlacement === 'patches' ? draft.patchCount : null
  const food = patchCount === null ? 'Scattered food' : `${patchCount} food ${patchCount === 1 ? 'patch' : 'patches'}`
  const hunting = !draft.predation ? 'Hunting off' : draft.firstHuntingDay > 1 ? `Hunting starts Day ${draft.firstHuntingDay}` : 'Hunting from Day 1'
  return [food, hunting].join(' · ')
})
const selected = computed(() => draft.species.find(s => s.id===tab.value) ?? draft.species[0])
const selectedSpeciesIndex = computed(() => draft.species.findIndex(s => s.id === selected.value?.id))
const canMoveSelectedLeft = computed(() => !newDraft.value && selectedSpeciesIndex.value > 0)
const canMoveSelectedRight = computed(() => !newDraft.value && selectedSpeciesIndex.value >= 0 && selectedSpeciesIndex.value < draft.species.length - 1)
const paired = computed(() => draft.reproduction?.parentMode === 'pair')
const hasMutation = computed(() => TRAITS.some(trait => mutationProducesSpread(draft, selected.value, trait)))
const speedPreview = computed(() => {
  const baseline = paired.value ? 'Parents with speeds 8 and 12 give their child a starting speed of 10.' :
    'A parent with speed 10 gives its child a starting speed of 10.'
  const chance = customReproduction ? selected.value.inheritance.mutationChance.speed : 100
  const spread = selected.value[spreadKey].speed
  const deviation = standardDeviation ? spread : Math.sqrt(spread)
  if (!selected.value.mutation.speed || chance === 0) return baseline + ' The child keeps that speed.'
  if (!Number.isInteger(chance) || chance < 0 || chance > 100 ||
      !Number.isFinite(deviation) || spread < (standardDeviation ? 0 : .01) || spread > 10 ||
      (customReproduction && !['normal', 'bounded'].includes(selected.value.inheritance.mutationPattern))) {
    return 'Enter valid speed mutation settings to preview the offspring.'
  }
  if (spread === 0) return baseline + ' The child keeps that speed.'
  const change = customReproduction && selected.value.inheritance.mutationPattern === 'bounded'
    ? `a change of up to ${Number((Math.sqrt(3) * deviation).toFixed(3))} in either direction`
    : `a bell-curve change with a standard deviation of ${Number(deviation.toFixed(3))}`
  return baseline + ` With these settings, it gets ${change} in ${chance}% of births.`
})
const mutationProfile = computed({
  get() {
    const { speed, size, sense } = selected.value.mutation
    if (speed && size && sense) return 'all'
    if (!size && !sense) return speed ? 'speed' : 'locked'
    return ''
  },
  set(profile) {
    for (const trait of TRAITS) {
      selected.value.mutation[trait] = profile === 'all' || (profile === 'speed' && trait === 'speed')
    }
  },
})
const seconds = computed({
  get: () => draft.duration == null || draft.duration === '' ? '' : draft.duration / 10,
  set: value => { draft.duration = value === '' ? '' : value * 10 },
})
const total = computed(() => draft.species.filter(s=>s.enabled).reduce((sum,s)=>sum+(Number(s.count)||0),0))
const swatches = { speed:'#9A5A57',size:'#44877C',sense:'#468298' }
const labels = { speed:'Speed',size:'Size',sense:'Sense Range' }
const titleErrors = computed(() => Object.entries(issue.value).map(([key,message])=>({key,message})))
const foraging = computed({
  get: () => usesWalkthroughForaging(draft) ? 'walkthrough' : 'standard',
  set: value => {
    if (value === 'walkthrough') draft.foraging = value
    else delete draft.foraging
  },
})
function add(source) {
  const reserved = savedSpecies.value ? [...draft.species, savedSpecies.value.value] : draft.species
  newDraft.value = newSpecies(reserved, draft.version, source)
  newDiet.value = source ? copyDiet(dietFor(web.value, source.id), source.id, newDraft.value.id) : null
  newPlantDiet.value = source && Object.hasOwn(plantFoods.value.diets, source.id) ? [...plantFoods.value.diets[source.id]] : null
  nextTick(() => {
    const name = document.getElementById(newDraft.value?.id + '.name')
    name?.focus()
    name?.select()
  })
}
function confirmSpecies() {
  if (!newDraft.value || Object.keys(creationIssue.value).length) return
  const candidate = newDraft.value
  candidate.name = candidate.name.trim()
  draft.species.push(candidate)
  if (newDiet.value && draft.version >= FOOD_WEB_RULE_VERSION && draft.foodWeb) {
    web.value = setDiet(web.value, candidate.id, newDiet.value)
  }
  if (newPlantDiet.value) {
    plantFoods.value = { ...plantFoods.value, diets: { ...plantFoods.value.diets, [candidate.id]: newPlantDiet.value } }
  }
  tab.value = candidate.id
  newDraft.value = null
  if (currentPage.value !== 'basic') showPage('basic')
  nextTick(() => document.getElementById(candidate.id + '.name')?.focus())
}
function cancelSpecies() {
  newDraft.value = null
  newDiet.value = null
  newPlantDiet.value = null
  if (currentPage.value !== 'basic') showPage('basic')
  nextTick(() => newSpeciesButton.value?.focus())
}
function remove() {
  if (draft.species.length<2) return
  const index=draft.species.findIndex(s=>s.id===tab.value)
  const [value]=draft.species.splice(index,1)
  if (agingSpecies.value === value.id) agingSpecies.value = null
  if (foragingSpecies.value === value.id) foragingSpecies.value = null
  if (territorySpecies.value === value.id) territorySpecies.value = null
  const { diets } = web.value
  const diet = Object.hasOwn(diets, value.id) ? diets[value.id] : null
  const preyOf = Object.entries(diets).filter(([id, row]) => id !== value.id && row.prey.includes(value.id))
  if (diet || preyOf.length) {
    const kept = { ...diets }
    delete kept[value.id]
    for (const [id, row] of preyOf) kept[id] = { ...row, prey: row.prey.filter(prey => prey !== value.id) }
    web.value = { ...web.value, diets: kept }
  }
  const plantDiet = Object.hasOwn(plantFoods.value.diets, value.id) ? plantFoods.value.diets[value.id] : null
  if (plantDiet) {
    const kept = { ...plantFoods.value.diets }
    delete kept[value.id]
    plantFoods.value = { ...plantFoods.value, diets: kept }
  }
  savedSpecies.value = { value, index, diet, preyOf, plantDiet }
  tab.value=draft.species[Math.max(0,index-1)].id
}
function undo() {
  const { value, index, diet, preyOf, plantDiet } = savedSpecies.value
  const identity = availableSpeciesIdentity(draft.species, value.name, value.color)
  draft.species.splice(index, 0, { ...value, ...identity })
  if (diet) web.value = setDiet(web.value, value.id, diet)
  if (plantDiet) plantFoods.value = { ...plantFoods.value, diets: { ...plantFoods.value.diets, [value.id]: plantDiet } }
  for (const [id] of preyOf) {
    const row = dietFor(web.value, id)
    if (!row.prey.includes(value.id)) web.value = setDiet(web.value, id, { ...row, prey: [...row.prey, value.id] })
  }
  tab.value=value.id
  savedSpecies.value=null
}
function reorder(delta) {
  const index=selectedSpeciesIndex.value
  const to=index+delta
  if(to<0 || to>=draft.species.length) return
  const [species]=draft.species.splice(index,1)
  draft.species.splice(to,0,species)
  nextTick(() => {
    if (document.activeElement === moveLeftButton.value && moveLeftButton.value?.disabled) {
      moveRightButton.value?.focus({ preventScroll:true })
    } else if (document.activeElement === moveRightButton.value && moveRightButton.value?.disabled) {
      moveLeftButton.value?.focus({ preventScroll:true })
    }
  })
}
function showPage(page, nextGroup = group.value, focusHeading = false) {
  currentPage.value = page
  group.value = nextGroup
  nextTick(() => {
    if (!body.value) return
    if (body.value.scrollTop) body.value.scrollTop = 0
    if (fields.value.scrollTop) fields.value.scrollTop = 0
    if (focusHeading) document.getElementById('advanced-settings-title')?.focus({ preventScroll:true })
  })
}
function showCategories() {
  const previousTopic = group.value
  showPage('advanced', null)
  nextTick(() => document.getElementById('advanced-topic-' + previousTopic)?.focus())
}
function resetSeedCopy() {
  copyAttempt++
  clearTimeout(copiedTimer)
  copied.value = false
  if (actionIssue.value.clipboard) {
    const { clipboard, ...otherIssues } = actionIssue.value
    actionIssue.value = otherIssues
  }
}
watch(() => draft.seed, resetSeedCopy, { flush: 'sync' })
onBeforeUnmount(resetSeedCopy)

async function copySeed() {
  resetSeedCopy()
  const attempt = copyAttempt
  try {
    await navigator.clipboard.writeText(String(draft.seed))
    if (attempt !== copyAttempt) return
    copied.value = true
    copiedTimer = setTimeout(() => { copied.value = false }, 1200)
  } catch {
    if (attempt === copyAttempt) {
      actionIssue.value = { ...actionIssue.value, clipboard: 'Clipboard unavailable. Select the seed to copy it.' }
    }
  }
}
function discard() {
  newDraft.value=null
  resetSeedCopy()
  lab.resetDraft()
  tab.value=draft.species[0].id
  savedSpecies.value=null
  agingSpecies.value=null
  foragingSpecies.value=null
  territorySpecies.value=null
  previewAge.value=8
  foragingScenario.value='memory'
  showValidation.value=false
  actionIssue.value={}
  discarding.value=false
}
const checkedDraft = computed(() => {
  const errors = validate(draft)
  let setup = draft
  if (draft.scheduleMode === 'constant' && errors.schedule) {
    setup = { ...draft, schedule: [] }
    delete errors.schedule
  }
  if (fork != null && draft.days <= fork) errors.days = 'The run must continue beyond Day ' + fork + '.'
  return { errors, setup }
})
const issue = computed(() => showValidation.value
  ? { ...checkedDraft.value.errors, ...actionIssue.value }
  : actionIssue.value)
watch(() => showValidation.value && Object.keys(checkedDraft.value.errors).length === 0, clear => {
  if (clear) showValidation.value = false
})

function speciesForError(key) {
  const speciesFields = ['name', 'color', 'count', 'energy', ...TRAITS, 'mutationPattern']
  const nestedFields = ['aging', 'foragingDecisions', 'territory', 'mutation', 'mutationChance', spreadKey]
  return draft.species.filter(({ id }) => {
    if (!key.startsWith(id + '.')) return false
    const parts = key.slice(id.length + 1).split('.')
    return parts.length === 1 ? speciesFields.includes(parts[0]) :
      parts.length === 2 && nestedFields.includes(parts[0])
  }).sort((a, b) => b.id.length - a.id.length)[0]
}

async function apply() {
  if (newDraft.value) {
    confirmSpecies()
    return
  }
  if (applying.value) return
  actionIssue.value = {}
  const { errors, setup } = checkedDraft.value
  const first = Object.keys(errors)[0]
  showValidation.value = !!first
  if (first) {
    const forSpecies = speciesForError(first)
    if (forSpecies) tab.value = forSpecies.id
    const key = (forSpecies ? first.slice(forSpecies.id.length + 1) : first).split('.')[0]
    const optionGroups = { mealRefills: 'movement', breeding: 'reproduction', customForaging: 'foraging' }
    const target = key === 'advanced' ? optionGroups[first.split('.')[1]] :
      key === spreadKey ? 'inheritance' : advancedFields[key]
    if (target === 'aging') agingSpecies.value = forSpecies?.id ?? null
    if (target === 'foraging') foragingSpecies.value = forSpecies?.id ?? null
    if (target === 'territory') territorySpecies.value = forSpecies?.id ?? null
    showPage(target ? 'advanced' : 'basic', target)
    await nextTick()
    const field = document.getElementById(first)
    const fallback = dialog.value.querySelector('.settings-errors')
    if (field && !field.disabled) field.focus()
    else fallback?.focus()
    return
  }
  applying.value=true
  try { actionIssue.value=await lab.evolve(setup) }
  finally { applying.value=false }
}
onMounted(()=>dialog.value.showModal())
</script>
<template>
  <dialog ref="dialog" class="settings-sheet" aria-labelledby="settings-title" @cancel.prevent="lab.closeSettings()" @click="closeOnDialogBackdrop($event, () => lab.closeSettings())">
    <form class="settings-form" novalidate @submit.prevent="apply">
      <header class="settings-intro">
        <button type="button" class="icon settings-close" aria-label="Close settings" @click="lab.closeSettings()"><CircleX :size="26"/></button>
        <h1 id="settings-title">{{ fork==null ? 'Simulation Settings' : 'Branch Settings' }}</h1>
        <p v-if="fork==null">Choose the starting traits, then watch what survives.</p>
        <p v-else>Keep Days 1–{{ fork }}. Apply these rules from Day {{ fork+1 }}.</p>
      </header>
      <nav class="settings-pages" aria-label="Settings pages">
        <button type="button" :aria-pressed="currentPage === 'basic'" aria-controls="settings-panel"
          @click="showPage('basic')">Basic</button>
        <button type="button" :aria-pressed="currentPage === 'advanced'" aria-controls="settings-panel"
          @click="showPage('advanced')">Advanced</button>
      </nav>
      <div id="settings-panel" ref="body" class="settings-body" :class="{ 'is-advanced': currentPage === 'advanced' }">
        <div v-if="currentPage === 'advanced'" class="advanced-settings">
          <div class="advanced-heading">
            <button v-if="category" type="button" class="advanced-back" @click="showCategories">
              <ChevronLeft :size="16" aria-hidden="true"/> All categories
            </button>
            <h2 id="advanced-settings-title" tabindex="-1">{{ category ? category.label : 'Advanced Settings' }}</h2>
          </div>
          <nav v-if="category" class="advanced-topics" :aria-label="category.label + ' topics'">
            <button v-for="(label, key) in category.topics" :key="key" type="button" :aria-pressed="group === key"
              aria-controls="advanced-group" @click="showPage('advanced', key)">{{ label }}</button>
          </nav>
        </div>
        <div ref="fields" class="settings-fields">
          <template v-if="currentPage === 'basic'">
            <section class="setting-section">
              <h2>Blob Creatures</h2>
              <div class="species-tabs" aria-label="Edit species">
                <button v-for="s in draft.species" :key="s.id" type="button" class="secondary species-tab"
                  :aria-pressed="selected.id===s.id" :aria-description="s.count + ' founders'" :style="{'--species':speciesDisplayColor(s)}" @click="tab=s.id">
                  <i></i>{{ s.name }}<small v-if="s.enabled" aria-hidden="true">{{ s.count }} founders</small><small v-else>Off</small>
                </button>
              </div>
              <div v-if="fork==null" class="species-presets species-management">
                <button ref="newSpeciesButton" class="primary" type="button" :disabled="!!newDraft" @click="add()"><Plus :size="15"/> New species</button>
                <button class="secondary" type="button" :disabled="!!newDraft" @click="add(selected)"><Copy :size="15"/> Duplicate</button>
                <details class="species-actions"><summary>Species actions</summary>
                  <button ref="moveLeftButton" type="button" :disabled="!canMoveSelectedLeft" @click="reorder(-1)">Move left</button>
                  <button ref="moveRightButton" type="button" :disabled="!canMoveSelectedRight" @click="reorder(1)">Move right</button>
                  <button type="button" :disabled="draft.species.length<2 || !!newDraft" @click="remove">Remove</button>
                </details>
              </div>
              <div v-if="savedSpecies" class="center quiet">Species removed from draft. <button type="button" class="link" @click="undo">Undo</button></div>
              <div v-if="newDraft" class="species-creation">
                <h3>New species</h3>
                <SpeciesFields :species="newDraft" :rules="draft" :issue="creationIssue" starting presets/>
              </div>
              <SpeciesFields v-else-if="fork==null" :species="selected" :rules="draft" :issue="issue" starting/>
            </section>
            <div class="setting-section advanced-shortcuts">
              <button type="button" class="advanced-summary" @click="showPage('advanced', 'reproduction', true)">
                <span><strong>Reproduction</strong><small>{{ !breeding ? 'Off' : paired ? 'Two parents' : 'Single parent' }}</small></span>
                <ChevronRight :size="17" aria-hidden="true"/>
              </button>
              <button type="button" class="advanced-summary" @click="showPage('advanced', 'inheritance', true)">
                <span><strong>Inheritance &amp; mutation</strong><small>Mutation settings for {{ selected.name }}</small></span>
                <ChevronRight :size="17" aria-hidden="true"/>
              </button>
            </div>
            <section class="setting-section">
              <h2>Each generation</h2>
              <div class="daily-cards food-only">
                <div class="daily-card food-card">
                  <NumberField id="food" v-model="draft.food" label="Food" :min="10" :max="1000" tint="#6C7C3A" compact :error="issue.food"/>
                </div>
              </div>
              <p class="quiet center reset-note">Food and energy reset at dawn.</p>
            </section>
            <section class="setting-section">
              <h2>Finally</h2>
              <div class="setting-inset final-fields">
                <label class="run-name">Run name <input id="name" v-model="draft.name" maxlength="60"></label>
                <NumberField id="days" v-model="draft.days" label="Days to run" :min="10" :max="1000" :error="issue.days"/>
                <NumberField id="seed" v-model="draft.seed" label="Random seed" :min="1" :max="MAX_SEED" :disabled="fork!=null" :error="issue.seed"/>
                <div class="seed-actions">
                  <button v-if="fork==null" type="button" class="secondary" @click="draft.seed=randomSeed(draft.seed)"><Dices :size="16"/> Roll seed</button>
                  <button type="button" class="secondary" @click="copySeed"><component :is="copied ? Check : Copy" :size="16"/>{{ copied ? 'Copied' : 'Copy seed' }}</button>
                </div>
              </div>
              <small v-if="endsWhenSettled(draft)" class="quiet run-days-note">Days end when creatures settle.</small>
              <div class="start-modes" aria-label="Playback mode">
                <button v-for="[mode,name,body] in [['prepare','Prepare and watch','Build the archive in the background.'],['live','Watch live','Run each tick as you watch.']]" :key="mode" type="button"
                  class="secondary" :aria-pressed="draft.mode===mode" @click="draft.mode=mode"><strong>{{ name }}</strong><small>{{ body }}</small></button>
              </div>
            </section>
            <section class="setting-section">
              <button type="button" class="advanced-summary" @click="showPage('advanced', null, true)">
                <span><strong>Advanced Settings</strong><small>{{ rulesSummary }}</small></span>
                <ChevronRight :size="17" aria-hidden="true"/>
              </button>
            </section>
          </template>

          <nav v-else-if="!category" class="advanced-index" aria-label="Advanced settings categories">
            <section v-for="(item, index) in categories" :key="item.label" class="advanced-category"
              :aria-labelledby="'advanced-category-' + index">
              <h3 :id="'advanced-category-' + index">{{ item.label }}</h3>
              <ul>
                <li v-for="(label, key) in item.topics" :key="key">
                  <button :id="'advanced-topic-' + key" type="button" @click="showPage('advanced', key, true)">
                    {{ label }} <ChevronRight :size="15" aria-hidden="true"/>
                  </button>
                </li>
              </ul>
            </section>
          </nav>

          <section v-else id="advanced-group" class="advanced-group" :aria-label="category.topics[group]">
            <HabitatSettings v-if="['food', 'seasons', 'habitat'].includes(group)" v-model:day="previewDay"
              :topic="group" :draft="draft" :fork="fork" :run="lab.run" :issue="issue"/>
            <template v-else-if="group === 'territory'">
              <StartingTerritories v-if="usesTerritoryRules(draft)" v-model:species="territorySpecies"
                :draft="draft" :issue="issue" :fork="fork"/>
              <p v-else class="quiet">This setup uses its original dawn placement.</p>
            </template>
            <div v-else-if="group === 'hunting'" class="advanced-block">
              <h3>Hunting rules</h3>
              <label class="advanced-toggle"><input v-model="draft.predation" type="checkbox"> Predation</label>
              <template v-if="draft.predation">
                <label class="advanced-toggle"><input v-model="draft.sameSpecies" type="checkbox"> Same-species hunting</label>
                <template v-if="customHabitat">
                  <NumberField id="huntingAdvantage" v-model="draft.huntingAdvantage" label="Minimum hunting size advantage"
                    :min="5" :max="100" :error="issue.huntingAdvantage"/>
                  <p v-if="!issue.huntingAdvantage && Number.isInteger(draft.huntingAdvantage) && draft.huntingAdvantage >= 5 && draft.huntingAdvantage <= 100" class="quiet">
                    With a {{ huntingAdvantage }}% size advantage, a size-10 blob can hunt prey up to about size {{ maxPrey }}.
                  </p>
                  <NumberField id="firstHuntingDay" v-model="draft.firstHuntingDay" label="First hunting day"
                    :min="1" :max="draft.days" :error="issue.firstHuntingDay"/>
                  <p class="quiet">Blobs eat plants until this day. From this day on, the hunting rules apply to the whole field.</p>
                </template>
                <p v-else class="quiet">A hunter must be at least {{ huntingAdvantage }}% larger than its prey.</p>
              </template>
            </div>
            <template v-else-if="group === 'movement'">
              <div class="advanced-block">
                <h3>How blobs move</h3>
                <label class="advanced-select">Stride
                  <select v-model="draft.stride"><option value="linked">Size-linked</option><option value="speed">Speed only</option></select>
                </label>
                <label class="advanced-select">Energy model
                  <select v-model="draft.metabolism">
                    <option value="walkthrough">Video walkthrough</option><option value="product">Product</option><option value="additive">Earlier additive</option>
                  </select>
                </label>
                <p class="quiet">Size-linked stride is optional. Choose Speed only to leave size out of stride. Every run uses an energy model.</p>
                <output class="energy-calculation" v-if="draft.metabolism==='walkthrough'">
                  (size³ × (distance per step)² + sight range) ÷ 10,000
                  <small>{{ walkthroughStepCost(selected,draft).toFixed(3) }} energy per 0.1 s step for {{ selected.name }}</small>
                </output>
                <output class="energy-calculation" v-else>
                  {{ draft.metabolism==='product' ? 'size³ × speed² × sense ÷ 20,000' : '0.001 × (size³ × effective speed² + sense)' }}
                  <small>{{ cost(selected,draft).toFixed(1) }} energy/s for {{ selected.name }}</small>
                </output>
              </div>
              <div class="advanced-block">
                <h3>Energy from meals</h3>
                <label v-if="optionalRules" class="advanced-toggle">
                  <input id="advanced.mealRefills" type="checkbox" v-model="draft.advanced.mealRefills">
                  Refill energy after meals
                </label>
                <NumberField id="plantReward" v-model="draft.plantReward" label="Plant reward" :min="0" :max="1000" :pace="100" tint="#6C7C3A" :disabled="!refillEnergy" :error="issue.plantReward"/>
                <NumberField id="preyReward" v-model="draft.preyReward" label="Prey reward" :min="0" :max="1000" :pace="100" tint="#8F8048" :disabled="!refillEnergy" :error="issue.preyReward"/>
                <p class="quiet">Each meal gives one food credit. {{ refillEnergy ?
                  'Energy refills up to the starting amount. A reward of 0 leaves energy unchanged.' :
                  'Energy refills are off. Your reward amounts are saved.' }}</p>
                <div class="advanced-actions">
                  <button type="button" class="secondary" :disabled="!refillEnergy" @click="draft.preyReward = draft.plantReward">Equal rewards</button>
                </div>
              </div>
            </template>
            <div v-else-if="group === 'duration'" class="advanced-block">
              <h3>Day length</h3>
              <NumberField id="default-generation-length" v-model="defaultGenerationSeconds" label="Default time per generation"
                :min="generationLengthRange.min" :max="generationLengthRange.max" :step="generationLengthRange.step"/>
              <p class="quiet">New runs use fixed-length generations at this time. Existing runs keep their current settings.</p>
              <h3>Replay stepping</h3>
              <NumberField id="replay-step-seconds" v-model="replayStepSeconds" label="Time per replay step (seconds)"
                :min="replayStepRange.min" :max="replayStepRange.max" :step="replayStepRange.step"/>
              <p class="quiet">Previous and next buttons move by this much simulation time, across completed generations when needed.</p>
              <label v-if="draft.version >= SETTLED_RULE_VERSION" class="advanced-select">End each day
                <select id="endMode" v-model="draft.endMode">
                  <option value="settled">When all blobs settle or die</option>
                  <option value="timed">After a fixed time</option>
                </select>
              </label>
              <p v-if="endsWhenSettled(draft)" class="quiet">The fixed timer is off.</p>
              <template v-else>
                <NumberField id="duration" v-model="seconds" label="Seconds per day" :min="1" :max="60" :step=".1" :error="issue.duration"/>
                <div class="quick-picks">
                  <button v-for="n in [1,5,10,20,30,60]" :key="n" type="button" class="secondary"
                    :aria-pressed="seconds === n" @click="seconds = n">{{ n }} s</button>
                </div>
                <small class="quiet">Up to {{ ((draft.days*seconds)/60).toFixed(1) }} min of playback at 1×</small>
              </template>
            </div>
            <template v-else-if="group === 'aging'">
              <AgingSettings v-if="usesAgingRules(draft)" v-model:species="agingSpecies" v-model:preview-age="previewAge" :draft="draft" :issue="issue"/>
              <p v-else class="quiet">This setup uses its original lifespan rules.</p>
            </template>
            <template v-else-if="group === 'foraging'">
              <ForagingSettings v-model:mode="foraging" v-model:species="foragingSpecies" v-model:scenario="foragingScenario" :draft="draft" :issue="issue"/>
            </template>
            <template v-else-if="group === 'plantFoods'">
              <FoodTypeSettings v-if="draft.version >= PLANT_FOOD_RULE_VERSION" v-model="plantFoods"
                :rules="draft" :species="webSpecies" :day="(fork ?? 0) + 1"/>
              <p v-else class="quiet">Start a run with current rules to configure food types.</p>
            </template>
            <div v-else-if="group === 'foodWeb'" class="advanced-block">
              <h3>Species food web</h3>
              <FoodWebSettings v-if="draft.version >= FOOD_WEB_RULE_VERSION" v-model="web"
                :rules="draft" :species="webSpecies" :starting-day="(fork ?? 0) + 1"/>
              <p v-else class="quiet">Start a run with current rules to configure a food web.</p>
            </div>
            <div v-else-if="group === 'predictions'" class="advanced-block">
              <h3>Graph predictions</h3>
              <label class="advanced-toggle">
                <input type="checkbox" :checked="forecastPreferences.enabled"
                  @change="setForecastPreferences({ enabled: $event.target.checked })">
                Show predictions
              </label>
              <label class="advanced-select" for="forecast-method">Prediction method
                <select id="forecast-method" :value="forecastPreferences.method" :disabled="!forecastPreferences.enabled"
                  aria-describedby="forecast-method-help"
                  @change="setForecastPreferences({ method: $event.target.value })">
                  <option value="simulation">Simulation continuation</option>
                  <option value="neural">Neural network</option>
                </select>
              </label>
              <p id="forecast-method-help" class="quiet">
                <template v-if="forecastPreferences.method === 'neural'">The experimental network learns deterministic trends from recent stats, plant meals, prey hunts, starvation, food supply, and the run’s Standard or Video experiment foraging mode. It needs eight consecutive generations before it can forecast.</template>
                <template v-else>Continue the seeded simulation using its current rules and food schedule.</template>
              </p>
              <label class="advanced-select forecast-cycles">Maximum cycles ahead
                <input type="number" :value="forecastCycles" min="1" :max="maxForecastCycles" step="1"
                  :disabled="!forecastPreferences.enabled" :aria-invalid="!forecastCyclesValid || undefined"
                  :aria-describedby="forecastCyclesValid ? 'forecast-help' : 'forecast-error'"
                  @input="forecastCycles = $event.target.value" @blur="commitForecastCycles" @keydown.enter.prevent="commitForecastCycles">
              </label>
              <small v-if="!forecastCyclesValid" id="forecast-error" class="issue">Enter a whole number from 1 to {{ maxForecastCycles }}.</small>
              <p id="forecast-help" class="quiet">Set the forecast cap from 1–25 generations. Simulation continuation starts after three consecutive generations; neural mode needs eight. The forecast adds one future generation for every three more days in view. Population and event counts stay straight, while continuous averages and rates use a gentle curve. Days past the run limit are marked “If extended”.</p>
            </div>
            <div v-else-if="group === 'reference'" class="advanced-block">
              <h3>Controls &amp; Settings Reference</h3>
              <label class="advanced-select">Open reference in
                <select :value="referenceTarget" aria-describedby="reference-target-help"
                  @change="setReferenceTarget($event.target.value)">
                  <option value="new">New tab</option>
                  <option value="same">Same tab</option>
                </select>
              </label>
              <p id="reference-target-help" class="quiet">Your run saves in either mode. In the same tab, use the link at the top of the reference to return. This preference applies immediately and is kept in this browser.</p>
            </div>
            <div v-else-if="group === 'boardStyles'" class="advanced-block">
              <p id="board-styles-help" class="quiet">Changes how blobs and food look on all boards. Creature traits and feeding rules stay the same. Changes apply immediately and are saved in this browser.</p>
              <div v-for="(label, key) in styleLabels" :key="key" class="board-style-scale">
                <label :for="'board-style-' + key">{{ label }}</label>
                <span aria-hidden="true">{{ boardStyles[key] }}%</span>
                <input :id="'board-style-' + key" type="range" v-bind="boardStyleRange" :value="boardStyles[key]"
                  :aria-valuetext="boardStyles[key] + '%'" aria-describedby="board-styles-help"
                  @input="setBoardStyles({ [key]: $event.target.valueAsNumber })">
              </div>
              <div class="board-color">
                <label>
                  <span>Food color</span>
                  <input type="color" :value="boardStyles.foodColor" aria-describedby="board-styles-help"
                    @input="setBoardStyles({ foodColor: $event.target.value })">
                </label>
              </div>
              <div class="advanced-actions">
                <button type="button" class="secondary" @click="setBoardStyles(defaultBoardStyles)">Reset styles</button>
              </div>
            </div>
            <div v-else-if="group === 'boardColors'" class="advanced-block">
              <p class="quiet">These colors apply to all boards and are saved in this browser. The dashed refuge outline appears when Show refuges is on.</p>
              <div v-for="(label, key) in boardColorLabels" :key="key" class="board-color">
                <label>
                  <span>{{ label }}</span>
                  <input type="color" :value="boardStyles[key]" @input="setBoardStyles({ [key]: $event.target.value })">
                </label>
              </div>
              <div class="advanced-actions">
                <button type="button" class="secondary" @click="setBoardStyles(defaultBoardColors)">Reset board colors</button>
              </div>
            </div>
            <div v-else-if="group === 'speciesColors'" class="advanced-block">
              <p class="quiet">Choose display colors for this run and its replays. Changes apply immediately and are saved in this browser. Color by speed uses its own palette.</p>
              <div v-for="species in appearanceSpecies" :key="species.id" class="board-color">
                <label>
                  <span>{{ species.name }}</span>
                  <input type="color" :aria-label="species.name + ' display color'" :value="boardSpeciesColor(species, lab.run.id)"
                    @input="setSpeciesColorOverride(lab.run.id, species.id, $event.target.value)">
                </label>
                <button type="button" class="secondary" :aria-label="'Reset ' + species.name + ' color'"
                  @click="setSpeciesColorOverride(lab.run.id, species.id, null)">Reset</button>
              </div>
            </div>
            <div v-else-if="group === 'reproduction'" class="advanced-block">
              <h3>Reproduction</h3>
              <p class="quiet">These rules apply to all species.</p>
              <label v-if="optionalRules" class="advanced-toggle">
                <input id="advanced.breeding" type="checkbox" v-model="draft.advanced.breeding">
                Allow reproduction
              </label>
              <p class="quiet">{{ breeding ?
                'To breed, a blob needs at least two food credits and a safe return to the refuge.' :
                'Blobs can survive each day without producing offspring. Your breeding settings are saved.' }}</p>
              <template v-if="customReproduction && breeding">
                <label class="advanced-select">Parent mode
                  <select id="parentMode" v-model="draft.reproduction.parentMode" :disabled="!canBreed">
                    <option value="single">Single parent</option><option value="pair">Two parents</option>
                  </select>
                </label>
                <p v-if="paired" class="quiet">At dusk, eligible blobs pair up with their own species anywhere in the refuge. A child starts with the average of its parents’ traits.</p>
                <NumberField id="minimumBreedingAge" v-model="draft.reproduction.minimumBreedingAge" label="Minimum breeding age"
                  :min="0" :max="30" :disabled="!canBreed" :error="issue.minimumBreedingAge"/>
                <p class="quiet">Full generations a blob must finish before its breeding day. At 0, it can breed on its first day.</p>
                <NumberField id="birthWait" v-model="draft.reproduction.birthWait" label="Wait after a birth"
                  :min="0" :max="30" :disabled="!canBreed" :error="issue.birthWait"/>
                <p class="quiet">Full generations to skip after having offspring. With a wait of 1, a Day 4 parent can breed again on Day 6.</p>
                <NumberField id="birthChance" v-model="draft.reproduction.birthChance" label="Chance of a birth (%)"
                  :min="0" :max="100" :error="issue.birthChance"/>
                <NumberField id="twinChance" v-model="draft.reproduction.twinChance" label="Chance of twins (%)"
                  :min="0" :max="100" :disabled="!canBreed" :error="issue.twinChance"/>
                <p class="quiet">{{ canBreed ? `Each eligible ${paired ? 'pair' : 'parent'} gets one birth roll. Twins can happen after a successful roll.` :
                  'At 0% chance of a birth, there are no offspring. Your breeding settings are saved.' }}</p>
              </template>
              <p v-else-if="!customReproduction" class="quiet">In this setup, each eligible parent has one child.</p>
            </div>
            <div v-else-if="group === 'inheritance'" class="advanced-block">
              <h3>Inheritance &amp; mutation</h3>
              <div class="species-tabs" aria-label="Edit species">
                <button v-for="s in draft.species" :key="s.id" type="button" class="secondary species-tab"
                  :aria-pressed="selected.id === s.id" :style="{'--species':speciesDisplayColor(s)}" @click="tab = s.id">
                  <i></i>{{ s.name }}<small v-if="!s.enabled">Off</small>
                </button>
              </div>
              <p class="quiet">{{ !breeding ? 'Turn on reproduction to edit mutation settings.' :
                canBreed ? 'Each species has its own mutation settings.' :
                'Raise the chance of a birth above 0% to edit mutation settings.' }}</p>
              <label class="advanced-select">Mutation profile
                <select v-model="mutationProfile" :disabled="!canBreed">
                  <option value="" disabled>Custom</option><option value="all">All unlocked</option>
                  <option value="speed">Speed only</option><option value="locked">All locked (mutation off)</option>
                </select>
              </label>
              <label v-if="customReproduction" class="advanced-select">Mutation pattern
                <select :id="selected.id+'.mutationPattern'" v-model="selected.inheritance.mutationPattern"
                  :disabled="optionalRules && !hasMutation">
                  <option value="normal">Bell curve</option><option value="bounded">Bounded random</option>
                </select>
              </label>
              <p class="quiet">{{ standardDeviation ? 'Standard deviation (σ)' : 'Variance (σ²)' }} sets the spread of a mutation.
                {{ customReproduction ? 'Bell curve favors small changes. Bounded random gives every change within its limit equal odds.' : 'Inherited traits stay at least 1.' }}</p>
              <div v-for="key in TRAITS" :key="key" class="inheritance-trait">
                <label class="advanced-toggle">
                  <input :id="selected.id+'.mutation.'+key" type="checkbox" v-model="selected.mutation[key]"
                    :disabled="!canBreed"
                    :aria-label="'Allow '+key+' mutation'"> Allow {{ labels[key].toLowerCase() }} mutation
                </label>
                <NumberField v-if="customReproduction" :id="selected.id+'.mutationChance.'+key"
                  v-model="selected.inheritance.mutationChance[key]" :label="labels[key]+' mutation chance (%)'"
                  :min="0" :max="100" :tint="swatches[key]" :error="issue[selected.id+'.mutationChance.'+key]"
                  :disabled="optionalRules ? !mutationEnabled(draft, selected, key) :
                    !selected.mutation[key] && !issue[selected.id+'.mutationChance.'+key]"/>
                <NumberField :id="selected.id+'.'+spreadKey+'.'+key" v-model="selected[spreadKey][key]"
                  :label="(standardDeviation ? 'σ ' : 'σ² ') + labels[key]"
                  :min="standardDeviation ? 0 : .01" :max="10" :step=".01" :pace="1" :tint="swatches[key]"
                  :error="issue[selected.id+'.'+spreadKey+'.'+key]"
                  :disabled="optionalRules ? !mutationProducesSpread(draft, selected, key) :
                    !selected.mutation[key] && !issue[selected.id+'.'+spreadKey+'.'+key]"/>
                <small v-if="standardDeviation && Number.isFinite(selected[spreadKey][key])" class="quiet">
                  Variance (σ²) = {{ Number((selected[spreadKey][key] ** 2).toFixed(3)) }}
                </small>
              </div>
              <div v-if="canBreed" class="inheritance-preview">
                <h4>Example offspring</h4>
                <p class="quiet">{{ speedPreview }}</p>
              </div>
            </div>
          </section>
        </div>
      </div>
      <footer class="settings-footer">
        <div v-if="titleErrors.length" class="settings-errors issue" tabindex="-1" role="alert"><p>Review the setup</p><ul><li v-for="error in titleErrors" :key="error.key">{{ error.message }}</li></ul></div>
        <p v-if="!newDraft">{{ draft.species.filter(s=>s.enabled).length }} enabled species · {{ total }} founders · {{ total ? (draft.food/total).toFixed(2) : '—' }} {{ draft.foodSeasons?.enabled ? 'base plants' : 'plants' }} per founder</p>
        <p v-if="(lab.draftChanged || !!newDraft) && fork==null" class="quiet">Draft has changes <button type="button" class="link" @click="discarding=true">Discard changes</button></p>
        <p v-if="discarding">Restore the setup you opened? <button type="button" class="secondary" @click="discard">Discard draft</button> <button type="button" class="link" @click="discarding=false">Keep editing</button></p>
        <p v-if="lab.branchPreparing!=null" class="quiet" role="status">Preparing branch from Day {{ lab.branchPreparing }}…</p>
        <div v-if="newDraft" class="species-create-actions">
          <button type="button" class="secondary" @click="cancelSpecies">Cancel</button>
          <button type="submit" class="primary" :disabled="!!Object.keys(creationIssue).length">Add to setup</button>
        </div>
        <template v-else>
          <button type="submit" class="primary evolve" :disabled="applying">{{ fork==null ? 'Evolve!' : 'Create branch' }}</button>
          <small class="quiet">by natural selection</small>
        </template>
      </footer>
    </form>
  </dialog>
</template>
