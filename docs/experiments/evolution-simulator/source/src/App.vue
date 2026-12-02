<script setup>
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { ChevronDown, X } from 'lucide-vue-next'
import { useLab } from './store.js'
import { useOutsideClick } from './use-outside-click.js'
import { randomSeed, validate } from './engine/config.js'
import { setupFromLink } from './export.js'
import { guidedExamples, lessons } from './guide.js'
import ReferenceLink from './components/ReferenceLink.vue'
const Trends=defineAsyncComponent(()=>import('./components/Trends.vue'))
const Settings=defineAsyncComponent(()=>import('./components/Settings.vue'))
const About=defineAsyncComponent(()=>import('./components/About.vue'))
const RunDialog=defineAsyncComponent(()=>import('./components/RunDialog.vue'))
const Compare=defineAsyncComponent(()=>import('./components/Compare.vue'))
const Tour=defineAsyncComponent(()=>import('./components/Tour.vue'))
const GuidedWorld=defineAsyncComponent(()=>import('./components/GuidedWorld.vue'))

const lab = useLab()
const projectLab = document.body.classList.contains('project-lab-page')
const pages = { viewer:'World', stats:'Trends', about:'About', compare:'Compare' }
const walkthroughKey = 'evolution.walkthroughChapter'
const runAddress = /^#\/r\/([^/]+)\/s\/(\d+)\/(viewer|stats|about|compare)(\?.*)?$/
const initialAddress = location.hash.match(runAddress)
const initialPage = initialAddress?.[3] ?? 'viewer'
const initialQuery = new URLSearchParams(initialAddress?.[4])
const page = ref(initialPage), ready = ref(false), menu = ref(false), world = ref(), menuButton = ref(), mainSurface = ref()
const fullscreenSurface = ref(null)
const extending = ref(false)
const comparison = ref(readComparison(initialQuery))
const example = ref(initialPage==='viewer' ? knownExample(initialQuery.get('example')) : null)
const lesson = ref(knownLesson(initialQuery.get('lesson')) ?? 'opening')
const lastLesson = ref(readWalkthroughProgress())
const comparisonVersion = ref(0), visited = ref({ [initialPage]:true })
const World = shallowRef()
const worldActive = computed(() => page.value === 'viewer' && !example.value)
const coversWorkspace = computed(() => lab.settings || lab.modal === 'advanced-stats')
const worldVisited = ref(false)
const worldLoadFailed = ref(false)
let worldImport
const worldLoadError = 'Could not open World. Reload the page to try again.'
function loadWorld() {
  return worldImport ??= import('./components/World.vue').then(({ default:component }) => {
    World.value = component
    worldLoadFailed.value = false
    if (lab.error === worldLoadError) lab.error = ''
    return true
  }, () => {
    worldImport = undefined
    worldLoadFailed.value = true
    lab.error = worldLoadError
    return false
  })
}
watch(worldActive, active => {
  if (!active) return
  worldVisited.value = true
  void loadWorld()
}, { immediate:true })
const batchRange = ref(null)
const scrolls = new Map()
let navigating = false, routeRequest = 0, retryNavigation, sharedSetupHash
// Keep a fresh visit on the clean base URL until the user opens a specific route.
let addressTracking = Boolean(location.hash && location.hash !== '#/')

