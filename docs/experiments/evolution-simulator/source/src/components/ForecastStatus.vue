<script setup>
import { computed } from 'vue'

const props = defineProps({ forecasts: { type: Array, required: true } })
const pending = computed(() => props.forecasts.some(forecast => forecast.pending.value))
const failed = computed(() => props.forecasts.filter(forecast => forecast.error.value))
const limits = computed(() => props.forecasts.filter(forecast => forecast.limited.value).map(forecast => forecast.cycles.value))
const limitedTo = computed(() => limits.value.length ? Math.min(...limits.value) : 0)
const waitingForHistory = computed(() => props.forecasts.some(forecast => forecast.waitingForHistory.value))
const neural = computed(() => props.forecasts.some(forecast => forecast.method.value === 'neural'))
</script>

<template>
  <div v-if="pending || failed.length || limitedTo || waitingForHistory || neural" class="forecast-status quiet" role="status">
    <span v-if="limitedTo">Short history limits the forecast to {{ limitedTo }} {{ limitedTo === 1 ? 'generation' : 'generations' }} ahead.</span>
    <span v-if="neural">Experimental neural-network estimate.</span>
    <span v-if="waitingForHistory">Neural predictions need eight consecutive generations of data.</span>
    <span v-if="pending">Preparing predictions…</span>
    <template v-if="failed.length">
      <span>Predictions couldn’t load</span>
      <button type="button" class="secondary" @click="failed.forEach(forecast => forecast.retry())">Retry predictions</button>
    </template>
  </div>
</template>

<style scoped>
.forecast-status {
  display: flex;
  align-items: center;
  gap: .5rem;
  padding: .25rem .5rem;
  font-size: .8rem;
}
</style>
