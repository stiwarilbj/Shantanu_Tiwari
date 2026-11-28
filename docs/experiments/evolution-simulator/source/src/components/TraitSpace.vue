<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useLab } from '../store.js'
import { runSpecies } from '../engine/species-actions.js'
import { format } from '../engine/stats.js'

const props=defineProps({scope:String})
const emit=defineEmits(['watch'])
const lab=useLab()
const day=ref(1), compare=ref(0), track=ref(null), other=ref(null), chosenId=ref(null)
const idQuery=ref('')
const loading=ref(false), issue=ref(''), compareIssue=ref('')
const replayAttempt=ref(0), compareAttempt=ref(0), compareLoading=ref(false)
const angle=ref(-.58), tilt=ref(.48), bins=ref(20), metric=ref('speed'), percent=ref(false)
let request=0, compareRequest=0, gesture
const living=frame=>frame?.final.blobs.filter(b=>b.alive) ?? []
const inScope=blob=>props.scope==='all'||props.scope===blob.species
const dayBlobs=computed(()=>living(track.value))
const cohort=computed(()=>dayBlobs.value.filter(inScope))
const second=computed(()=>living(other.value).filter(inScope))
const queryText=computed(()=>idQuery.value.trim())
const searchedId=computed(()=>{
  const digits=queryText.value.replace(/^#/,'')
  const id=Number(digits)
  return /^\d+$/.test(digits) && Number.isSafeInteger(id) && id>0 ? id : null
})
const chosen=computed(()=>{
  const id=queryText.value ? searchedId.value : chosenId.value
  return cohort.value.find(blob=>blob.id===id)
})
const species=computed(()=>Object.fromEntries(runSpecies(lab.run, day.value).map(s=>[s.id,s])))
const idResult=computed(()=>{
  if (!queryText.value || queryText.value==='#') return ''
  const id=searchedId.value
  if (id===null) return 'Enter a creature ID like #142'
  if (!track.value) return ''
  if (chosen.value) return `Selected ${species.value[chosen.value.species]?.name ?? chosen.value.species} #${id} on Day ${day.value}`
  if (dayBlobs.value.some(blob=>blob.id===id)) return `Creature #${id} is hidden by the species filter on Day ${day.value}`
  return `Creature #${id} wasn’t found among the living creatures on Day ${day.value}`
})
const runId=()=>lab.run.id
const dayAvailable=computed(()=>day.value<=lab.completed)
watch(runId,()=>{ day.value=Math.max(1,lab.completed); compare.value=0 },{immediate:true})
watch(chosen,blob=>{ if(!blob) chosenId.value=null })
watch([day,runId,dayAvailable,replayAttempt],async()=>{
  const id=++request
  track.value=null
  chosenId.value=null
  issue.value=''
  loading.value=dayAvailable.value
  if(!loading.value) return
  try { const result=await lab.getTrack(lab.run,day.value); if(id===request) track.value=result }
  catch(e){ if(id===request) issue.value=e.message }
  finally { if(id===request) loading.value=false }
},{immediate:true})
watch([compare,runId,compareAttempt],async()=>{
  const id=++compareRequest
  other.value=null
  compareIssue.value=''
  compareLoading.value=compare.value>0
  if(!compareLoading.value) return
  try{const result=await lab.getTrack(lab.run,compare.value); if(id===compareRequest) other.value=result}
  catch(e){if(id===compareRequest) compareIssue.value=e.message}
  finally{if(id===compareRequest) compareLoading.value=false}
})
onBeforeUnmount(()=>{request++;compareRequest++})
function wholeNumber(event,current,min,max){
  const input=event.target, value=input.valueAsNumber
  const accepted=Number.isInteger(value)&&value>=min&&value<=max ? value : current
  input.value=accepted
  return accepted
}
function transform(x,y,z){
  const c=Math.cos(angle.value), s=Math.sin(angle.value), v=Math.cos(tilt.value), w=Math.sin(tilt.value)
  return {x:310+155*(x*c-z*s),y:205-155*(y*v-(x*s+z*c)*w),z:x*s+z*c}
}
const scales=computed(()=>Object.fromEntries(['speed','size','sense'].map(key=>[key,cohort.value.reduce((m,b)=>Math.max(m,b[key]),1)])))
const points=computed(()=>{
  const selected=chosen.value?.id
  return cohort.value.map(b=>({b,...transform(b.speed/scales.value.speed-.5,b.sense/scales.value.sense-.36,b.size/scales.value.size-.5)}))
    .sort((a,b)=>Number(a.b.id===selected)-Number(b.b.id===selected) || a.z-b.z)
})
const axes=computed(()=>[
  ['Speed',transform(.66,-.36,-.5)],['Size',transform(-.5,-.36,.66)],['Sense',transform(-.5,.86,-.5)]
])
const origin=computed(()=>transform(-.5,-.36,-.5))
const histogram=computed(()=>{
  const a=cohort.value.map(b=>b[metric.value]), b=second.value.map(blob=>blob[metric.value])
  const min=Math.min(...a,...b), max=Math.max(...a,...b)
  if(!a.length&&!b.length) return {bars:[],min:0,max:0,a:0,b:0}
  const count=min===max?1:bins.value
  const bars=Array.from({length:count},()=>[0,0])
  for(const [group,values] of [a,b].entries()) for(const value of values){
    const bin=count===1?0:Math.min(count-1,Math.floor((value-min)/(max-min)*count))
    bars[bin][group]+=percent.value ? 100/values.length : 1
  }
  return {bars,min,max,peak:Math.max(1,...bars.flat()),a:a.length,b:b.length,
    mean:a.length?a.reduce((total,n)=>total+n/a.length,0):null}
})
const histogramCenter = 380
const singleValue = computed(() => histogram.value.min === histogram.value.max)
const meanX = computed(() => {
  const { mean, min, max } = histogram.value
  if (mean == null) return null
  return singleValue.value ? histogramCenter : 30 + 700 * (mean - min) / (max - min)
})
function countAges(blobs) {
  const counts=new Map()
  for (const { age } of blobs) counts.set(age,(counts.get(age) ?? 0)+1)
  return counts
}
const ages=computed(()=>{
  const primary=countAges(cohort.value), comparison=countAges(second.value)
  const values=[...new Set([...primary.keys(),...comparison.keys()])].sort((a,b)=>a-b)
  return { primary, comparison, values }
})
function ageReading(count,total) {
  return percent.value ? agePercentage(count,total) : format(count,0)
}
function agePercentage(count,total) {
  return total ? format(100*(count ?? 0)/total,1)+'%' : '—'
}
function down(event){gesture={x:event.clientX,y:event.clientY};event.currentTarget.setPointerCapture?.(event.pointerId)}
function move(event){if(!gesture)return;angle.value+=(event.clientX-gesture.x)*.012;tilt.value=Math.min(1.28,Math.max(-.8,tilt.value+(event.clientY-gesture.y)*.008));gesture={x:event.clientX,y:event.clientY}}
function chooseCreature(id){
  idQuery.value=''
  chosenId.value=id
}
function watchCreature(){
  const { id, state }=chosen.value
  const arrival = track.value.changes.get(id)?.find(event => event.type === 'introduced')
  if (arrival) {
    emit('watch', day.value, id, { replayTime: arrival.time })
    return
  }
  const newborn=state===7
  const nextDay=newborn && day.value<lab.completed
  emit('watch',nextDay ? day.value+1 : day.value,id,{ atEnd:newborn && !nextDay })
}
</script>
<template>
  <section class="trait-space">
    <header><h2>Trait Space</h2><label>Day <input type="number" :value="day" min="1" :max="lab.completed || 1" @change="day=wholeNumber($event,day,1,lab.completed)"></label>
      <label>Creature ID <input v-model="idQuery" class="trait-id-search" type="search" placeholder="#142" autocomplete="off" spellcheck="false"
        aria-describedby="trait-id-result" @input="chosenId=null"></label>
      <button class="secondary" @click="angle=-.58;tilt=.48">Reset view</button></header>
    <p id="trait-id-result" class="quiet" aria-live="polite" aria-atomic="true">{{ idResult }}</p>
    <div v-if="issue">
      <p class="issue" role="alert">Could not load Day {{ day }}. {{ issue }}</p>
      <button class="secondary" @click="replayAttempt++">Retry Day {{ day }}</button>
    </div>
    <p v-if="loading" class="quiet center" role="status">Loading Day {{ day }}…</p>
    <p v-else-if="!cohort.length && !issue" class="quiet center">Choose a completed day with living creatures.</p>
    <div v-else-if="cohort.length" class="trait-layout">
      <svg viewBox="0 0 620 350" aria-label="Trait scatter. Drag to rotate." @pointerdown.self="down" @pointermove="move" @pointerup="gesture=null" @pointercancel="gesture=null">
        <rect x="0" y="0" width="620" height="350" fill="transparent" @pointerdown="down"/>
        <g v-for="[label,end] in axes" :key="label">
          <line :x1="origin.x" :y1="origin.y" :x2="end.x" :y2="end.y" stroke="#777268"/>
          <text :x="end.x" :y="end.y-8" fill="#EEEDD6">{{ label }}</text>
        </g>
        <circle v-for="point in points" :key="point.b.id" :cx="point.x" :cy="point.y" :r="chosen?.id===point.b.id?6:3.5"
          :fill="species[point.b.species]?.color || '#83B3CE'" :stroke="chosen?.id===point.b.id?'#FFFDFC':'none'"
          :stroke-width="chosen?.id===point.b.id?2:undefined" @click="chooseCreature(point.b.id)">
          <title>{{ species[point.b.species]?.name }} #{{ point.b.id }}</title>
        </circle>
      </svg>
      <aside><label>Creature <select :value="chosen?.id ?? ''" @change="chooseCreature($event.target.value ? Number($event.target.value) : null)">
        <option value="">Choose</option><option v-for="b in cohort" :key="b.id" :value="b.id">{{ species[b.species]?.name }} #{{ b.id }}</option>
      </select></label>
      <p v-if="chosen">{{ format(chosen.speed) }} speed · {{ format(chosen.size) }} size · {{ format(chosen.sense) }} sense</p>
      <button v-if="chosen" class="secondary" @click="watchCreature">Watch creature</button>
      <p class="quiet">{{ cohort.length }} living blobs at dusk. Rotate to inspect the axes.</p></aside>
    </div>
    <header><h3>Trait distribution</h3><label>Trait <select v-model="metric"><option value="speed">Speed</option><option value="size">Size</option><option value="sense">Sense Range</option><option value="age">Age</option></select></label>
      <label v-if="metric!=='age'">Bins <input :value="bins" type="number" min="5" max="50" @change="bins=wholeNumber($event,bins,5,50)"></label><label><input v-model="percent" type="checkbox"> Percentage</label>
      <label>Compare day <input :value="compare" type="number" min="0" :max="lab.completed" aria-description="Enter 0 to show one day" @change="compare=wholeNumber($event,compare,0,lab.completed)"></label>
    </header>
    <div v-if="compareIssue">
      <p class="issue" role="alert">Could not load comparison Day {{ compare }}. {{ compareIssue }}</p>
      <button class="secondary" @click="compareAttempt++">Retry comparison Day {{ compare }}</button>
    </div>
    <p v-else-if="compareLoading" class="quiet" role="status">Loading comparison Day {{ compare }}…</p>
    <section v-if="metric==='age' && track" class="age-breakdown" aria-label="Age breakdown">
      <p class="quiet">Age 0 means born that day. The table counts blobs alive at dusk.</p>
      <table v-if="ages.values.length" aria-label="Living blobs by age">
        <thead><tr><th scope="col">Age (days)</th><th scope="col">Day {{ day }}</th><th v-if="other" scope="col">Day {{ compare }}</th></tr></thead>
        <tbody>
          <tr v-for="age in ages.values" :key="age">
            <th scope="row">{{ age }}</th>
            <td>{{ ageReading(ages.primary.get(age) ?? 0,cohort.length) }}</td>
            <td v-if="other">{{ ageReading(ages.comparison.get(age) ?? 0,second.length) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr><th scope="row">Living blobs</th><td>{{ format(cohort.length,0) }}</td><td v-if="other">{{ format(second.length,0) }}</td></tr>
          <tr><th scope="row">Newborn share</th><td>{{ agePercentage(ages.primary.get(0),cohort.length) }}</td><td v-if="other">{{ agePercentage(ages.comparison.get(0),second.length) }}</td></tr>
        </tfoot>
      </table>
      <p v-else class="quiet">No living blobs in the selected species on these days.</p>
    </section>
    <svg v-else-if="metric!=='age' && track && histogram.bars.length" viewBox="0 0 760 165" class="histogram" aria-label="Trait histogram">
      <line x1="30" y1="135" x2="730" y2="135" stroke="#777268"/>
      <g v-for="([a,b],i) in histogram.bars" :key="i" :transform="'translate('+(30+700*i/histogram.bars.length)+' 0)'">
        <rect :x="4" :y="135-105*a/histogram.peak" :width="(700/histogram.bars.length-8)/(histogram.b?2:1)" :height="105*a/histogram.peak" fill="#83B3CE"><title>Day {{ day }} · {{ format(a,percent?1:0) }}</title></rect>
        <rect v-if="histogram.b" :x="700/histogram.bars.length/2" :y="135-105*b/histogram.peak" :width="(700/histogram.bars.length-8)/2" :height="105*b/histogram.peak" fill="#F6AD73"><title>Day {{ compare }} · {{ format(b,percent?1:0) }}</title></rect>
      </g>
      <line v-if="meanX != null" :x1="meanX" :x2="meanX" y1="21" y2="135" stroke="#FFFDFC" stroke-dasharray="4 3"/>
      <text :x="singleValue ? histogramCenter : 30" y="156" fill="#BDBAB0" :text-anchor="singleValue ? 'middle' : 'start'">{{ format(histogram.min) }}</text>
      <text v-if="!singleValue" x="730" y="156" fill="#BDBAB0" text-anchor="end">{{ format(histogram.max) }}</text>
    </svg>
    <p v-if="metric!=='age' && histogram.a" class="quiet">Day {{ day }} · {{ histogram.a }} samples · Mean {{ format(histogram.mean) }}</p>
  </section>
</template>
