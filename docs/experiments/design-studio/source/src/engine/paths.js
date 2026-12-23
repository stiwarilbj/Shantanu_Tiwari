// Small helpers that write SVG path data. Canvas reads the same strings through Path2D.

export const n = value => String(Math.round(value * 100) / 100)
const point = ([x, y]) => `${n(x)} ${n(y)}`

export const polar = (cx, cy, r, degrees) => {
  const a = (degrees * Math.PI) / 180
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
}
export const polygon = points => `M${points.map(point).join('L')}Z`
export const line = (...points) => `M${points.map(point).join('L')}`
export const rect = (x, y, w, h) => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`
export const ellipse = (cx, cy, rx, ry = rx) =>
  `M${n(cx - rx)} ${n(cy)}a${n(rx)} ${n(ry)} 0 1 0 ${n(2 * rx)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-2 * rx)} 0Z`

export function roundRect(x, y, w, h, r) {
  const c = Math.min(r, w / 2, h / 2)
  return `M${n(x + c)} ${n(y)}h${n(w - 2 * c)}a${n(c)} ${n(c)} 0 0 1 ${n(c)} ${n(c)}v${n(h - 2 * c)}a${n(c)} ${n(c)} 0 0 1 ${n(-c)} ${n(c)}`
    + `h${n(2 * c - w)}a${n(c)} ${n(c)} 0 0 1 ${n(-c)} ${n(-c)}v${n(2 * c - h)}a${n(c)} ${n(c)} 0 0 1 ${n(c)} ${n(-c)}Z`
}

/** A pie slice from one angle to another, closed at the center. */
export function sector(cx, cy, r, from, to) {
  const large = Math.abs(to - from) > 180 ? 1 : 0
  return `M${n(cx)} ${n(cy)}L${point(polar(cx, cy, r, from))}A${n(r)} ${n(r)} 0 ${large} 1 ${point(polar(cx, cy, r, to))}Z`
}

/** A smooth closed curve through the points. */
export function blob(points, tension = 0.56) {
  const count = points.length
  let d = `M${point(points[0])}`
  for (let i = 0; i < count; i++) {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map(k => points[(i + k + count) % count])
    const c1 = [p1[0] + ((p2[0] - p0[0]) * tension) / 3, p1[1] + ((p2[1] - p0[1]) * tension) / 3]
    const c2 = [p2[0] - ((p3[0] - p1[0]) * tension) / 3, p2[1] - ((p3[1] - p1[1]) * tension) / 3]
    d += `C${point(c1)} ${point(c2)} ${point(p2)}`
  }
  return `${d}Z`
}

/** A leaf or petal: two mirrored curves between a base and a tip. */
export function leaf(x, y, length, width, degrees) {
  const tip = polar(x, y, length, degrees)
  const middle = polar(x, y, length * 0.45, degrees)
  const a = polar(...middle, width, degrees - 90)
  const b = polar(...middle, width, degrees + 90)
  return `M${point([x, y])}Q${point(a)} ${point(tip)}Q${point(b)} ${point([x, y])}Z`
}

export function star(cx, cy, points, outer, inner, turn = -90) {
  return polygon(Array.from({ length: points * 2 }, (_, i) =>
    polar(cx, cy, i % 2 ? inner : outer, turn + (i * 180) / points)))
}

export const waveLine = (y, amplitude, waves, phase = 0, from = 0, to = 100) => {
  const steps = Math.ceil(waves * 8)
  return line(...Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps
    return [from + (to - from) * t, y + amplitude * Math.sin((t * waves + phase) * Math.PI * 2)]
  }))
}
