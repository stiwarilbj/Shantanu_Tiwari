<script setup>
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { ChevronDown, GitBranch, Play, Video } from 'lucide-vue-next'
import { useLab } from '../store.js'
import { format } from '../engine/stats.js'
import { useFamilyHistory } from '../family-history.js'

const emit = defineEmits(['select'])
const lab = useLab()
const { history, progress, failed, retry } = useFamilyHistory(() => lab.run)
const pageSize = 6
const center = ref(lab.selected)
const shown = ref({ Parents: pageSize })
const connection = shallowRef(null)
const comparison = ref()
const action = shallowRef(null)
const message = ref('')

watch(() => lab.selected, id => {
  if (action.value?.selected === id) return
  action.value = null
  centerOn(id)
})
onBeforeUnmount(() => { action.value = null })

function centerOn(id) {
  center.value = id
  shown.value = { Parents: pageSize }
  connection.value = null
  message.value = ''
}

const selectedBirth = computed(() => history.value.births.get(center.value))
const origin = computed(() => selectedBirth.value ? { day: selectedBirth.value.day, label: 'Born' } :
  history.value.arrivals.get(center.value))
const groups = computed(() => {
  const birth = selectedBirth.value
  const parentIds = new Set(birth?.parents.map(parent => parent.id))
  const siblings = new Map()
  for (const id of parentIds) {
    for (const related of history.value.offspring.get(id) ?? []) {
      if (related.id !== center.value) siblings.set(related.id, related)
    }
  }
  return [
    { name: 'Parents', relatives: (birth?.parents ?? []).map(parent =>
      ({ id: parent.id, birth, parents: [parent] })) },
    { name: 'Siblings', relatives: [...siblings.values()].sort((a, b) => a.day - b.day || a.id - b.id)
      .map(sibling => ({ id: sibling.id, birth: sibling, parents: sibling.parents.filter(parent => parentIds.has(parent.id)) })) },
    { name: 'Offspring', relatives: (history.value.offspring.get(center.value) ?? []).map(child =>
      ({ id: child.id, birth: child, parents: child.parents.filter(parent => parent.id === center.value) })) },
  ]
})

async function compare(birth, parent) {
  connection.value = { birth, parent }
  message.value = ''
  await nextTick()
  comparison.value?.focus()
}

const values = computed(() => {
  const { birth, parent } = connection.value
  return ['Speed', 'Size', 'Sense range'].map((label, index) => ({
    label,
    from: parent.traits[index],
    to: birth.traits[index],
    change: Number((birth.traits[index] - parent.traits[index]).toFixed(2)) || 0,
  }))
})
const laterDay = computed(() => {
  const birth = connection.value?.birth
  if (!birth) return null
  const day = birth.day + 1
  if (day <= lab.completed) return day
  if (lab.canEnterLive && lab.liveFrame?.day === day && lab.liveFrame.blobs.some(blob => blob.id === birth.id && blob.alive)) return day
  return null
})

async function watchBirth(later) {
  const { birth } = connection.value
  const day = later ? laterDay.value : birth.day
  if (day == null || action.value) return
  const request = { run: lab.run.id }
  action.value = request
  message.value = ''
  try {
    if (day <= lab.completed) {
      if (!await lab.openDay(day, later ? 0 : Math.max(0, birth.time - 1))) {
        if (action.value === request && lab.run.id === request.run) message.value = 'Could not open that replay. Try again.'
        return
      }
    } else {
      lab.stopPlayback()
      lab.goLive()
    }
    if (action.value !== request || lab.run.id !== request.run) return
    const available = later ? lab.frame?.blobs.some(blob => blob.id === birth.id && blob.alive) :
      lab.playBirth(birth.time, birth.id)
    if (!available) {
      message.value = 'This blob is unavailable at that moment.'
      return
    }
    request.selected = birth.id
    emit('select', birth.id)
    center.value = birth.id
    shown.value = { Parents: pageSize }
    message.value = later ? `Following #${birth.id} on Day ${day}.` : `Birth of #${birth.id} on Day ${day}.`
    await nextTick()
  } finally {
    if (action.value === request) action.value = null
  }
}
</script>

