<script setup>
import { GripVertical } from 'lucide-vue-next'
import { onBeforeUnmount, ref, watch } from 'vue'
import { startAssetDrag } from '../drag.js'

// A scrolling wall of cards to click or drag. The styles and the patterns both use it.
const props = defineProps({
  label: { type: String, required: true },
  groupLabel: { type: String, required: true },
  group: { type: String, required: true },
  // [id, name] pairs
  groups: { type: Array, required: true },
  items: { type: Array, required: true },
  pressed: { type: Function, default: () => undefined },
})
// `aim` comes just before a card is likely to be used.
const emit = defineEmits(['use', 'aim', 'update:group'])
let resting
/** Passing over a card on the way to another one doesn't count. */
function point(item) {
  clearTimeout(resting)
  resting = setTimeout(emit, 80, 'aim', item)
}
const pass = () => clearTimeout(resting)
onBeforeUnmount(pass)
const strip = ref(null)
watch(() => props.group, () => strip.value?.scrollTo({ top: 0 }))
</script>

<template>
  <section class="dock" :aria-label="label">
    <div class="library-head">
      <slot name="head" />
      <select :value="group" :aria-label="groupLabel" @change="$emit('update:group', $event.target.value)">
        <option v-for="[id, name] in groups" :key="id" :value="id">{{ name }}</option>
      </select>
    </div>
    <div ref="strip" class="strip scroll fades">
      <button
        v-for="item in items" :key="item.id" type="button" class="style" :aria-pressed="pressed(item)" :title="item.name"
        @pointerenter="point(item)" @pointerleave="pass" @focus="point(item)" @blur="pass"
        @pointerdown="$emit('aim', item), startAssetDrag($event, item, { preview: item.picture })" @click="$emit('use', item)">
        <slot name="picture" :item="item" />
        <span>{{ item.name }}</span>
        <span class="grip" @pointerdown.stop="startAssetDrag($event, item, { axis: null, preview: item.picture })"><GripVertical :size="17" /></span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.dock { display: flex; flex: 1; min-block-size: 0; flex-direction: column; gap: 0.65rem; margin-block-start: 0.85rem; }
.library-head { display: grid; gap: 0.65rem; }
.strip { flex: 1; display: grid; align-content: start; align-items: start; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.9rem 0.65rem; margin: 0 -0.45rem; padding: 0.36rem 0.45rem 1rem; }
.style { position: relative; display: grid; align-items: center; gap: 0.45rem; padding: 0; border: 0; border-radius: 0.85rem; color: var(--ink); background: transparent; font-size: 0.76rem; line-height: 1.18; font-weight: 560; cursor: grab; touch-action: pan-y; }
.style > :deep(.card-picture) { display: block; aspect-ratio: 8 / 5; border-radius: 0.75rem; box-shadow: 0 3px 10px rgb(24 52 104 / 14%); overflow: clip; transition: translate 180ms; }
.style:hover > :deep(.card-picture) { translate: 0 -3px; }
.style[aria-pressed="true"] > :deep(.card-picture) { box-shadow: 0 0 0 2.5px var(--accent); }
.dock :deep(.grip) { display: none; position: absolute; top: 0.22rem; right: 0.22rem; place-items: center; background: rgb(255 255 255 / 88%); border-radius: 0.55rem; padding: 0.35rem; touch-action: none; }
@media (pointer: coarse) { .dock :deep(.grip) { display: grid; } }
@container studio (width < 600px) or ((width < 760px) and (orientation: portrait)) {
  .dock { margin-block-start: 0.4rem; gap: 0.25rem; }
  .library-head { display: flex; gap: 0.5rem; }
  .library-head > :deep(*) { flex: 1; min-inline-size: 0; font-size: 0.75rem; }
  .strip { grid-template-columns: repeat(auto-fit, minmax(5rem, 1fr)); margin: 0; gap: 0.6rem; }
  .style { font-size: 0.7rem; }
}
</style>
