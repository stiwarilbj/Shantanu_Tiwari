import { blob, ellipse, leaf, line, n, polar, polygon, rect, sector, star } from '../paths.js'

// Every motif draws in a 100 by 100 box. `c` is the tile's colors in the order the tile chose them:
// c[0] is the background, c[1] the main shape, and the rest are accents.
const fill = (d, color, opacity = 1) => ({ d, fill: color, opacity })
const stroke = (d, color, width, opacity = 1) => ({ d, stroke: color, width, opacity })
const wavyRing = (r, cx, cy, radius, wobble, points = 8) =>
  Array.from({ length: points }, (_, i) => polar(cx, cy, radius * (1 + r.range(-wobble, wobble)), (i * 360) / points))

export const geometricMotifs = {
  quarterArcs(r, c) {
    const [cx, cy] = r.pick([[0, 0], [100, 0], [0, 100], [100, 100]])
    return [100, 78, 56, 34, 14].map((radius, i) => fill(ellipse(cx, cy, radius), c[(i + 1) % c.length]))
  },
  halfCircles(r, c) {
    const vertical = r.chance(0.5)
    return Array.from({ length: 4 }, (_, i) => {
      const [col, row] = [i % 2, i >> 1]
      const turn = (vertical ? 90 : 0) + (r.chance(0.5) ? 180 : 0)
      return fill(sector(25 + col * 50, 25 + row * 50, 25, turn, turn + 179.99), c[1 + ((col + row + (i === 3)) % 3)])
    })
  },
  pinwheel(r, c) {
    const turn = r.chance(0.5)
    return [0, 1, 2, 3].flatMap(i => {
      const corner = [[0, 0], [100, 0], [100, 100], [0, 100]][i]
      const middle = [[50, 0], [100, 50], [50, 100], [0, 50]][turn ? i : (i + 3) % 4]
      return fill(polygon([corner, middle, [50, 50]]), c[1 + (i % 2)])
    })
  },
  diamonds(r, c) {
    return [50, 36, 22, 9].map((size, i) =>
      fill(polygon([[50, 50 - size], [50 + size, 50], [50, 50 + size], [50 - size, 50]]), c[(i + 1) % c.length]))
  },
  nestedSquares(r, c) {
    const [dx, dy] = [r.pick([0, 0.5, 1]), r.pick([0, 0.5, 1])]
    return [80, 58, 36, 16].map((size, i) =>
      fill(rect((100 - size) * (dx * 0.6 + 0.2), (100 - size) * (dy * 0.6 + 0.2), size, size), c[(i + 1) % c.length]))
  },
  atomicStar(r, c) {
    const points = r.pick([4, 6, 8])
    const turn = r.pick([0, 45, 22.5])
    return [
      fill(star(50, 50, points, 46, 9, turn), c[1]),
      fill(star(50, 50, points, 30, 6, turn + 180 / points), c[2]),
      ...Array.from({ length: points }, (_, i) =>
        fill(ellipse(...polar(50, 50, 41, turn + 180 / points + (i * 360) / points), 3.2), c[3])),
      fill(ellipse(50, 50, 6), c[4] ?? c[0]),
    ]
  },
  stripes(r, c) {
    const count = r.pick([4, 5, 6])
    const size = 100 / count
    const split = r.chance(0.55) ? r.pick([1, 2, 3]) * 25 : 100
    return Array.from({ length: count }, (_, i) => i).flatMap(i => [
      fill(rect(0, i * size, split, size + 0.2), c[i % 2 ? 1 : 0]),
      ...(split < 100 ? [fill(rect(split, i * size, 100 - split, size + 0.2), c[i % 2 ? 2 : 3])] : []),
    ])
  },
  hourglass(r, c) {
    const upright = r.chance(0.5)
    const p = (x, y) => (upright ? [x, y] : [y, x])
    return [
      fill(polygon([p(0, 0), p(100, 0), p(50, 50)]), c[1]),
      fill(polygon([p(0, 100), p(100, 100), p(50, 50)]), c[2]),
      fill(ellipse(50, 50, 15), c[3]),
      fill(ellipse(50, 50, 6), c[0]),
    ]
  },
  checker(r, c) {
    const count = r.pick([3, 4])
    const size = 100 / count
    return Array.from({ length: count * count }, (_, i) => {
      const [col, row] = [i % count, Math.floor(i / count)]
      const color = (col + row) % 2 ? c[1] : r.chance(0.22) ? c[2] : c[0]
      return fill(rect(col * size, row * size, size + 0.2, size + 0.2), color)
    })
  },
  bullseye(r, c) {
    const offset = r.range(-10, 10)
    return [44, 33, 22, 10].map((radius, i) => fill(ellipse(50 + (offset * i) / 3, 50, radius), c[(i + 1) % c.length]))
  },
  sunburst(r, c) {
    const [cx, cy] = r.pick([[50, 100], [50, 50], [0, 100], [100, 100]])
    const rays = 24
    return [
      ...Array.from({ length: rays / 2 }, (_, i) => {
        const at = (i * 720) / rays
        return fill(polygon([[cx, cy], polar(cx, cy, 150, at), polar(cx, cy, 150, at + 360 / rays)]), c[1])
      }),
      fill(ellipse(cx, cy, 30), c[2]),
      fill(ellipse(cx, cy, 18), c[3]),
    ]
  },
  chevrons(r, c) {
    const flip = r.chance(0.5) ? 1 : -1
    return [-1, 0, 1, 2, 3].map(i => {
      const y = i * 28 + (flip < 0 ? 24 : 0)
      return fill(polygon([[0, y], [50, y + 24 * flip], [100, y], [100, y + 14], [50, y + 14 + 24 * flip], [0, y + 14]]),
        c[1 + (((i % 3) + 3) % 3)])
    })
  },
  bricks(r, c) {
    return Array.from({ length: 12 }, (_, i) => {
      const [col, row] = [i % 3, Math.floor(i / 3)]
      const width = 40
      const x = col * width - (row % 2 ? 20 : 0)
      return fill(rect(x + 2, row * 25 + 2, width - 4, 21), r.pick(c.slice(1)))
    })
  },
  crossDots(r, c) {
    const arm = r.range(12, 18)
    return [
      fill(rect(50 - arm / 2, 0, arm, 100), c[1]),
      fill(rect(0, 50 - arm / 2, 100, arm), c[1]),
      ...[[21, 21], [79, 21], [21, 79], [79, 79]].map(([x, y], i) => fill(ellipse(x, y, 13), c[2 + (i % 3 ? 0 : 1)])),
      fill(ellipse(50, 50, 6), c[0]),
    ]
  },
}