function readComparison(query) {
  const day=Number(query.get('pairDay')) || null
  const camera=value=>['board','overhead','close'].includes(value) ? value : 'board'
  return {
    left:query.get('left'), right:query.get('right'), day,
    leftDay:Number(query.get('leftDay')) || day,
    rightDay:Number(query.get('rightDay')) || day,
    leftCamera:camera(query.get('leftCam')),
    rightCamera:camera(query.get('rightCam')),
  }
}
function knownExample(id) { return Object.hasOwn(guidedExamples,id) ? id : null }
function knownLesson(id) { return lessons.find(item=>item.id===id)?.id ?? null }
function readWalkthroughProgress() {
  try { return knownLesson(localStorage.getItem(walkthroughKey)) }
  catch { return null }
}
function rememberLesson(id) {
  lastLesson.value = id
  try { localStorage.setItem(walkthroughKey,id) } catch {}
}
function address(view = page.value, day = lab.viewing, settings = lab.settings, guided = example.value) {
  if (!lab.run) return '#/'
  const query = new URLSearchParams()
  if (view==='compare') {
    const { left, right, day:pairDay, leftDay, rightDay, leftCamera, rightCamera } = comparison.value
    if (left != null) query.set('left',left)
    if (right != null) query.set('right',right)
    if (pairDay) query.set('pairDay',pairDay)
    if (leftDay) query.set('leftDay',leftDay)
    if (rightDay) query.set('rightDay',rightDay)
    if (leftCamera && leftCamera!=='board') query.set('leftCam',leftCamera)
    if (rightCamera && rightCamera!=='board') query.set('rightCam',rightCamera)
  }
  if (view==='viewer' && guided) query.set('example',guided)
  if ((view==='about' || view==='viewer' && guided) && lesson.value!=='opening') query.set('lesson',lesson.value)
  if (settings) query.set('cfg','1')
  return '#/r/'+lab.run.id+'/s/'+day+'/'+view+(query.size ? '?'+query : '')
}
function syncAddress() {
  if (!addressTracking) return
  if (lab.settings && location.hash === sharedSetupHash) return
  history.replaceState(null,'',address())
}
const canLive = computed(() => lab.replay && (lab.canEnterLive ||
  lab.batch?.label==='Preparing' && !lab.batch.stopping && lab.completed < lab.run.setup.days))
function skipToContent() { document.getElementById("main-surface")?.focus() }
useOutsideClick(menu, target => target.closest('.run-menu') || menuButton.value?.contains(target),
  () => { menu.value = false })
