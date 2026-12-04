<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { readTrialSets, saveTrialPair, deleteTrialSet } from '../archive.js'
import { MAX_SEED, setupWithRuleDefaults } from '../engine/config.js'
import {
  availableTrialSettings, DEFAULT_TRIAL_DAY, DEFAULT_TRIAL_SEEDS, MAX_TRIAL_SEEDS, MIN_TRIAL_SEEDS,
  trialOutcome, trialSeeds, trialSettings, trialSetups, trialStatistics, trialValueLabel,
} from '../repeatable-trials.js'
import { prepareExperiment } from '../store.js'

const props = defineProps({ open: Boolean, baselines: Array })
const emit = defineEmits(['replay', 'deleted'])
const baselines = computed(() => props.baselines ?? [])
const baselineId = ref('')
const source = computed(() => baselines.value.find(run => run.id === baselineId.value) ?? baselines.value[0])
const sourceSetup = computed(() => source.value?.setup)
const baseline = computed(() => sourceSetup.value && setupWithRuleDefaults(sourceSetup.value))
const keys = computed(() => baseline.value ? availableTrialSettings(baseline.value) : [])
const key = ref('')
const setting = computed(() => trialSettings[key.value])
const variant = ref('')
const target = ref(DEFAULT_TRIAL_DAY)
const mode = ref('range')
const first = ref(1)
const count = ref(DEFAULT_TRIAL_SEEDS)
const list = ref('')
const choices = computed(() => setting.value?.choices?.(baseline.value) ?? null)
watch(baseline, setup => {
  if (!setup) return
  first.value = Math.min(setup.seed, MAX_SEED - DEFAULT_TRIAL_SEEDS + 1)
  if (!keys.value.includes(key.value)) key.value = keys.value[0]
}, { immediate: true })
watch([baseline, key], ([setup, selected]) => {
  if (!setup || !selected) return
  const current = trialSettings[selected].read(setup)
  variant.value = choices.value?.find(choice => choice.value !== current)?.value ?? current
}, { immediate: true })

const sets = shallowRef([])
const shownId = ref('')
const page = ref('new')
const sort = ref('seedOrder')
const deleting = ref(false)
const confirmDelete = ref('')
const loading = ref(false)
const loaded = ref(false)
const storageError = ref('')
const error = ref('')
const status = ref('')
const activity = shallowRef(null)
let controller
let mounted = true
const shown = computed(() => sets.value.find(set => set.id === shownId.value))
const labels = computed(() => shown.value?.setups.map(setup => trialValueLabel(shown.value.setting, setup)) ?? [])
const statistics = computed(() => [0, 1].map(index => trialStatistics(shown.value?.rows ?? [], index)))
const difference = row => row.results[1].population - row.results[0].population
const sortedRows = computed(() => {
  const rows = shown.value?.rows ?? []
  if (sort.value === 'seedOrder') return rows
  const direction = sort.value === 'gain' ? -1 : 1
  return [...rows].sort((a, b) => direction * (difference(a) - difference(b)))
})

async function loadSets() {
  if (loading.value || loaded.value) return
  loading.value = true
  try {
    sets.value = await readTrialSets()
    if (!shownId.value) shownId.value = sets.value[0]?.id ?? ''
    loaded.value = true
    storageError.value = ''
  } catch {
    storageError.value = 'Could not open saved trials in this browser.'
  } finally { loading.value = false }
}
watch(() => props.open, open => { if (open) void loadSets() }, { immediate: true })
watch(shownId, () => { confirmDelete.value = ''; sort.value = 'seedOrder' })

function setTitle(set) {
  const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(set.created)
  return `${set.setups.map(setup => trialValueLabel(set.setting, setup)).join(' vs ')} · Day ${set.target} · ${date}`
}

function start() {
  error.value = ''
  status.value = ''
  try {
    const seeds = trialSeeds({ mode: mode.value, first: first.value, count: count.value, list: list.value })
    const setups = trialSetups(baseline.value, key.value, variant.value, target.value)
    void runTrials({ setups, setting: key.value, seeds, target: target.value })
  } catch (problem) { error.value = problem.message }
}

