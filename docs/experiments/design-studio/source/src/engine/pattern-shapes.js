import { ellipse, leaf, line, n, polar, polygon, rect, sector, star } from './paths.js'
import { createRandom } from './random.js'

/*
 * Repeating cells for the see-through patterns. Each one gets a size `s`, a line width `w`, and two colors,
 * and returns { w, h, shapes }. Shapes may spill past the cell because every cell is repeated around it.
 * Everything between the shapes stays clear.
 */
const fill = (d, color) => ({ d, fill: color })
const stroke = (d, color, width) => ({ d, stroke: color, width })
const at = (x, y, points) => points.map(([px, py]) => [x + px, y + py])
const grow = (points, k) => {
  const [cx, cy] = [0, 1].map(axis => points.reduce((sum, point) => sum + point[axis], 0) / points.length)
  return points.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k])
}
/** A spot for every square of a grid, moved around a little so it doesn't look like a grid. */
const scatter = (random, count, size, wander) => Array.from({ length: count * count }, (_, i) => ({
  x: ((i % count) + 0.5 + random.range(-wander, wander)) * size, y: (Math.floor(i / count) + 0.5 + random.range(-wander, wander)) * size, i,
}))
const curved = (x, y, r, turn) => {
  const tips = [0, 90, 180, 270].map(angle => polar(x, y, r, angle + turn))
  const middle = `${n(x)} ${n(y)}`
  return `M${tips[0].map(n).join(' ')}${[...tips.slice(1), tips[0]].map(tip => `Q${middle} ${tip.map(n).join(' ')}`).join('')}Z`
}

const geo = {
  cubes({ s, w, color, accent }) {
    const r = s / 2
    const [cw, ch] = [r * Math.sqrt(3), r * 3]
    const cube = (cx, cy) => {
      const corner = angle => polar(cx, cy, r, angle)
      const face = (...points) => polygon(grow(points, 1 - Math.min(0.5, w / r)))
      return [fill(face([cx, cy], corner(90), corner(150), corner(210)), color), fill(face([cx, cy], corner(90), corner(30), corner(-30)), accent),
        stroke(polygon(grow([[cx, cy], corner(210), corner(270), corner(330)], 1 - Math.min(0.5, w / r))), color, w * 0.35)]
    }
    return { w: cw, h: ch, shapes: [...cube(0, 0), ...cube(cw / 2, r * 1.5)] }
  },
  checker({ s, w, color, accent }) {
    const [u, gap] = [s / 2, Math.min(w, s / 5)]
    const square = (x, y, ink) => fill(rect(x + gap / 2, y + gap / 2, u - gap, u - gap), ink)
    return { w: s * 2, h: s, shapes: [square(0, 0, color), square(u, u, color), square(u * 2, 0, accent), square(u * 3, u, accent)] }
  },
  argyle({ s, w, color, accent }) {
    const h = s * 1.5
    const diamond = (cx, cy, k) => polygon([[cx, cy - (h / 2) * k], [cx + (s / 2) * k, cy], [cx, cy + (h / 2) * k], [cx - (s / 2) * k, cy]])
    return { w: s, h, shapes: [
      fill(diamond(s / 2, h / 2, 0.86), color), fill(diamond(0, 0, 0.34), accent),
      stroke(line([0, 0], [s, h]), accent, w * 0.5), stroke(line([s, 0], [0, h]), accent, w * 0.5),
    ] }
  },
  stars({ s, w, color, accent }) {
    const r = s * 0.44
    return { w: s, h: s, shapes: [
      stroke(star(s / 2, s / 2, 8, r, r * 0.765), color, w), fill(star(s / 2, s / 2, 8, r * 0.52, r * 0.3), accent),
      fill(star(0, 0, 4, s * 0.2, s * 0.09), color),
    ] }
  },
  quatrefoil({ s, w, color, accent }) {
    const [c, q] = [s / 2, s / 4]
    const arc = (x, y) => `A${n(q)} ${n(q)} 0 0 1 ${n(x)} ${n(y)}`
    return { w: s, h: s, shapes: [
      stroke(`M${n(c - q)} ${n(c - q)}${arc(c + q, c - q)}${arc(c + q, c + q)}${arc(c - q, c + q)}${arc(c - q, c - q)}Z`, color, w),
      fill(curved(c, c, s * 0.17, 0), accent), fill(ellipse(0, 0, s * 0.055), color),
    ] }
  },
  pinwheel({ s, w, color, accent }) {
    const c = s / 2
    return { w: s, h: s, shapes: [0, 1, 2, 3].map(i => {
      const turn = i * 90
      const points = [[c, c], polar(c, c, c, turn), polar(c, c, c * Math.SQRT2, turn + 45)]
      return fill(polygon(grow(points, 1 - Math.min(0.4, (w * 1.4) / s))), i % 2 ? accent : color)
    }) }
  },
}