function escapeMenu(event) {
  if (event.key==='Escape' && menu.value) { menu.value=false; menuButton.value?.focus() }
}
function show(view) {
  if (page.value===view) return
  if (page.value==='viewer' && view!=='viewer') lab.stopPlayback()
  scrolls.set(page.value, mainSurface.value?.scrollTop ?? 0)
  page.value = view
  visited.value[view] = true
  menu.value = false
  nextTick(() => {
    if (page.value === view) mainSurface.value?.scrollTo(0, scrolls.get(view) ?? 0)
  })
}
function beginNavigation() {
  if (['traits', 'species'].includes(lab.modal)) lab.modal=null
  if (lab.branchPreparing != null) {
    if (lab.settings) lab.closeSettings(false)
    else {
      lab.cancelBranch()
      if (lab.modal==='branch') lab.modal=null
    }
  }
  lab.cancelReplay()
  retryNavigation = null
  sharedSetupHash = null
  navigating = false
  return ++routeRequest
}
async function go(view, guided = null) {
  const token = beginNavigation()
  // Keep the current view visible during the first World download.
  if (view === 'viewer' && !guided && !World.value && (!await loadWorld() || token !== routeRequest)) return
  const changed = view !== page.value || guided !== example.value
  if (guided) lab.stopPlayback()
  example.value = guided
  if (view==='about' && lesson.value!=='opening') rememberLesson(lesson.value)
  show(view)
  menu.value = false
  addressTracking = true
  if (changed) history.pushState(null,'',address())
  else if (lab.run) history.replaceState(null,'',address())
  return true
}
function changeLesson(id) {
  lesson.value = id
  rememberLesson(id)
  if (page.value==='about') syncAddress()
}
async function applyAddress(hash = location.hash, startup = false) {
  const token = beginNavigation()
  const current = () => token === routeRequest
  if (hash.startsWith('#/setup/')) {
    try {
      const setup=setupFromLink(hash)
      if (Object.keys(validate(setup)).length) throw new Error()
      lab.openSettings(setup)
      sharedSetupHash = hash
    } catch { lab.error='This experiment link contains an invalid setup.' }
    return
  }
  const match = hash.match(runAddress)
  if (!match || !lab.run) return
  addressTracking = true
  const query = new URLSearchParams(match[4])
  const guided = match[3] === 'viewer' ? knownExample(query.get('example')) : null
  const loadingWorld = match[3] === 'viewer' && !guided && !World.value ? loadWorld() : null
  navigating = true
  try {
    if (!startup && match[1]!==lab.run.id) {
      if (await lab.switchRun(match[1], current, +match[2]) === false) {
        if (current() && lab.replayFailure) retryNavigation = { failure: lab.replayFailure, retry: () => applyAddress(hash) }
        return
      }
    }
    if (!current()) return
    const day = +match[2]
    if (day >= 1 && day <= lab.completed && (day !== lab.viewing || !lab.replay)) {
      const opened = lab.replayFailure?.day !== day && await lab.openDay(day)
      if (!opened) {
        if (current() && lab.replayFailure) retryNavigation = { failure: lab.replayFailure, retry: () => applyAddress(hash) }
        return
      }
    }
    else if (day>lab.completed && lab.replay) lab.goLive()
    if ((loadingWorld && !await loadingWorld) || !current()) return
    if (!startup && match[3]==='compare') {
      comparison.value = readComparison(query)
      comparisonVersion.value++
    }
    example.value = guided
    if (example.value) lab.stopPlayback()
    if (match[3]==='about' || example.value) {
      const chapter = knownLesson(query.get('lesson'))
      lesson.value = chapter ?? 'opening'
      if (match[3]==='about' && chapter) rememberLesson(chapter)
    }
    show(match[3])
    if (query.get('cfg')==='1' && !lab.settings) lab.openSettings()
    else if (query.get('cfg')!=='1' && lab.settings) lab.closeSettings()
    await nextTick()
  } finally {
    if (current()) {
      navigating = false
      history.replaceState(null,'',address())
    }
  }
}
function handlePopState() { void applyAddress() }
async function watchDay(day, id, { sense = false, atEnd = false, replayTime = atEnd ? Infinity : 0 } = {}) {
  const token = beginNavigation()
  const current = () => token === routeRequest
  const loadingWorld = World.value ? null : loadWorld()
  navigating = true
  lab.modal = null
  try {
    if (day <= lab.completed && !await lab.openDay(day, replayTime)) {
      if (current() && lab.replayFailure) retryNavigation = { failure: lab.replayFailure, retry: () => watchDay(day, id, { sense, replayTime }) }
      return
    }
    if ((loadingWorld && !await loadingWorld) || !current()) return
    if (day > lab.completed && lab.replay) lab.goLive()
    const selectCreature = id != null && lab.frame?.blobs.some(blob => blob.alive && blob.id === id)
    const changed = page.value !== 'viewer' || example.value !== null
    example.value = null
    show('viewer')
    addressTracking = true
    if (changed) history.pushState(null,'',address())
    else history.replaceState(null,'',address())
    if (selectCreature || sense) {
      await nextTick()
      if (!current()) return
      if (selectCreature) world.value?.select(id)
      if (sense) world.value?.overhead(sense==='cohort')
    }
  } finally {
    if (current()) navigating = false
  }
}
function retryReplay() {
  if (retryNavigation?.failure === lab.replayFailure) void retryNavigation.retry()
  else void lab.retryReplay()
}
function compare(id) {
  const pair = id == null ? {} : { left:lab.run.id, right:id }
  openComparison({ ...pair, day:lab.viewing })
}
function openComparison(pair) {
  comparison.value = pair
  comparisonVersion.value++
  lab.modal = null
  go('compare')
}
function comparisonChanged(pair) {
  comparison.value = pair
  if (ready.value && !navigating && page.value==='compare') syncAddress()
}
function settings(setup) {
  beginNavigation()
  addressTracking = true
  menu.value=false
  lab.openSettings(setup)
}
function reroll() {
  settings({ ...lab.run.setup, seed:randomSeed(lab.run.setup.seed) })
}
function task(key) {
  menu.value=false
  lab.modal=key
}
async function extendRun(days, playLive) {
  if (extending.value) return
  const runId = lab.run.id
  extending.value = true
  try {
    if (playLive && !await go('viewer')) return
    if (lab.run.id !== runId || lab.modal !== 'extend') return
    if (await lab.extend(days, { playLive }) && playLive) {
      await nextTick()
      mainSurface.value?.focus({ preventScroll: true })
    }
  } finally {
    extending.value = false
  }
}
function openBatchResults(range) {
  lab.modal = null
  batchRange.value = range
  go('stats')
  nextTick(() => {
    if (page.value !== 'stats') return
    mainSurface.value?.scrollTo(0, 0)
    mainSurface.value?.focus({ preventScroll:true })
  })
}
async function openRun(id, view) {
  if (view === 'stats' && id === lab.run.id) {
    lab.modal = null
    go(view)
    return
  }
  const token = beginNavigation()
  const current = () => token === routeRequest
  const loadingWorld = view === 'viewer' && !World.value ? loadWorld() : null
  navigating = true
  try {
    const opened = await lab.switchRun(id, current)
    if ((opened && loadingWorld && !await loadingWorld) || !current()) return
    if (opened) {
      example.value = null
      show(view)
      addressTracking = true
      history.pushState(null,'',address())
    } else if (opened === null) lab.error = 'This saved run is no longer available.'
    else if (lab.replayFailure) retryNavigation = { failure: lab.replayFailure, retry: () => openRun(id, view) }
  } finally {
    if (current()) navigating = false
  }
}
watch(() => [lab.run?.id,lab.viewing,lab.settings], ([id], [previousId]) => {
  if (!ready.value || navigating || !id || !addressTracking) return
  if (id!==previousId) {
    example.value = null
    show('viewer')
    history.pushState(null,'',address())
  } else syncAddress()
})
onMounted(async () => {
  const startingHash = location.hash
  let firstVisit=false
  try { firstVisit=!location.hash && !localStorage.getItem('evolution.active') && !localStorage.getItem('evolution.tour') } catch {}
  await lab.init()
  ready.value = true
  window.addEventListener('popstate',handlePopState)
  document.addEventListener('keydown',escapeMenu)
  if (location.hash) {
    if (location.hash === '#/') {
      history.replaceState(null,'',location.pathname + location.search)
    } else {
      await applyAddress(location.hash, location.hash === startingHash)
    }
  } else {
    if (firstVisit && lab.workerReady) lab.modal = 'tour'
  }
})
onUnmounted(() => {
  window.removeEventListener('popstate',handlePopState)
  document.removeEventListener('keydown',escapeMenu)
})
</script>

