<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, watch } from 'vue'
import { ArrowLeftRight, ChevronLeft, ChevronRight, Pause, Play, Scan } from 'lucide-vue-next'
import Board from './Board.vue'
import TrendPlot from './TrendPlot.vue'
import ForecastStatus from './ForecastStatus.vue'
import RepeatableTrials from './RepeatableTrials.vue'
import { pairedForecastRows } from '../forecast.js'
import { useForecast } from '../use-forecast.js'
import { useLab } from '../store.js'
import { readTrialRun, summarizeRun } from '../archive.js'
import { trackFrame } from '../track.js'
import { rulesFor, usesWalkthroughForaging, WALKTHROUGH_RULE_VERSION } from '../engine/config.js'
import { runSpecies, speciesWithEdits } from '../engine/species-actions.js'
import { format, METRICS, metricValue } from '../engine/stats.js'
import { SIZE_MUTATION_SEED, sizeMutationPair } from '../experiments.js'

const props=defineProps({ initial:Object, covered:Boolean })
const emit=defineEmits(['library','change'])
const lab=useLab()
const sequenceSurface=document.body.classList.contains('project-lab-page') ? '#app' : 'body'
const available=computed(()=>[
  summarizeRun(lab.run),
  ...lab.library.filter(run=>run.id!==lab.run.id).sort((a,b)=>b.created-a.created),
])
const leftId=ref(props.initial?.left ?? null)
const rightId=ref(props.initial?.right ?? null)
function pickDefaultRuns() {
  const recorded=available.value.filter(run=>run.savedThrough>0)
  const candidates=recorded.length>=2 ? recorded : available.value
  leftId.value ??= candidates.find(run=>run.id!==rightId.value)?.id ?? ''
  const other=run=>run.id!==leftId.value
  rightId.value ??= recorded.find(other)?.id ?? available.value.find(other)?.id ?? ''
}
watch(()=>lab.libraryLoading,loading=>{ if (!loading) pickDefaultRuns() },{immediate:true})

const archives=shallowReactive(new Map())
const findRun=id=>id===lab.run.id ? lab.run : archives.get(id)?.run
const left=computed(()=>findRun(leftId.value))
const right=computed(()=>findRun(rightId.value))
const trialOptions=computed(()=>[...new Set([left.value,right.value].filter(run=>run?.trialLabel))])
const runLabel=run=>run.trialLabel ?? run.setup.name
const loadingRuns=computed(()=>
  (lab.libraryLoading && (leftId.value==null || rightId.value==null)) ||
  [...archives.values()].some(entry=>entry.loading))
const archiveErrors=computed(()=>[...archives].filter(([,entry])=>entry.error))
async function loadArchive(id,summary) {
  const entry={ summary, loading:true }
  archives.set(id,entry)
  let run, error=''
  try {
    run=await lab.loadRun(id) ?? await readTrialRun(id)
    if (!run) error='This saved run is no longer available.'
  } catch { error='Could not open the saved run.' }
  if (archives.get(id)===entry) archives.set(id,{ ...entry, run, error, loading:false })
}
watch([leftId,rightId,()=>lab.run.id,()=>lab.library],([left,right,activeId,library])=>{
  const ids=new Set([left,right].filter(id=>id && id!==activeId))
  for (const id of archives.keys()) {
    if (!ids.has(id)) archives.delete(id)
  }
  for (const id of ids) {
    const summary=library.find(run=>run.id===id)
    const entry=archives.get(id)
    if (!entry || (entry.summary && entry.summary!==summary)) void loadArchive(id,summary)
    else entry.summary=summary
  }
},{immediate:true})

