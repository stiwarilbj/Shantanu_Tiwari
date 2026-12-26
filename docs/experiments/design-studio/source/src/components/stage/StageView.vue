<script setup>
import { useElementSize, usePreferredReducedMotion } from '@vueuse/core'
import { Crop, Scissors, SquareDashed } from 'lucide-vue-next'
import { computed, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { carry, layerAsset } from '../../drag.js'
import { LOOP_SECONDS } from '../../engine/motion.js'
import { hitLayer, rotatedBounds, snapMove } from '../../engine/snapping.js'
import { createCanvas, createCompositor, holdThumbnails, renderer } from '../../engine/studio-engine.js'
import { editText, textHeight } from '../../engine/text.js'
import { followPointer } from '../../pointer.js'
import { EDGE, INSPECTOR, PHONE_STRIP, PHONE_TOP, rem, STRIP, TOP, TRAY } from '../../room.js'
import { useStudio } from '../../stores/studio.js'
import { useUi } from '../../stores/ui.js'
import LightOrb from './LightOrb.vue'
import MeshNodes from './MeshNodes.vue'
import SafeZones from './SafeZones.vue'
import SelectionBox from './SelectionBox.vue'

const props = defineProps({ design: { type: Object, required: true }, editable: Boolean, label: { type: String, required: true } })
const studio = useStudio()
const ui = useUi()
const root = ref(null)
const frame = ref(null)
const main = ref(null)
const before = ref(null)
const ambient = ref(null)
const failed = ref('')
const pan = ref({ x: 0, y: 0 })
const zoomed = computed(() => !studio.gridDesign && ui.zoom > 1.02)
const region = ref(null)
const settling = ref(false)
let settleTimer
const { width: rootWidth, height: rootHeight } = useElementSize(root)
const reducedMotion = usePreferredReducedMotion()
const compositor = createCompositor()
const beforeCompositor = createCompositor()

const area = computed(() => {
  const unit = rem()
  const gap = ui.compact ? 0.6 : 1
  const side = (open, size) => (open && !ui.compact ? size + EDGE : 0)
  return {
    unit,
    gap: gap * unit,
    left: (side(ui.panels.tray, TRAY) + gap) * unit,
    right: ((ui.compact ? 0.5 + PHONE_STRIP : side(ui.panels.inspector, INSPECTOR) + EDGE + STRIP) + gap) * unit,
    top: (ui.compact ? PHONE_TOP : TOP) * unit,
    bottom: ui.sheetHeight + gap * unit,
  }
})
const box = computed(() => {
  const w = Math.max(80, rootWidth.value - area.value.left - area.value.right)
  const h = Math.max(80, rootHeight.value - area.value.top - area.value.bottom)
  const scale = Math.min(w / props.design.width, h / props.design.height) * (studio.gridDesign ? 1 : ui.zoom)
  const width = props.design.width * scale
  const height = props.design.height * scale
  const center = { x: area.value.left + w / 2, y: area.value.top + h / 2 }
  // Every edge can be brought into the clear area, and no further, so the artwork never gets lost.
  const reach = zoomed.value ? { x: Math.max(0, (width - w) / 2) + 40, y: Math.max(0, (height - h) / 2) + 40 } : { x: 0, y: 0 }
  const x = Math.min(reach.x, Math.max(-reach.x, pan.value.x))
  const y = Math.min(reach.y, Math.max(-reach.y, pan.value.y))
  return { scale, width, height, center, pan: { x, y }, left: center.x + x - width / 2, top: center.y + y - height / 2 }
})
const frameStyle = computed(() => ({ left: `${box.value.left}px`, top: `${box.value.top}px`, width: `${box.value.width}px`, height: `${box.value.height}px` }))
const pixels = computed(() => {
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const cap = Math.min(1, 1800 / Math.max(box.value.width * ratio, box.value.height * ratio))
  return { width: Math.round(box.value.width * ratio * cap), height: Math.round(box.value.height * ratio * cap) }
})
const moving = computed(() => !studio.editingTiles && props.design.motion.on)
const hasMesh = computed(() => props.design.layers.some(layer => layer.visible && layer.opacity > 0 && layer.style === 'mesh-gradients'))
const lit = computed(() => props.design.layers.some(layer => layer.visible && layer.opacity > 0 && ['style', 'mix'].includes(layer.type)))
const selection = computed(() => (props.editable ? studio.selectedLayers : []))
// The layer a dragged color would change
const aimed = computed(() => ui.drag?.layer && !studio.gridDesign && props.design.layers.find(layer => layer.id === ui.drag.layer))

// ---- The room behind the panels --------------------------------------------------------------
/** Whether anything on or around the canvas reaches under a panel. Otherwise there is only the soft glow back there. */
const underPanels = computed(() => {
  if (settling.value || failed.value || ui.compare.on || ui.tool === 'cut') return true
  const { unit, gap } = area.value
  const { left, top, width, height, scale } = box.value
  const inside = {
    left: area.value.left - gap, right: rootWidth.value - area.value.right + gap,
    top: area.value.top - gap / 2, bottom: rootHeight.value - ui.sheetHeight,
  }
  const out = (x, y, w, h = w) => x - w < inside.left || x + w > inside.right || y - h < inside.top || y + h > inside.bottom
  if (out(left + width / 2, top + height / 2, width / 2, height / 2)) return true
  const at = (x, y) => [left + x * width, top + y * height]
  if (ui.panels.inspector && ui.showLight && lit.value && out(...at(props.design.light.x, props.design.light.y), 2.2 * unit)) return true
  if (ui.panels.inspector && ui.showNodes && hasMesh.value && props.design.nodes.some(node => out(...at(node.x, node.y), unit))) return true
  if (ui.guides.length && out(left + width / 2, top + height / 2, width / 2 + 1.5 * unit, height / 2 + 1.5 * unit)) return true
  return [...selection.value, aimed.value].some(layer => {
    if (!layer || layer.fill) return false
    const { x, y, w, h } = rotatedBounds(layer)
    // Small layers have their handles further out, and the handle that turns a layer sits above it.
    const handles = 0.6 * unit + Math.max(0, (44 - Math.min(layer.w, layer.h) * scale) / 2)
    if (out(left + x * scale, top + y * scale, (w * scale) / 2 + handles, (h * scale) / 2 + handles)) return true
    const angle = (layer.rotation * Math.PI) / 180
    const reach = (layer.h * scale) / 2 + handles + 1.6 * unit
    return selection.value.length === 1 && out(left + x * scale + Math.sin(angle) * reach, top + y * scale - Math.cos(angle) * reach, 0.8 * unit)
  })
})
watch(underPanels, under => { ui.plainRoom = !under }, { immediate: true })
onBeforeUnmount(() => { ui.plainRoom = false })

// ---- Drawing -----------------------------------------------------------------------------
let request = 0
let phase = 0
let last = 0
let finished = -Infinity
let sharpen
let settled = false
// A picture that is being drawn a part at a time
let unfinished = false
// How many pixels of each style this device can draw in one frame, and how long the slow frames of a full picture have taken so far
const room = new Map()
const roomFor = kind => room.get(kind) ?? 1.5e5
let slow = 0
// The share of full detail this device can draw while things move
let quality = 1
// Set while it can't keep up, so the moving picture gets one pixel for each point on screen instead of up to four
let behind = false
// How many pixels wide each point on screen is
let density = 1
// The size the picture is drawn at, and the design it was drawn for
let size = null
let shape = ''
const pointer = { x: 0, y: 0, tx: 0, ty: 0 }

function draw(now) {
  request = 0
  clearTimeout(sharpen)
  if (!main.value || !rootWidth.value) return
  const gap = now - last
  if (moving.value) {
    phase = (phase + (Math.min(gap, 200) / 1000 / LOOP_SECONDS) * props.design.motion.speed) % 1
    pointer.x += (pointer.tx - pointer.x) * 0.12
    pointer.y += (pointer.ty - pointer.y) * 0.12
  }
  // One change is drawn in full detail. A run of them, such as a drag, only gets the detail this device can keep up with.
  const rushed = moving.value || (!settled && now - finished < REST)
  const { id, width, height } = props.design
  // Another design changes the shape of the frame too, so its picture has to arrive with it, all at once.
  const swapped = shape !== `${id} ${width} ${height}`
  if (swapped) {
    shape = `${id} ${width} ${height}`
    size = pixels.value
  }
  density = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, size.width / box.value.width))
  behind = rushed && quality < (behind ? 0.9 : 0.5)
  const detail = rushed ? Math.max(LOWEST / density, Math.round(quality * 8) / 8) : 1
  last = now
  const canvas = main.value
  try {
    const picture = compositor.render(toRaw(props.design), {
      ...size,
      phase: moving.value ? phase : 0,
      pointer: moving.value ? [pointer.x, pointer.y] : [0, 0],
      quality: detail,
      share: behind ? 1 / density : 1,
      reuse: true,
      budget: rushed || swapped ? undefined : roomFor,
    })
    unfinished = !picture
    if (unfinished) {
      // The last picture stays up until this one is whole.
      settled = true
      holdThumbnails(40)
      requestAnimationFrame(next => count(next - now))
      return schedule()
    }
    if (canvas.width !== picture.width || canvas.height !== picture.height) Object.assign(canvas, { width: picture.width, height: picture.height })
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(picture, 0, 0)
    canvas.dataset.detail = size.width === pixels.value.width && size.height === pixels.value.height ? detail : 'stretched'
    if (!rushed || now - glowed > 120) {
      glowed = now
      paintGlow(canvas)
    }
    failed.value = ''
  } catch (error) {
    failed.value = error.message
    unfinished = false
  }
  settled = false
  finished = performance.now()
  requestAnimationFrame(next => {
    finished = Math.max(finished, next)
    if (rushed) pace(next - now)
    else {
      count(next - now)
      if (slow) quality = Math.min(quality, Math.max(0.4, Math.sqrt(28 / slow)))
    }
    slow = 0
  })
  if (moving.value) schedule()
  else if (rushed) {
    sharpen = setTimeout(() => { settled = true; schedule() }, REST)
    holdThumbnails()
  }
}
// How long things have to hold still before they are drawn in full detail again
const REST = 160
// The least detail to draw with, as a share of the points on screen. A sharp screen has more pixels, not more room to fall behind.
const LOWEST = 0.25
/** Drawing time follows the number of pixels, so aim straight for the detail that fits, then creep back up. */
function pace(gap) {
  if (gap > 40 && gap < 4000) quality = Math.max(LOWEST / density, quality * Math.max(0.4, Math.sqrt(28 / gap)))
  else if (gap < 21) quality = Math.min(1, quality * 1.03)
}
/**
 * A full picture is spread over as many frames as this device needs, so the page never stops answering.
 * Nothing is moving by then, so each frame can take a little longer, which gets the sharp picture done sooner.
 */