const weave = {
  herringbone({ s, w, color, accent }) {
    const [u, step] = [s / 2, s / 2]
    const thick = Math.min(step * 0.8, step * 0.42 + w * 0.5)
    const slope = u * 0.8
    const bar = (x, y, up, ink) => fill(polygon(up ? [[x, y + slope], [x + u, y], [x + u, y + thick], [x, y + slope + thick]]
      : [[x, y], [x + u, y + slope], [x + u, y + slope + thick], [x, y + thick]]), ink)
    return { w: s, h: step, shapes: [bar(0, 0, true, color), bar(u, 0, false, accent)] }
  },
  basket({ s, w, color, accent }) {
    const u = s / 2
    const gap = Math.min(w, u / 7)
    const bar = (u - gap * 3) / 3
    const strips = (x, y, flat, ink) => [0, 1, 2].map(i => {
      const along = gap / 2 + i * (bar + gap)
      return fill(flat ? rect(x + gap / 2, y + along, u - gap, bar) : rect(x + along, y + gap / 2, bar, u - gap), ink)
    })
    return { w: s, h: s, shapes: [...strips(0, 0, true, color), ...strips(u, u, true, color), ...strips(u, 0, false, accent), ...strips(0, u, false, accent)] }
  },
  houndstooth({ s, color }) {
    const u = s / 4
    const teeth = (x, y) => [
      polygon(at(x, y, [[0, 0], [u, 0], [0, u]])), polygon(at(x, y, [[u * 2, 0], [u * 2, u], [u, u * 2], [0, u * 2]])),
    ]
    return { w: s, h: s, shapes: [rect(0, 0, u * 2, u * 2), ...teeth(u * 2, 0), ...teeth(0, u * 2)].map(d => fill(d, color)) }
  },
}