const runs=computed(()=>[left.value,right.value])
const runDays=computed(()=>runs.value.map(run=>run?.summaries.length ?? 0))
const horizon=computed(()=>Math.min(...runDays.value))
const initialDay=Number.isInteger(props.initial?.day) ? props.initial.day : lab.viewing
const days=ref([
  Number.isInteger(props.initial?.leftDay) ? props.initial.leftDay : initialDay,
  Number.isInteger(props.initial?.rightDay) ? props.initial.rightDay : initialDay,
])
const dayInputs=ref([...days.value])
const day=ref(initialDay), fractions=ref([0,0]), playing=ref([false,false])
const replayAvailable=computed(()=>leftId.value!==rightId.value && runs.value.every((run,index)=>run && days.value[index]>=1 && days.value[index]<=runDays.value[index]))
const tracks=ref([null,null]), pending=ref([false,false]), errors=ref(['',''])
const cameras=ref([props.initial?.leftCamera ?? 'board',props.initial?.rightCamera ?? 'board']), scope=ref('all'), layers=ref({sense:false}), focus=ref('')
const reveal=ref(false), divider=ref(50), emphasis=ref('both')
const trialsOpen=ref(false), compareSelectors=ref(null)
const sequence=ref(false), sequenceStep=ref(0), videoPairProgress=ref(null), videoPairError=ref('')
const sequenceButton=ref(null), sequenceStopButton=ref(null)
const selections=ref([null,null]), boards=[]
const jobs=[null,null], animations=[null,null], previous=[0,0]
let sequenceTimer, sequenceController
let videoPairController
const names=['Left run','Right run']
const experimentSizes=computed(()=>{
  if (!horizon.value || leftId.value===rightId.value || !runs.value.every(run=>usesWalkthroughForaging(run.setup))) return null
  return runs.value.map(run=>{
    const species=run.setup.species.filter(s=>s.enabled && (scope.value==='all' || s.id===scope.value))
    const count=species.reduce((total,s)=>total+s.count,0)
    const start=count ? species.reduce((total,s)=>total+s.size*s.count,0)/count : null
    const finish=run.summaries[horizon.value-1].rows[scope.value]?.size.mean ?? null
    return { start, finish, change:start!=null && finish!=null ? finish-start : null }
  })
})
const frames=computed(()=>tracks.value.map((track,index)=>track
  ? trackFrame(track,track.duration*fractions.value[index]) : null))
const commonSpecies = computed(() => {
  const entries = runs.value.flatMap(run => run ? runSpecies(run).filter(item => item.enabled) : [])
  return [...new Map(entries.map(item => [item.id, item])).values()]
})
const boardSpecies = computed(() => runs.value.map((run, index) => {
  const frame = frames.value[index]
  if (!run || !frame) return []
  return speciesWithEdits(rulesFor(run.setup, run.revisions, frame.day).species, frame.speciesEdits)
}))
const rows=computed(()=>Array.from({length:horizon.value},(_,i)=>({day:i+1,
  a:left.value.summaries[i].rows[scope.value],b:right.value.summaries[i].rows[scope.value]})))
const leftForecast = useForecast(() => left.value, () => rows.value)
const rightForecast = useForecast(() => right.value, () => rows.value)
const futureRows = computed(() => pairedForecastRows(leftForecast.rows.value, rightForecast.rows.value, (a, b) => ({
  day: a?.day ?? b.day, a: a?.rows[scope.value], b: b?.rows[scope.value],
  aExtended: a?.ifExtended, bExtended: b?.ifExtended,
})))
const summary=computed(()=>runs.value.map((run,index)=>run?.summaries[days.value[index]-1]?.rows[scope.value]))
const resultTitle=computed(()=>days.value[0]===days.value[1] ? `Day ${days.value[0]} results` : `Day ${days.value[0]} vs Day ${days.value[1]} results`)
const firstHunts=computed(()=>tracks.value.map(track=>track?.events.find(event=>
  event.type==='prey' && (scope.value==='all' || event.species===scope.value))))