function count(gap) {
  if (gap > 4000) return
  if (gap > 40) slow += gap
  const { used, kinds } = compositor.turn
  // When little was drawn, the time went to something else.
  if (used < 0.25) return
  const change = gap > 60 ? Math.max(0.1, 45 / gap) * Math.min(1, used) : gap < 35 ? 2 : 1
  for (const kind of kinds) room.set(kind, Math.min(1e7, Math.max(4e4, roomFor(kind) * change)))
}

// The room picks up the artwork's colors. Shrinking the picture and growing it in steps blurs it once, for almost nothing.
// A CSS blur this large has to be worked out again whenever anything on the page moves.
let glowed = 0
const steps = [createCanvas(1, 1), createCanvas(1, 1), createCanvas(1, 1)]
function paintGlow(picture) {
  // The first step is about one pixel for every 130 on screen, so the glow is equally soft on a phone and a wide monitor.
  const size = [rootWidth.value, rootHeight.value].map(length => Math.max(3, Math.round((length * 1.24) / 130)))
  let from = picture
  ;[...steps, ambient.value].forEach((canvas, i) => {
    const [width, height] = size.map(length => length * 2 ** i)
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.clearRect(0, 0, width, height)
    ctx.drawImage(from, 0, 0, width, height)
    from = canvas
  })
}
function schedule() {
  if (!request) request = requestAnimationFrame(draw)
}
function changed() {
  // A change that lands on a half-drawn picture is one of a run, so it gets drawn in one go.
  if (unfinished) finished = performance.now()
  settled = false
  if (main.value) main.value.dataset.detail = 'waiting'
  schedule()
}
watch([() => props.design, moving, () => studio.revision], changed, { deep: true })
// While the canvas grows, shrinks, or slides, the page stretches the picture it has. It's drawn at its new size once that stops.
let resize
function fit() {
  // A drag that is under way comes first.
  if (settling.value || (!moving.value && performance.now() - finished < REST)) return waitToFit()
  size = pixels.value
  settled = true
  schedule()
}
function waitToFit() {
  clearTimeout(resize)
  resize = setTimeout(fit, REST)
}
watch(() => `${pixels.value.width} ${pixels.value.height}`, () => {
  if (!shape) return changed()
  main.value.dataset.detail = 'stretched'
  waitToFit()
})
onMounted(() => {
  schedule()
  document.fonts.addEventListener('loadingdone', fontsReady)
  root.value.addEventListener('wheel', wheel, { passive: false })
})
onBeforeUnmount(() => {
  cancelAnimationFrame(request)
  clearTimeout(sharpen)
  clearTimeout(resize)
  document.fonts.removeEventListener('loadingdone', fontsReady)
})
function fontsReady() {
  // A new font can wrap words differently from the one that stood in for it.
  for (const layer of props.design.layers) if (layer.type === 'text' && layer.h < textHeight(layer.text, layer.w)) editText(layer)
  compositor.clear()
  changed()
}
renderer.onRestored = () => { compositor.clear(); changed() }

