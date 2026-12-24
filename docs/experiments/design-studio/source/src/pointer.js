/**
 * Follow one pointer until it lifts. Escape ends the drag with `cancel` instead of `end`, and so does a
 * second finger, which means a pinch.
 */
export function followPointer(event, target, { move, end, cancel }) {
  const { pointerId } = event
  target.setPointerCapture(pointerId)
  const own = run => next => { if (next.pointerId === pointerId) run(next) }
  const moved = own(move)
  const lifted = own(() => { stop(); end?.() })
  const letGo = () => {
    stop()
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId)
    cancel?.()
  }
  const second = next => { if (next.pointerType === 'touch' && next.pointerId !== pointerId) letGo() }
  const escape = key => {
    if (key.key !== 'Escape') return
    key.preventDefault()
    key.stopPropagation()
    letGo()
  }
  function stop() {
    target.removeEventListener('pointermove', moved)
    target.removeEventListener('lostpointercapture', lifted)
    window.removeEventListener('pointerdown', second, true)
    window.removeEventListener('keydown', escape, true)
  }
  target.addEventListener('pointermove', moved)
  target.addEventListener('lostpointercapture', lifted)
  window.addEventListener('pointerdown', second, true)
  window.addEventListener('keydown', escape, true)
}
