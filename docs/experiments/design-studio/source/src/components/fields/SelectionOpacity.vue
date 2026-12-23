<script setup>
import { useStudio } from '../../stores/studio.js'
import SliderField from './SliderField.vue'

const studio = useStudio()
</script>

<template>
  <SliderField
    label="Opacity" :model-value="studio.selectionOpacity ?? 0.5" :mixed="studio.selectionOpacity === null"
    :factor="100" unit="%" :reset="1" @update:model-value="studio.setOpacity($event)" />
</template>
