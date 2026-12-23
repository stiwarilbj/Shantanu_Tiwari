/**
 * Follow one pointer until it lifts. A second finger means a pinch rather than a drag, so it ends the
 * drag with `cancel` instead of `end`.
 */
export function followPointer(event, target, { move, end, cancel }) {
  const { pointerId } = event
  target.setPointerCapture(pointerId)
  const own = run => next => { if (next.pointerId === pointerId) run(next) }
  const moved = own(move)
  const lifted = own(() => { stop(); end?.() })
  const second = next => {
    if (next.pointerType !== 'touch' || next.pointerId === pointerId) return
    stop()
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId)
    cancel?.()
  }
  function stop() {
    target.removeEventListener('pointermove', moved)
    target.removeEventListener('lostpointercapture', lifted)
    window.removeEventListener('pointerdown', second, true)
  }
  target.addEventListener('pointermove', moved)
  target.addEventListener('lostpointercapture', lifted)
  window.addEventListener('pointerdown', second, true)
}
