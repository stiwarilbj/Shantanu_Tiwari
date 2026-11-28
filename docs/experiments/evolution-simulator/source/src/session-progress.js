const key = (id, kind) => 'evolution.progress.' + kind + '.' + id

function read(id, kind) {
  try {
    return JSON.parse(localStorage.getItem(key(id, kind)))
  } catch {
    return null
  }
}

export function readLivePoint(id) {
  const point = read(id, 'live')
  return Number.isInteger(point?.day) && point.day > 0 &&
    Number.isInteger(point.tick) && point.tick >= 0 && point.tick <= 1_000_000 ? point : null
}

export function readViewPoint(id) {
  const point = read(id, 'view')
  return Number.isInteger(point?.day) && point.day > 0 &&
    Number.isFinite(point.time) && point.time >= 0 ? point : null
}

export function rememberPoint(id, kind, point) {
  try {
    localStorage.setItem(key(id, kind), JSON.stringify(point))
  } catch {
    // IndexedDB checkpoints still work if browser preferences are unavailable.
  }
}

export function forgetProgress(id) {
  try {
    localStorage.removeItem(key(id, 'live'))
    localStorage.removeItem(key(id, 'view'))
  } catch {}
}
