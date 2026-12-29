import { attachmentUrl } from '@shared/types'
import { readMomentImage } from '../research/moments'
import { pictureShape, validPicture, type PictureShape } from './pixels'
import { keyOf, type Picture } from './model'

/** Keep only numerical descriptors. The managed attachment bytes are immutable.
 * Uploaded files and in-chat screenshots are never put in this index. */
const dbName = 'trading-notes.q-visual.1'
const table = 'features'
function openCache() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(dbName, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(table)
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
}
type Stored = PictureShape | false
function transact<T>(db: IDBDatabase, mode: IDBTransactionMode, work: (store: IDBObjectStore, done: (value: T) => void) => void) {
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(table, mode)
    let value: T
    tx.oncomplete = () => resolve(value)
    tx.onabort = () => reject(tx.error)
    work(tx.objectStore(table), (result) => {
      value = result
    })
  })
}

export async function clearIndex() {
  const db = await openCache()
  try {
    await transact<void>(db, 'readwrite', (store) => {
      store.clear()
    })
  } finally {
    db.close()
  }
}

export const localImage = (url?: string) => (url && /^data:image\/(?:jpg|webp|png|jpeg);base64,/i.test(url) ? url : undefined)

export async function pictureUrl(pic: Picture, own?: string) {
  if (pic.kind === 'shot') return attachmentUrl(pic.id, 'full')
  const url = pic.kind === 'query' ? own : await readMomentImage(pic.id)
  return localImage(url)
}

async function decode(pic: Picture, own?: string) {
  const url = await pictureUrl(pic, own)
  if (!url) throw Error('Image not available')
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.decoding = 'async'
  image.src = url
  try {
    await image.decode()
    if (image.naturalWidth < 96 || image.naturalHeight < 60) return null
    const canvas = new OffscreenCanvas(384, 216)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw Error('Cannot read chart pixels')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, 384, 216)
    return pictureShape(ctx.getImageData(0, 0, 384, 216))
  } finally {
    image.src = ''
  }
}

export async function indexPictures(
  ref: Picture | undefined,
  own: string | undefined,
  others: Picture[],
  live: Set<string>,
  signal?: AbortSignal,
  progress?: (done: number, n: number) => void
) {
  const pictures = new Map<string, PictureShape>()
  if (!ref) return { pictures, misses: 0 }
  const source = await decode(ref, own).catch(() => null)
  if (!source)
    throw Error(
      'I couldn’t trace that chart. Try a clear screenshot showing just the candles, with no menu or drawing panel over them.'
    )
  pictures.set(keyOf(ref), source)
  const refs = [...new Map(others.map((p) => [keyOf(p), p])).entries()].filter(([key]) => !pictures.has(key))
  if (!refs.length) return { pictures, misses: 0 }
  const db = await openCache().catch(() => null)
  let misses = 0
  try {
    if (db)
      await transact(db, 'readwrite', (store) => {
        const keys = store.getAllKeys()
        keys.onsuccess = () => {
          for (const key of keys.result) if (!live.has(String(key))) store.delete(key)
        }
      }).catch(() => {})
    // Keep the event loop free even when a fresh library has years of charts.
    for (let i = 0; i < refs.length; i += 64) {
      signal?.throwIfAborted()
      const batch = refs.slice(i, i + 64)
      const known = new Map<string, Stored>()
      if (db)
        await transact(db, 'readonly', (store) => {
          for (const [key] of batch) {
            const req = store.get(key)
            req.onsuccess = () => {
              if (req.result === false || validPicture(req.result)) known.set(key, req.result)
            }
          }
        }).catch(() => {})
      const add = new Map<string, Stored>()
      for (let k = 0; k < batch.length; k++) {
        signal?.throwIfAborted()
        const [key, pic] = batch[k]!
        let vector = known.get(key)
        if (vector === undefined) {
          try {
            vector = (await decode(pic)) ?? false
            add.set(key, vector)
          } catch {
            /* Missing or damaged files are retried on the next search. */
          }
        }
        if (vector) pictures.set(key, vector)
        else misses++
        if (k % 10 === 0) progress?.(i + k + 1, refs.length)
        if (k % 6 === 5 && add.size) await new Promise<void>((r) => window.setTimeout(r, 0))
      }
      if (db && add.size)
        await transact(db, 'readwrite', (store) => {
          for (const [key, vector] of add) store.put(vector, key)
        }).catch(() => {})
    }
    return { pictures, misses }
  } finally {
    db?.close()
  }
}
