// Alignment math in design units. Boxes are { x, y, w, h } with x and y at the center.

const edges = box => ({ x: [box.x - box.w / 2, box.x, box.x + box.w / 2], y: [box.y - box.h / 2, box.y, box.y + box.h / 2] })

export function rotatedBounds({ x, y, w, h, rotation = 0 }) {
  const a = (rotation * Math.PI) / 180
  const [c, s] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))]
  return { x, y, w: w * c + h * s, h: w * s + h * c }
}

/** Nudge a moving box onto nearby edges and centers, and report the guide lines to draw. */
export function snapMove(box, others, frame, distance) {
  const targets = { x: [0, frame.width / 2, frame.width], y: [0, frame.height / 2, frame.height] }
  for (const other of others) {
    const lines = edges(rotatedBounds(other))
    targets.x.push(...lines.x)
    targets.y.push(...lines.y)
  }
  const moving = edges(rotatedBounds(box))
  const result = { x: box.x, y: box.y, guides: [] }
  for (const axis of ['x', 'y']) {
    let best = { gap: distance, at: null }
    for (const line of moving[axis]) {
      for (const target of targets[axis]) {
        const gap = Math.abs(target - line)
        if (gap < best.gap) best = { gap, at: target, shift: target - line }
      }
    }
    if (best.at !== null) {
      result[axis] += best.shift
      result.guides.push({ axis, at: best.at })
    }
  }
  return result
}

export const snapAngle = (angle, step = 15, within = 3) => {
  const nearest = Math.round(angle / step) * step
  return Math.abs(nearest - angle) <= within ? nearest : angle
}

export function alignBoxes(boxes, how, frame) {
  const bounds = boxes.map(rotatedBounds)
  const area = boxes.length > 1
    ? {
        left: Math.min(...bounds.map(b => b.x - b.w / 2)), right: Math.max(...bounds.map(b => b.x + b.w / 2)),
        top: Math.min(...bounds.map(b => b.y - b.h / 2)), bottom: Math.max(...bounds.map(b => b.y + b.h / 2)),
      }
    : { left: 0, right: frame.width, top: 0, bottom: frame.height }
  return bounds.map(b => ({
    x: { left: area.left + b.w / 2, center: (area.left + area.right) / 2, right: area.right - b.w / 2 }[how] ?? b.x,
    y: { top: area.top + b.h / 2, middle: (area.top + area.bottom) / 2, bottom: area.bottom - b.h / 2 }[how] ?? b.y,
  }))
}

/** Even gaps between three or more boxes, keeping the outer two in place. */
export function distributeBoxes(boxes, axis) {
  const size = axis === 'x' ? 'w' : 'h'
  const order = boxes.map((box, index) => ({ index, bounds: rotatedBounds(box) })).sort((a, b) => a.bounds[axis] - b.bounds[axis])
  const first = order[0].bounds
  const last = order.at(-1).bounds
  const span = last[axis] + last[size] / 2 - (first[axis] - first[size] / 2)
  const gap = (span - order.reduce((sum, item) => sum + item.bounds[size], 0)) / (order.length - 1)
  const result = boxes.map(box => ({ x: box.x, y: box.y }))
  let at = first[axis] - first[size] / 2
  for (const { index, bounds } of order) {
    result[index][axis] = at + bounds[size] / 2
    at += bounds[size] + gap
  }
  return result
}

/** Resize from a handle such as "se" or "w" while the opposite side stays put, even when rotated. */
export function resizeBox(start, handle, dx, dy, keepShape, smallest = 12) {
  const a = (start.rotation * Math.PI) / 180
  const [c, s] = [Math.cos(a), Math.sin(a)]
  const local = [dx * c + dy * s, -dx * s + dy * c]
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0
  let w = Math.max(smallest, start.w + local[0] * sx)
  let h = Math.max(smallest, start.h + local[1] * sy)
  if (keepShape) {
    const k = sx && sy ? Math.max(w / start.w, h / start.h) : sx ? w / start.w : h / start.h
    w = Math.max(smallest, start.w * k)
    h = Math.max(smallest, start.h * k)
  }
  const shift = [((w - start.w) / 2) * sx, ((h - start.h) / 2) * sy]
  return { w, h, x: start.x + shift[0] * c - shift[1] * s, y: start.y + shift[0] * s + shift[1] * c }
}

export function hitLayer(layer, x, y) {
  const a = (-layer.rotation * Math.PI) / 180
  const [dx, dy] = [x - layer.x, y - layer.y]
  return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= layer.w / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= layer.h / 2
}
