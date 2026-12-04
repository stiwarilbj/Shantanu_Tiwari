import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import { MAX_RUN_DAYS, setupForNewRun, starter, STEERING_RULE_VERSION, validate, validateRevisions } from './engine/config.js'
import { dawnForRun, founders, snapshot } from './engine/simulation.js'
import { validSpeciesHistory } from './engine/species-actions.js'
import { validTraitAdjustment } from './engine/trait-adjustments.js'
import { DT, clamp } from './engine/geometry.js'
import { deleteRun, indexLegacyRuns, readLibrary, readRun, saveRun, saveRunPair, summarizeRun } from './archive.js'
import { prepareTrack, trackFrame } from './track.js'
import { forgetProgress, readLivePoint, readViewPoint, rememberPoint } from './session-progress.js'
import { withDefaultGenerationLength } from './generation-preferences.js'
import { replayPreferences } from './replay-preferences.js'

const createWorker = () => new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' })
const WORKER_STARTUP_TIMEOUT = 10_000
const copy = value => JSON.parse(JSON.stringify(value))
const makeRun = setup => {
  const initial = founders(setup)
  return { id: crypto.randomUUID(), setup: copy(setup), revisions: [], created: Date.now(),
    summaries: [], checkpoints: [{ day: 0, ...initial }], latest: initial, partial: null }
}
const last = run => run?.summaries.at(-1)?.day ?? 0
const extinctionDay = run => run?.latest.roster.length === 0
  ? run.summaries.find(row => row.rows.all.population === 0)?.day ?? null
  : null
function historyAhead(run, frame) {
  const tick = Math.round(frame.time / frame.stepSeconds)
  return [run.speciesActions?.at(-1), run.traitAdjustments?.at(-1)].some(
    edit => edit && (edit.day > frame.day || (edit.day === frame.day && edit.tick > tick)),
  )
}
const hasEnded = frame => frame?.duration != null && frame.time >= frame.duration
function recordDay(run, { day, checkpoint, summary }) {
  const checkpoints = day % 10 === 0 ? [...run.checkpoints, { day, ...checkpoint }] : run.checkpoints
  return { ...run, summaries: [...run.summaries, summary], latest: checkpoint, partial: null, checkpoints }
}

export function prepareExperiment(setup, signal, progress, target = setup.days) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const worker = createWorker()
    let experiment = makeRun(setup)
    const startupTimer = setTimeout(() => {
      fail(new Error('The experiment took too long to start. Try again.'))
    }, WORKER_STARTUP_TIMEOUT)
    function cleanup() {
      clearTimeout(startupTimer)
      signal.removeEventListener('abort', abort)
      worker.onmessage = worker.onerror = worker.onmessageerror = null
      worker.terminate()
    }
    function fail(error) {
      cleanup()
      reject(error)
    }
    function abort() { fail(signal.reason) }
    signal.addEventListener('abort', abort, { once:true })
    function workerFailed() { fail(new Error('The experiment worker stopped. Try again.')) }
    function send(message) {
      try { worker.postMessage(message) }
      catch { workerFailed() }
    }
    worker.onerror = worker.onmessageerror = workerFailed
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        clearTimeout(startupTimer)
        send({ type:'batch', target })
      }
      if (data.type === 'error') fail(new Error(data.message))
      if (data.type === 'commit') {
        experiment = recordDay(experiment, data)
        progress(data.day)
      }
      if (data.type === 'done') {
        cleanup()
        if (last(experiment) !== target && !extinctionDay(experiment)) reject(new Error('The experiment ended before the requested day.'))
        else resolve(experiment)
      }
    }
    send({ type:'init', config:setup, checkpoint:experiment.latest })
  })
}