const retro = {
  fans({ s, w, color, accent }) {
    const r = s / 2
    const fan = (cx, cy) => [
      stroke(`M${n(cx - r)} ${n(cy)}A${n(r)} ${n(r)} 0 0 1 ${n(cx + r)} ${n(cy)}`, color, w),
      ...[202.5, 225, 247.5, 270, 292.5, 315, 337.5].map(angle => stroke(line(polar(cx, cy, r * 0.42, angle), polar(cx, cy, r * 0.86, angle)), color, w * 0.6)),
      fill(sector(cx, cy, r * 0.34, 180, 360), accent),
    ]
    return { w: s, h: s, shapes: [...fan(r, r), ...fan(0, s)] }
  },
  starbursts({ s, w, color, accent }) {
    const burst = (cx, cy, r, ray, tip) => Array.from({ length: 12 }, (_, i) => {
      const reach = i % 2 ? r * 0.62 : r
      const end = polar(cx, cy, reach, i * 30)
      return [stroke(line(polar(cx, cy, r * 0.16, i * 30), end), ray, w * 0.6), fill(ellipse(...end, i % 2 ? w * 0.7 : w * 1.25), tip)]
    }).flat()
    return { w: s, h: s, shapes: [...burst(s / 2, s / 2, s * 0.4, color, accent), ...burst(0, 0, s * 0.22, accent, color)] }
  },
  flowers({ s, color, accent }) {
    const flower = (cx, cy, r, petal, heart, turn) => [
      ...Array.from({ length: 6 }, (_, i) => fill(ellipse(...polar(cx, cy, r * 0.58, i * 60 + turn), r * 0.36), petal)),
      fill(ellipse(cx, cy, r * 0.27), heart),
    ]
    return { w: s, h: s, shapes: [...flower(s / 2, s / 2, s * 0.33, color, accent, 0), ...flower(0, 0, s * 0.21, accent, color, 30)] }
  },
  arches({ s, w, color, accent }) {
    const band = s / 11 + w * 0.25
    const arch = (cx, base) => [0.4, 0.25, 0.1].map((k, i) => {
      const r = s * k
      const top = base - s * 0.24
      return stroke(`M${n(cx - r)} ${n(base)}V${n(top)}A${n(r)} ${n(r)} 0 0 1 ${n(cx + r)} ${n(top)}V${n(base)}`, i === 1 ? accent : color, band)
    })
    return { w: s, h: s * 1.6, shapes: [...arch(s / 2, s * 0.74), ...arch(0, s * 1.54)] }
  },
  confetti({ s, w, color, accent }) {
    const random = createRandom('pattern', 'confetti')
    const u = s * 0.72
    const kinds = random.shuffle(['ring', 'bar', 'triangle', 'zig', 'half', 'plus', 'dot', 'bar', 'triangle', 'zig', 'ring', 'half', 'dot', 'plus', 'zig', 'triangle'])
    return { w: u * 4, h: u * 4, shapes: scatter(random, 4, u, 0.16).flatMap(({ x, y, i }) => {
      const [ink, turn, r] = [i % 2 ? accent : color, random.range(0, 360), u * random.range(0.2, 0.28)]
      switch (kinds[i]) {
        case 'ring': return [stroke(ellipse(x, y, r * 0.8), ink, w)]
        case 'dot': return [fill(ellipse(x, y, r * 0.5), ink)]
        case 'triangle': return [fill(polygon([0, 120, 240].map(angle => polar(x, y, r, angle + turn))), ink)]
        case 'half': return [fill(sector(x, y, r, turn, turn + 180), ink)]
        case 'bar': return [stroke(line(polar(x, y, r, turn), polar(x, y, r, turn + 180)), ink, w * 1.6)]
        case 'plus': return [0, 90].map(angle => stroke(line(polar(x, y, r, turn + angle), polar(x, y, r, turn + angle + 180)), ink, w))
        default: return [stroke(line(...[-1.5, -0.75, 0, 0.75, 1.5].map((k, j) => polar(...polar(x, y, r * k, turn), r * 0.36, turn + (j % 2 ? 90 : -90)))), ink, w * 0.9)]
      }
    }) }
  },
  groovy({ s, w, color, accent }) {
    const [wide, lift] = [s * 2, s * 0.32]
    const band = s * 0.2 + w * 0.5
    const wave = (y, ink) => stroke(`M0 ${n(y)}Q${n(wide / 4)} ${n(y - lift * 2)} ${n(wide / 2)} ${n(y)}T${n(wide)} ${n(y)}`, ink, band)
    return { w: wide, h: s, shapes: [wave(s * 0.25, color), wave(s * 0.75, accent)] }
  },
}

/** Lines of equal height across a hilly surface that repeats, joined into long strokes. */
function contourLines(size, levels) {
  const random = createRandom('pattern', 'contours')
  const waves = Array.from({ length: 9 }, () => ({ a: random.int(-3, 3), b: random.int(-3, 3), p: random.range(0, 1), k: random.range(0.35, 1) })).filter(({ a, b }) => a || b)
  const height = (x, y) => waves.reduce((sum, { a, b, p, k }) => sum + (k * Math.sin((a * x + b * y + p) * Math.PI * 2)) / Math.hypot(a, b), 0)
  const steps = 48
  const grid = Array.from({ length: steps + 1 }, (_, row) => Array.from({ length: steps + 1 }, (_, col) => height((col % steps) / steps, (row % steps) / steps)))
  const all = grid.flat()
  const [low, high] = [Math.min(...all), Math.max(...all)]
  return Array.from({ length: levels }, (_, index) => {
    const level = low + ((high - low) * (index + 0.7)) / (levels + 0.4)
    const links = new Map()
    const spots = new Map()
    const join = (a, b) => { links.set(a, [...(links.get(a) ?? []), b]); links.set(b, [...(links.get(b) ?? []), a]) }
    // Each crossing is named by the grid edge it sits on, so neighboring squares agree on it.
    const cross = (r1, c1, r2, c2) => {
      const [a, b] = [grid[r1][c1], grid[r2][c2]]
      if (a > level === b > level) return null
      const key = `${r1},${c1},${r2},${c2}`
      const t = (level - a) / (b - a)
      spots.set(key, [((c1 + (c2 - c1) * t) / steps) * size, ((r1 + (r2 - r1) * t) / steps) * size])
      return key
    }
    for (let r = 0; r < steps; r++) {
      for (let c = 0; c < steps; c++) {
        const cuts = [cross(r, c, r, c + 1), cross(r, c + 1, r + 1, c + 1), cross(r + 1, c, r + 1, c + 1), cross(r, c, r + 1, c)].filter(Boolean)
        if (cuts.length > 1) join(cuts[0], cuts[1])
        if (cuts.length > 3) join(cuts[2], cuts[3])
      }
    }
    const paths = []
    const walk = start => {
      const path = [start]
      for (let here = start; ;) {
        const next = links.get(here)?.[0]
        if (!next) return path
        links.set(here, links.get(here).slice(1))
        const back = links.get(next)
        back.splice(back.indexOf(here), 1)
        path.push(next)
        here = next
      }
    }
    const ends = [...links.keys()].filter(key => links.get(key).length === 1)
    for (const key of [...ends, ...links.keys()]) if (links.get(key).length) paths.push(walk(key).map(name => spots.get(name)))
    return paths.map(points => line(...points)).join('')
  })
}

