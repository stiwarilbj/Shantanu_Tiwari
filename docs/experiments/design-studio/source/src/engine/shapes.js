import { blob, ellipse, n, polar, rect } from './paths.js'
import { createRandom } from './random.js'

export const maskShapes = [
  ['none', 'Rectangle'],
  ['circle', 'Circle'],
  ['squircle', 'Squircle'],
  ['arch', 'Arch'],
  ['blob', 'Blob'],
]

/** Path data for a layer's outline, filling a width by height box. */
export function maskPath(mask, w, h, seed = '') {
  if (mask === 'circle') return ellipse(w / 2, h / 2, w / 2, h / 2)
  if (mask === 'squircle') {
    const points = Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * Math.PI * 2
      const curve = v => Math.sign(v) * Math.abs(v) ** 0.44
      return `${n(w / 2 + (w / 2) * curve(Math.cos(a)))} ${n(h / 2 + (h / 2) * curve(Math.sin(a)))}`
    })
    return `M${points.join('L')}Z`
  }
  if (mask === 'arch') {
    const r = Math.min(w / 2, h)
    return `M0 ${n(h)}V${n(r)}A${n(w / 2)} ${n(r)} 0 0 1 ${n(w)} ${n(r)}V${n(h)}Z`
  }
  if (mask === 'blob') {
    const random = createRandom('blob', seed)
    const count = 7
    const points = Array.from({ length: count }, (_, i) =>
      polar(0.5, 0.5, random.range(0.36, 0.49), (i * 360) / count + random.range(-12, 12)))
    return blob(points.map(([x, y]) => [x * w, y * h]))
  }
  return rect(0, 0, w, h)
}
