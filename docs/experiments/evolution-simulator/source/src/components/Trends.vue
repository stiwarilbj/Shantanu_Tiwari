<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ChartNoAxesCombined, Dices, Download, FastForward, Layers, RotateCcw, Table2 } from 'lucide-vue-next'
import { DEATH_CAUSES, METRICS, metricValue, format, openingSummary, openingTrends } from '../engine/stats.js'
import { runSpecies } from '../engine/species-actions.js'
import { foodSupplyForDay, rulesFor } from '../engine/config.js'
import { prepareExperiment, useLab } from '../store.js'
import { sizeMutationPair, SIZE_MUTATION_DAYS, SIZE_MUTATION_SEED } from '../experiments.js'
import TrendPlot from './TrendPlot.vue'
import TraitSpace from './TraitSpace.vue'
import { useForecast } from '../use-forecast.js'
import { pairedForecastRows } from '../forecast.js'
import ForecastStatus from './ForecastStatus.vue'
import { closeOnDialogBackdrop } from '../dialog.js'

const props = defineProps({ active: Boolean, covered: Boolean, batchRange: Object })
const emit = defineEmits(['watch','example','reroll','restart'])
const lab=useLab()
const range=ref('all'), from=ref(1), to=ref(50), pin=ref(null), focused=ref(null)
const focusDialog=ref(), pinSummary=ref(), watchPinnedDay=ref()
const spread=ref('sd'), cohort=ref('dawn'), hidden=ref([]), order=ref('classic'), tab=ref('Trends')
const separate=ref(false), otherPopulation=ref(false), compareSpecies=ref(false), causes=ref(false), transition=ref(false)
const ageDemoVisible=ref(false), ageDemoPhase=ref('long'), ageDemoRuns=ref({}), ageDemoProgress=ref(null), ageDemoError=ref(''), ageDemoRetryPhase=ref('long')
const ageDemoRestore=ref(null)
const ageWalkthrough=ref(null)
let ageDemoController
const ageDemoPair=computed(()=>ageDemoVisible.value ? ageDemoRuns.value[ageDemoPhase.value] ?? null : null)
const plotsVisible=computed(()=>props.active && !props.covered)
// Keep the rendered rows stable while Quick Sim is committing days out of view.
const displayedRun=computed(previous=>plotsVisible.value || !previous ? lab.run : previous)
const activeRun=computed(()=>ageDemoPair.value?.[0] ?? displayedRun.value)
const trendSubhead=computed(()=>{
  if (!ageDemoVisible.value) {
    const { setup, summaries } = displayedRun.value
    return `${setup.name} · Seed ${setup.seed} · Through Day ${summaries.length}${lab.batch?' · Simulating':''}`
  }
  if (ageDemoPair.value) return `Age walkthrough · ${activeRun.value.setup.name} · Seed ${activeRun.value.setup.seed} · Through Day ${activeRun.value.summaries.length}`
  if (ageDemoProgress.value) return `Age walkthrough · Preparing ${ageDemoProgress.value.days}-day reference runs`
  return ageDemoError.value ? 'Age walkthrough · Reference preparation failed' : 'Age walkthrough · Reference runs'
})
const scopeName=computed(()=>species.value.find(s=>s.id===lab.scope)?.name ?? 'All species')
const pinnedScopeName=computed(()=>runSpecies(activeRun.value, pin.value ?? Infinity, atDawn.value ? 0 : Infinity)
  .find(s=>s.id===lab.scope)?.name ?? scopeName.value)
