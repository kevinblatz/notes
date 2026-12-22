/**
 * What the window keeps in the browser's own storage (Q's memory and chat, his check-ins, lesson
 * notes, the day's unplaced words, a few choices), and its second home in the notes file.
 *
 * Chromium's storage is a folder of its own that a crash can empty, and no backup or copy of the
 * notes file had it. So the window mirrors these keys into the notes file (state/pageStore.ts),
 * where every copy and every backup takes them along; when the browser's storage comes up empty,
 * they are put back before the page starts (preload/index.ts). Chromium also writes its folder some
 * time after the page did, up to a minute later, so after a crash or a power cut it can come up
 * older than the notes file: `PAGE_AT` says so, and then too the notes file's go back.
 *
 * Q's chat is there whole, a row for each trading day (qChat.ts), in the notes file only: the
 * browser's storage has its newest lines, inside Q's memory (q/saved.ts).
 */

/** Set once the mirror is there. Missing at a start: the storage is new, or was lost. */
export const PAGE_KEPT = 'tn.page.kept'
/** When the mirror was written last, in the browser's storage and in the notes file: the later one is the newer. */
export const PAGE_AT = 'tn.page.at'
/** What the window is started with, so its page knows the notes file's `PAGE_AT` without asking (windowManager.ts, preload). */
export const PAGE_AT_ARG = '--page-at='
/** Things of this run and this computer only: videos a recording still has to tidy up. */
const NOT_KEPT = new Set([PAGE_KEPT, PAGE_AT, 'tn.q.replay.queue'])
const PAGE_KEY = /^(?:tn|q)\.[A-Za-z0-9._|-]{1,120}$/
/** Characters in one value: more than the browser's storage holds in all. */
export const MAX_PAGE_VALUE = 12 * 1024 * 1024

export const isPageKey = (key: unknown): key is string => typeof key === 'string' && PAGE_KEY.test(key) && !NOT_KEPT.has(key)

export type PageStore = Record<string, string>

/** A stamp as it is stored; 0 when there is none. */
export const pageStamp = (value: unknown): number => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0)

/** Before the trading day, the key of a row of Q's chat (qChat.ts). */
export const CHAT_KEY = 'tn.q.chat.'
export const isChatKey = (key: string): boolean => key.startsWith(CHAT_KEY)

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
  removeItem(key: string): void
}

export function readPageStore(storage: Storage): PageStore {
  const now: PageStore = {}
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (isPageKey(key) && !isChatKey(key)) now[key] = storage.getItem(key) ?? ''
  }
  return now
}

/**
 * Before the page starts. The browser's storage came up without its mark: what the notes file has
 * (`kept`) goes back, over nothing that is there. Or it came up older than the notes file, whose
 * stamp is `at`: then it says again what the notes file says, and what he took away since stays away.
 */
export function putPageBack(storage: Storage, kept: () => PageStore, at = 0): void {
  const fresh = storage.getItem(PAGE_KEPT) === null
  if (!fresh && at <= pageStamp(storage.getItem(PAGE_AT))) return
  const page = Object.entries(kept()).filter(([key]) => isPageKey(key) && !isChatKey(key))
  if (!fresh && page.length === 0) return
  if (!fresh) for (const key of Object.keys(readPageStore(storage))) if (!page.some(([name]) => name === key)) storage.removeItem(key)
  for (const [key, value] of page) if (!fresh || storage.getItem(key) === null) storage.setItem(key, value)
  // Last: a storage that would not take it all is seen again at the next start.
  if (at > 0) storage.setItem(PAGE_AT, String(at))
}