async function runTrials({ setups, setting, seeds, target }) {
  if (controller || deleting.value || !loaded.value) return
  controller = new AbortController()
  const signal = controller.signal
  let set = { id: crypto.randomUUID(), created: Date.now(), setups, setting, seeds, target, rows: [] }
  page.value = 'saved'
  shownId.value = ''
  error.value = ''
  status.value = ''
  try {
    for (const [index, seed] of seeds.entries()) {
      const runs = []
      for (const [side, setup] of setups.entries()) {
        signal.throwIfAborted()
        const update = day => { activity.value = { index, total: seeds.length, seed, side, day, target } }
        update(0)
        const run = await prepareExperiment({ ...setup, seed }, signal, update, target)
        const label = `${side === 0 ? 'A' : 'B'} · ${trialValueLabel(setting, setup)}`
        runs.push({ ...run, trialLabel: label })
      }
      signal.throwIfAborted()
      const row = { seed, results: runs.map(run => trialOutcome(run, target)) }
      const updated = { ...set, rows: [...set.rows, row] }
      try { await saveTrialPair(updated, runs) }
      catch { throw new Error('Could not save this pair. Check available browser storage and try again.') }
      set = updated
      if (!mounted) return
      sets.value = [set, ...sets.value.filter(entry => entry.id !== set.id)]
      if (index === 0) shownId.value = set.id
    }
    status.value = `Completed ${set.rows.length} of ${seeds.length} seed pairs.`
  } catch (problem) {
    if (signal.aborted) status.value = `Canceled after ${set.rows.length} of ${seeds.length} seed pairs.`
    else error.value = problem.message
    if (set.rows.length === 0) shownId.value = sets.value[0]?.id ?? ''
  } finally {
    controller = null
    activity.value = null
  }
}

async function removeSet() {
  const id = confirmDelete.value
  if (!id || deleting.value || activity.value) return
  deleting.value = true
  error.value = ''
  status.value = ''
  try {
    const removed = await deleteTrialSet(id)
    if (removed) emit('deleted', removed.rows.flatMap(row => row.results.map(result => result.runId)))
    sets.value = sets.value.filter(set => set.id !== id)
    if (shownId.value === id) shownId.value = sets.value[0]?.id ?? ''
    confirmDelete.value = ''
    status.value = 'Trial deleted.'
  } catch { error.value = 'Could not delete this trial. Try again.' }
  finally { deleting.value = false }
}

function cancel() { controller?.abort() }
onMounted(() => window.addEventListener('pagehide', cancel))
onBeforeUnmount(() => {
  mounted = false
  cancel()
  window.removeEventListener('pagehide', cancel)
})
</script>