const nature = {
  leaves({ s, w, color, accent }) {
    const sprig = (x, y, turn, ink) => {
      const stem = [0, 0.22, 0.44, 0.66].map(k => polar(x, y, s * k, turn))
      return [stroke(line(stem[0], polar(x, y, s * 0.72, turn)), ink, w * 0.45),
        ...stem.slice(0, 3).flatMap((point, i) => [-42, 42].map(side => fill(leaf(...point, s * (0.3 - i * 0.03), s * 0.085, turn + side), ink))),
        fill(leaf(...stem[3], s * 0.24, s * 0.075, turn), ink)]
    }
    return { w: s, h: s * 1.7, shapes: [...sprig(s * 0.2, s * 0.86, -66, color), ...sprig(s * 0.72, s * 1.72, -114, accent)] }
  },
  leopard({ s, w, color, accent }) {
    const random = createRandom('pattern', 'leopard')
    const u = s * 0.62
    return { w: u * 5, h: u * 5, shapes: scatter(random, 5, u, 0.17).flatMap(({ x, y }) => {
      const r = u * random.range(0.25, 0.36)
      const turn = random.range(0, 360)
      const ring = [[0, 104], [138, 214], [246, 332]].map(([from, to]) => stroke(
        line(...Array.from({ length: 7 }, (_, i) => polar(x, y, r * (1 + 0.1 * Math.sin(i * 2.1 + turn)), turn + from + ((to - from) * i) / 6))), color, w * random.range(1.5, 2.3)))
      return [fill(ellipse(x, y, r * 0.55, r * 0.48), accent), ...ring]
    }) }
  },
  terrazzo({ s, w, color, accent }) {
    const random = createRandom('pattern', 'terrazzo')
    const u = s * 0.5
    return { w: u * 6, h: u * 6, shapes: scatter(random, 6, u, 0.24).map(({ x, y }) => {
      const r = u * random.range(0.14, 0.42) + w * 0.3
      const corners = random.int(4, 6)
      const turn = random.range(0, 360)
      return fill(polygon(Array.from({ length: corners }, (_, i) => polar(x, y, r * random.range(0.68, 1.1), turn + (i * 360) / corners + random.range(-14, 14)))), random.chance(0.4) ? accent : color)
    }) }
  },
  contours({ s, w, color, accent }) {
    const size = s * 5
    return { w: size, h: size, shapes: contourLines(size, 9).map((d, i) => stroke(d, i % 3 === 1 ? accent : color, i % 3 === 1 ? w : w * 0.7)) }
  },
  night({ s, w, color, accent }) {
    const moon = (x, y, r) => `M${n(x + r * 0.35)} ${n(y - r)}A${n(r)} ${n(r)} 0 1 0 ${n(x + r * 0.35)} ${n(y + r)}A${n(r * 1.12)} ${n(r * 1.12)} 0 0 1 ${n(x + r * 0.35)} ${n(y - r)}Z`
    return { w: s * 1.5, h: s * 1.5, shapes: [
      fill(moon(s * 0.36, s * 0.4, s * 0.26), color), fill(moon(s * 1.1, s * 1.14, s * 0.26), color),
      fill(star(s * 1.08, s * 0.36, 5, s * 0.2, s * 0.085), accent), fill(star(s * 0.36, s * 1.12, 5, s * 0.2, s * 0.085), accent),
      ...[[0.74, 0.12], [0.72, 0.74], [0.02, 0.76], [1.42, 0.72], [0.7, 1.4]].map(([x, y]) => fill(ellipse(s * x, s * y, w * 0.9), color)),
    ] }
  },
}