const largestHuntGap=computed(()=>{
  let largest=null
  for (const row of rows.value) {
    const gap=Math.abs((row.a?.hunts ?? 0)-(row.b?.hunts ?? 0))
    if (gap>(largest?.gap ?? 0)) largest={day:row.day,gap}
  }
  return largest
})
function isVideoRun(run,size) {
  return !!run && run.setup.seed===SIZE_MUTATION_SEED && run.setup.name.startsWith('Size mutation · '+(size===1?'Wide':'Narrow')) &&
    run.setup.food===50 && run.setup.foraging==='walkthrough' && run.setup.species.some(s=>s.enabled && s.standardDeviation?.size===size) &&
    run.savedThrough>=77 && [6,77].every(day=>rulesFor(run.setup, run.ruleVersions, day).version===WALKTHROUGH_RULE_VERSION)
}
const videoPair=computed(()=>{
  const wide=available.value.find(run=>isVideoRun(run,1))
  const narrow=available.value.find(run=>isVideoRun(run,.5))
  return wide && narrow && wide.id!==narrow.id ? { wide,narrow } : null
})
const sequenceReady=computed(()=>{
  if (!replayAvailable.value || days.value[0]!==6 || days.value[1]!==77 ||
      !tracks.value.every((track,index)=>track?.day===days.value[index])) return false
  const wide=available.value.find(run=>run.id===leftId.value)
  const narrow=available.value.find(run=>run.id===rightId.value)
  return isVideoRun(wide,1) && isVideoRun(narrow,.5)
})
const sequenceButtonText=computed(()=>sequence.value ? 'Stop video sequence' : 'Play video sequence')
const huntMetric={ key:'hunts', label:'Successful hunts', color:'#D38C80', count:true }
const trendMetrics=[...METRICS,huntMetric]
const comparisonMetrics=computed(()=>[
  ...METRICS,
  { key:'births', label:'Births', color:'#A1BD67', count:true },
  { key:'deaths', label:'Deaths', color:'#BD5558', count:true },
  ...(runs.value.some(run => run?.speciesActions?.some(action => action.kind !== 'food-web')) ? [
    { key:'introduced', label:'Introduced', count:true },
    { key:'transferredIn', label:'Transferred in', count:true },
    { key:'transferredOut', label:'Transferred out', count:true },
  ] : []),
  huntMetric,
  { key:'plants', label:'Plants eaten', color:'#B7D65A', count:true },
])
function valueFor(row, metric) {
  return metric.count ? row?.[metric.key] : metricValue(row,metric.key)
}
function measure(metric, side) {
  const digits=metric.count || metric.key==='population' ? 0 : 2
  const a=valueFor(summary.value[0],metric), b=valueFor(summary.value[1],metric)
  return format(side==='delta' ? (a!=null && b!=null ? b-a : null) : side==='a' ? a : b,digits)
}
const trendSeries=computed(()=>Object.fromEntries(trendMetrics.map(metric=>[metric.key,
  [['a',left.value,'Left','#83B3CE'],['b',right.value,'Right','#F6AD73']].map(([side,run,name,color])=>({
    label:run.setup.name+' · '+name, color, value:row=>valueFor(row[side],metric),
    integer:metric.count || metric.key==='population', zero:metric.count || metric.key==='population',
    forecastTension:metric.count || metric.key==='population' ? 0 : .18,
    extended:row=>row[side+'Extended'],
  })),
])))
function stop(index=null) {
  const sides=index==null ? [0,1] : [index]
  for (const side of sides) {
    playing.value[side]=false
    cancelAnimationFrame(animations[side])
    animations[side]=null
    previous[side]=0
  }
}
function animate(index,time) {
  if (!playing.value[index]) return
  const track=tracks.value[index]
  if (previous[index] && track) fractions.value[index]=Math.min(1,fractions.value[index]+Math.min(.1,(time-previous[index])/1000)/Math.max(track.duration,.001))
  previous[index]=time
  if (fractions.value[index]<1) animations[index]=requestAnimationFrame(next=>animate(index,next))
  else if (sequence.value) {
    fractions.value[index]=0
    previous[index]=time
    animations[index]=requestAnimationFrame(next=>animate(index,next))
  }
  else stop(index)
}
function play(index=null) {
  const sides=index==null ? [0,1] : [index]
  if (sides.some(side=>playing.value[side])) { stop(index); return }
  if (sides.some(side=>!tracks.value[side])) return
  for (const side of sides) {
    if (fractions.value[side]>=1) fractions.value[side]=0
    playing.value[side]=true
    previous[side]=0
    animations[side]=requestAnimationFrame(time=>animate(side,time))
  }
}
function toggleComparison() {
  if (sequence.value) { stopVideoSequence(); return }
  playing.value.some(Boolean) ? stop() : play()
}
function toggleSidePlayback(index) {
  if (sequence.value) stopVideoSequence()
  play(index)
}
function swapSides() {
  const resume=[...playing.value].reverse()
  stop()
  const previousLeft=leftId.value
  leftId.value=rightId.value
  rightId.value=previousLeft
  for (const pair of [days.value,cameras.value,fractions.value,selections.value,tracks.value,pending.value,errors.value,jobs]) {
    pair.reverse()
  }
  resume.forEach((active,index)=>{ if (active) play(index) })
}
function seekDay(value,index=null) {
  if (!Number.isInteger(value) || value<1) return
  if (sequence.value) stopVideoSequence()
  if (index==null) {
    if (value>horizon.value) return
    days.value=[value,value]
    day.value=value
  } else {
    if (value>runDays.value[index]) return
    days.value[index]=value
  }
}
function changeDay(event) {
  seekDay(event.target.valueAsNumber)
  event.target.value=day.value
}
function changeSideDay(index) {
  const requested=Number(dayInputs.value[index])
  const value=Number.isInteger(requested) && requested>=1
    ? Math.min(runDays.value[index],requested)
    : days.value[index]
  seekDay(value,index)
  dayInputs.value[index]=days.value[index]
}
function seekBothTime(value) {
  stop()
  fractions.value=[value,value]
}
function goToHunt(index) {
  const event=firstHunts.value[index]
  if (!event) return
  stop(index)
  fractions.value[index]=Math.max(0,event.time-0.75)/tracks.value[index].duration
  cameras.value[index]='board'
  selections.value[index]=event.id
  play(index)
}
function fit() {
  cameras.value=['board','board']
  selections.value=[null,null]
  boards.forEach(board=>board?.fit())
}
function stageVideoDays(pair=videoPair.value) {
  if (!pair?.wide || !pair?.narrow) return
  stopVideoSequence()
  leftId.value=pair.wide.id
  rightId.value=pair.narrow.id
  days.value=[6,77]
  day.value=6
  fractions.value=[0,0]
  cameras.value=['close','overhead']
  selections.value=[null,null]
  emphasis.value='left'
  reveal.value=false
  divider.value=50
}
function openTrialReplay(row) {
  stopVideoSequence()
  leftId.value=row.results[0].runId
  rightId.value=row.results[1].runId
  days.value=row.results.map(result=>result.replayDay)
  day.value=Math.min(...days.value)
  fractions.value=[0,0]
  cameras.value=['board','board']
  selections.value=[null,null]
  emphasis.value='both'
  reveal.value=false
  divider.value=50
  trialsOpen.value=false
  nextTick(()=>compareSelectors.value?.focus())
}
function forgetTrialReplays(ids) {
  if (ids.includes(leftId.value)) leftId.value=null
  if (ids.includes(rightId.value)) rightId.value=null
  pickDefaultRuns()
}
async function prepareVideoScene() {
  if (videoPairProgress.value) return
  if (videoPair.value) { stageVideoDays(videoPair.value); return }
  const controller=new AbortController()
  videoPairController=controller
  videoPairError.value=''
  videoPairProgress.value={side:0,day:0,saving:false}
  try {
    const pair=await lab.preparePair(sizeMutationPair(SIZE_MUTATION_SEED,100),controller.signal,
      (side,day)=>{ videoPairProgress.value={side,day,saving:false} },
      ()=>{ videoPairProgress.value.saving=true })
    if (!controller.signal.aborted) stageVideoDays({
      wide:available.value.find(run=>run.id===pair.left),
      narrow:available.value.find(run=>run.id===pair.right),
    })
  } catch(error) {
    videoPairError.value=controller.signal.aborted ? 'Video pair creation canceled.' : error.message
  } finally {
    videoPairController=null
    videoPairProgress.value=null
  }
}
function cancelVideoPair() {
  if (!videoPairProgress.value?.saving) videoPairController?.abort()
}
function cutVideoScene() {
  if (sequence.value) { stopVideoSequence(); return }
  if (!sequenceReady.value) return
  stop()
  fractions.value=[0,0]
  sequenceStep.value=0
  sequence.value=true
  cameras.value=['close','overhead']
  selections.value=[null,null]
  emphasis.value='left'
  reveal.value=false
  divider.value=50
  play()
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const interval=reduced ? 6000 : 4000
  sequenceTimer=setInterval(()=>{
    sequenceStep.value++
    emphasis.value=sequenceStep.value%2 ? 'right' : 'left'
    if (sequenceStep.value%3===1) cameras.value[0]=cameras.value[0]==='close' ? 'board' : 'close'
    if (sequenceStep.value%3===2) cameras.value[1]=cameras.value[1]==='overhead' ? 'board' : 'overhead'
    if (sequenceStep.value>=10) stopVideoSequence()
  },interval)
}
function stopVideoSequence() {
  const wasPlayingSequence=sequence.value
  sequence.value=false
  clearInterval(sequenceTimer)
  sequenceTimer=null
  stop()
  if (wasPlayingSequence) nextTick(()=>sequenceButton.value?.isConnected && sequenceButton.value.focus())
}
function stopSequenceOnEscape(event) {
  if (event.key==='Escape' && sequence.value) {
    event.preventDefault()
    stopVideoSequence()
  }
}
function interruptSequence() {
  if (sequence.value) stopVideoSequence()
}
async function loadTrack(index) {
  const run=runs.value[index]
  const job={ id:run?.id, day:days.value[index], available:replayAvailable.value }
  jobs[index]=job
  stop(index)
  fractions.value[index]=0
  selections.value[index]=null
  tracks.value[index]=null
  errors.value[index]=''
  pending.value[index]=false
  if (!job.available || !run) return
  pending.value[index]=true
  let track=null, message=''
  try {
    track=await lab.getTrack(run,job.day)
  } catch(error) {
    message=error.message
  }
  const side=jobs.indexOf(job)
  if (side<0) return
  tracks.value[side]=track
  errors.value[side]=message
  pending.value[side]=false
}
function syncTrack(index) {
  const job=jobs[index]
  // A swap moves the existing replay request with the run.
  if (job && job.id===runs.value[index]?.id && job.day===days.value[index] && job.available===replayAvailable.value) return
  void loadTrack(index)
}
watch([leftId,rightId],([nextLeft,nextRight],[oldLeft,oldRight])=>{
  if (nextLeft!==oldRight || nextRight!==oldLeft) scope.value='all'
})
watch([()=>days.value[0],()=>days.value[1]],values=>{ dayInputs.value=[...values] })
watch([leftId,()=>days.value[0],replayAvailable],()=>syncTrack(0),{immediate:true})
watch([rightId,()=>days.value[1],replayAvailable],()=>syncTrack(1),{immediate:true})
watch(()=>[runDays.value[0],runDays.value[1]],limits=>{
  for (let index=0;index<2;index++) {
    const id=index===0 ? leftId.value : rightId.value
    if (id==null || (id && !runs.value[index])) continue
    if (!limits[index]) days.value[index]=1
    else days.value[index]=Math.max(1,Math.min(limits[index],days.value[index]))
  }
},{immediate:true})
watch([leftId,rightId,()=>days.value[0],()=>days.value[1],day,()=>cameras.value[0],()=>cameras.value[1]],()=>emit('change',{
  left:leftId.value,right:rightId.value,day:day.value,leftDay:days.value[0],rightDay:days.value[1],
  leftCamera:cameras.value[0],rightCamera:cameras.value[1],
}),{immediate:true})
watch([horizon,loadingRuns],([limit,loading])=>{
  if (!loading && day.value>limit) day.value=Math.max(1,limit)
},{immediate:true})
onBeforeUnmount(()=>{
  archives.clear()
  jobs.fill(null)
  stopVideoSequence()
  videoPairController?.abort()
  window.removeEventListener('keydown',stopSequenceOnEscape)
})
onMounted(()=>window.addEventListener('keydown',stopSequenceOnEscape))
watch(sequence,active=>{ if(active) nextTick(()=>sequenceStopButton.value?.focus()) })
</script>