const species=computed(()=>runSpecies(activeRun.value).filter(s=>s.enabled))
const partnerRun=computed(()=>ageDemoPair.value?.[1])
const dawnRows=computed(()=>openingTrends(activeRun.value))
const atDawn=computed(()=>cohort.value==='dawn')
const cohortLabel=computed(()=>atDawn.value?'Dawn':'Dusk')
function supplyAt(day) {
  const { setup, revisions } = activeRun.value
  return foodSupplyForDay(rulesFor(setup, revisions, day), day)
}
function describeFoodDay(row) {
  const supply = row?.supply
  if (!supply?.phase) return ''
  const percent = format(supply.multiplier, Number.isInteger(supply.multiplier) ? 0 : 2)
  return `${supply.phase} · ${percent}% of base supply${supply.limit ? ' · Limited to ' + format(supply.limit, 0) + ' plants' : ''}`
}
const rows=computed(previous=>{
  if (!plotsVisible.value && previous) return previous
  const activeSource=atDawn.value?dawnRows.value:activeRun.value.summaries
  const partner=partnerRun.value
  const partnerSource=partner ? (atDawn.value?openingTrends(partner):partner.summaries) : null
  const visible=range.value==='all'?activeSource:range.value==='custom' ? activeSource.filter(d=>d.day>=from.value && d.day<=to.value) : activeSource.slice(-Number(range.value))
  const closing=new Map(activeRun.value.summaries.map(d=>[d.day,d.rows[lab.scope]?.population]))
  return visible.filter(d=>!partner || d.day<=partner.summaries.length).map(d=>({day:d.day,...d.rows[lab.scope],scopes:d.rows,closing:closing.get(d.day),
    supply: supplyAt(d.day),
    wide:ageDemoPair.value ? d.rows[lab.scope] : null,
    narrow:partnerSource?.[d.day-1]?.rows[lab.scope] ?? null,
  }))
})
const forecastActive = () => plotsVisible.value && tab.value === 'Trends' && (!ageDemoVisible.value || ageDemoPair.value)
const forecast = useForecast(() => activeRun.value, () => rows.value, forecastActive)
const partnerForecast = useForecast(() => partnerRun.value, () => rows.value, forecastActive)
function atCohort(record, previous) {
  return record && (atDawn.value ? openingSummary(record, previous?.rows) : record)
}
const futureRows = computed(() => {
  const end = rows.value.at(-1)?.day
  const left = forecast.rows.value, right = partnerForecast.rows.value
  return pairedForecastRows(left, right, (record, partner) => {
    const day = record?.day ?? partner.day
    const index = day - end - 1
    const a = atCohort(record, index ? left[index - 1] : activeRun.value.summaries[end - 1])
    const b = atCohort(partner, index ? right[index - 1] : partnerRun.value?.summaries[end - 1])
    return { day, ...a?.rows[lab.scope], scopes: a?.rows, closing: record?.rows[lab.scope]?.population,
      supply: record ? supplyAt(day) : null,
      wide: a?.rows[lab.scope], narrow: b?.rows[lab.scope], ifExtended: record?.ifExtended,
      narrowExtended: partner?.ifExtended }
  })
})
const showsFoodSeasons = computed(() => rows.value.some(row => row.supply?.phase) ||
  futureRows.value.some(row => row.supply?.phase))