// ---- Before and after ----------------------------------------------------------------------
const earlier = computed(() => {
  if (!ui.compare.on) return null
  const entry = studio.history[Math.min(ui.compare.step, studio.history.length - 1)]
  return entry ? JSON.parse(entry.state).docs[studio.mode] : null
})
watch([earlier, pixels, before], () => {
  if (!earlier.value || !before.value) return
  const scale = Math.min(pixels.value.width / earlier.value.width, pixels.value.height / earlier.value.height)
  const picture = beforeCompositor.render(earlier.value, { width: earlier.value.width * scale, height: earlier.value.height * scale })
  Object.assign(before.value, { width: pixels.value.width, height: pixels.value.height })
  const ctx = before.value.getContext('2d')
  ctx.fillStyle = '#dfe6f0'
  ctx.fillRect(0, 0, before.value.width, before.value.height)
  ctx.drawImage(picture, (before.value.width - picture.width) / 2, (before.value.height - picture.height) / 2)
}, { flush: 'post' })
function dragDivider(event) {
  followPointer(event, event.currentTarget, { move(next) {
    const bounds = frame.value.getBoundingClientRect()
    ui.compare.at = Math.min(0.98, Math.max(0.02, (next.clientX - bounds.left) / bounds.width))
  } })
}

// ---- Pointer work ----------------------------------------------------------------------------
function toDesign(clientX, clientY) {
  const bounds = frame.value.getBoundingClientRect()
  return { x: ((clientX - bounds.left) / bounds.width) * props.design.width, y: ((clientY - bounds.top) / bounds.height) * props.design.height }
}
function wheel(event) {
  if (event.target.closest('[data-panel]')) return
  event.preventDefault()
  const spot = { x: event.clientX, y: event.clientY }
  if (event.ctrlKey || event.metaKey) zoomAt(ui.zoom * Math.exp(-event.deltaY * 0.0045), spot)
  else if (zoomed.value) panBy(-event.deltaX, -event.deltaY)
}
function panBy(x, y) {
  pan.value = { x: box.value.pan.x + x, y: box.value.pan.y + y }
  pan.value = box.value.pan
}
let aiming = false
/** Zoom so the artwork under `from` ends up under `to`, which is the same spot unless two fingers moved. */
function zoomAt(zoom, from, to = from) {
  if (studio.gridDesign) return
  const next = Math.min(6, Math.max(0.3, zoom))
  const k = next / ui.zoom
  const bounds = root.value.getBoundingClientRect()
  const { center, pan: now } = box.value
  const middle = { x: bounds.left + center.x, y: bounds.top + center.y }
  aiming = true
  ui.zoom = next
  aiming = false
  pan.value = { x: to.x - middle.x - (from.x - middle.x - now.x) * k, y: to.y - middle.y - (from.y - middle.y - now.y) * k }
  pan.value = box.value.pan
}
// The zoom buttons keep the middle of the view where it is.
watch(() => ui.zoom, (zoom, old) => {
  if (aiming) return
  pan.value = zoom > 1.02 ? { x: (pan.value.x * zoom) / old, y: (pan.value.y * zoom) / old } : { x: 0, y: 0 }
}, { flush: 'sync' })
watch(() => [area.value.left, area.value.right, area.value.bottom, props.design.id, props.design.width, props.design.height], () => {
  settling.value = true
  clearTimeout(settleTimer)
  settleTimer = setTimeout(() => { settling.value = false }, 420)
})
function hover(event) {
  if (!moving.value || reducedMotion.value === 'reduce' || event.pointerType === 'touch') return
  const bounds = root.value.getBoundingClientRect()
  pointer.tx = ((event.clientX - bounds.left) / bounds.width) * 2 - 1
  pointer.ty = ((event.clientY - bounds.top) / bounds.height) * 2 - 1
}

