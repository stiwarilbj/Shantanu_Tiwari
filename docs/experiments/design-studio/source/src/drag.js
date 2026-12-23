import { useStudio } from './stores/studio.js'
import { useUi } from './stores/ui.js'

let stageToDesign = null
export const setStage = convert => { stageToDesign = convert }

/** What each asset does when it is clicked, or dropped at a point on the stage. */
export function applyAsset(asset, at) {
  const studio = useStudio()
  if (asset.kind !== 'palette') studio.tileView = null
  if (asset.kind === 'style') studio.addStyle(asset.id, at)
  else if (asset.kind === 'mosaic') studio.addMosaic(at)
  else if (asset.kind === 'pattern') studio.addPattern(asset.id, asset.variant, at)
  else if (asset.kind === 'palette') studio.applyPalette(asset.colors, `Palette: ${asset.name}`)
  else studio.place(asset, at)
}

/**
 * Drag an asset with a mouse, pen, or finger. `axis` is the direction the asset's list scrolls in,
 * so a swipe along it still scrolls while a pull across it picks the asset up. Use null for no scrolling.
 */
export function startAssetDrag(event, asset, { axis = 'y', preview } = {}) {
  if (event.button !== 0) return
  const ui = useUi()
  const studio = useStudio()
  const start = { x: event.clientX, y: event.clientY }
  const source = event.currentTarget
  let dragging = false
  let hoverTimer
  let hovered = null

  const targetAt = (x, y) => document.elementFromPoint(x, y)?.closest('[data-drop]')?.dataset.drop ?? null
  const move = next => {
    if (next.pointerId !== event.pointerId) return
    const dx = next.clientX - start.x
    const dy = next.clientY - start.y
    if (!dragging) {
      if (Math.hypot(dx, dy) < 8) return
      if (next.pointerType === 'touch' && axis && (axis === 'y' ? Math.abs(dy) > Math.abs(dx) : Math.abs(dx) > Math.abs(dy))) return stop()
      dragging = true
      source.setPointerCapture?.(event.pointerId)
    }
    next.preventDefault()
    const target = targetAt(next.clientX, next.clientY)
    ui.drag = { asset, preview, x: next.clientX, y: next.clientY, target }
    if (target !== hovered) {
      hovered = target
      clearTimeout(hoverTimer)
      // Rest over the Canvas button for a moment and the canvas opens under the asset.
      if (target?.startsWith('mode-')) hoverTimer = setTimeout(() => studio.setMode(target.slice(5)), 450)
    }
  }
  const stop = () => {
    clearTimeout(hoverTimer)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', stop)
    window.removeEventListener('pointerdown', second, true)
    window.removeEventListener('keydown', cancel, true)
    ui.drag = null
  }
  // A second finger is the start of a pinch, so let go of the asset.
  const second = next => { if (next.pointerType === 'touch' && next.pointerId !== event.pointerId) stop() }
  const cancel = key => {
    if (key.key !== 'Escape' || !dragging) return
    key.preventDefault()
    key.stopPropagation()
    stop()
  }
  const up = next => {
    if (next.pointerId !== event.pointerId) return
    const target = dragging ? targetAt(next.clientX, next.clientY) : null
    const wasDragging = dragging
    stop()
    if (!wasDragging) return
    // The click that follows a drag shouldn't also add the asset.
    const swallow = click => { click.preventDefault(); click.stopImmediatePropagation() }
    source.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => source.removeEventListener('click', swallow, { capture: true }), 0)
    if (target === 'mix-a' || target === 'mix-b') window.dispatchEvent(new CustomEvent('mix-drop', { detail: { slot: target.slice(4), asset } }))
    else if (target === 'stage') applyAsset(asset, studio.mode === 'canvas' ? stageToDesign?.(next.clientX, next.clientY) : undefined)
    else if (target === 'mode-canvas') { studio.setMode('canvas'); applyAsset(asset) }
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', stop)
  window.addEventListener('pointerdown', second, true)
  window.addEventListener('keydown', cancel, true)
}
