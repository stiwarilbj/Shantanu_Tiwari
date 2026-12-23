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