<template>
  <a class="skip-link" href="#main-surface" @click.prevent="skipToContent">Skip to content</a>
  <header class="app-header">
    <nav :aria-label="projectLab ? 'Evolution Simulator navigation' : 'Main navigation'" :inert="!ready">
      <a class="brand" :href="address('viewer',lab.viewing,lab.settings,null)" aria-label="Evolution Simulator home" @click.prevent="go('viewer')">
        <svg viewBox="0 0 30 30" width="30" height="30" fill="none" aria-hidden="true">
          <path d="M8.1 11.1C9.3 5.5 12.1 2.9 16.3 3.8c3 .6 4.5 2.8 4.8 5.2.2 1.4 1 2.5 2.7 4.7 4.6 6.1.6 12.4-7.4 12.6C7.3 26.5 3.9 22.4 5.6 17.1c.6-1.8 1.9-4.2 2.5-6Z" stroke="currentColor" stroke-width="1.6"/>
          <circle cx="16" cy="11.2" r="1.05" fill="currentColor"/><circle cx="20" cy="13.2" r=".85" fill="currentColor"/>
        </svg>
      </a>
      <a v-for="view in ['about','viewer','stats']" :key="view" :href="address(view,lab.viewing,lab.settings,null)" :aria-current="page===view?'page':undefined"
        @click.prevent="go(view)">{{ pages[view] }}</a>
      <a v-if="page==='compare'" :href="address('compare')" aria-current="page" @click.prevent>Compare</a>
    </nav>
    <div v-if="lab.run" class="run-center" :inert="!ready">
      <button class="primary settings-pill" aria-label="Simulation Settings" @click="settings()">Settings</button>
      <ReferenceLink />
      <div class="run-status-wrap">
        <button ref="menuButton" class="run-status" aria-label="Run options" :aria-description="lab.run.setup.name" :aria-expanded="menu" @click="menu=!menu">
          <span class="run-status-text">
            <span class="run-status-day">Day {{ lab.viewing }} / {{ lab.run.setup.days }}</span>
            <span class="run-status-separator"> · </span>
            <span class="run-status-state">{{ lab.status }}</span>
          </span>
          <ChevronDown :size="12"/>
        </button>
        <div v-if="menu" class="pop run-menu">
          <strong>{{ lab.run.setup.name }}</strong>
          <small>Seed {{ lab.run.setup.seed }} · Saved through Day {{ lab.saved }}</small>
          <button @click="task('save')">Save World</button>
          <button @click="menu=false; lab.openDownload(null, 'run')">Export simulation data</button>
          <button @click="task('library')">Run Library</button>
          <button @click="compare()">Compare runs</button>
          <button :disabled="!lab.latestBranchDay" @click="task('branch')">Branch here</button>
          <button v-if="canLive" @click="go('viewer'); lab.prepareOrLive()">Back to Live</button>
          <button @click="task('tour')">Show tour</button>
        </div>
      </div>
    </div>
  </header>
  <Teleport :to="fullscreenSurface || 'body'" :disabled="!fullscreenSurface">
    <div v-if="lab.workerError || lab.replayFailure || lab.error" class="error-banner" role="alert">
      <span>{{ lab.workerError || (lab.replayFailure ? 'Could not open the replay for Day '+lab.replayFailure.day+'.' : lab.error) }}</span>
      <button v-if="lab.workerError" class="secondary" :disabled="lab.connecting" @click="lab.retrySimulation">
        {{ lab.connecting ? 'Retrying…' : 'Retry simulation' }}
      </button>
      <button v-else-if="lab.replayFailure" class="secondary" @click="retryReplay">Retry replay</button>
      <button v-else class="icon" aria-label="Dismiss error" @click="lab.error=''"><X :size="17"/></button>
    </div>
  </Teleport>
  <div id="main-surface" ref="mainSurface" :class="{ 'reading-surface':page!=='viewer' || example }" tabindex="-1" :inert="!ready">
    <template v-if="lab.run">
      <component :is="World" v-if="worldVisited && World" v-show="worldActive" :active="worldActive" :covered="coversWorkspace"
        ref="world" @reroll="reroll" @fullscreen-change="fullscreenSurface=$event"/>
      <p v-if="worldActive && !World" class="startup" role="status">{{ worldLoadFailed ? 'World is unavailable' : 'Opening the lab…' }}</p>
      <GuidedWorld v-if="page==='viewer' && example" :example="example" :covered="coversWorkspace" @exit="go(example==='sight-comparison'?'stats':'about')"/>
      <Trends v-if="visited.stats" v-show="page==='stats'" :active="page==='stats'" :covered="coversWorkspace" :batch-range="batchRange"
        @watch="watchDay" @example="go('viewer',$event)" @restart="settings(lab.run.setup)" @reroll="reroll"/>
      <About v-if="page==='about'" :lesson="lesson" :last-lesson="lastLesson" @lesson="changeLesson" @example="go('viewer',$event)"
        @world="go('viewer')" @trends="go('stats')" @compare="openComparison"/>
      <Compare v-if="page==='compare'" :key="comparisonVersion" :initial="comparison" :covered="coversWorkspace"
        @change="comparisonChanged" @library="task('library')"/>
      <Settings v-if="lab.settings"/>
      <Tour v-if="lab.modal==='tour'" @close="lab.modal=null" @world="lab.modal=null; go('viewer')"
        @walkthrough="lab.modal=null; lesson='opening'; go('about')"/>
      <RunDialog v-else-if="lab.modal && !['traits', 'species'].includes(lab.modal) && !lab.settings" :extending="extending" @compare="compare" @watch="watchDay"
        @resume="openRun($event, 'viewer')" @results="openRun($event, 'stats')" @batch-results="openBatchResults"
        @extend="extendRun"/>
    </template>
    <p v-else class="startup" role="status">Opening the lab…</p>
  </div>
</template>
