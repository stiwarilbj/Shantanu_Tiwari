import { clone, readDesign } from '../engine/design.js'
import { newId } from '../engine/random.js'
import { allItems, deleteItem, putItem, readState, readWorkspace, writeState } from './database.js'

// The design ID owns the project throughout its lifetime. Layers have their own IDs.
export function projectOf(design, updated = Date.now()) {
  return { kind: 'project', id: design.id, created: updated, design: clone(design) }
}

const recovery = 'design-studio-project:'
const pending = new Map()

export async function storeProject(item) {
  const key = recovery + item.id
  pending.set(item.id, item)
  await putItem(item)
  if (pending.get(item.id) !== item) return
  pending.delete(item.id)
  try {
    const copy = localStorage.getItem(key)
    if (copy && JSON.parse(copy).created <= item.created) localStorage.removeItem(key)
  } catch { /* The database already has this edit. */ }
}

// pagehide can interrupt writes even when the debounce timer has already fired.
export function rescueProjects() {
  for (const item of pending.values()) {
    try { localStorage.setItem(recovery + item.id, JSON.stringify(item)) } catch { /* Best effort on exit. */ }
  }
}

export function forgetProject(id) {
  pending.delete(id)
  try { localStorage.removeItem(recovery + id) } catch { /* Storage may be disabled. */ }
  return deleteItem(id)
}

function comparable(design) {
  return JSON.stringify(readDesign(design), (key, value) => ['id', 'shapeSeed'].includes(key) ? undefined : value)
}

// Import the former workspace once. Keep the originals intact and use deterministic
// keys so a retry after an interrupted upgrade can't duplicate or replace saved art.
export async function loadProjects(defaults) {
  const items = await allItems()
  const projects = new Map(items.filter(item => item.kind === 'project').map(item => [item.id, item]))
  let keys = []
  try { keys = Object.keys(localStorage).filter(key => key.startsWith(recovery)) } catch { /* IndexedDB can still work. */ }
  for (const key of keys) {
    let item
    try { item = JSON.parse(localStorage.getItem(key)) } catch { continue }
    if (item?.kind !== 'project' || key !== recovery + item.id || !readDesign(item.design)) continue
    if (!(projects.get(item.id)?.created >= item.created)) {
      await storeProject(item)
      projects.set(item.id, item)
    } else localStorage.removeItem(key)
  }

  if (!await readState('projects-migrated')) {
    const { state } = await readWorkspace()
    let legacy
    try { legacy = JSON.parse(state) } catch { /* A missing workspace does not affect saved snapshots. */ }
    const importDesign = async (source, id, created) => {
      const design = readDesign(source)
      if (!design || projects.has(id)) return
      if (design.kind === 'mosaic' && !design.layers.some(layer => layer.mosaic)) design.kind = 'canvas'
      const item = projectOf({ ...design, id }, created)
      await putItem(item)
      projects.set(id, item)
    }
    for (const [mode, design] of Object.entries(legacy?.docs ?? {})) {
      if (!design || !Object.hasOwn(defaults, mode) || comparable(design) === comparable(defaults[mode])) continue
      await importDesign({ ...design, kind: mode }, 'legacy-' + mode)
    }
    for (const item of items) {
      if (item.kind === 'canvas' || item.kind === 'wallpaper') await importDesign(item.design, 'saved-' + item.id, item.created)
    }
    if (legacy?.draft) await writeState('draft', legacy.draft)
    await writeState('projects-migrated', true)
  }
  return [...items.filter(item => item.kind !== 'project'), ...projects.values()]
}

export function copyProject(item) {
  const design = clone(item.design)
  design.id = newId('design')
  design.name = design.name.slice(0, 73) + ' (copy)'
  return projectOf(design)
}