const touches = new Map()
/** Two fingers always zoom and move the view, whatever is under them. */
function countTouch(event) {
  if (event.pointerType !== 'touch') return
  if (event.isPrimary) touches.clear()
  touches.set(event.pointerId, event)
  if (touches.size < 2) return
  event.stopPropagation()
  if (touches.size === 2) startPinch()
}
function press(event) {
  if (event.button !== 0) return
  const start = toDesign(event.clientX, event.clientY)
  if (ui.tool === 'cut') return drawRegion(event, start)
  // Poster tiles are buttons with their own clicks and drags.
  if (!props.editable) return event.target.closest('button') ? undefined : moveView(event)
  const hit = [...props.design.layers].reverse().find(layer => layer.visible && layer.opacity > 0 && !layer.locked && hitLayer(layer, start.x, start.y))
  const extend = event.shiftKey || event.metaKey || event.ctrlKey
  if (!hit) {
    studio.select(null)
    return moveView(event)
  }
  if (extend || !studio.selected.includes(hit.id)) studio.select(hit.id, extend)
  const layers = studio.selectedLayers.filter(layer => !layer.fill && !layer.locked)
  // A layer that fills the canvas can't be dragged, so dragging it moves the view.
  if (!layers.some(layer => layer.id === hit.id)) return moveView(event)
  const origins = layers.map(layer => ({ layer, x: layer.x, y: layer.y }))
  const lead = origins.find(({ layer }) => layer.id === hit.id)
  const others = props.design.layers.filter(layer => layer.visible && layer.opacity > 0 && !layer.fill && !studio.selected.includes(layer.id))
  let moved = false
  // While the canvas moves the layer, the trash, Assets tab, and mixer can still catch it.
  let carried = null
  let pointer = event
  const goBack = () => { for (const { layer, x, y } of origins) Object.assign(layer, { x, y }) }
  track(event, (now, next) => {
    pointer = next
    let dx = now.x - start.x
    let dy = now.y - start.y
    if (!moved && Math.hypot(dx, dy) * box.value.scale < 4) return
    moved = true
    carried ??= carry(layerAsset(lead.layer, { ids: layers.map(layer => layer.id), held: true }))
    carried.look(next.clientX, next.clientY)
    if (next.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0)
    ui.guides = []
    if (ui.snapping && !next.altKey) {
      const snapped = snapMove({ ...toRaw(lead.layer), x: lead.x + dx, y: lead.y + dy }, others, props.design, 7 / box.value.scale)
      dx = snapped.x - lead.x
      dy = snapped.y - lead.y
      ui.guides = snapped.guides
    }
    for (const { layer, x, y } of origins) Object.assign(layer, { x: x + dx, y: y + dy })
  }, () => {
    ui.guides = []
    if (!moved || carried.drop(pointer.clientX, pointer.clientY, goBack)) return
    studio.record(layers.length > 1 ? 'Move layers' : 'Move layer')
  }, () => {
    ui.guides = []
    carried?.stop()
    goBack()
  })
}
function track(event, onMove, end, cancel) {
  followPointer(event, root.value, { move: next => onMove(toDesign(next.clientX, next.clientY), next), end, cancel })
}
function moveView(event) {
  if (!zoomed.value) return
  let last = event
  followPointer(event, root.value, { move(next) {
    panBy(next.clientX - last.clientX, next.clientY - last.clientY)
    last = next
  } })
}
function startPinch() {
  const fingers = () => {
    const [a, b] = [...touches.values()]
    return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, spread: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) }
  }
  let last = fingers()
  const move = next => {
    if (touches.size !== 2 || !touches.has(next.pointerId)) return
    touches.set(next.pointerId, next)
    const now = fingers()
    zoomAt((ui.zoom * now.spread) / last.spread, last, now)
    last = now
  }
  const end = () => {
    if (touches.size > 1) return
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
}
// A pinch can start after the first finger has already moved.
function followTouch(event) { if (touches.has(event.pointerId)) touches.set(event.pointerId, event) }
function release(event) { touches.delete(event.pointerId) }