<template>
  <Teleport :to="sequenceSurface" :disabled="!sequence">
  <main class="compare-page" :class="{ 'cinematic-sequence':sequence }" @keydown.esc="sequence ? stopVideoSequence() : focus=''">
    <header>
      <h1>Compare runs</h1>
      <div class="trial-actions">
        <button class="secondary" :aria-expanded="trialsOpen" aria-controls="repeatable-trials" @click="trialsOpen=!trialsOpen">Repeatable Trials</button>
        <button class="secondary" @click="emit('library')">Run Library</button>
      </div>
    </header>
    <RepeatableTrials :open="trialsOpen" :baselines="available" @replay="openTrialReplay" @deleted="forgetTrialReplays"/>
    <div ref="compareSelectors" class="compare-selects" role="group" aria-label="Runs to compare" tabindex="-1">
      <label v-for="(name,index) in names" :key="name" :class="index===0 ? 'run-left' : 'run-right'">{{ name }}
        <select :value="(index===0 ? leftId : rightId) ?? ''" @change="index===0 ? leftId=$event.target.value : rightId=$event.target.value">
          <option value="">Choose a run</option>
          <option v-for="r in [...trialOptions, ...available]" :key="r.id" :value="r.id">{{ runLabel(r) }} · Seed {{ r.setup.seed }}</option>
        </select>
      </label>
    </div>
    <section class="video-scene-tools" aria-label="Video scene controls">
      <button class="secondary" :disabled="!!videoPairProgress" @click="prepareVideoScene">
        {{ videoPair ? 'Stage video moments · Day 6 / 77' : 'Create seed 118 video pair · 100 days' }}
      </button>
      <button ref="sequenceButton" class="primary" :disabled="!sequenceReady" :aria-pressed="sequence" aria-describedby="video-scene-help" @click="cutVideoScene">{{ sequenceButtonText }}</button>
      <button v-if="videoPairProgress && !videoPairProgress.saving" class="secondary" @click="cancelVideoPair">Cancel setup</button>
      <span v-if="videoPairProgress" role="status">{{ videoPairProgress.saving ? 'Saving the two runs…' : `Building ${videoPairProgress.side===0 ? 'wide' : 'narrow'} run · Day ${videoPairProgress.day} / 100` }}</span>
      <span v-else-if="videoPairError" role="status">{{ videoPairError }}</span>
      <small id="video-scene-help">Stage the seed 118 size pair to play the Day 6 hunter and Day 77 forager scenes. Playback alternates the bright board and cuts camera angles.</small>
    </section>
    <p v-if="loadingRuns" class="notice" role="status">Loading saved runs…</p>
    <div v-else-if="archiveErrors.length" class="notice">
      <p v-for="[id,entry] in archiveErrors" :key="id">
        {{ entry.error }} <button class="secondary" @click="loadArchive(id,entry.summary)">Try again</button>
      </p>
    </div>
    <p v-else-if="!left||!right||leftId===rightId" class="notice">{{ lab.libraryError || 'Choose two different saved experiments.' }}</p>
    <p v-else-if="!horizon" class="notice">Complete a generation in each run to compare them.</p>
    <template v-else>
      <section v-if="experimentSizes" class="comparison-size" aria-labelledby="comparison-size-title">
        <h2 id="comparison-size-title">Average size over {{ horizon }} generations</h2>
        <table>
          <thead><tr><th scope="col">Run</th><th scope="col">Founders</th><th scope="col">Day {{ horizon }}</th><th scope="col">Change</th></tr></thead>
          <tbody>
            <tr v-for="(size,index) in experimentSizes" :key="index" :class="index===0?'run-left':'run-right'">
              <th scope="row">{{ index===0?'Left':'Right' }}</th><td>{{ format(size.start) }}</td><td>{{ format(size.finish) }}</td>
              <td>{{ size.change>0?'+':'' }}{{ format(size.change) }}</td>
            </tr>
          </tbody>
        </table>
      </section>
      <div class="comparison-controls">
        <button class="icon" aria-label="Previous comparison day" :disabled="day<=1" @click="seekDay(day-1)"><ChevronLeft :size="21"/></button>
        <label>Set both days <input :value="day" type="number" min="1" :max="horizon" @change="changeDay"> of {{ horizon }}</label>
        <button class="icon" aria-label="Next comparison day" :disabled="day>=horizon" @click="seekDay(day+1)"><ChevronRight :size="21"/></button>
        <label>Species <select v-model="scope"><option value="all">All species</option><option v-for="s in commonSpecies" :key="s.id" :value="s.id">{{ s.name }}</option></select></label>
        <button class="secondary" :aria-pressed="layers.sense" @click="layers.sense=!layers.sense">Sense circles</button>
        <button class="secondary" :aria-pressed="reveal" @click="reveal=!reveal;fit()">{{ reveal ? 'Reveal mode' : 'Side by side' }}</button>
        <button type="button" class="secondary" @click="swapSides"><ArrowLeftRight :size="16" aria-hidden="true"/> Swap sides</button>
          <label>Emphasis <select v-model="emphasis" @change="interruptSequence"><option value="both">Both boards</option><option value="left">Left board</option><option value="right">Right board</option></select></label>
        <button class="icon" aria-label="Fit both boards" @click="fit"><Scan :size="20"/></button>
      </div>
      <div class="paired-day-controls" aria-label="Independent board controls">
        <section v-for="(run,index) in runs" :key="index" :class="index===0?'run-left':'run-right'"
          :aria-label="index===0?'Left board controls':'Right board controls'">
          <strong>{{ index===0?'Left':'Right' }} · {{ runLabel(run) }}</strong>
          <label>Day <input v-model.number="dayInputs[index]" type="number" min="1" :max="runDays[index]" :aria-label="(index===0?'Left':'Right')+' day'" @change="changeSideDay(index)"> of {{ runDays[index] }}</label>
          <label class="lane-camera">Camera <select v-model="cameras[index]" :aria-label="(index===0?'Left':'Right')+' camera angle'" @change="interruptSequence"><option value="board">Field view</option><option value="overhead">Overhead</option><option value="close">Close view</option></select></label>
          <button class="icon" :aria-label="playing[index]?'Pause '+(index===0?'left':'right')+' board':'Play '+(index===0?'left':'right')+' board'" :disabled="!tracks[index]" @click="toggleSidePlayback(index)">
            <Pause v-if="playing[index]" :size="19"/><Play v-else :size="19"/>
          </button>
          <label class="lane-progress">{{ index===0?'Left':'Right' }} playback
            <input v-model.number="fractions[index]" type="range" min="0" max="1" step=".005" :aria-label="(index===0?'Left':'Right')+' playback progress'" :disabled="!tracks[index]" @input="stop(index)">
          </label>
          <span v-if="pending[index]" class="quiet" role="status">Loading Day {{ days[index] }}…</span>
          <div v-else-if="errors[index]" class="lane-replay-error">
            <p role="alert">Could not open Day {{ days[index] }} on the {{ index===0?'left':'right' }}. {{ errors[index] }}</p>
            <button class="secondary" @click="loadTrack(index)">Retry {{ index===0?'left':'right' }} replay</button>
          </div>
        </section>
      </div>
      <div class="paired-boards" :class="{ 'reveal-boards':reveal }" :style="{ '--divider':divider+'%' }">
        <section v-for="(run,index) in runs" :key="run.id" :aria-label="names[index]"
          :class="[index===0 ? 'run-left' : 'run-right', { 'quiet-board':emphasis!=='both' && emphasis!==(index===0 ? 'left' : 'right') }]">
          <Board v-show="frames[index]" :ref="element=>boards[index]=element" :active="!!frames[index] && !covered" :frame="frames[index]" :species="boardSpecies[index]" :style-run="run.id" :layers="layers"
            :camera="cameras[index]" :scope="scope" :dim="scope!=='all'" :selected="selections[index]" :follow="selections[index]!=null" @select="selections[index]=$event"/>
          <h2>{{ runLabel(run) }} <small>Day {{ days[index] }} · Seed {{ run.setup.seed }} · {{ format(frames[index]?.time,1) }} s</small></h2>
        </section>
        <button v-if="sequence" ref="sequenceStopButton" class="primary sequence-stop" @click="stopVideoSequence">Stop video sequence</button>
      </div>
      <label v-if="reveal" class="compare-reveal">Reveal left and right <input v-model.number="divider" type="range" min="0" max="100"></label>
      <div class="comparison-clock">
        <button class="icon" :aria-label="playing.some(Boolean)?'Pause comparison':'Play comparison'" :disabled="!tracks.every(Boolean)" @click="toggleComparison">
          <Pause v-if="playing.some(Boolean)" :size="21"/><Play v-else :size="21"/>
        </button>
        <input :value="fractions[0]" type="range" min="0" max="1" step=".005" aria-label="Shared day progress" :disabled="!tracks.every(Boolean)" @input="seekBothTime($event.target.valueAsNumber)">
        <output>{{ Math.round(fractions[0]*100) }}% / {{ Math.round(fractions[1]*100) }}%</output>
      </div>
      <div class="comparison-events">
        <button v-if="largestHuntGap" class="secondary" @click="seekDay(largestHuntGap.day)">
          Largest hunt gap · Day {{ largestHuntGap.day }} ({{ largestHuntGap.gap }})
        </button>
        <button v-for="(name,index) in names" :key="name" class="secondary" :disabled="!firstHunts[index]" @click="goToHunt(index)">
          Watch {{ index===0?'left':'right' }} hunt<span v-if="firstHunts[index]"> · {{ format(firstHunts[index].time) }} s</span>
        </button>
        <span v-if="tracks.every(Boolean) && !firstHunts.some(Boolean)" class="quiet">No successful hunts on this day for this scope.</span>
      </div>
      <section class="compare-metrics"><h2>{{ resultTitle }}</h2>
        <table><thead><tr><th>Metric</th><th>Left · Day {{ days[0] }}</th><th>Right · Day {{ days[1] }}</th><th>Right − Left</th></tr></thead><tbody>
          <tr v-for="m in comparisonMetrics" :key="m.key">
            <th scope="row" :style="{color:m.heading ?? m.color}">{{ m.label }}</th>
            <td>{{ measure(m,'a') }}</td>
            <td>{{ measure(m,'b') }}</td>
            <td>{{ measure(m,'delta') }}</td>
          </tr>
        </tbody></table>
      </section>
      <div class="compact-plots">
        <p class="quiet compare-trend-note">Trend charts line up the runs by generation. The two world views above can show different days.</p>
        <ForecastStatus :forecasts="[leftForecast, rightForecast]"/>
        <TrendPlot v-for="m in trendMetrics" :key="m.key" :title="m.label" :unit="m.unit ?? 'hunts per day'" :color="m.heading ?? m.color" :rows="rows" :future-rows="futureRows" :visible="!covered"
          :pin="day" :series="trendSeries[m.key]" :focus="focus===m.key" legend @watch="seekDay" @pin="seekDay" @focus="focus=focus===m.key?'':m.key"/>
      </div>
    </template>
  </main>
  </Teleport>
</template>
