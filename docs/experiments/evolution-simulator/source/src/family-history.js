import { computed, ref, shallowRef, watch } from 'vue'

const restored = new WeakMap()

export function useFamilyHistory(run) {
  const progress = shallowRef(null)
  const failed = ref(false)
  const retry = ref(0)
  const legacyVersion = ref(0)

  const history = computed(() => {
    legacyVersion.value
    const value = run()
    const births = new Map()
    const offspring = new Map()
    const arrivals = new Map(value.checkpoints[0].roster.map(blob => [blob.id, { day: blob.born, label: 'Founder' }]))
    for (const action of value.speciesActions ?? []) {
      if (action.kind === 'introduce') {
        for (const id of action.creatureIds ?? []) arrivals.set(id, { day: action.day, label: 'Introduced' })
      }
    }
    for (const summary of value.summaries) {
      for (const record of summary.births ?? restored.get(summary) ?? []) {
        const birth = { ...record, day: summary.day }
        births.set(birth.id, birth)
        for (const { id } of birth.parents) {
          if (!offspring.has(id)) offspring.set(id, [])
          offspring.get(id).push(birth)
        }
      }
    }
    return { births, offspring, arrivals }
  })

  watch([() => run().id, retry], (_, __, onCleanup) => {
    failed.value = false
    progress.value = null
    const value = run()
    // Only saves made before family histories were recorded need replay reconstruction.
    const missing = new Map(value.summaries.filter(row => row.rows.all.births && !row.births && !restored.has(row))
      .map(row => [row.day, row]))
    if (!missing.size) return
    const total = missing.size
    progress.value = { done: 0, total }
    let worker, timer
    try { worker = new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' }) }
    catch {
      progress.value = null
      failed.value = true
      return
    }
    function finish(error = false) {
      clearTimeout(timer)
      worker.terminate()
      progress.value = null
      failed.value = error
    }
    function watchdog() {
      clearTimeout(timer)
      timer = setTimeout(() => finish(true), 30_000)
    }
    onCleanup(() => finish())
    worker.onerror = worker.onmessageerror = () => finish(true)
    worker.onmessage = ({ data }) => {
      if (data.type === 'family-done') return finish()
      if (data.type === 'error') return finish(true)
      watchdog()
      if (data.type === 'family-day') {
        restored.set(missing.get(data.day), data.births)
        missing.delete(data.day)
        legacyVersion.value++
        progress.value = { done: total - missing.size, total }
      }
    }
    watchdog()
    try {
      worker.postMessage({ type: 'family', setup: value.setup, checkpoints: value.checkpoints, records: value.revisions,
        traitAdjustments: value.traitAdjustments, speciesActions: value.speciesActions,
        missing: [...missing.values()].map(row => ({ day: row.day, count: row.rows.all.births })),
      })
    } catch { finish(true) }
  }, { immediate: true })

  return { history, progress, failed, retry: () => retry.value++ }
}