function drawRegion(event, start) {
  const previous = region.value
  const { width, height } = props.design
  const inside = point => ({ x: Math.min(width, Math.max(0, point.x)), y: Math.min(height, Math.max(0, point.y)) })
  const from = inside(start)
  track(event, now => {
    const to = inside(now)
    region.value = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y), done: false }
  }, () => {
    const { w, h } = region.value ?? { w: 0, h: 0 }
    // A click or a sliver isn't a new box, so the last one stays.
    if (w * box.value.scale < 12 || h * box.value.scale < 12) region.value = previous
    else region.value.done = true
  }, () => { region.value = previous })
}
watch([() => ui.tool, () => props.design.width, () => props.design.height], ([tool]) => {
  // A ready-made region means the tool also works from the keyboard.
  region.value = tool === 'cut'
    ? { x: props.design.width * 0.3, y: props.design.height * 0.3, w: props.design.width * 0.4, h: props.design.height * 0.4, done: true }
    : null
})
function nudgeRegion(event) {
  const step = props.design.width * (event.shiftKey ? 0.05 : 0.01)
  const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
  if (!by) return
  event.preventDefault()
  event.stopPropagation()
  const r = region.value
  if (event.altKey) {
    r.w = Math.min(props.design.width - r.x, Math.max(20, r.w + by[0]))
    r.h = Math.min(props.design.height - r.y, Math.max(20, r.h + by[1]))
  } else {
    r.x = Math.min(props.design.width - r.w, Math.max(0, r.x + by[0]))
    r.y = Math.min(props.design.height - r.h, Math.max(0, r.y + by[1]))
  }
}
function usePatch(place) {
  const patch = studio.cutPatch(region.value)
  ui.tool = 'move'
  if (place) studio.place(patch)
  else ui.toast('Patch saved to your tray')
}
function crop() {
  if (studio.cropLayer(region.value)) ui.tool = 'move'
  else ui.toast('Draw the box over the layer you selected, then crop it', 'bad')
}
const percent = (value, whole) => `${(value / whole) * 100}%`
const regionStyle = computed(() => region.value && {
  left: percent(region.value.x, props.design.width), top: percent(region.value.y, props.design.height),
  width: percent(region.value.w, props.design.width), height: percent(region.value.h, props.design.height),
})
// The buttons go under the box, or above it or inside it when it reaches too low.
const actionsAt = computed(() => {
  if (!region.value) return ''
  const { top, scale } = box.value
  if (top + (region.value.y + region.value.h) * scale + 64 < rootHeight.value - ui.sheetHeight) return ''
  return top + region.value.y * scale > area.value.top + 64 ? 'above' : 'inside'
})
defineExpose({ toDesign, frame })
</script>

