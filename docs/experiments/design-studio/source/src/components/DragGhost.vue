<script setup>
import { computed } from 'vue'
import { useUi } from '../stores/ui.js'
import Thumb from './Thumb.vue'

const ui = useUi()
const asset = computed(() => ui.drag?.asset)
const lands = computed(() => ['stage', 'mode-canvas', 'mix-a', 'mix-b'].includes(ui.drag?.target))
</script>

<template>
  <Teleport to="#app">
    <div v-if="ui.drag" class="ghost" :class="{ lands }" :style="{ left: `${ui.drag.x}px`, top: `${ui.drag.y}px` }" aria-hidden="true">
      <i v-if="ui.drag.preview" :style="ui.drag.preview" />
      <span v-else-if="asset.kind === 'palette'" class="colors"><i v-for="(color, n) in asset.colors" :key="n" :style="{ background: color }" /></span>
      <Thumb v-else-if="asset.kind === 'tile'" :tile="asset.tile" :size="160" />
      <Thumb v-else-if="asset.kind === 'image'" :source="{ type: 'image', assetId: asset.id }" :size="160" />
      <Thumb v-else-if="asset.kind === 'patch'" :source="asset.layer" :ratio="asset.layer.w / asset.layer.h" :size="200" />
      <Thumb v-else :design="asset.design" :size="240" />
    </div>
  </Teleport>
</template>

<style scoped>
.ghost { position: fixed; z-index: 40; inline-size: 7rem; block-size: 4.6rem; translate: -50% -50%; rotate: -4deg; border-radius: 0.9rem; pointer-events: none; opacity: 0.86; filter: drop-shadow(0 12px 20px rgb(14 28 60 / 40%)); transition: rotate 160ms, opacity 160ms; }
.ghost.lands { rotate: 0deg; opacity: 1; }
.ghost > i { display: block; block-size: 100%; border-radius: inherit; }
.ghost :deep(canvas) { object-fit: contain; border-radius: 0.6rem; }
.colors { display: flex; block-size: 2.4rem; border-radius: 0.8rem; overflow: clip; }
.colors i { flex: 1; }
</style>