export const useLab = defineStore('lab', () => {
  const run = shallowRef(null), library = shallowRef([])
  const libraryLoading = ref(true), libraryError = ref('')
  const frame = shallowRef(null), liveFrame = shallowRef(null)
  const viewing = ref(1), replay = ref(false), playing = ref(false)
  const rate = ref(6), through = ref(false), scope = ref('all')
  const playbackSpeed = computed(() => 2 ** ((rate.value - 6) / 2))
  const replayDay = ref(null), replayFailure = shallowRef(null)
  const loading = computed(() => replayDay.value != null)
  const waitingDay = ref(null)
  const playbackActive = computed(() => playing.value || waitingDay.value != null ||
    (loading.value && playThroughRequest === request))
  const canPlay = computed(() => !!frame.value && (!loading.value || playbackActive.value) &&
    (replay.value || workerReady.value && !batch.value && !adjustingTraits.value))
  const batch = shallowRef(null), saved = ref(0), error = ref('')
  const workerReady = ref(false), connecting = ref(false), workerError = ref('')
  const pending = ref(false), adjustingTraits = ref(false), traitAdjustmentError = ref('')
  const queuedStepDay = ref(null)
  const speciesResult = shallowRef(null)
  const selected = ref(null), following = ref(false)
  const settings = ref(false), draft = ref(null), modal = ref(null), targetDay = ref(null), branchFrom = ref(null)
  const branchRequest = shallowRef(null)
  const branchPreparing = computed(() => branchRequest.value?.day ?? null)
  let openingDraft
  const draftChanged = computed(() => draft.value != null && JSON.stringify(draft.value) !== openingDraft)
  const downloadRange = shallowRef(null)
  const downloadKind = ref('csv')
  const completed = computed(() => run.value ? last(run.value) : 0)
  const extinctDay = computed(() => extinctionDay(run.value))
  const latestBranchDay = computed(() => Math.min(completed.value, (run.value?.setup.days ?? 1) - 1,
    (extinctDay.value ?? Infinity) - 1))
  const dayEnded = computed(() => hasEnded(frame.value))
  const displayDuration = computed(() => frame.value ? frame.value.duration : null)
  const liveDay = computed(() => liveFrame.value?.day ?? completed.value + 1)
  const canEnterLive = computed(() => workerReady.value && !batch.value && !extinctDay.value &&
    completed.value < (run.value?.setup.days ?? 0))
  const canQuickSim = computed(() => workerReady.value && !batch.value && !extinctDay.value &&
    !adjustingTraits.value && completed.value < MAX_RUN_DAYS)
  const atScheduleEnd = computed(() => completed.value >= (run.value?.setup.days ?? Infinity))
  const canExtend = computed(() => workerReady.value && !extinctDay.value && !adjustingTraits.value &&
    (run.value?.setup.days ?? Infinity) < MAX_RUN_DAYS)
  const canChangeSpecies = computed(() => canEnterLive.value && !replay.value && !loading.value &&
    frame.value?.day > completed.value && !dayEnded.value)
  const canStep = computed(() => queuedStepDay.value == null && (replay.value
    ? !!frame.value && !dayEnded.value && !loading.value
    : canChangeSpecies.value && !adjustingTraits.value))
  const recordedChangesAhead = computed(() => canChangeSpecies.value && historyAhead(run.value, frame.value))
  const canAdjustSpecies = computed(() => canChangeSpecies.value && !playing.value && !pending.value &&
    !adjustingTraits.value && !recordedChangesAhead.value && frame.value === liveFrame.value)
  const canOpenTraitAdjustment = computed(() => canChangeSpecies.value && !recordedChangesAhead.value &&
    frame.value.blobs.some(blob => blob.alive))
  const canAdjustTraits = computed(() => canOpenTraitAdjustment.value && canAdjustSpecies.value)
  const canMoveNext = computed(() => viewing.value < completed.value ||
    (viewing.value === completed.value && canEnterLive.value))
  const status = computed(() => {
    if (loading.value) return 'Building replay'
    if (batch.value?.stopping) return 'Stopping batch'
    if (!replay.value && batch.value) return 'Simulating'
    if (!replay.value && extinctDay.value) return 'Extinct'
    if (!replay.value && atScheduleEnd.value) return 'Finished'
    if (replay.value) return 'Replay'
    if (workerError.value) return 'Simulation unavailable'
    if (playing.value) return 'Live'
    if (dayEnded.value) return 'Final'
    return frame.value?.time ? 'Paused' : 'Ready'
  })
  let writer, ticket = 0, cache = new Map(), track, epoch = 0, finishConnection
  const pendingTracks = new Map()
  let runRequest = 0, request = 0, batchViewRequest = 0, replayStepToken = 0
  let playThroughRequest = null, replayStopTime = null
  let requestedDawn = false, autoPrepare = false, restorePlay = false, adjustmentTimer
  let cursor = 0, previous = 0, remainder = 0, renderAt = 0
  let raf, initialised = false
  let persistQueue = Promise.resolve()
  const unsavedRuns = new Map()
  const deletingRuns = new Set()
  let libraryChanges = new Set()

  const savedRun = id => library.value.find(value => value.id === id)
  function updateLibrary(id, entry) {
    libraryChanges?.add(id)
    const entries = library.value.filter(value => value.id !== id)
    if (entry) entries.push(entry)
    library.value = entries
  }

  function mergeLibrary(entries) {
    const merged = new Map(library.value.map(entry => [entry.id, entry]))
    for (const entry of entries) {
      if (!libraryChanges.has(entry.id)) merged.set(entry.id, entry)
    }
    library.value = [...merged.values()]
  }

  async function loadLibrary(restoring) {
    try {
      const { summaries, missing } = await readLibrary()
      mergeLibrary(summaries)
      if (missing.length) {
        await restoring
        mergeLibrary(await indexLegacyRuns(missing))
      }
    } catch (error) {
      libraryError.value = error?.message || 'Could not open the saved run library.'
    } finally {
      libraryChanges = null
      libraryLoading.value = false
    }
  }

  function runAvailable(id, listed) {
    return !deletingRuns.has(id) && (!listed || !!savedRun(id))
  }

  async function loadRun(id) {
    if (deletingRuns.has(id)) return
    const inMemory = () => run.value?.id === id ? run.value : unsavedRuns.get(id)
    const existing = inMemory()
    if (existing) return existing
    const listed = savedRun(id)
    const archived = await readRun(id)
    if (runAvailable(id, listed)) return inMemory() ?? archived
  }

  function persist(value = run.value, { reportError = true } = {}) {
    if (!value) return
    unsavedRuns.set(value.id, value)
    persistQueue = persistQueue.then(() => saveRun(value)).then(entry => {
      updateLibrary(entry.id, entry)
      if (run.value?.id === value.id) saved.value = entry.savedThrough
      if (unsavedRuns.get(value.id) === value) unsavedRuns.delete(value.id)
      return entry
    }).catch(() => {
      if (reportError) error.value = 'Local saving is unavailable. You can still export this run.'
      return null
    })
    return persistQueue
  }

  function requestWorkerCheckpoint(activeWriter) {
    const id = ++ticket
    return new Promise(resolve => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        activeWriter.removeEventListener('message', onMessage)
        resolve()
      }
      const onMessage = event => {
        if (event.data?.type === 'partial' && event.data.id === id) finish()
      }
      const timer = setTimeout(finish, 900)
      activeWriter.addEventListener('message', onMessage)
      try { activeWriter.postMessage({ type: 'checkpoint', id }) }
      catch { finish() }
    })
  }

  function rememberView() {
    const currentFrame = frame.value
    if (run.value && currentFrame && currentFrame.day === viewing.value) {
      rememberPoint(run.value.id, 'view', { day: currentFrame.day, time: currentFrame.time })
    }
  }

  function rememberLive(nextFrame) {
    // A tab can close before IndexedDB finishes. The worker can reconstruct this tick.
    rememberPoint(run.value.id, 'live', { day: nextFrame.day, tick: Math.round(nextFrame.time / nextFrame.stepSeconds) })
  }

  async function saveProgress({ pause = false } = {}) {
    const id = run.value?.id
    if (!id) return false
    if (pause) stopPlayback({ checkpoint: false })
    rememberView()
    if (writer && (batch.value || pending.value || adjustingTraits.value || !replay.value && liveFrame.value?.time > 0)) {
      await requestWorkerCheckpoint(writer)
    }
    await persistQueue
    if (run.value?.id !== id) return false
    return !unsavedRuns.has(id) || !!(await persist())
  }

  async function saveCurrent(name) {
    const label = String(name ?? '').trim().slice(0, 60)
    if (!run.value || !label) return false
    const id = run.value.id
    const activeWriter = writer
    if (activeWriter && !replay.value && !batch.value) await requestWorkerCheckpoint(activeWriter)
    if (run.value?.id !== id) return false
    const updated = { ...run.value, setup: { ...run.value.setup, name: label } }
    run.value = updated
    return !!(await persist(updated))
  }

  function disconnect() {
    ++epoch
    writer?.terminate()
    writer = undefined
    finishConnection?.(false)
    workerReady.value = false
    queuedStepDay.value = null
    if (adjustingTraits.value) {
      clearTimeout(adjustmentTimer)
      adjustingTraits.value = false
      traitAdjustmentError.value = 'The live worker stopped before the adjustment was confirmed.'
    }
  }

  function reportFailure(message) {
    const unfinished = batch.value || (liveFrame.value?.day > completed.value && liveFrame.value?.time > 0)
    const recovery = !unfinished ? '' : run.value.partial
      ? ' Retry to resume the unfinished day from its last checkpoint.'
      : ' The unfinished day will restart when you retry.'
    workerError.value = message + recovery
    disconnect()
    pending.value = false
    requestedDawn = false
    autoPrepare = false
    waitingDay.value = null
    batch.value = null
    replayStopTime = null
    playing.value = false
    if (modal.value === 'quick-progress') modal.value = null
  }

  function connect(value, livePoint = null) {
    disconnect()
    const token = epoch
    connecting.value = true
    return new Promise(resolve => {
      const timeout = setTimeout(() => fail('The simulation took too long to start.'), WORKER_STARTUP_TIMEOUT)
      finishConnection = success => {
        clearTimeout(timeout)
        finishConnection = null
        connecting.value = false
        resolve(success)
      }
      function fail(message) {
        if (token === epoch) reportFailure(message)
      }
      function workerFailed() {
        fail(workerReady.value ? 'The simulation stopped unexpectedly.' : 'The simulation could not start.')
      }
      try {
        writer = createWorker()
        writer.onerror = writer.onmessageerror = workerFailed
        writer.onmessage = ({ data }) => {
          if (token !== epoch) return
          if (data.type === 'error') return workerFailed()
          if (data.type === 'ready') {
            workerReady.value = true
            workerError.value = ''
            finishConnection?.(true)
          } else {
            receive(data)
          }
        }
        writer.postMessage({ type: 'init', config: value.setup, checkpoint: value.latest,
          committed: last(value), partial: value.partial, records: value.revisions,
          traitAdjustments: value.traitAdjustments, speciesActions: value.speciesActions, livePoint })
      } catch {
        fail('The simulation could not start.')
      }
    })
  }

  function showLiveFrame(nextFrame) {
    rememberLive(nextFrame)
    if (!replay.value && !batch.value && !loading.value) {
      frame.value = nextFrame
      viewing.value = nextFrame.day
    }
  }

  function receive(data) {
    if (data.type === 'advanced') {
      pending.value = false
      const stepDay = queuedStepDay.value
      queuedStepDay.value = null
      if (stepDay != null && frame.value?.day === stepDay && !replay.value && !playing.value && canStep.value) {
        advanceOneTick()
      }
    }
    if (data.type === 'trait-adjustment' || data.type === 'species-action') {
      clearTimeout(adjustmentTimer)
      if (data.error) {
        adjustingTraits.value = false
        traitAdjustmentError.value = data.error
      } else {
        const token = epoch
        const key = data.action ? 'speciesActions' : 'traitAdjustments'
        run.value = { ...run.value, partial: data.partial,
          [key]: [...(run.value[key] ?? []), data.action ?? data.adjustment] }
        liveFrame.value = data.frame
        void persist().then(() => {
          if (token !== epoch) return
          showLiveFrame(data.frame)
          adjustingTraits.value = false
          if (data.action) speciesResult.value = data.action
          if (modal.value === 'traits') modal.value = null
        })
      }
    }
    if (data.type === 'frame') {
      liveFrame.value = data.frame
      if (data.frame.day > completed.value) requestedDawn = false
      if (data.partial) {
        const token = epoch
        run.value = { ...run.value, partial: data.partial }
        void persist().then(() => {
          if (token === epoch && liveFrame.value === data.frame) showLiveFrame(data.frame)
        })
      } else showLiveFrame(data.frame)
    }
    if (data.type === 'partial') {
      run.value = { ...run.value, partial: data.partial }
      persist()
    }
    if (data.type === 'commit') {
      const { day, final } = data
      if (final) rememberLive(final)
      run.value = recordDay(run.value, data)
      persist()
      if (final) {
        liveFrame.value = final
        if (!replay.value && !loading.value) {
          frame.value = final
          rememberView()
          if (playing.value && through.value && !extinctDay.value && day < run.value.setup.days) {
            requestedDawn = true
            writer.postMessage({ type: 'dawn' })
          } else playing.value = false
        }
      }
      if (waitingDay.value === day) void openDay(day, 0, true)
    }
    if (data.type === 'done') {
      const finished = batch.value
      const stopped = data.stopped && data.day < finished?.target
      const prepare = autoPrepare && data.day === 1 && !extinctDay.value && !data.stopped && !finished?.stopping
      const mayShowReplay = batchViewRequest === request && !loading.value && !replay.value
      batch.value = null
      autoPrepare = false
      if (data.final) {
        liveFrame.value = data.final
        // Keep the board on the actual ending while its replay loads or if replay creation fails.
        if (mayShowReplay) {
          frame.value = data.final
          viewing.value = data.final.day
        }
      }
      if (prepare) {
        if (mayShowReplay) void openDay(1)
        if (run.value.setup.days > 1) simulate(run.value.setup.days, 'Preparing')
      } else if (!replay.value && !loading.value) {
        if (mayShowReplay && (extinctDay.value || finished?.label === 'Finish Day' || data.day >= run.value.setup.days)) {
          void openDay(data.day, Infinity)
        } else if (liveFrame.value && !extinctDay.value) {
          frame.value = liveFrame.value
          viewing.value = liveFrame.value.day
        }
      }
      if (modal.value === 'quick-progress' && finished) {
        modal.value = stopped && !extinctDay.value ? 'quick-stopped' : 'quick-done'
      }
      if (waitingDay.value != null && !batch.value) {
        waitingDay.value = null
        if (canEnterLive.value) goLive({ resume: true })
      }
    }
  }

  async function useRun(value, { newRun = false, restoreDay = null, restoreTime, livePoint, isCurrent = () => true, onActivate, remember = true } = {}) {
    const switchId = ++runRequest
    cancelReplay()
    const viewRequest = request
    stopPlayback()
    if (batch.value) {
      await stopBatchAtBoundary()
    } else if (run.value && writer) {
      const oldWriter = writer
      if (adjustingTraits.value || !replay.value && liveFrame.value?.time > 0 && !hasEnded(liveFrame.value)) {
        await new Promise(resolve => {
          const timeout = setTimeout(finish, 150)
          function finish() { clearTimeout(timeout); oldWriter.removeEventListener('message', onPartial); resolve() }
          function onPartial(event) { if (event.data.type === 'partial') finish() }
          oldWriter.addEventListener('message', onPartial)
          oldWriter.postMessage({ type: 'checkpoint' })
        })
      }
    }
    const canSwitch = () => switchId === runRequest && viewRequest === request && isCurrent()
    if (!canSwitch()) return false
    const sameRun = run.value?.id === value.id
    if (sameRun) value = run.value
    else if (!newRun) value = unsavedRuns.get(value.id) ?? value
    let restoredTrack
    if (run.value && !sameRun && restoreDay >= 1 && restoreDay <= last(value)) {
      replayDay.value = restoreDay
      try {
        restoredTrack = await getTrack(value, restoreDay)
      } catch {
        if (canSwitch()) replayFailure.value = { day: restoreDay, time: restoreTime ?? 0, resume: false }
        return false
      } finally {
        if (canSwitch()) replayDay.value = null
      }
      if (!canSwitch()) return false
    }
    if (newRun) disconnect()
    cache = new Map()
    track = null
    replay.value = false
    pending.value = false
    requestedDawn = false
    waitingDay.value = null
    batch.value = null
    autoPrepare = false
    if (!sameRun) saved.value = savedRun(value.id)?.savedThrough ?? (newRun || unsavedRuns.has(value.id) ? 0 : last(value))
    selected.value = null
    following.value = false
    scope.value = 'all'
    through.value = value.setup.mode === 'live'
    if (modal.value === 'traits') modal.value = null
    run.value = value
    error.value = ''
    workerError.value = ''
    if (remember) {
      try { localStorage.setItem('evolution.active', value.id) } catch {}
    }
    const day = extinctDay.value ? last(value) : Math.min(last(value) + 1, value.setup.days)
    viewing.value = day
    frame.value = null
    if (day > last(value)) {
      frame.value = snapshot(value.partial ?? dawnForRun(value.setup, value.revisions, day, value.latest, value.traitAdjustments, value.speciesActions))
    }
    liveFrame.value = frame.value
    if (restoredTrack) {
      cache.set(value.id + ':' + restoreDay, restoredTrack)
      showReplay(restoredTrack, restoreTime ?? (restoreDay === extinctDay.value ? Infinity : 0), false)
    }
    if (newRun) await persist()
    if (switchId !== runRequest || !isCurrent()) return false
    onActivate?.()
    const connected = await connect(value, livePoint)
    if (switchId !== runRequest || !isCurrent()) return false
    if (connected && value.setup.mode === 'prepare' && !completed.value) {
      autoPrepare = true
      simulate(1, 'Preparing')
    } else if (viewRequest === request && !restoredTrack) {
      if (restoreDay >= 1 && restoreDay <= completed.value) {
        await openDay(restoreDay, restoreTime ?? (restoreDay === extinctDay.value ? Infinity : 0))
      } else if (restoreDay == null && (extinctDay.value || value.setup.mode === 'prepare' || completed.value >= value.setup.days)) {
        await openDay(completed.value, extinctDay.value ? Infinity : 0)
      }
    }
    return switchId === runRequest && isCurrent()
  }

  async function retrySimulation() {
    if (!run.value || !workerError.value || connecting.value) return
    const value = run.value
    const viewRequest = request
    if (!await connect(value) || run.value?.id !== value.id) return
    if (value.setup.mode === 'prepare' && !last(value)) {
      autoPrepare = true
      simulate(1, 'Preparing')
    } else if (viewRequest === request && !frame.value && completed.value) {
      await openDay(replayFailure.value?.day ?? completed.value)
    }
  }

  async function restoreActiveRun() {
    const address = location.hash.match(/^#\/r\/([^/]+)\/s\/(\d+)\//)
    let activeId
    try { activeId = localStorage.getItem('evolution.active') } catch {}
    const addressedId = address?.[1]
    let found, remember = true
    try {
      if (addressedId) found = await readRun(addressedId)
      if (!found && activeId && activeId !== addressedId) found = await readRun(activeId)
    } catch { remember = false }
    if (found && libraryLoading.value && !savedRun(found.id)) mergeLibrary([summarizeRun(found)])
    const view = found ? readViewPoint(found.id) : null
    const livePoint = found ? readLivePoint(found.id) : null
    const restoreDay = found && found.id === addressedId ? +address[2] : view?.day ?? null
    const restoreTime = view?.day === restoreDay ? view.time : undefined
    await useRun(found ?? makeRun(withDefaultGenerationLength(starter())), { newRun: !found, restoreDay, restoreTime, livePoint, remember })
  }

  async function init() {
    if (initialised) return
    initialised = true
    const restoring = restoreActiveRun()
    void loadLibrary(restoring)
    await restoring
    raf = requestAnimationFrame(animate)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopPlayback()
    })
    window.addEventListener('pagehide', () => stopPlayback())
    watch([viewing, replay, () => run.value?.id], rememberView)
    setInterval(() => {
      if (playing.value && !replay.value && !batch.value) writer?.postMessage({ type: 'checkpoint' })
    }, 5000)
  }

  async function preparePair(setups, signal, progress, onSaving) {
    for (const setup of setups) {
      const issue = Object.values(validate(setup))[0]
      if (issue) throw new Error(issue)
    }
    const left = await prepareExperiment(setups[0], signal, day => progress(0, day))
    const right = await prepareExperiment(setups[1], signal, day => progress(1, day))
    signal.throwIfAborted()
    onSaving()
    try {
      for (const entry of await saveRunPair(left, right)) updateLibrary(entry.id, entry)
    }
    catch { throw new Error('Could not save the experiment pair in this browser. Try again when local storage is available.') }
    return { left:left.id, right:right.id, day:Math.min(last(left), last(right)) }
  }

  function getTrack(value, day) {
    const key = value.id + ':' + day
    if (cache.has(key)) {
      const result = cache.get(key)
      cache.delete(key)
      cache.set(key, result)
      return Promise.resolve(result)
    }
    const pendingTrack = pendingTracks.get(key)
    if (pendingTrack) {
      // A run switch can replace the finished cache while this replay is still building.
      pendingTrack.cache = cache
      return pendingTrack.promise
    }
    const entry = { cache }
    entry.promise = new Promise((resolve, reject) => {
      const start = [...value.checkpoints].reverse().find(c => c.day < day)
      if (!start) throw new Error('This day has no opening checkpoint.')
      const job = createWorker()
      const id = ++ticket
      let timeout
      function watchForProgress() {
        clearTimeout(timeout)
        timeout = setTimeout(() => fail('Replay reconstruction timed out.'), 30_000)
      }
      function cleanup() {
        clearTimeout(timeout)
        job.onmessage = job.onerror = job.onmessageerror = null
        job.terminate()
      }
      function fail(message) {
        cleanup()
        reject(new Error(message))
      }
      const stopped = () => fail('Replay reconstruction stopped.')
      job.onerror = job.onmessageerror = stopped
      job.onmessage = ({ data }) => {
        if (data.id !== id) return
        if (data.type === 'replay-progress') { watchForProgress(); return }
        if (data.type === 'error') { fail(data.message); return }
        cleanup()
        try {
          resolve(prepareTrack(data.track))
        } catch (error) { reject(error) }
      }
      watchForProgress()
      try {
        job.postMessage({ type: 'replay', id, setup: value.setup, records: value.revisions, traitAdjustments: value.traitAdjustments,
          speciesActions: value.speciesActions, start: start.day + 1, checkpoint: start, day })
      } catch { stopped() }
    }).then(result => {
      const runCache = entry.cache
      runCache.set(key, result)
      while (runCache.size > 3) runCache.delete(runCache.keys().next().value)
      return result
    }).finally(() => { pendingTracks.delete(key) })
    pendingTracks.set(key, entry)
    return entry.promise
  }

  async function checkpointAt(value, day) {
    if (day === last(value)) return value.latest
    return value.checkpoints.find(point => point.day === day) ?? (await getTrack(value, day)).checkpoint
  }

  function cancelReplay() {
    replayStepToken++
    ++request
    waitingDay.value = null
    playThroughRequest = null
    replayDay.value = null
    replayFailure.value = null
  }

  function showReplay(result, time, resume) {
    const nextCursor = clamp(time, 0, result.duration)
    const nextFrame = trackFrame(result, nextCursor)
    if (!replay.value) through.value = false
    track = result
    cursor = nextCursor
    replay.value = true
    viewing.value = result.day
    frame.value = nextFrame
    rememberView()
    if (following.value && !nextFrame.blobs.some(b => b.alive && b.id === selected.value)) following.value = false
    playing.value = resume
  }

  async function openDay(day, time = 0, resume = false) {
    if (!run.value || !Number.isInteger(day) || day < 1 || day > completed.value) return false
    replayStepToken++
    const value = run.value
    stopPlayback()
    const token = ++request
    playThroughRequest = resume && replay.value ? token : null
    replayFailure.value = null
    replayDay.value = day
    try {
      const result = await getTrack(value, day)
      if (run.value?.id !== value.id || token !== request) return false
      showReplay(result, time, resume)
      return true
    } catch {
      if (token === request) replayFailure.value = { day, time, resume }
      return false
    } finally {
      if (token === request) {
        replayDay.value = null
        playThroughRequest = null
      }
    }
  }

  function retryReplay() {
    const failure = replayFailure.value
    if (failure?.step) return stepReplayFrame(failure.step.direction, failure.step.seconds)
    if (failure) return openDay(failure.day, failure.time, failure.resume)
  }

  function stopPlayback({ checkpoint = true } = {}) {
    replayStopTime = null
    if (playThroughRequest === request) cancelReplay()
    waitingDay.value = null
    queuedStepDay.value = null
    if (checkpoint && playing.value && !replay.value && writer && !batch.value) writer.postMessage({ type: 'checkpoint' })
    playing.value = false
    remainder = 0
    rememberView()
  }

  function toggleThrough() {
    through.value = !through.value
    if (through.value) return
    waitingDay.value = null
    if (playThroughRequest === request) cancelReplay()
  }

  function goLive({ resume = false } = {}) {
    if (!canEnterLive.value) return
    cancelReplay()
    stopPlayback()
    replay.value = false
    if (liveFrame.value?.day > completed.value) {
      frame.value = liveFrame.value
      viewing.value = liveFrame.value.day
    } else {
      requestedDawn = true
      writer.postMessage({ type: 'dawn' })
    }
    if (resume) playing.value = true
  }

  function prepareOrLive() {
    if (batch.value?.label === 'Preparing') {
      const activeWriter = writer
      const viewRequest = request
      const stopThenGo = ({data}) => {
        if (data.type !== 'done') return
        activeWriter.removeEventListener('message', stopThenGo)
        if (writer === activeWriter && viewRequest === request) goLive()
      }
      writer.addEventListener('message', stopThenGo)
      stopBatch()
    } else goLive()
  }

  function seek(time) {
    if (!replay.value || loading.value || !track) return
    if (replayStopTime != null) stopPlayback()
    cursor = clamp(time, 0, track.duration)
    frame.value = trackFrame(track, cursor)
    rememberView()
  }

  async function stepReplayFrame(direction, seconds = replayPreferences.seconds) {
    if (!replay.value || loading.value || playing.value || !track || ![-1,1].includes(direction)) return false
    const stepSeconds = Number(seconds)
    if (!Number.isFinite(stepSeconds) || stepSeconds < .5 || stepSeconds > 100) return false
    const value = run.value
    const token = ++replayStepToken
    const current = () => replayStepToken === token && run.value?.id === value.id
    stopPlayback()
    replayFailure.value = null
    let day = track.day, position = cursor, currentTrack = track, duration = track.duration
    let remaining = stepSeconds
    const epsilon = 1e-8
    const loadDay = async targetDay => {
      replayDay.value = targetDay
      try { return await getTrack(value, targetDay) }
      finally { if (current()) replayDay.value = null }
    }
    try {
      while (remaining > epsilon) {
        if (!current()) return false
        const available = direction > 0 ? duration - position : position
        if (remaining < available - epsilon) {
          if (!currentTrack) currentTrack = await loadDay(day)
          if (!current()) return false
          showReplay(currentTrack, clamp(position + direction * remaining, 0, duration), false)
          return true
        }
        remaining = Math.max(0, remaining - available)
        const nextDay = day + direction
        if (nextDay < 1 || nextDay > completed.value) {
          if (!currentTrack) currentTrack = await loadDay(day)
          if (!current()) return false
          showReplay(currentTrack, direction > 0 ? duration : 0, false)
          return true
        }
        day = nextDay
        currentTrack = await loadDay(day)
        if (!current()) return false
        duration = currentTrack.duration
        position = direction > 0 ? 0 : duration
        if (remaining <= epsilon) {
          showReplay(currentTrack, position, false)
          return true
        }
      }
      return false
    } catch {
      if (current()) replayFailure.value = {
        day,
        time: position,
        resume: false,
        step: { direction, seconds: stepSeconds },
      }
      return false
    } finally {
      if (current()) replayDay.value = null
    }
  }

  function playBirth(time, id) {
    if (!replay.value || loading.value || !track?.events.some(event => event.type === 'birth' && event.id === id && event.time === time)) return false
    if (cursor < time) {
      replayStopTime = Math.min(time, track.duration)
      playing.value = true
    }
    return true
  }

  function play() {
    if (!canPlay.value) return
    if (playbackActive.value) { stopPlayback(); return }
    queuedStepDay.value = null
    if (replay.value && cursor >= displayDuration.value) seek(0)
    else if (!replay.value && dayEnded.value) {
      if (extinctDay.value || completed.value >= run.value.setup.days) { void openDay(completed.value, 0, true); return }
      goLive({ resume: true })
      return
    }
    playing.value = true
  }

  function stepOnce() {
    if (!canStep.value) return
    stopPlayback()
    if (replay.value) seek(cursor + (track?.stepSeconds ?? DT))
    else if (pending.value) queuedStepDay.value = frame.value.day
    else advanceOneTick()
  }

  function advanceOneTick() {
    pending.value = true
    writer.postMessage({ type: 'advance', ticks: 1, savePartial: true })
  }

  function openTraitAdjustment() {
    if (!canOpenTraitAdjustment.value) return
    stopPlayback()
    traitAdjustmentError.value = ''
    modal.value = 'traits'
  }

  function adjustTraits(changes, group) {
    if (!canAdjustTraits.value || !validTraitAdjustment(changes)) return
    const { day, time, stepSeconds } = frame.value
    adjustingTraits.value = true
    traitAdjustmentError.value = ''
    adjustmentTimer = setTimeout(() => reportFailure('The trait adjustment timed out.'), WORKER_STARTUP_TIMEOUT)
    try { writer.postMessage({ type: 'adjust-traits', day, tick: Math.round(time / stepSeconds), changes, group }) }
    catch { reportFailure('The trait adjustment could not reach the simulation.') }
  }

  function openSpecies() {
    if (!canChangeSpecies.value && !replay.value) return
    stopPlayback()
    traitAdjustmentError.value = ''
    speciesResult.value = null
    modal.value = 'species'
  }

  function changeSpecies(action) {
    if (!canAdjustSpecies.value) return
    const { day, time, stepSeconds } = frame.value
    adjustingTraits.value = true
    traitAdjustmentError.value = ''
    adjustmentTimer = setTimeout(() => reportFailure('The species change timed out.'), WORKER_STARTUP_TIMEOUT)
    try { writer.postMessage({ type: 'species-action', day, tick: Math.round(time / stepSeconds), action: copy(action) }) }
    catch { reportFailure('The species change could not reach the simulation.') }
  }

  function moveDay(delta) {
    const day = viewing.value + delta
    if (day >= 1 && day <= completed.value) void openDay(day)
    else if (delta === 1 && viewing.value === completed.value) goLive()
  }

  function animate(now) {
    const elapsed = Math.min((now - previous) / 1000, 0.12)
    previous = now
    if (playing.value && !loading.value && !requestedDawn) {
      const delta = elapsed * playbackSpeed.value
      if (replay.value && track) {
        const end = replayStopTime ?? track.duration
        cursor = Math.min(end, cursor + delta)
        if (now - renderAt >= 16 || cursor === end) {
          frame.value = trackFrame(track, cursor)
          renderAt = now
        }
        if (replayStopTime != null && cursor === end) stopPlayback()
        else if (cursor >= track.duration) {
          playing.value = false
          rememberView()
          if (through.value && track.day < completed.value) void openDay(track.day + 1, 0, true)
          else if (through.value && canEnterLive.value) goLive({ resume: true })
          else if (through.value && batch.value && !extinctDay.value && track.day < run.value.setup.days) waitingDay.value = track.day + 1
        }
      } else if (!batch.value) {
        remainder = Math.min(0.4, remainder + delta)
        const seconds = liveFrame.value?.stepSeconds ?? DT
        if (remainder >= seconds && !pending.value) {
          const ticks = Math.floor(remainder / seconds)
          remainder -= ticks * seconds
          pending.value = true
          writer.postMessage({ type: 'advance', ticks })
        }
      }
    }
    raf = requestAnimationFrame(animate)
  }

  function simulate(target, label = 'Quick Sim') {
    if (!canQuickSim.value || !Number.isInteger(target) || target <= completed.value || target > MAX_RUN_DAYS) return false
    if (target > run.value.setup.days) {
      if (label !== 'Quick Sim') return false
      extendRunLimit(target)
    }
    if (!replay.value) stopPlayback()
    batchViewRequest = request
    batch.value = { target, start: completed.value, label, stopping: false }
    writer.postMessage({ type: 'batch', target })
    return true
  }

  function stopBatch() {
    if (!batch.value || batch.value.stopping) return
    batch.value = { ...batch.value, stopping: true }
    writer.postMessage({ type: 'stop' })
  }

  function stopBatchAtBoundary() {
    return new Promise(resolve => {
      const unwatch = watch(batch, active => {
        if (active) return
        unwatch()
        resolve()
      }, { flush: 'sync' })
      stopBatch()
    })
  }

  function quickForDay(day) {
    targetDay.value = batch.value ? null : day
    modal.value = batch.value ? 'quick-progress' : 'quick'
  }

  function openDownload(range = null, kind = 'csv') {
    downloadRange.value = range
    downloadKind.value = ['csv', 'setup', 'run'].includes(kind) ? kind : 'csv'
    modal.value = 'download'
  }

  function extendRunLimit(days) {
    run.value = { ...run.value, setup: { ...run.value.setup, days } }
    writer.postMessage({ type: 'extend', days })
    persist()
  }

  async function extend(days, { playLive = false } = {}) {
    const valid = () => canExtend.value && Number.isInteger(days) && days > run.value.setup.days && days <= MAX_RUN_DAYS
    if (!valid()) return false
    const prepare = !playLive && run.value.setup.mode === 'prepare'
    if (batch.value && (playLive || prepare)) {
      const activeWriter = writer
      await stopBatchAtBoundary()
      if (writer !== activeWriter || modal.value !== 'extend' || !valid()) return false
    }
    extendRunLimit(days)
    modal.value = null
    if (playLive) {
      through.value = true
      goLive({ resume: true })
    }
    else if (prepare) simulate(days, 'Preparing')
    return true
  }

  function openSettings(setup, from = null) {
    cancelBranch()
    if (!settings.value) restorePlay = playing.value
    stopPlayback()
    if (setup || !draft.value || branchFrom.value != null) {
      // Guided and imported legacy setups keep their original rules.
      const initial = setup?.version >= STEERING_RULE_VERSION
        ? setupForNewRun(setup)
        : setup ?? setupForNewRun(run.value?.setup ?? starter())
      openingDraft = JSON.stringify(initial)
      draft.value = JSON.parse(openingDraft)
    }
    branchFrom.value = from
    settings.value = true
    modal.value = null
  }

  function resetDraft() {
    if (!draft.value) return
    const original = JSON.parse(openingDraft)
    for (const key of Object.keys(draft.value)) {
      if (!Object.hasOwn(original, key)) delete draft.value[key]
    }
    Object.assign(draft.value, original)
  }

  function closeSettings(resume = true) {
    cancelBranch()
    settings.value = false
    if (resume && restorePlay && !playing.value) play()
    restorePlay = false
  }

  function clearSettings() {
    settings.value = false
    draft.value = null
    branchFrom.value = null
    restorePlay = false
  }

  async function evolve(setup) {
    const issues = validate(setup)
    const fork = branchFrom.value
    if (fork != null && setup.days <= fork) issues.days = 'The run must continue beyond Day '+fork+'.'
    if (Object.keys(issues).length) return issues
    if (fork != null) {
      try { await branch(fork, copy(setup)) }
      catch (e) { return { branch:e.message } }
      return {}
    }
    clearSettings()
    await useRun(makeRun(setup), { newRun: true })
    return {}
  }

  async function resetWorld() {
    if (!run.value || adjustingTraits.value || branchPreparing.value != null) return false
    const setup = copy(run.value.setup)
    cancelBranch()
    clearSettings()
    modal.value = null
    return useRun(makeRun(setup), { newRun: true })
  }

  async function switchRun(id, isCurrent, restoreDay) {
    const listed = savedRun(id)
    let value
    try { value = await loadRun(id) }
    catch {
      if (isCurrent()) error.value = 'Could not open the saved run.'
      return false
    }
    if (!isCurrent()) return false
    if (!value || !runAvailable(id, listed)) return null
    const view = restoreDay == null ? readViewPoint(id) : null
    cancelBranch()
    modal.value = null
    draft.value = null
    return useRun(value, {
      restoreDay: restoreDay ?? view?.day,
      restoreTime: view?.time,
      livePoint: readLivePoint(id),
      isCurrent: () => isCurrent() && runAvailable(id, listed),
    })
  }

  async function importBranch(setup, revisions = [], speciesActions = [], traitAdjustments = []) {
    if (Object.keys(validate(setup)).length || !validateRevisions(setup, revisions) ||
        !validSpeciesHistory(setup, revisions, speciesActions) || !Array.isArray(traitAdjustments) ||
        !traitAdjustments.every(edit => edit && Number.isInteger(edit.day) && edit.day >= 1 && edit.day <= setup.days &&
          Number.isInteger(edit.tick) && edit.tick >= 0 && validTraitAdjustment(edit.changes) &&
          (edit.order == null || Number.isSafeInteger(edit.order) && edit.order > 0) &&
          (edit.creatureIds == null || Array.isArray(edit.creatureIds) && edit.creatureIds.every(Number.isSafeInteger)))) return false
    const value=makeRun(setup)
    value.revisions=copy(revisions)
    if (revisions.length) value.forkDay = revisions.at(-1).day - 1
    value.speciesActions = copy(speciesActions)
    value.traitAdjustments = copy(traitAdjustments)
    if (speciesActions[0]?.day === 1 && speciesActions[0].tick === 0) {
      try { dawnForRun(value.setup, value.revisions, 1, value.latest, value.traitAdjustments, value.speciesActions) }
      catch { return false }
    }
    cancelBranch()
    modal.value=null
    draft.value=null
    await useRun(value, { newRun: true })
    return true
  }

  async function rename(id, name) {
    const label = String(name ?? '').trim().slice(0, 60)
    if (!label || deletingRuns.has(id)) return false
    try {
      let source = run.value?.id === id ? run.value : null
      if (!source) {
        await persistQueue
        source = await loadRun(id)
      }
      if (!source || deletingRuns.has(id)) return false
      const active = run.value?.id === id
      const previous = unsavedRuns.get(id)
      const latest = active ? run.value : previous ?? source
      const updated = { ...latest, setup: { ...latest.setup, name: label } }
      if (active) run.value = updated
      if (await persist(updated, { reportError: false })) return true
      // An archived run keeps its previous name when the write fails. Retain any unsaved progress.
      if (!active && run.value?.id !== id && unsavedRuns.get(id) === updated) {
        if (previous) unsavedRuns.set(id, previous)
        else unsavedRuns.delete(id)
      }
      return false
    } catch { return false }
  }

  function toggleBookmark(day) {
    if (!Number.isInteger(day) || day < 1 || day > completed.value) return
    const days = run.value.bookmarks ?? []
    const bookmarks = days.includes(day) ? days.filter(value => value !== day) : [...days, day].sort((a, b) => a - b)
    run.value = { ...run.value, bookmarks }
    persist()
  }

  async function remove(id) {
    if (run.value?.id === id || deletingRuns.has(id)) return false
    deletingRuns.add(id)
    try {
      await persistQueue
      if (run.value?.id === id) return false
      await deleteRun(id)
      forgetProgress(id)
      updateLibrary(id)
      unsavedRuns.delete(id)
      return true
    } catch { return false }
    finally { deletingRuns.delete(id) }
  }

  function cancelBranch() {
    branchRequest.value = null
  }

  async function branch(day, setup) {
    if (branchRequest.value || !run.value || day < 1 || day > latestBranchDay.value || Object.keys(validate(setup)).length) return
    const base = run.value
    const fromSettings = settings.value
    const operation = { day }
    branchRequest.value = operation
    let activated = false
    const current = () => branchRequest.value === operation && (fromSettings ? settings.value : modal.value === 'branch')
    try {
      const after = await checkpointAt(base, day)
      if (!current() || run.value?.id !== base.id) return
      const value = { ...makeRun(setup), source: base.id, forkDay: day, latest: after,
        speciesActions: base.speciesActions?.filter(edit => edit.day <= day) ?? [],
        traitAdjustments: base.traitAdjustments?.filter(edit => edit.day <= day) ?? [],
        summaries: base.summaries.filter(r => r.day <= day),
        checkpoints: [...base.checkpoints.filter(c => c.day < day), { day, ...after }],
        revisions: [...(base.revisions.length ? base.revisions.filter(r => r.day <= day) : [{ day: 1, setup: base.setup }]),
          { day: day + 1, setup }],
      }
      const switched = await useRun(value, {
        newRun: true,
        isCurrent: () => activated || current(),
        onActivate: () => {
          activated = true
          cancelBranch()
          modal.value = null
          if (fromSettings) clearSettings()
        },
      })
      if (switched && setup.mode === 'prepare' && day < setup.days) simulate(setup.days, 'Preparing')
    } catch (error) {
      if (current()) throw error
    } finally {
      if (branchRequest.value === operation) cancelBranch()
    }
  }

  return { run, library, libraryLoading, libraryError, loadRun, frame, viewing, liveFrame, liveDay, replay, playing,
    playbackActive, canPlay, canStep, waitingDay, rate, playbackSpeed, through, scope, loading, batch, saved,
    canChangeSpecies, canAdjustSpecies, recordedChangesAhead, openSpecies, changeSpecies, speciesResult,
    canOpenTraitAdjustment, canAdjustTraits, openTraitAdjustment, adjustTraits, adjustingTraits, traitAdjustmentError,
    error, workerReady, connecting, workerError, retrySimulation, replayDay, replayFailure, cancelReplay, retryReplay,
    canEnterLive, canQuickSim, canExtend, atScheduleEnd, canMoveNext, selected, following, settings, draft, modal,
    completed, extinctDay, latestBranchDay, dayEnded, displayDuration, status, init, openDay, goLive, seek, play, playBirth,
    stopPlayback, toggleThrough, stepOnce, stepReplayFrame, moveDay, simulate, stopBatch, extend, openSettings, closeSettings, draftChanged, resetDraft, evolve, resetWorld, switchRun, rename, saveCurrent, saveProgress,
    remove, toggleBookmark, getTrack, checkpointAt, branch, cancelBranch, branchPreparing, prepareOrLive, targetDay, quickForDay, branchFrom, importBranch, preparePair, openDownload, downloadRange, downloadKind }
})
