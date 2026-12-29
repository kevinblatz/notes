// Private Chromium profile, no networking or sync. Images are read individually,
// never loaded into the metadata index with the other years of notes.
export type Store = 'bars' | 'catalog' | 'prefs' | 'ideas' | 'frames'
let opening: Promise<IDBDatabase> | undefined
function database() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('trading-notes.research.1', 1)
    req.onupgradeneeded = () => {
      for (const name of ['bars', 'catalog', 'prefs', 'ideas', 'frames']) req.result.createObjectStore(name)
    }
    req.onerror = () => {
      opening = undefined
      reject(req.error)
    }
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => {
        db.close()
        opening = undefined
      }
      resolve(db)
    }
  }))
}
export async function readOne<T>(name: Store, key: string): Promise<T | undefined> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const req = db.transaction(name).objectStore(name).get(key)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
export async function readAll<T>(name: Store): Promise<T[]> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const req = db.transaction(name).objectStore(name).getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
// A missing value intentionally deletes that key. A failed write leaves the
// prior active series and all journal entries unchanged.
export async function commit(...ops: [Store, string, unknown?][]) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(Array.from(new Set(ops.map(([s]) => s))), 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Local storage is full or unavailable.'))
    try {
      for (const [name, key, value] of ops) {
        const store = tx.objectStore(name)
        if (value === undefined) store.delete(key)
        else store.put(value, key)
      }
    } catch (err) {
      tx.abort()
      reject(err)
    }
  })
}