<template>
  <section id="repeatable-trials" v-show="open" class="trial-panel" aria-labelledby="trials-title">
    <h2 id="trials-title">Repeatable Trials</h2>
    <div class="trial-actions">
      <button class="secondary" :aria-pressed="page === 'new'" :disabled="!!activity" @click="page = 'new'; error = ''; status = ''">New trial</button>
      <button class="secondary" :aria-pressed="page === 'saved'" @click="page = 'saved'; if (!activity) { error = ''; status = '' }">Saved trials</button>
    </div>
    <p v-if="loading" class="quiet" role="status">Loading trials…</p>
    <div v-if="storageError" class="trial-actions">
      <span role="alert">{{ storageError }}</span><button class="secondary" @click="loadSets">Try again</button>
    </div>
    <form v-if="page === 'new' && baseline" class="trial-form" novalidate @submit.prevent="start">
      <p class="quiet">Run both versions from their founding populations. Only the setting you pick will differ within each seed pair.</p>
      <div class="trial-fields">
        <label>Baseline run
          <select v-model="baselineId">
            <option value="">Current run · {{ baselines[0]?.setup.name }}</option>
            <option v-for="run in baselines.slice(1)" :key="run.id" :value="run.id">{{ run.setup.name }} · Seed {{ run.setup.seed }}</option>
          </select>
        </label>
        <label>Setting to change
          <select v-model="key"><option v-for="item in keys" :key="item" :value="item">{{ trialSettings[item].label }}</option></select>
        </label>
        <label v-if="setting">A · Baseline value
          <output>{{ trialValueLabel(key, baseline) }}</output>
        </label>
        <label v-if="setting">B · Variant value
          <select v-if="choices" v-model="variant">
            <option v-for="item in choices" :key="String(item.value)" :value="item.value" :disabled="item.value === setting.read(baseline)">{{ item.label }}</option>
          </select>
          <input v-else v-model.number="variant" type="number" min="10" max="1000" step="1">
        </label>
        <label>End day <input v-model.number="target" type="number" min="10" max="100" step="1"></label>
        <label>Seeds
          <select v-model="mode"><option value="range">Consecutive seeds</option><option value="list">Custom list</option></select>
        </label>
        <template v-if="mode === 'range'">
          <label>First seed <input v-model.number="first" type="number" min="1" :max="MAX_SEED" step="1"></label>
          <label>Number of seeds <input v-model.number="count" type="number" :min="MIN_TRIAL_SEEDS" :max="MAX_TRIAL_SEEDS" step="1"></label>
        </template>
        <label v-else class="trial-seed-list">
          <span id="trial-seed-label">Seed list</span>
          <textarea v-model="list" rows="2" placeholder="18, 27, 40" aria-labelledby="trial-seed-label" aria-describedby="trial-seed-help"></textarea>
          <small id="trial-seed-help">Enter 2–20 unique seeds separated by commas or spaces.</small>
        </label>
      </div>
      <button class="primary" type="submit" :disabled="!loaded || !!activity || deleting">Run trial</button>
    </form>
    <div v-if="activity" class="trial-progress">
      <progress :value="activity.index + (activity.side + activity.day / activity.target) / 2" :max="activity.total" aria-label="Seed pairs simulated"></progress>
      <span>Pair {{ activity.index + 1 }} of {{ activity.total }} · Seed {{ activity.seed }} · {{ activity.side === 0 ? 'A' : 'B' }} · Day {{ activity.day }} / {{ activity.target }}</span>
      <button class="secondary" @click="cancel">Cancel trial</button>
    </div>
    <p v-if="status" role="status">{{ status }}</p>
    <p v-if="error" class="trial-error" role="alert">{{ error }}</p>
    <div v-if="page === 'saved' && loaded" class="trial-results">
      <label v-if="sets.length">Saved trial
        <select v-model="shownId" :disabled="!!activity || deleting">
          <option v-if="!shownId" value="" disabled>Waiting for the first pair</option>
          <option v-for="set in sets" :key="set.id" :value="set.id">{{ setTitle(set) }}</option>
        </select>
      </label>
      <p v-if="!shown && !activity" class="quiet">No saved trials yet.</p>
      <template v-if="shown">
        <p class="quiet">{{ shown.setups[0].name }} · {{ trialSettings[shown.setting].label }} · Day {{ shown.target }} · {{ shown.rows.length }} of {{ shown.seeds.length }} pairs completed</p>
        <div class="trial-statistics">
          <section v-for="(stats, side) in statistics" :key="side" :class="side === 0 ? 'run-left' : 'run-right'">
            <h3>{{ side === 0 ? 'A' : 'B' }} · {{ labels[side] }}</h3>
            <p><strong>{{ stats.survived }} / {{ shown.rows.length }} ({{ stats.percent }}%)</strong> survived through Day {{ shown.target }}</p>
            <p>Population min / median / max <strong>{{ stats.min }} / {{ stats.median }} / {{ stats.max }}</strong></p>
          </section>
        </div>
        <label>Sort pairs <select v-model="sort">
          <option value="seedOrder">Seed list order</option><option value="gain">Largest B gain</option><option value="loss">Largest B loss</option>
        </select></label>
        <table class="trial-pairs">
          <thead><tr><th scope="col">Seed</th><th scope="col">A</th><th scope="col">B</th><th scope="col">B − A</th><th scope="col">Replay</th></tr></thead>
          <tbody>
            <tr v-for="row in sortedRows" :key="row.seed">
              <th scope="row">{{ row.seed }}</th>
              <td v-for="result in row.results" :key="result.runId">
                {{ result.population }}
                <small v-if="result.extinctDay">Extinct on Day {{ result.extinctDay }}</small>
              </td>
              <td>{{ difference(row) > 0 ? '+' : '' }}{{ difference(row) }}</td>
              <td><button class="secondary" :aria-label="`Replay pair for seed ${row.seed}`" :disabled="deleting" @click="emit('replay', row)">Replay pair</button></td>
            </tr>
          </tbody>
        </table>
        <div class="trial-actions">
          <button class="secondary" :disabled="!!activity || deleting" @click="runTrials(shown)">Repeat with same seeds</button>
          <button v-if="!confirmDelete" class="secondary" :disabled="!!activity || deleting" @click="confirmDelete = shown.id">Delete trial</button>
          <template v-else>
            <span>Delete this trial and all its replays?</span>
            <button class="secondary" :disabled="deleting" @click="removeSet">Confirm delete</button>
            <button class="secondary" :disabled="deleting" @click="confirmDelete = ''">Keep trial</button>
          </template>
        </div>
      </template>
    </div>
  </section>
</template>
