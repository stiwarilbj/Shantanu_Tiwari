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
export function resizeBox(start, handle, dx, dy, keepShape, smallest = 12, shortest = smallest) {
  const a = (start.rotation * Math.PI) / 180
  const [c, s] = [Math.cos(a), Math.sin(a)]
  const local = [dx * c + dy * s, -dx * s + dy * c]
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0
  let w = Math.max(smallest, start.w + local[0] * sx)
  let h = Math.max(shortest, start.h + local[1] * sy)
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

const wholeLayer = { x: 0, y: 0, w: 1, h: 1 }

/**
 * The part of a layer under a region, as changes to the layer. On a turned layer the piece keeps the
 * layer's angle and is centered on the region. Returns null when they barely touch.
 */
export function cropBox(layer, region) {
  const a = (layer.rotation * Math.PI) / 180
  const [c, s] = [Math.cos(a), Math.sin(a)]
  // Past 45 degrees the layer's width runs closer to down than across.
  const [w, h] = Math.abs(s) > Math.SQRT1_2 ? [region.h, region.w] : [region.w, region.h]
  const [dx, dy] = [region.x + region.w / 2 - layer.x, region.y + region.h / 2 - layer.y]
  const [x, y] = [dx * c + dy * s, -dx * s + dy * c]
  const [left, right] = [Math.max(x - w / 2, -layer.w / 2), Math.min(x + w / 2, layer.w / 2)]
  const [top, bottom] = [Math.max(y - h / 2, -layer.h / 2), Math.min(y + h / 2, layer.h / 2)]
  if (right - left < 4 || bottom - top < 4) return null
  const old = layer.crop ?? wholeLayer
  const middle = [(left + right) / 2, (top + bottom) / 2]
  return {
    crop: {
      x: old.x + (left / layer.w + 0.5) * old.w, y: old.y + (top / layer.h + 0.5) * old.h,
      w: ((right - left) / layer.w) * old.w, h: ((bottom - top) / layer.h) * old.h,
    },
    fill: false, w: right - left, h: bottom - top,
    x: layer.x + middle[0] * c - middle[1] * s, y: layer.y + middle[0] * s + middle[1] * c,
  }
}

/** Bring back everything a crop hid, at the same scale and place. */
export function uncropBox(layer) {
  const { crop } = layer
  const a = (layer.rotation * Math.PI) / 180
  const [w, h] = [layer.w / crop.w, layer.h / crop.h]
  const [x, y] = [(0.5 - crop.x - crop.w / 2) * w, (0.5 - crop.y - crop.h / 2) * h]
  return { crop: null, w, h, x: layer.x + x * Math.cos(a) - y * Math.sin(a), y: layer.y + x * Math.sin(a) + y * Math.cos(a) }
}