const pinned=computed(()=>rows.value.find(row=>row.day===pin.value)?.scopes[lab.scope])
const peakDay=computed(()=>{
  let peak=null
  for (const row of rows.value) {
    if (Number.isFinite(row.population) && (!peak || row.population>peak.population)) peak=row
  }
  return peak?.day ?? null
})
const sightComparison=computed(()=>{
  let narrow, wide, eligibleDays=0
  for (const { day, sense } of rows.value) {
    if (!(sense?.n >= 2) || !Number.isFinite(sense.sd)) continue
    const reading={ day, ...sense, sd:sense.min===sense.max ? 0 : sense.sd }
    eligibleDays++
    if (!narrow || reading.sd<narrow.sd) narrow=reading
    if (!wide || reading.sd>wide.sd) wide=reading
  }
  return { narrow, wide, eligibleDays, hasContrast:narrow?.sd!==wide?.sd }
})
const annotations=computed(()=>{
  const { setup, revisions, summaries } = activeRun.value
  const rules = revisions.length ? revisions : [{ day: 1, setup }]
  const branchDays = new Set()
  const foodDays = new Set()
  for (const [index, revision] of rules.entries()) {
    if (revision.day > 1) branchDays.add(revision.day)
    if (revision.setup.scheduleMode === 'constant') continue
    const nextDay = rules[index + 1]?.day ?? Infinity
    for (const point of revision.setup.schedule) {
      if (point.day >= revision.day && point.day < nextDay) foodDays.add(point.day)
    }
  }
  return summaries.flatMap(({ day, rows }, index) => {
    const branch = branchDays.has(day)
    const food = rows.all.food
    const showFood = foodDays.has(day) || (branch && food !== summaries[index - 1]?.rows.all.food)
    if (!branch && !showFood) return []
    const label = branch ? ['Branch'] : []
    if (showFood) label.push(`${food} plants`)
    return [{ day, color: branch ? '#83B3CE' : '#B7D65A', label: label.join(' · ') }]
  })
})
const basic=['population','age','speed','size','sense']
const titles={ population:'Population',age:'Age',speed:'Speed',size:'Size',sense:'Sense Range',deathAge:'Age at Death' }
const m=key=>METRICS.find(metric=>metric.key===key)
const line=(label,color,value,rest={})=>({label,color,value,...rest})
function distribution(key) {
  const metric=m(key), useSD=spread.value==='sd'
  const ink=basic.includes(key)?metric.petal:metric.color
  const band={ width:1, area:2, fill:ink+'1A', tooltip:false }
  return [
    line('Max',metric.outer+(useSD?'40':'66'),r=>r[key]?.max,{width:1,dash:useSD?undefined:[2,2]}),
    useSD
      ? line('Mean + sample SD',ink+'26',r=>r[key]?.n?Math.min(r[key].max,r[key].mean+r[key].sd):null,band)
      : line('P75',metric.inner+'A6',r=>r[key]?.p75,{width:1.5}),
    line('Mean',ink,r=>r[key]?.mean,{primary:true,width:basic.includes(key)?1.7:2.2,zero:key==='age'||key==='deathAge',
      spread:useSD?(r=>r?.[key]?.sd):undefined,forecastTension:.18}),
    useSD
      ? line('Mean − sample SD',ink+'26',r=>r[key]?.n?Math.max(r[key].min,r[key].mean-r[key].sd):null,band)
      : line('P25',metric.inner+'A6',r=>r[key]?.p25,{width:1.5,dash:[4,2]}),
    line('Min',metric.outer+(useSD?'40':'66'),r=>r[key]?.min,{width:1,dash:useSD?undefined:[2,2]})
  ]
}
function pairedDistribution(key) {
  const metric=m(key), ink=basic.includes(key)?metric.petal:metric.color
  const series=[]
  for (const [side,label,color] of [['wide','Wide · σ 1.00',ink],['narrow','Narrow · σ 0.50',metric.heading ?? metric.inner]]) {
    const offset=series.length
    const value=(row,field)=>row?.[side]?.[key]?.[field]
    const extended=row=>side==='wide'?row.ifExtended:row.narrowExtended
    const bound=field=>row=>row?.[side]?.[key]?.n ?
      field==='max' ? row[side][key].max : row[side][key].min : null
    series.push(
      line(label+' max',metric.outer+'40',bound('max'),{width:1,tooltip:false,extended}),
      line(label+' mean + SD',color+'1A',row=>row?.[side]?.[key]?.n?Math.min(row[side][key].max,row[side][key].mean+row[side][key].sd):null,
        {width:1,area:offset+2,fill:color+'18',tooltip:false,extended}),
      line(label,color,row=>value(row,'mean'),{primary:true,width:1.8,spread:row=>value(row,'sd'),extended,forecastTension:.18}),
      line(label+' mean − SD',color+'1A',row=>row?.[side]?.[key]?.n?Math.max(row[side][key].min,row[side][key].mean-row[side][key].sd):null,
        {width:1,area:offset+2,fill:color+'18',tooltip:false,extended}),
      line(label+' min',metric.outer+'40',bound('min'),{width:1,tooltip:false,extended})
    )
  }
  return series
}
const options=computed(()=>{
  const charts={}
  const paired=Boolean(ageDemoPair.value)
  for(const key of [...basic,'deathAge']) charts[key]={
    id:key,title:titles[key],color:m(key).heading ?? m(key).color,
    unit:key==='deathAge'?'Deaths during the day · days':cohortLabel.value+' · '+m(key).unit,
    guide:key==='size'&&transition.value?100:undefined, hideable:true,legend:paired || key!=='population'||otherPopulation.value||compareSpecies.value,
    series:paired && key==='population' ? [
      line('Wide · σ 1.00',m(key).color,r=>r.wide?.population,{primary:true,integer:true,width:1.7}),
      line('Narrow · σ 0.50','#BDBAB0',r=>r.narrow?.population,{integer:true,width:1.5,dash:[4,3],
        extended:r=>r.narrowExtended}),
    ]:paired ? pairedDistribution(key) : key==='population' ? [
      line(atDawn.value?'Opening population':'Closing population',m(key).color,r=>r.population,{primary:true,integer:true,width:1.7}),
      ...(otherPopulation.value?[line(atDawn.value?'Closing population':'Opening population','#BDBAB0',
        atDawn.value?(r=>r.closing):(r=>r.opening),{integer:true,dash:[4,3],width:1.5})]:[]),
      ...(compareSpecies.value?species.value.map((s,i)=>line(s.name,s.color,r=>r.scopes?.[s.id]?.population,{
        integer:true,dash:[i*2+2,3]
      })):[])
    ]:distribution(key)
  }
  if (!ageDemoVisible.value) charts.population.peakDay=peakDay.value
  charts.overview={id:'overview',title:'Overview',unit:'Traits · left axis   /   Population · right axis',right:true,legend:true,
    series:METRICS.filter(metric=>!hidden.value.includes(metric.key)).map(metric=>line(metric.short,metric.color,r=>metricValue(r,metric.key),{
      axis:metric.key==='population'?'y1':'y',integer:metric.key==='population',dash:metric.key==='deathAge'?[3,3]:undefined,
      forecastTension:metric.key==='population'?0:.18
    }))}
  const movements = [
    ['Introduced', '#83B3CE', 'introduced', 1],
    ['Transferred in', '#BEABE9', 'transferredIn', 1],
    ['Transferred out', '#D38C80', 'transferredOut', -1],
  ].filter(([, , key]) => rows.value.some(row => row[key]) || futureRows.value.some(row => row[key]))
  charts.births={id:'births',title:movements.length ? 'Population Changes' : 'Births and Deaths',
    unit:movements.length ? 'Blobs gained and lost per day' : 'Births above zero · deaths below zero',legend:true,hideable:true,
    series:[line('Births','#A1BD67',r=>r.births,{bar:true,integer:true}),
      line('Deaths','#BD5558',r=>r.deaths == null ? null : -r.deaths,{bar:true,integer:true}),
      ...movements.map(([label, color, key, sign]) => line(label, color,
        row => row[key] == null ? null : row[key] * sign, {bar:true,integer:true})),
      line('Net','#FFFDFC',r=>r.net,{integer:true,area:'origin',fill:'#FFFDFC10'}),
      ...(causes.value?DEATH_CAUSES.map((cause,i)=>
        line(cause,['#F0B29F','#D89482','#EB7B72','#DDA66A','#BEABE9'][i],r=>r.causes && -(r.causes[cause] ?? 0),
          {integer:true,dash:[3+i,3],width:1.3})):[])
    ]}
  charts.food={id:'food',title:'Food',unit:'Resources per day',legend:true,hideable:true,
    describeDay:showsFoodSeasons.value ? describeFoodDay : undefined,series:[
    line(lab.scope==='all'?'Food available':'Shared plant supply','#BDBAB0',r=>r.food,{dash:[4,3],integer:true,zero:true}),
    ...(showsFoodSeasons.value ? [line('Base schedule','#92BDDB',r=>r.supply?.base,{dash:[2,4],integer:true})] : []),
    line('Food eaten','#B7D65A',r=>r.plants,{integer:true,area:'origin',fill:'#B7D65A12'}),
    line('Creatures eaten','#D38C80',r=>r.hunts,{dash:[6,3,2,3],integer:true})
  ]}
  return charts
})
const sectionOrder=computed(()=>order.value==='overview' ? ['overview','compact','extra'] : ['compact','overview','extra'])
function toggleHidden(key) { hidden.value=hidden.value.includes(key)?hidden.value.filter(k=>k!==key):[...hidden.value,key] }
function jump(event) {
  const chart=options.value[event.target.value]
  if(chart) {
    if(hidden.value.includes(chart.id)) toggleHidden(chart.id)
    const targetId = chart.id === 'overview' ? 'trends-overview' : 'chart-'+chart.title.toLowerCase().replaceAll(' ','-')
    // Prediction status can change the chart's position while a smooth scroll is in flight.
    nextTick(() => document.getElementById(targetId)?.scrollIntoView({ behavior: 'instant', block: 'start' }))
  }
  event.target.value=''
}
function focus(key) { focused.value=focused.value===key?null:key }
function closeFocusDialog() { focused.value=null }
async function pinPeak(day) {
  pin.value=day
  focused.value=null
  await nextTick()
  pinSummary.value?.scrollIntoView({block:'nearest'})
  watchPinnedDay.value?.focus()
}
function customRange(a,b) { from.value=a; to.value=b; range.value='custom' }
function centerAgePanel() {
  nextTick(()=>ageWalkthrough.value?.scrollIntoView({
    behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',
    block:'center'
  }))
}
function centerAgeChart() {
  nextTick(()=>document.querySelector('.walkthrough-plots .spotlight-plot')?.scrollIntoView({
    behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',
    block:'center'
  }))
}
async function prepareAgePhase(phase) {
  if(ageDemoProgress.value) return
  if(ageDemoRuns.value[phase]?.length===2) {
    ageDemoPhase.value=phase
    range.value='all'
    centerAgeChart()
    return
  }
  const controller=new AbortController()
  ageDemoController=controller
  ageDemoError.value=''
  const days=phase==='long'?SIZE_MUTATION_DAYS:100
  const setups=sizeMutationPair(SIZE_MUTATION_SEED,days)
  ageDemoRetryPhase.value=phase
  const progress=[0,0]
  ageDemoProgress.value={phase,day:0,days,completed:0}
  try {
    const pair=await Promise.all(setups.map(async(setup,side)=>prepareExperiment(setup,controller.signal,day=>{
      if(ageDemoController!==controller || controller.signal.aborted || !ageDemoVisible.value) return
      progress[side]=day
      ageDemoProgress.value={phase,day,days,completed:progress[0]+progress[1]}
    })))
    if(controller.signal.aborted) return
    if(!controller.signal.aborted) {
      ageDemoRuns.value={...ageDemoRuns.value,[phase]:pair}
      ageDemoPhase.value=phase
      range.value='all'
      from.value=1
      to.value=days
      centerAgeChart()
    }
  } catch(error) {
    if(!controller.signal.aborted) {
      ageDemoError.value=error.message || 'Could not prepare the age example.'
      controller.abort()
    }
  } finally {
    if(ageDemoController===controller) {
      ageDemoController=null
      ageDemoProgress.value=null
    }
  }
}
function startAgeDemo() {
  if(ageDemoVisible.value) return
  ageDemoRestore.value={range:range.value,from:from.value,to:to.value,cohort:cohort.value,scope:lab.scope,focused:focused.value,
    spread:spread.value,hidden:hidden.value,order:order.value,pin:pin.value}
  ageDemoVisible.value=true
  focused.value='age'
  centerAgePanel()
  cohort.value='dusk'
  spread.value='sd'
  hidden.value=hidden.value.filter(key=>!basic.includes(key))
  order.value='classic'
  pin.value=null
  lab.scope='all'
  range.value='all'
  ageDemoPhase.value='long'
  void prepareAgePhase('long')
}
function closeAgeDemo() {
  const controller=ageDemoController
  ageDemoController=null
  controller?.abort()
  ageDemoVisible.value=false
  ageDemoProgress.value=null
  ageDemoError.value=''
  if(ageDemoRestore.value) {
    range.value=ageDemoRestore.value.range
    from.value=ageDemoRestore.value.from
    to.value=ageDemoRestore.value.to
    cohort.value=ageDemoRestore.value.cohort
    lab.scope=ageDemoRestore.value.scope
    focused.value=ageDemoRestore.value.focused
    spread.value=ageDemoRestore.value.spread
    hidden.value=ageDemoRestore.value.hidden
    order.value=ageDemoRestore.value.order
    pin.value=ageDemoRestore.value.pin
  }
  ageDemoRestore.value=null
}
function changeAgePhase(phase) {
  if(ageDemoProgress.value) return
  void prepareAgePhase(phase)
  centerAgePanel()
}
function cancelAgePreparation() {
  const controller=ageDemoController
  if(!controller) return
  ageDemoController=null
  controller.abort()
  ageDemoProgress.value=null
  ageDemoError.value='Preparation canceled.'
}
const ageReadings=computed(()=>['long','short'].map(phase=>{
  const run=ageDemoRuns.value[phase]?.[0]
  const day=phase==='long'?SIZE_MUTATION_DAYS:100
  const rowsForRun=run?(atDawn.value?openingTrends(run):run.summaries):[]
  return {phase,day,wide:rowsForRun[day-1]?.rows.all?.age?.mean ?? null,
    narrow:ageDemoRuns.value[phase]?.[1] ? ((atDawn.value?openingTrends(ageDemoRuns.value[phase][1]):ageDemoRuns.value[phase][1].summaries)[day-1]?.rows.all?.age?.mean ?? null) : null}
}))
function watchPlot(day) { if(!ageDemoVisible.value) emit('watch',day) }
function downloadVisibleDays() {
  lab.openDownload({ start: rows.value[0]?.day ?? '', end: rows.value.at(-1)?.day ?? '' })
}
function watchSight(day) {
  emit('watch',day,null,{ sense:'cohort', atEnd:!atDawn.value })
}
watch(() => props.batchRange, batch => {
  if (!batch) return
  if (ageDemoVisible.value) closeAgeDemo()
  focused.value=null
  tab.value='Trends'
  customRange(batch.from,batch.to)
}, { immediate:true })
watch(() => props.active, active => {
  if (!active) {
    if(ageDemoVisible.value) closeAgeDemo()
    else focused.value = null
  }
})
watch(focused, async key=>{
  if(!key || key==='age') { focusDialog.value?.close(); return }
  await nextTick()
  if(props.active && focused.value && !focusDialog.value?.open) focusDialog.value?.showModal()
})
onBeforeUnmount(()=>ageDemoController?.abort())
</script>
<template>
  <main class="trends" @keydown.esc="focused=null">
    <div class="trends-toolbar">
      <div class="trend-filters">
        <label>Filter By Species <select v-model="lab.scope"><option value="all">All species</option><option v-for="s in species" :key="s.id" :value="s.id">{{ s.name }}</option></select></label>
        <label>Range <select v-model="range"><option value="all">Full run</option><option value="25">Last 25</option><option value="100">Last 100</option><option value="custom">Custom</option></select></label>
        <select v-if="tab==='Trends'" aria-label="Jump to chart" @change="jump"><option value="">Jump to chart</option><option v-for="plot in options" :key="plot.id" :value="plot.id">{{ plot.title }}</option></select>
      </div>
      <div class="trend-actions">
        <button class="secondary" :disabled="ageDemoVisible" @click="lab.modal='table'"><Table2 :size="17" aria-hidden="true"/> Generation table</button>
        <button class="secondary" :disabled="ageDemoVisible" aria-haspopup="dialog" @click="lab.modal='advanced-stats'"><ChartNoAxesCombined :size="17" aria-hidden="true"/> Advanced stats</button>
        <button class="secondary" :disabled="ageDemoVisible" :aria-description="ageDemoVisible ? 'Close the age walkthrough to download your run' : undefined" @click="downloadVisibleDays"><Download :size="17"/> Download</button>
        <button class="icon" aria-label="Run again" :disabled="ageDemoVisible" @click="emit('restart')"><RotateCcw :size="17"/></button>
        <button class="icon" aria-label="Reroll seed" :disabled="ageDemoVisible" @click="emit('reroll')"><Dices :size="17"/></button>
        <button v-if="lab.canExtend" type="button" class="secondary" aria-haspopup="dialog"
          :disabled="ageDemoVisible" @click="lab.modal='extend'"><Layers :size="17" aria-hidden="true"/> Add generations</button>
        <button class="secondary" :disabled="ageDemoVisible || !!lab.extinctDay && !lab.batch" @click="lab.modal=lab.batch?'quick-progress':'quick'"><FastForward :size="17"/> {{ lab.batch?'Progress':'Quick Sim' }}</button>
      </div>
    </div>
    <div v-if="range==='custom'" class="range-fields"><label>From day <input v-model.number="from" type="number" min="1" :max="activeRun.summaries.length || 1"></label>
      <label>To day <input v-model.number="to" type="number" :min="from" :max="activeRun.summaries.length || 1"></label><button class="link" @click="range='all'">Reset range</button>
    </div>
    <div class="trend-subhead">
      <span>{{ trendSubhead }}</span>
      <div class="trend-tabs"><button v-for="name in ['Trends','Trait Space']" :key="name" class="secondary" :aria-pressed="tab===name" :disabled="ageDemoVisible && name==='Trait Space'" @click="tab=name">{{ name }}</button></div>
    </div>
    <TraitSpace v-if="tab==='Trait Space'" :scope="lab.scope" @watch="(day,id,options)=>emit('watch',day,id,options)"/>
    <template v-else>
      <div class="trend-options">
        <span>{{ cohortLabel }} · {{ spread==='sd' ? 'Mean ± SD' : 'Mean and percentiles' }}</span>
        <button class="link age-demo-link" :aria-pressed="ageDemoVisible" @click="ageDemoVisible?closeAgeDemo():startAgeDemo()">{{ ageDemoVisible?'Close age walkthrough':'Walk through age' }}</button>
        <button class="link sight-link" :disabled="ageDemoVisible" @click="emit('example','sight-comparison')">Watch the sight example</button>
        <details><summary>Chart options</summary>
          <div class="trend-option-fields">
            <label>Cohort <select v-model="cohort"><option value="dawn">Dawn</option><option value="dusk">Dusk</option></select></label>
            <label>Spread <select v-model="spread" :disabled="ageDemoVisible"><option value="sd">Walkthrough spread</option><option value="percentile">Percentiles</option></select></label>
            <label>Order <select v-model="order"><option value="classic">Walkthrough order</option><option value="overview">Overview first</option></select></label>
            <label><input type="checkbox" v-model="otherPopulation"> {{ atDawn?'Closing population':'Opening population' }}</label>
            <label><input type="checkbox" v-model="compareSpecies"> Compare species populations</label>
            <label><input type="checkbox" v-model="causes"> Show death causes</label>
            <label><input type="checkbox" v-model="transition"> Size 100 threshold</label>
          </div>
          <p>Dawn counts every blob that starts the day. Dusk counts survivors and newborns. The shaded band shows one sample standard deviation on either side of the mean, within the faint min and max lines.</p>
        </details>
      </div>
      <section v-if="ageDemoVisible" ref="ageWalkthrough" class="age-walkthrough" aria-label="Age walkthrough" aria-live="polite">
        <header>
          <div><span class="age-step">{{ ageDemoPhase==='long'?'LONG RUN':'SHORT RUN' }} · SEED {{ SIZE_MUTATION_SEED }}</span>
            <h2>Compare age across two run lengths</h2>
            <p>The yellow Age plot moves into the center while the other four plots stay in view. Switch between the 600-day and 100-day seed 118 runs; both size mutation settings appear on each plot.</p>
          </div>
          <button class="icon" aria-label="Close age walkthrough" @click="closeAgeDemo">×</button>
        </header>
        <div class="age-demo-controls">
          <button class="secondary" :aria-pressed="ageDemoPhase==='long'" :disabled="!!ageDemoProgress" @click="changeAgePhase('long')">Long run · 600 days</button>
          <button class="secondary" :aria-pressed="ageDemoPhase==='short'" :disabled="!!ageDemoProgress" @click="changeAgePhase('short')">
            {{ ageDemoRuns.short?'Short run · 100 days':'Prepare short run · 100 days' }}
          </button>
          <button v-if="ageDemoProgress" class="secondary" @click="cancelAgePreparation">Cancel preparation</button>
          <span v-if="ageDemoProgress" class="quiet" role="status">Preparing both {{ ageDemoProgress.phase==='long'?'600':'100' }}-day runs · {{ ageDemoProgress.completed }} / {{ ageDemoProgress.days*2 }} generations</span>
          <span v-else-if="ageDemoError" class="age-demo-error" role="alert">{{ ageDemoError }} <button class="link" @click="prepareAgePhase(ageDemoRetryPhase)">Retry</button></span>
        </div>
        <progress v-if="ageDemoProgress" class="age-demo-progress" :value="ageDemoProgress.completed" :max="ageDemoProgress.days*2" aria-label="Age walkthrough preparation"></progress>
        <div v-if="ageDemoRuns.long?.length===2" class="age-demo-readouts">
          <div v-for="[index,label,color] in [[0,'Wide · σ 1.00','#FDDE3B'],[1,'Narrow · σ 0.50','#FADE69']]" :key="label" :style="{'--age-ink':color}">
            <strong>{{ label }}</strong>
            <span>Long · Day 600: {{ format(index===0?ageReadings[0].wide:ageReadings[0].narrow) }} days</span>
            <span v-if="ageDemoRuns.short?.length===2">Short · Day 100: {{ format(index===0?ageReadings[1].wide:ageReadings[1].narrow) }} days</span>
            <small v-if="ageDemoRuns.short?.length===2">The short run uses the same seed and rules and ends after Day 100.</small>
          </div>
        </div>
        <p class="age-demo-note">This temporary reference does not replace or save over your run. Age is measured at {{ cohortLabel.toLowerCase() }}; the results describe this seed and setup.</p>
      </section>
      <p v-if="annotations.length && !ageDemoVisible" class="trend-annotations quiet">
        <span v-for="a in annotations" :key="a.day+a.label" :style="{color:a.color}">┊ Day {{ a.day }} · {{ a.label }}</span>
      </p>
      <div v-if="hidden.length && !ageDemoVisible" class="restore-plots"><button v-for="key in hidden" :key="key" class="secondary" @click="toggleHidden(key)">+ {{ options[key].title }}</button>
        <button class="link" @click="hidden=[]">Restore all</button></div>
      <div v-if="!ageDemoVisible && !rows.length" class="notice" role="status">{{ displayedRun.summaries.length?'Choose a different range.':'Complete Day 1 to see trends.' }}
        <button v-if="!displayedRun.summaries.length" class="secondary" @click="emit('watch',1)">Watch World</button></div>
      <div v-if="pinned && !ageDemoVisible" ref="pinSummary" class="pinned-summary">
        <div id="pinned-day-details"><strong>Day {{ pin }} · Pinned</strong><small>{{ pinnedScopeName }} · {{ pinned.population }} blobs at {{ cohort }} · {{ pinned.births }} births · {{ pinned.deaths }} deaths</small></div>
        <button class="secondary" @click="lab.modal='table'">View table</button><button class="secondary" @click="watchSight(pin)">Show sense circles</button>
        <button ref="watchPinnedDay" class="primary" aria-describedby="pinned-day-details" @click="emit('watch',pin)">Watch day</button><button class="icon" aria-label="Clear pinned day" @click="pin=null">×</button>
      </div>
      <details v-if="!ageDemoVisible" class="sight-comparison">
        <summary>Compare sight ranges</summary>
        <p v-if="sightComparison.eligibleDays<2" class="quiet">Choose at least two completed days with two or more blobs in this cohort and species filter.</p>
        <p v-else-if="!sightComparison.hasContrast" class="quiet">The eligible days in this range have the same sight spread.</p>
        <template v-else>
          <p class="quiet">{{ scopeName }} · Days {{ rows[0].day }}–{{ rows.at(-1).day }} · Spread is the sample standard deviation of sight ranges at {{ cohort }}.</p>
          <div class="sight-days">
            <article v-for="[label,reading] in [['Narrowest spread',sightComparison.narrow],['Widest spread',sightComparison.wide]]" :key="label">
              <h3>{{ label }} · Day {{ reading.day }}</h3>
              <dl>
                <div><dt>Blobs</dt><dd>{{ format(reading.n,0) }}</dd></div>
                <div><dt>Spread</dt><dd>{{ format(reading.sd) }}</dd></div>
                <div><dt>Mean</dt><dd>{{ format(reading.mean) }}</dd></div>
                <div><dt>Min–max</dt><dd>{{ format(reading.min) }}–{{ format(reading.max) }}</dd></div>
              </dl>
              <button class="secondary" @click="watchSight(reading.day)">Show Day {{ reading.day }} at {{ cohort }}</button>
            </article>
          </div>
        </template>
      </details>
      <ForecastStatus v-if="!focused || focused==='age'" :forecasts="[forecast, partnerForecast]"/>
      <template v-if="!ageDemoVisible || ageDemoPair" v-for="section in sectionOrder" :key="section">
        <div v-if="section==='compact'" class="compact-plots walkthrough-plots" :class="{'spotlight-layout':focused==='age'}">
          <TrendPlot v-for="key in basic.filter(key=>!hidden.includes(key))" :key="key" v-bind="options[key]"
            compact :visible="plotsVisible" :spotlight="focused==='age' && focused===key" :rows="rows" :future-rows="futureRows" :pin="pin" :scope="scopeName" :annotations="annotations"
            @hide="toggleHidden(key)" @focus="focus(key)" @pin="pin=$event" @peak="pinPeak" @watch="watchPlot($event)" @range="customRange"/>
        </div>
        <section v-else-if="section==='overview'" id="trends-overview" class="overview">
          <button class="secondary overview-mode" :aria-pressed="separate" @click="separate=!separate">{{ separate?'Combined scales':'Separate scales' }}</button>
          <div v-if="separate" class="compact-plots" :class="{'spotlight-layout':focused==='age'}">
            <TrendPlot v-for="key in [...basic,'deathAge'].filter(key=>!hidden.includes(key))" :key="key" v-bind="{...options[key],series:options[key].series.filter(s=>s.primary),hideable:false}"
              :visible="plotsVisible" :rows="rows" :future-rows="futureRows" :pin="pin" :scope="scopeName" :annotations="annotations" :spotlight="focused==='age' && focused===key" @focus="focus(key)" @pin="pin=$event" @peak="pinPeak" @watch="watchPlot($event)" @range="customRange"/>
          </div>
          <TrendPlot v-else v-bind="options.overview" :visible="plotsVisible" :rows="rows" :future-rows="futureRows" :pin="pin" :scope="scopeName" :annotations="annotations" @focus="focus('overview')" @pin="pin=$event" @watch="watchPlot($event)" @range="customRange"/>
        </section>
        <div v-else class="secondary-plots">
          <TrendPlot v-for="key in ['births','food','deathAge'].filter(key=>!hidden.includes(key))" :key="key" v-bind="options[key]" :visible="plotsVisible" :rows="rows" :future-rows="futureRows" :pin="pin"
            :scope="scopeName" :annotations="annotations" @hide="toggleHidden(key)" @focus="focus(key)" @pin="pin=$event" @watch="watchPlot($event)" @range="customRange"/>
        </div>
      </template>
    </template>
    <Teleport to="body">
      <dialog ref="focusDialog" class="focus-dialog" aria-label="Focused chart" @cancel.prevent="focused=null" @click="closeOnDialogBackdrop($event, closeFocusDialog)">
        <ForecastStatus v-if="focused && focused!=='age'" :forecasts="[forecast, partnerForecast]"/>
        <TrendPlot v-if="focused && focused!=='age'" v-bind="options[focused]" :visible="plotsVisible" :rows="rows" :future-rows="futureRows" :pin="pin" :scope="scopeName" :annotations="annotations" focus
          @focus="focused=null" @pin="pin=$event" @peak="pinPeak" @watch="focused=null; watchPlot($event)" @range="customRange"/>
      </dialog>
    </Teleport>
  </main>
</template>
