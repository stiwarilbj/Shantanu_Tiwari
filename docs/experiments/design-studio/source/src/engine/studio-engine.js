import { Compositor, createCanvas } from './compositor.js'
import { StyleRenderer } from './gl.js'

// One graphics context serves the whole page: the stage, thumbnails, and exports take turns.
export const renderer = new StyleRenderer()
export const images = new Map()
export const createCompositor = () => new Compositor(renderer, images)

const queue = []
let running = false
let heldUntil = 0
/** Thumbnails can wait a moment while someone is scrolling or dragging. */
export const holdThumbnails = (ms = 160) => { heldUntil = performance.now() + ms }

function work() {
  const started = performance.now()
  while (queue.length && started >= heldUntil && performance.now() - started < 12) {
    const job = queue.shift()
    if (!job.cancelled) job.run()
  }
  if (queue.length) requestAnimationFrame(work)
  else running = false
}

/** Draw thumbnails a few at a time so the page stays responsive. Returns a function that cancels the job. */
export function whenIdle(run) {
  const job = { run, cancelled: false }
  queue.push(job)
  if (!running) {
    running = true
    requestAnimationFrame(work)
  }
  return () => { job.cancelled = true }
}

/** Get a style ready when someone points at it, so adding it doesn't make the page stop. */
export function prepareStyle(id, tries = 60) {
  whenIdle(() => {
    try {
      if (!renderer.prepare(id) && tries) setTimeout(prepareStyle, 50, id, tries - 1)
    } catch { /* The canvas reports a style that can't be drawn. */ }
  })
}

const thumbs = new Map()
/** A small picture of a design, remembered until 160 newer ones push it out. */
export function thumbnail(design, longest) {
  const key = `${longest}${JSON.stringify([design.layers, design.palette, design.seed, design.light, design.nodes, design.finishing, design.background, design.backgroundOpacity, design.width, design.height])}`
  const ready = thumbs.get(key)
  if (ready) return ready
  const scale = longest / Math.max(design.width, design.height)
  const canvas = createCompositor().render(design, { width: design.width * scale, height: design.height * scale })
  thumbs.set(key, canvas)
  if (thumbs.size > 160) thumbs.delete(thumbs.keys().next().value)
  return canvas
}
export const clearThumbnails = () => thumbs.clear()
export const copyCanvas = (source, target) => {
  target.width = source.width
  target.height = source.height
  target.getContext('2d').drawImage(source, 0, 0)
}
export { createCanvas }