<template>
  <div
    ref="root" class="stage" data-drop="stage" :class="{ cutting: ui.tool === 'cut', receiving: ui.drag && !ui.drag.asset.held, landing: ui.drag?.lands && ui.drag.target === 'stage' && !aimed }"
    @pointerdown.capture="countTouch" @pointerdown="press" @pointermove="hover" @pointermove.capture="followTouch" @pointerup.capture="release" @pointercancel.capture="release">
    <canvas ref="ambient" class="ambient" aria-hidden="true" />
    <div ref="frame" class="frame" :class="{ settling, transparent: !design.background || design.backgroundOpacity < 1 }" :style="frameStyle">
      <canvas ref="main" class="picture" role="img" :aria-label="label" />
      <template v-if="earlier">
        <canvas ref="before" class="picture before" aria-hidden="true" :style="{ clipPath: `inset(0 ${(1 - ui.compare.at) * 100}% 0 0)` }" />
        <span class="side-label left">Before</span>
        <span class="side-label right">Now</span>
        <button
          type="button" class="divider" role="slider" aria-label="Compare before and now" aria-valuemin="0" aria-valuemax="100"
          :aria-valuenow="Math.round(ui.compare.at * 100)" :style="{ left: `${ui.compare.at * 100}%` }"
          @pointerdown.stop="dragDivider"
          @keydown.left.prevent.stop="ui.compare.at = Math.max(0.02, ui.compare.at - 0.05)"
          @keydown.right.prevent.stop="ui.compare.at = Math.min(0.98, ui.compare.at + 0.05)"><i /></button>
      </template>
      <SafeZones v-if="!studio.gridDesign && ui.safeZone !== 'none'" :kind="ui.safeZone" />
      <slot />
      <template v-if="!earlier && !studio.editingTiles && ui.tool === 'move'">
        <SelectionBox v-for="layer in selection" :key="layer.id" :layer="layer" :design="design" :solo="selection.length === 1" :scale="box.scale" :to-design="toDesign" />
        <MeshNodes v-if="ui.panels.inspector && hasMesh && ui.showNodes" :design="design" :to-design="toDesign" />
        <LightOrb v-if="ui.panels.inspector && ui.showLight && lit" :design="design" :to-design="toDesign" />
      </template>
      <SelectionBox v-if="aimed" class="aimed" :layer="aimed" :design="design" :scale="box.scale" :to-design="toDesign" />
      <i v-for="guide in ui.guides" :key="`${guide.axis}${guide.at}`" class="guide" :class="guide.axis" :style="{ [guide.axis === 'x' ? 'left' : 'top']: percent(guide.at, guide.axis === 'x' ? design.width : design.height) }" />
      <div v-if="region" class="region" :style="regionStyle" tabindex="0" role="group" aria-label="Cut box. Arrow keys move it, Alt with arrow keys resizes it." @keydown="nudgeRegion">
        <div v-if="region.done" class="region-actions glass" :class="actionsAt" @pointerdown.stop>
          <button type="button" class="chip-button" @click="usePatch(true)"><Scissors :size="15" aria-hidden="true" /> Place on canvas</button>
          <button type="button" class="chip-button" @click="usePatch(false)"><SquareDashed :size="15" aria-hidden="true" /> Save patch</button>
          <button v-if="studio.layer && studio.layer.type !== 'mosaic' && studio.layer.type !== 'text'" type="button" class="chip-button" @click="crop"><Crop :size="15" aria-hidden="true" /> Crop layer</button>
        </div>
      </div>
    </div>
    <p v-if="failed" class="failure glass" role="alert">This design couldn’t be drawn. Undo the last change to get it back. ({{ failed }})</p>
  </div>