const flow = {
  maze({ s, w, color }) {
    const random = createRandom('pattern', 'maze')
    const u = s * 0.55
    const arc = (x1, y1, x2, y2, turn) => `M${n(x1)} ${n(y1)}A${n(u / 2)} ${n(u / 2)} 0 0 ${turn} ${n(x2)} ${n(y2)}`
    const d = Array.from({ length: 64 }, (_, i) => {
      const [x, y, half] = [(i % 8) * u, Math.floor(i / 8) * u, u / 2]
      return random.chance(0.5) ? arc(x + half, y, x, y + half, 1) + arc(x + u, y + half, x + half, y + u, 0) : arc(x + half, y, x + u, y + half, 0) + arc(x, y + half, x + half, y + u, 1)
    }).join('')
    return { w: u * 8, h: u * 8, shapes: [stroke(d, color, w * 1.6)] }
  },
  circuit({ s, w, color, accent }) {
    const random = createRandom('pattern', 'circuit')
    const [count, u] = [10, s * 0.36]
    const used = new Set()
    const key = (x, y) => `${(x + count) % count},${(y + count) % count}`
    const shapes = []
    for (const start of random.shuffle(Array.from({ length: count * count }, (_, i) => [i % count, Math.floor(i / count)]))) {
      if (used.has(key(...start))) continue
      const path = [start]
      used.add(key(...start))
      let [dx, dy] = random.pick([[1, 0], [0, 1], [-1, 0], [0, -1]])
      for (let step = 0; step < 6; step++) {
        const [x, y] = path.at(-1)
        // Turns are at most 45 degrees, the way real traces run.
        const bend = random.chance(0.6) ? [dx, dy] : dx && dy ? random.pick([[dx, 0], [0, dy]]) : random.pick([[dx || 1, dy || 1], [dx || -1, dy || -1]])
        const next = [x + bend[0], y + bend[1]]
        if (used.has(key(...next))) break
        used.add(key(...next))
        path.push(next);
        [dx, dy] = bend
      }
      const points = path.map(([x, y]) => [(x + 0.5) * u, (y + 0.5) * u])
      const ink = shapes.length % 5 === 3 ? accent : color
      if (path.length === 1) { shapes.push(fill(ellipse(...points[0], w * 0.9), accent)); continue }
      const [a, b] = [points.at(-1), points.at(-2)]
      const away = Math.atan2(a[1] - b[1], a[0] - b[0])
      const ring = w * 1.3
      shapes.push(stroke(line(...points.slice(0, -1), [a[0] - Math.cos(away) * ring, a[1] - Math.sin(away) * ring]), ink, w * 0.8), fill(ellipse(...points[0], w * 1.2), ink), stroke(ellipse(...a, ring), ink, w * 0.7))
    }
    return { w: count * u, h: count * u, shapes }
  },
  squiggles({ s, w, color, accent }) {
    const random = createRandom('pattern', 'squiggles')
    const u = s * 0.78
    return { w: u * 4, h: u * 4, shapes: scatter(random, 4, u, 0.12).map(({ x, y, i }) => {
      const turn = random.range(0, 180)
      const r = u * 0.36
      const points = Array.from({ length: 19 }, (_, j) => {
        const t = j / 9 - 1
        return polar(...polar(x, y, r * t, turn), r * 0.34 * Math.sin(t * Math.PI * 1.5), turn + 90)
      })
      return stroke(line(...points), i % 3 === 1 ? accent : color, w * 1.5)
    }) }
  },
  sparkles({ s, color, accent }) {
    return { w: s, h: s, shapes: [
      fill(curved(s * 0.5, s * 0.5, s * 0.36, 0), color), fill(curved(0, 0, s * 0.24, 0), accent),
      fill(curved(s * 0.14, s * 0.56, s * 0.1, 0), accent), fill(curved(s * 0.84, s * 0.2, s * 0.1, 0), color),
    ] }
  },
}

export const shapeCells = { geo, weave, retro, nature, flow }
