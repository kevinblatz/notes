/**
 * Q's memory and the window's other small stores, mirrored into the notes file (shared/pageStore.ts):
 * about a second after something says so (`mirrorSoon`), a few times a minute, when the window is
 * hidden and before anything is written out for good. Q's chat goes along, whole (@shared/qChat.ts).
 * And what a backup brings of them, put with what is here.
 */
import { isChatKey, MAX_PAGE_VALUE, PAGE_AT, PAGE_KEPT, pageChanges, pageStamp, readPageStore, type PageStore } from '@shared/pageStore'
import { chatRows, type ChatChanges } from '@shared/qChat'
import type { ImportMode } from '@shared/types'
import { api } from '../lib/api'
import { registerFlusher } from './actions'

const EVERY_MS = 20_000
const SOON_MS = 1000
let kept: PageStore | null = null
let started = false
let running: Promise<boolean> | null = null
/** Asked for while a write was under way: it goes once more, for what changed since that began. */
let again = false

let tell: (stored: PageStore) => void
const atStart = new Promise<PageStore>((resolve) => (tell = resolve))
/** What the notes file had under `key` when the window started. */
export const keptPage = (key: string): Promise<string | undefined> => atStart.then((stored) => stored[key])

/**
 * Q's side of it (q/notesFile.ts): what of its chat the notes file does not have yet, `done` once that
 * was written, and `unread`: a key whose value it could not read, so the notes file keeps what it has.
 */
type QSide = () => { chat: ChatChanges; done: () => void; unread?: string }
let qSide: QSide | null = null
export const mirrorsQ = (side: QSide): void => void (qSide = side)

/** Called once, when the window has loaded. */
export function startPageStore(): void {
  if (kept) return
  kept = {}
  void import('../q/box').catch(() => undefined)
  void api.pageStore().then(
    async (stored) => {
      tell(stored)
      // Q first: it may have to take its memory from what is there.
      await import('../q/notesFile').then(({ known }) => known).catch(() => undefined)
      kept = stored
      started = true
      registerFlusher(mirrorPage)
      window.setInterval(() => void mirrorPage(), EVERY_MS)
      document.addEventListener('visibilitychange', () => void mirrorPage())
      void mirrorPage()
    },
    () => {
      kept = null
      window.setTimeout(startPageStore, EVERY_MS)
    }
  )
}

/** Write what changed since the last time. Its own copy is in the browser's storage either way: a failure loses nothing. */
export function mirrorPage(): Promise<boolean> {
  if (running) again = true
  running ??= (async () => {
    do {
      again = false
      await write()
    } while (again)
    return true
  })().finally(() => {
    running = null
  })
  return running
}

let soon: number | null = null
/** Something he told Q was stored: the notes file has it too a second later. */
export function mirrorSoon(): void {
  if (!started || soon !== null) return
  soon = window.setTimeout(() => {
    soon = null
    void mirrorPage()
  }, SOON_MS)
}

async function write(): Promise<void> {
  try {
    const store = window.localStorage
    const now = readPageStore(store)
    for (const [key, value] of Object.entries(now)) if (value.length > MAX_PAGE_VALUE) delete now[key]
    const changes = pageChanges(now, kept ?? {})
    const { chat, done, unread } = qSide?.() ?? { chat: {}, done: () => undefined }
    if (unread) delete changes[unread]
    if (Object.keys(changes).length > 0 || Object.keys(chat).length > 0) {
      // Both say when: after a crash the later one is the one to go by.
      const at = Math.max(Date.now(), pageStamp(store.getItem(PAGE_AT)) + 1)
      store.setItem(PAGE_AT, String(at))
      await api.savePageStore(changes, { at, chat })
      done()
    }
    kept = now
    if (store.getItem(PAGE_KEPT) === null) store.setItem(PAGE_KEPT, '1')
  } catch {
    // Tried again in a moment.
  }
}

const MEMORY = 'tn.q.coach.1'
const LESSONS = 'tn.q.study.v2'
const CHECKINS = 'tn.q.behavior.1'
/** Made again from the check-ins (q/behavior). */
const SIGHTS = 'tn.q.behavior.seen.1'
const WORDS = /^tn\.(?:day\.draft\.|trades\.kept-words)/

/**
 * What a backup has of these, after its notes are in. Whatever is here stays, and what the backup
 * has besides is added: Q's memory and chat, the check-ins, the lesson notes and words he had not
 * placed. Where both have a choice, "Replace" takes the backup's and "Add" keeps the one here.
 * False when something could not be put in.
 */
export async function takePageStore(mode: ImportMode, page: PageStore): Promise<boolean> {
  const store = window.localStorage
  let whole = true
  const put = async (key: string, how: (value: string) => unknown): Promise<void> => {
    const value = page[key]
    if (value === undefined) return
    try {
      await how(value)
    } catch {
      whole = false
    }
  }
  await put(MEMORY, async (value) => {
    if ((await (await import('../q/notesFile')).restore(value, mode === 'replace')) !== '') whole = false
  })
  const days = Object.keys(page).filter(isChatKey).map((day) => chatRows(page[day]))
  if (days.length > 0) {
    try {
      await (await import('../q/notesFile')).restoreChat(days.flat())
      if (days.some((day) => day.length === 0)) whole = false
    } catch {
      whole = false
    }
  }
  await put(CHECKINS, async (value) => (await import('../q/behavior/Editor')).addCheckins(value))
  await put(LESSONS, (value) => store.setItem(LESSONS, lessons(store.getItem(LESSONS), value, mode === 'replace')))
  for (const [key, value] of Object.entries(page)) {
    if (key === MEMORY || key === CHECKINS || key === LESSONS || key === SIGHTS || isChatKey(key)) continue
    if (store.getItem(key) === null || (mode === 'replace' && !WORDS.test(key))) await put(key, (text) => store.setItem(key, text))
  }
  await mirrorPage()
  return whole
}

interface Lessons {
  done?: string[]
  notes?: Record<string, string>
}

/** Lessons done in either, and every note; of a lesson with a note in both, the one of `first`. */
export function lessons(here: string | null, backup: string, backupFirst: boolean): string {
  if (here === null) return backup
  const [first, second] = (backupFirst ? [backup, here] : [here, backup]).map((raw) => JSON.parse(raw) as Lessons) as [Lessons, Lessons]
  const written = Object.fromEntries(Object.entries(first.notes ?? {}).filter(([, note]) => typeof note === 'string' && note.trim() !== ''))
  return JSON.stringify({ ...second, ...first, done: [...new Set([...(first.done ?? []), ...(second.done ?? [])])], notes: { ...second.notes, ...written } })
}