export const organicMotifs = {
  branch(r, c) {
    const lean = r.range(-10, 10)
    const pairs = r.int(3, 5)
    return [
      stroke(`M${n(50 - lean)} 98Q50 55 ${n(50 + lean)} 8`, c[1], 2.4),
      ...Array.from({ length: pairs }, (_, i) => {
        const t = (i + 0.6) / pairs
        const y = 92 - t * 78
        const x = 50 - lean + lean * 2 * t
        const size = 35 - t * 12
        return [
          fill(leaf(x, y, size, 11, -28 - t * 20), c[1 + (i % 3)]),
          fill(leaf(x, y, size, 11, 208 + t * 20), c[1 + ((i + 1) % 3)]),
        ]
      }).flat(),
    ]
  },
  boomerang(r, c) {
    const turn = r.pick([0, 90, 180, 270])
    const spin = ([x, y]) => {
      const a = (turn * Math.PI) / 180
      return [50 + (x - 50) * Math.cos(a) - (y - 50) * Math.sin(a), 50 + (x - 50) * Math.sin(a) + (y - 50) * Math.cos(a)]
    }
    return [
      fill(blob([[12, 30], [32, 12], [60, 26], [88, 18], [90, 44], [62, 56], [44, 86], [18, 80], [26, 54]].map(spin)), c[1]),
      fill(ellipse(...spin([34, 34]), 9), c[2]),
      stroke(ellipse(...spin([72, 74]), 11), c[3], 3),
      fill(ellipse(...spin([72, 74]), 4), c[3]),
    ]
  },
  bird(r, c) {
    const flip = r.chance(0.5)
    const p = ([x, y]) => [flip ? 100 - x : x, y]
    const feather = flip ? 150 : 30
    return [
      fill(blob([[16, 44], [30, 26], [50, 30], [74, 50], [92, 46], [78, 70], [48, 80], [24, 66]].map(p)), c[1]),
      fill(polygon([[17, 40], [2, 46], [18, 50]].map(p)), c[3]),
      fill(leaf(...p([44, 50]), 38, 15, feather), c[2]),
      fill(ellipse(...p([29, 41]), 4.4), c[0]),
      fill(ellipse(...p([29, 41]), 1.9), c[1]),
      stroke(line(p([46, 79]), p([44, 94])), c[3], 2),
      stroke(line(p([56, 78]), p([56, 94])), c[3], 2),
    ]
  },
  flower(r, c) {
    const petals = r.pick([5, 6, 8])
    return [
      ...Array.from({ length: petals }, (_, i) => fill(leaf(50, 50, 45, 90 / petals + 5, (i * 360) / petals - 90), c[1 + (i % 2 && petals % 2 === 0 ? 1 : 0)])),
      fill(ellipse(50, 50, 13), c[3]),
      ...Array.from({ length: 6 }, (_, i) => fill(ellipse(...polar(50, 50, 7.5, i * 60), 1.5), c[0])),
    ]
  },
  sunFace(r, c) {
    const rays = r.pick([10, 12, 16])
    return [
      ...Array.from({ length: rays }, (_, i) => fill(leaf(...polar(50, 50, 21, (i * 360) / rays), i % 2 ? 17 : 26, 5.4, (i * 360) / rays), c[1 + (i % 2)])),
      fill(ellipse(50, 50, 20), c[3]),
      fill(ellipse(50, 50, 11), c[1]),
    ]
  },
  pear(r, c) {
    const lean = r.range(-5, 5)
    return [
      fill(blob([[50 + lean, 18], [62, 34], [78, 60], [68, 86], [50, 91], [32, 86], [22, 60], [38, 34]]), c[1]),
      fill(blob([[50 + lean, 30], [58, 42], [68, 62], [60, 79], [50, 82], [40, 79], [32, 62], [42, 42]]), c[2]),
      fill(leaf(50, 66, 13, 5, 90), c[3]),
      fill(leaf(50, 66, 13, 5, -90), c[3]),
      stroke(`M${n(50 + lean)} 20Q52 10 58 5`, c[3], 2.6),
      fill(leaf(54, 11, 26, 9, 14), c[4] ?? c[3]),
    ]
  },
  fish(r, c) {
    const flip = r.chance(0.5)
    const p = ([x, y]) => [flip ? 100 - x : x, y]
    return [
      fill(blob([[8, 50], [30, 28], [58, 30], [76, 48], [76, 53], [58, 71], [30, 72]].map(p)), c[1]),
      fill(polygon([[70, 50], [94, 28], [88, 50], [94, 73]].map(p)), c[2]),
      ...[40, 50, 60].map((x, i) => stroke(line(p([x, 37 + i]), p([x + 5, 50]), p([x, 64 - i])), c[3], 2.6)),
      fill(ellipse(...p([24, 46]), 4.6), c[0]),
      fill(ellipse(...p([24, 46]), 2), c[3]),
    ]
  },
  mushrooms(r, c) {
    const cap = (x, y, w, h, color) => fill(`M${n(x - w)} ${n(y)}Q${n(x - w)} ${n(y - h)} ${n(x)} ${n(y - h)}Q${n(x + w)} ${n(y - h)} ${n(x + w)} ${n(y)}Z`, color)
    const small = r.range(20, 28)
    return [
      fill(`M54 48h14l3 44h-20Z`, c[4] ?? c[3]),
      cap(61, 50, 31, 36, c[1]),
      ...[[48, 38], [62, 28], [76, 41]].map(([x, y]) => fill(ellipse(x, y, 4), c[0])),
      fill(`M${n(small - 4)} 68h9l2 24h-13Z`, c[4] ?? c[3]),
      cap(small, 70, 18, 21, c[2]),
      fill(rect(0, 90, 100, 10), c[3]),
    ]
  },
  hills(r, c) {
    const hill = (y, a, phase, color) => fill(
      `M0 100L0 ${n(y)}C${n(20 + phase)} ${n(y - a)} ${n(34 + phase)} ${n(y - a)} 52 ${n(y)}S${n(82 - phase)} ${n(y + a * 0.6)} 100 ${n(y - a * 0.4)}L100 100Z`, color)
    return [
      fill(ellipse(r.range(26, 74), r.range(20, 32), 13), c[3]),
      hill(48, 20, r.range(-6, 6), c[1]),
      hill(66, 15, r.range(-6, 6), c[2]),
      hill(83, 10, r.range(-6, 6), c[4] ?? c[3]),
    ]
  },
  pods(r, c) {
    return [18, 50, 82].flatMap((x, i) => {
      const y = i % 2 ? 52 : 48
      const color = c[1 + (i % 3)]
      return [
        fill(ellipse(x, y, 13.5, 39), color),
        ...[-22, -8, 6, 20].map(dy => fill(ellipse(x, y + dy, 5.4), c[i % 2 ? 3 : 0])),
      ]
    })
  },
  pebbles(r, c) {
    return [[27, 27, 21], [73, 24, 18], [22, 73, 17], [68, 68, 25]].flatMap(([x, y, size], i) => [
      fill(blob(wavyRing(r, x, y, size, 0.16)), c[1 + (i % (c.length - 1))]),
      ...(i % 2 ? [stroke(blob(wavyRing(r, x, y, size * 0.56, 0.1)), c[0], 2)] : []),
    ])
  },
  eye(r, c) {
    return [
      fill('M4 50Q50 6 96 50Q50 94 4 50Z', c[1]),
      fill('M12 50Q50 18 88 50Q50 82 12 50Z', c[4] ?? c[3]),
      fill(ellipse(50, 50, 17), c[2]),
      fill(ellipse(50, 50, 8.5), c[1]),
      fill(ellipse(r.range(43, 47), 44, 3.4), c[0]),
      ...[-34, -17, 0, 17, 34].map(a => stroke(line(polar(50, 60, 43, a - 90), polar(50, 60, 53, a - 90)), c[3], 2.4)),
    ]
  },
  waves(r, c) {
    const lift = r.range(5, 9)
    return [8, 30, 52, 74].map((y, i) => fill(
      `M0 ${n(y + 14)}Q12.5 ${n(y + 14 - lift * 2)} 25 ${n(y + 14)}T50 ${n(y + 14)}T75 ${n(y + 14)}T100 ${n(y + 14)}V100H0Z`,
      c[1 + (i % (c.length - 1))]))
  },
}

export const motifs = { ...geometricMotifs, ...organicMotifs }
export const motifNames = {
  quarterArcs: 'Quarter arcs', halfCircles: 'Half circles', pinwheel: 'Pinwheel', diamonds: 'Diamonds',
  nestedSquares: 'Nested squares', atomicStar: 'Atomic star', stripes: 'Stripes', hourglass: 'Hourglass',
  checker: 'Checker', bullseye: 'Bullseye', sunburst: 'Sunburst', chevrons: 'Chevrons', bricks: 'Bricks',
  crossDots: 'Cross and dots', branch: 'Branch', boomerang: 'Boomerang', bird: 'Bird', flower: 'Flower',
  sunFace: 'Sun', pear: 'Pear', fish: 'Fish', mushrooms: 'Mushrooms', hills: 'Hills', pods: 'Seed pods',
  pebbles: 'Pebbles', eye: 'Eye', waves: 'Waves',
}
