// A small wrapper around IndexedDB. If storage is blocked, the studio still works for this visit.
const name = 'design-studio'
let opening

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('items', { keyPath: 'id' })
      request.result.createObjectStore('state')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return opening
}

async function run(store, mode, work) {
  const database = await open()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(store, mode)
    const request = work(transaction.objectStore(store))
    transaction.oncomplete = () => resolve(request?.result)
    transaction.onerror = transaction.onabort = () => reject(transaction.error)
  })
}

export const allItems = () => run('items', 'readonly', store => store.getAll())
export const putItem = item => run('items', 'readwrite', store => store.put(item))
export const deleteItem = id => run('items', 'readwrite', store => store.delete(id))
export const readState = key => run('state', 'readonly', store => store.get(key))
export const writeState = (key, value) => run('state', 'readwrite', store => store.put(value, key))

// Browsers drop database writes that start as a page closes, but localStorage finishes at once.
// The last moment of work goes there and moves into the database on the next visit.
const lastMoment = 'design-studio-unsaved'
export const readWorkspace = async () => {
  try {
    const unsaved = localStorage.getItem(lastMoment)
    if (unsaved) return { state: unsaved, unsaved: true }
  } catch {
    // Storage is blocked, so there is nothing to read.
  }
  return { state: await readState('workspace'), unsaved: false }
}
export async function writeWorkspace(state, leaving = false) {
  try {
    if (leaving) localStorage.setItem(lastMoment, state)
  } catch {
    // Too big or blocked. The database write below may still make it.
  }
  await writeState('workspace', state)
  try {
    localStorage.removeItem(lastMoment)
  } catch {
    // Nothing was stored, so nothing needs clearing.
  }
}