<template>
  <div class="family-tree">
    <div class="family-map" aria-label="Family relationships">
      <template v-for="group in groups" :key="group.name">
        <div v-if="group.name === 'Siblings'" class="family-center">
          <span>Family of</span>
          <strong>#{{ center }}</strong>
          <small v-if="origin">{{ origin.label }} · Day {{ origin.day }}</small>
          <button v-if="center !== lab.selected" type="button" class="link family-back"
            :disabled="!!action" @click="centerOn(lab.selected)">Back to #{{ lab.selected }}</button>
        </div>
        <section class="family-group" :aria-label="group.name">
          <button type="button" class="family-group-trigger" :aria-expanded="!!shown[group.name]"
            :aria-controls="'family-' + group.name.toLowerCase()"
            @click="shown[group.name] = shown[group.name] ? 0 : pageSize">
            <span>{{ group.name }}</span><span class="family-count">{{ group.relatives.length }}</span><ChevronDown :size="15" aria-hidden="true"/>
          </button>
          <div v-show="shown[group.name]" :id="'family-' + group.name.toLowerCase()">
            <template v-if="shown[group.name]">
              <p v-if="!group.relatives.length" class="quiet">
                {{ progress || failed ? 'No relatives found in the history loaded so far.' :
                  group.name === 'Parents' && origin ? 'No recorded parents.' : 'No recorded ' + group.name.toLowerCase() + '.' }}
              </p>
              <ul v-else class="family-relatives">
                <li v-for="relative in group.relatives.slice(0, shown[group.name])" :key="relative.id">
                  <button type="button" class="family-relative" :aria-label="'Center family on #' + relative.id"
                    :disabled="!!action" @click="centerOn(relative.id)">
                    #{{ relative.id }}
                    <small v-if="group.name !== 'Parents'">Born Day {{ relative.birth.day }}</small>
                  </button>
                  <div class="family-connections">
                    <button v-for="parent in relative.parents" :key="parent.id" type="button" class="family-connection"
                      :aria-label="'Compare #' + parent.id + ' to #' + relative.birth.id"
                      :aria-pressed="connection?.birth.id === relative.birth.id && connection?.parent.id === parent.id"
                      :disabled="!!action" @click="compare(relative.birth, parent)">
                      <GitBranch :size="14" aria-hidden="true"/>
                      <span>#{{ parent.id }} → #{{ relative.birth.id }}</span>
                    </button>
                  </div>
                </li>
              </ul>
              <button v-if="shown[group.name] < group.relatives.length" type="button" class="link family-show-more"
                @click="shown[group.name] += pageSize">Show more {{ group.name.toLowerCase() }}</button>
            </template>
          </div>
        </section>
      </template>
    </div>
    <p v-if="progress" class="family-status quiet" role="status">Restoring family history · {{ progress.done }} of {{ progress.total }} days with births</p>
    <div v-if="failed" class="family-status" role="status">
      Some family records could not be restored.
      <button type="button" class="link" @click="retry">Retry</button>
    </div>
    <section v-if="connection" class="family-comparison" aria-labelledby="family-birth-heading">
      <h3 id="family-birth-heading" ref="comparison" tabindex="-1">Birth of #{{ connection.birth.id }}</h3>
      <p class="quiet">Parent #{{ connection.parent.id }} · Day {{ connection.birth.day }} at {{ format(connection.birth.time) }} s</p>
      <table aria-label="Inherited traits at birth">
        <thead><tr><th scope="col">Trait</th><th scope="col">Parent</th><th scope="col">Baby</th><th scope="col">Change</th></tr></thead>
        <tbody>
          <tr v-for="{ label, from, to, change } in values" :key="label">
            <th scope="row">{{ label }}</th>
            <td>{{ format(from) }}</td><td>{{ format(to) }}</td>
            <td :class="{ teal: change > 0, issue: change < 0 }">{{ change > 0 ? '+' : '' }}{{ format(change) }}</td>
          </tr>
        </tbody>
      </table>
      <div class="family-actions">
        <button type="button" class="secondary" :disabled="!!action || lab.loading" @click="watchBirth(false)">
          <Play :size="14" aria-hidden="true"/> Replay birth
        </button>
        <button type="button" class="secondary" :disabled="!!action || lab.loading || laterDay == null" @click="watchBirth(true)">
          <Video :size="14" aria-hidden="true"/> Follow later
        </button>
      </div>
      <p v-if="laterDay == null" class="quiet">Open or finish Day {{ connection.birth.day + 1 }} to follow this blob later.</p>
      <p v-if="message" class="family-status" role="status">{{ message }}</p>
    </section>
  </div>
</template>