</template>

<style scoped>
.stage { position: absolute; inset: 0; overflow: clip; touch-action: none; user-select: none; -webkit-user-select: none; }
.ambient { position: absolute; inset: -12%; inline-size: 124%; block-size: 124%; opacity: 0.72; pointer-events: none; }
.stage::after { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 42%, rgb(255 255 255 / 34%), rgb(236 243 252 / 46%)); content: ""; pointer-events: none; }
.frame { position: absolute; z-index: 1; border-radius: 0.6rem; box-shadow: 0 0 0 1px rgb(14 30 70 / 7%), 0 2px 8px rgb(14 30 70 / 8%), 0 26px 60px -30px rgb(14 30 70 / 42%); }
.frame.transparent { background: repeating-conic-gradient(#dfe5ee 0 25%, #f7f9fc 0 50%) 0 0 / 1.1rem 1.1rem; }
.frame.settling { transition: left 380ms cubic-bezier(0.25, 0.9, 0.3, 1), top 380ms cubic-bezier(0.25, 0.9, 0.3, 1), width 380ms cubic-bezier(0.25, 0.9, 0.3, 1), height 380ms cubic-bezier(0.25, 0.9, 0.3, 1); }
.picture { position: absolute; inset: 0; inline-size: 100%; block-size: 100%; border-radius: inherit; pointer-events: none; }
.receiving .frame { outline: 3px solid white; outline-offset: 5px; }
.landing .frame { outline-color: var(--accent); }
.cutting { cursor: crosshair; }
.divider { position: absolute; z-index: 3; inset-block: 0; inline-size: 2.5rem; padding: 0; margin-inline-start: -1.25rem; border: 0; background: none; cursor: ew-resize; touch-action: none; }
.divider::before { position: absolute; inset: 0 auto; inset-inline-start: calc(50% - 1px); inline-size: 2px; background: white; box-shadow: 0 0 10px rgb(10 25 60 / 45%); content: ""; }
.divider i { position: absolute; inset: calc(50% - 1.1rem) auto auto calc(50% - 1.1rem); inline-size: 2.2rem; block-size: 2.2rem; border-radius: 50%; background: white; box-shadow: 0 4px 14px rgb(10 25 60 / 35%); }
.divider i::before { position: absolute; inset: 0; display: grid; place-items: center; color: var(--ink); font: 600 1rem/1 var(--ui); content: "‹ ›"; }
.side-label { position: absolute; z-index: 2; inset-block-start: 0.75rem; padding: 0.25rem 0.65rem; border-radius: 1rem; background: rgb(14 28 60 / 62%); color: white; font-size: 0.75rem; font-weight: 600; }
.side-label.left { inset-inline-start: 0.75rem; }
.side-label.right { inset-inline-end: 0.75rem; }
.guide { position: absolute; z-index: 4; background: #ff3d7f; pointer-events: none; }
.guide.x { inset-block: -1.5rem; inline-size: 1.5px; margin-inline-start: -0.75px; }
.guide.y { inset-inline: -1.5rem; block-size: 1.5px; margin-block-start: -0.75px; }
.region { position: absolute; z-index: 5; border-radius: 0.3rem; box-shadow: 0 0 0 2px white, 0 0 0 4px rgb(35 85 212 / 80%), 0 0 0 200vmax rgb(14 28 60 / 34%); clip-path: none; }
.region-actions { position: absolute; inset-block-start: calc(100% + 0.75rem); inset-inline-start: 50%; display: flex; gap: 0.35rem; padding: 0.4rem; border-radius: 1.4rem; translate: -50% 0; white-space: nowrap; cursor: default; }
.region-actions.above { inset-block: auto calc(100% + 0.75rem); }
.region-actions.inside { inset-block: auto 0.75rem; }
.failure { position: absolute; z-index: 6; inset: auto 1rem 9rem; inline-size: fit-content; max-inline-size: 30rem; margin-inline: auto; padding: 0.8rem 1.1rem; }
</style>
