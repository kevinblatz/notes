/**
 * What the window keeps in the browser's own storage (Q's memory and chat, his check-ins, lesson
 * notes, the day's unplaced words, a few choices), and its second home in the notes file.
 *
 * Chromium's storage is a folder of its own that a crash can empty, and no backup or copy of the
 * notes file had it. So the window mirrors these keys into the notes file (state/pageStore.ts),
 * where every copy and every backup takes them along; when the browser's storage comes up empty,
 * they are put back before the page starts (preload/index.ts).
 */

/** Set once the mirror is there. Missing at a start: the storage is new, or was lost. */
export const PAGE_KEPT = 'tn.page.kept'
/** Things of this run and this computer only: videos a recording still has to tidy up. */
const NOT_KEPT = new Set([PAGE_KEPT, 'tn.q.replay.queue'])
const PAGE_KEY = /^(?:tn|q)\.[A-Za-z0-9._|-]{1,120}$/
/** Characters in one value: more than the browser's storage holds in all. */
export const MAX_PAGE_VALUE = 12 * 1024 * 1024

export const isPageKey = (key: unknown): key is string => typeof key === 'string' && PAGE_KEY.test(key) && !NOT_KEPT.has(key)

export type PageStore = Record<string, string>

/** What has to be written to `kept` to make it say what `now` says: null forgets a key. */
export function pageChanges(now: PageStore, kept: PageStore): Record<string, string | null> {
  const changes: Record<string, string | null> = {}
  for (const [key, value] of Object.entries(now)) if (kept[key] !== value) changes[key] = value
  for (const key of Object.keys(kept)) if (!(key in now)) changes[key] = null
  return changes
}

interface Storage {
  readonly length: number
  key(index: number): string | null
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function readPageStore(storage: Storage): PageStore {
  const now: PageStore = {}
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (isPageKey(key)) now[key] = storage.getItem(key) ?? ''
  }
  return now
}

/** The browser's storage came up without its mark: what the notes file has goes back, over nothing that is there. */
export function putPageBack(storage: Storage, kept: () => PageStore): void {
  if (storage.getItem(PAGE_KEPT) !== null) return
  for (const [key, value] of Object.entries(kept())) if (isPageKey(key) && storage.getItem(key) === null) storage.setItem(key, value)
}
