<script setup>
import { ImagePlus, Type } from 'lucide-vue-next'
import { computed } from 'vue'
import { useUi } from '../stores/ui.js'
import PatternSwatch from './PatternSwatch.vue'
import Thumb from './Thumb.vue'

const ui = useUi()
const asset = computed(() => ui.drag?.asset)
</script>

<template>
  <Teleport to="#app">
    <div v-if="ui.drag" class="ghost" :class="{ lands: ui.drag.lands }" :style="{ left: `${ui.drag.x}px`, top: `${ui.drag.y}px` }" aria-hidden="true">
      <!-- The canvas is already showing a layer that is moving on it. -->
      <div v-if="!asset.held" class="picture" :class="asset.kind">
        <i v-if="ui.drag.preview" :style="ui.drag.preview" />
        <PatternSwatch v-else-if="asset.look" :pattern="asset.look" :size="224" />
        <span v-else-if="asset.colors" class="colors"><i v-for="(color, n) in asset.colors" :key="n" :style="{ background: color }" /></span>
        <i v-else-if="asset.kind === 'color'" :style="{ background: asset.color }" />
        <Type v-else-if="asset.kind === 'text'" :size="30" />
        <ImagePlus v-else-if="asset.kind === 'upload'" :size="30" />
        <Thumb v-else-if="asset.kind === 'tile'" :tile="asset.tile" :size="160" />
        <Thumb v-else-if="asset.kind === 'image'" :source="{ type: 'image', assetId: asset.id }" :size="160" />
        <Thumb v-else-if="asset.layer" :source="asset.layer" :ratio="asset.layer.w / Math.max(1, asset.layer.h)" :size="200" />
        <Thumb v-else :design="asset.design" :size="240" />
      </div>
      <b v-if="ui.drag.note" class="note">{{ ui.drag.note }}</b>
    </div>
  </Teleport>
</template>

<style scoped>
.ghost { position: fixed; z-index: 40; pointer-events: none; }
.picture { position: absolute; display: grid; place-items: center; inline-size: 7rem; block-size: 4.6rem; translate: -50% -50%; rotate: -4deg; border-radius: 0.9rem; opacity: 0.86; filter: drop-shadow(0 12px 20px rgb(14 28 60 / 40%)); transition: rotate 160ms, opacity 160ms; }
.lands .picture { rotate: 0deg; opacity: 1; }
.picture > * { border-radius: inherit; }
.picture > i { inline-size: 100%; block-size: 100%; }
.picture :deep(canvas) { object-fit: contain; border-radius: 0.6rem; }
.picture.color { inline-size: 2.8rem; block-size: 2.8rem; border-radius: 50%; box-shadow: 0 0 0 3px white; }
.picture:is(.text, .upload) { inline-size: 4rem; block-size: 4rem; background: white; }
.picture.palette { block-size: 2.4rem; }
.colors { display: flex; inline-size: 100%; block-size: 100%; overflow: clip; }
.colors i { flex: 1; }
.note { position: absolute; inset: 2.7rem auto auto 0; translate: -50% 0; max-inline-size: 14rem; padding: 0.25rem 0.7rem; border-radius: 1rem; background: rgb(20 35 59 / 92%); color: white; font-size: 0.75rem; font-weight: 560; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
