<script setup>
import { Check, Copy, Download, Image, Link } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { colorNames, readableOn } from '../../engine/color.js'
import { imageIds } from '../../engine/design.js'
import { shareLink } from '../../engine/share.js'
import { copyPicture, copyText } from '../../export/clipboard.js'
import { slug, textBlob } from '../../export/files.js'
import { useJob } from '../../export/job.js'
import { aseFile, cssVariables, jsonTokens, paletteText, swatchCard, tailwindConfig, tailwindTheme } from '../../export/palette-files.js'
import { encode } from '../../export/raster.js'
import { glassCss, gradientCss, webBackground } from '../../export/snippets.js'
import { useUi } from '../../stores/ui.js'

const props = defineProps({ subject: { type: Object, required: true }, design: { type: Object, required: true } })
const ui = useUi()
const { job, run } = useJob()
const copied = ref('')
let timer
const names = computed(() => colorNames(props.design.palette))
const hasImages = computed(() => imageIds(props.design).length > 0)
async function copy(id, work, message) {
  try {
    await work()
    copied.value = id
    clearTimeout(timer)
    timer = setTimeout(() => { copied.value = '' }, 1600)
    ui.toast(message)
  } catch (error) {
    ui.toast(error.message, 'bad')
  }
}
const text = (id, write, message) => copy(id, () => copyText(write()), message)
const code = [
  ['gradient', 'CSS gradient', gradientCss], ['glass', 'CSS glass panel', glassCss], ['web', 'Moving web background', webBackground],
]
const colors = [
  ['css', 'CSS variables', cssVariables], ['theme', 'Tailwind 4 theme', tailwindTheme], ['tailwind', 'Tailwind 3 config', tailwindConfig], ['json', 'JSON tokens', jsonTokens],
]
const base = computed(() => slug(props.design.name))
const saveFile = id => run(async () => {
  if (id === 'ase') return { blob: new Blob([aseFile(props.design.palette, props.design.name)]), name: `${base.value}.ase` }
  if (id === 'card') return { blob: await encode(await swatchCard(props.design.palette, props.design.name), 'png'), name: `${base.value}-swatches.png` }
  const [file, write, type] = paletteText[id]
  return { blob: textBlob(write(props.design.palette), type), name: file }
})
</script>

<template>
  <div class="row">
    <button type="button" class="solid-button" @click="copy('image', () => copyPicture(subject, { width: Math.min(4096, subject.width), height: subject.height * Math.min(1, 4096 / subject.width), transparent: subject.alwaysClear }), 'Image copied')"><Check v-if="copied === 'image'" :size="17" /><Image v-else :size="17" aria-hidden="true" /> Copy image</button>
    <button type="button" class="solid-button" @click="text('link', () => shareLink(design), 'Link copied. It opens this exact design.')"><Check v-if="copied === 'link'" :size="17" /><Link v-else :size="17" aria-hidden="true" /> Copy share link</button>
  </div>
  <p class="field-hint">The link holds the seed, colors, and layers, so nothing is uploaded.{{ hasImages ? ' Your own images are too big for a link, so send a recipe to include them.' : '' }}</p>

  <section class="stack">
    <h3>Colors</h3>
    <div class="colors">
      <button v-for="(color, i) in design.palette" :key="i" type="button" :style="{ background: color, color: readableOn(color) }" :aria-label="`Copy ${color}, ${names[i]}`" @click="text(`hex-${i}`, () => color, `${color} copied`)">
        <Check v-if="copied === `hex-${i}`" :size="16" /><Copy v-else :size="14" aria-hidden="true" /><b>{{ color }}</b>
      </button>
    </div>
    <ul class="lines">
      <li v-for="[id, name, write] in colors" :key="id">
        <span>{{ name }}</span>
        <button type="button" class="chip-button" :aria-label="`Copy ${name}`" @click="text(id, () => write(design.palette), `${name} copied`)"><Check v-if="copied === id" :size="15" /><Copy v-else :size="15" aria-hidden="true" /> Copy</button>
        <button type="button" class="icon-button small" :aria-label="`Download ${name}`" @click="saveFile(id)"><Download :size="16" /></button>
      </li>
      <li><span>Adobe swatches (.ase)</span><button type="button" class="chip-button" :disabled="job.running" @click="saveFile('ase')"><Download :size="15" aria-hidden="true" /> Download</button></li>
      <li><span>Printable swatch card</span><button type="button" class="chip-button" :disabled="job.running" @click="saveFile('card')"><Download :size="15" aria-hidden="true" /> Download</button></li>
    </ul>
  </section>
  <section class="stack">
    <h3>Code</h3>
    <ul class="lines">
      <li v-for="[id, name, write] in code" :key="id"><span>{{ name }}</span><button type="button" class="chip-button" :aria-label="`Copy ${name}`" @click="text(id, () => write(design), `${name} copied`)"><Check v-if="copied === id" :size="15" /><Copy v-else :size="15" aria-hidden="true" /> Copy</button></li>
    </ul>
    <p class="field-hint">CSS can’t repeat the shaded styles exactly, so these use the design’s colors and layout.</p>
  </section>
</template>

<style scoped>
.row { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.colors { display: flex; border-radius: 1.1rem; overflow: clip; }
.colors button { flex: 1; display: grid; place-items: center; align-content: center; gap: 0.25rem; min-inline-size: 0; block-size: 4.2rem; padding: 0; border: 0; cursor: pointer; }
.colors b { font-size: 0.7rem; font-weight: 600; }
.lines { display: grid; gap: 0.3rem; margin: 0; padding: 0; list-style: none; }
.lines li { display: flex; align-items: center; gap: 0.35rem; min-block-size: 2.3rem; }
.lines span { flex: 1; }
</style>
