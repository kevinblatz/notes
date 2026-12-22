/**
 * Q's memory and the window's other small stores, mirrored into the notes file (shared/pageStore.ts)
 * a few times a minute, when the window is hidden and before anything is written out for good. And
 * what a backup brings of them, put with what is here.
 */
import { MAX_PAGE_VALUE, PAGE_KEPT, pageChanges, readPageStore, type PageStore } from '@shared/pageStore'
import type { ImportMode } from '@shared/types'
import { api } from '../lib/api'
import { registerFlusher } from './actions'

const EVERY_MS = 20_000
let kept: PageStore | null = null
let running: Promise<boolean> | null = null

/** Called once, when the window has loaded. */
export function startPageStore(): void {
  if (kept) return
  kept = {}
  void api.pageStore().then(
    (stored) => {
      kept = stored
      registerFlusher(mirrorPage)
      window.setInterval(() => void mirrorPage(), EVERY_MS)
      document.addEventListener('visibilitychange', () => void mirrorPage())
      void mirrorPage()
    },
    () => (kept = null) // Asked again with the next load.
  )
}

/** Write what changed since the last time. Its own copy is in the browser's storage either way: a failure loses nothing. */
export function mirrorPage(): Promise<boolean> {
  running ??= write().finally(() => {
    running = null
  })
  return running
}

async function write(): Promise<boolean> {
  try {
    const now = readPageStore(window.localStorage)
    for (const [key, value] of Object.entries(now)) if (value.length > MAX_PAGE_VALUE) delete now[key]
    const changes = pageChanges(now, kept ?? {})
    if (Object.keys(changes).length > 0) await api.savePageStore(changes)
    kept = now
    if (window.localStorage.getItem(PAGE_KEPT) === null) window.localStorage.setItem(PAGE_KEPT, '1')
  } catch {
    // Tried again in a moment.
  }
  return true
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
  await put(MEMORY, async (value) => (await import('../q/memory')).restore(value, mode === 'replace'))
  await put(CHECKINS, async (value) => (await import('../q/behavior/Editor')).addCheckins(value))
  await put(LESSONS, (value) => store.setItem(LESSONS, lessons(store.getItem(LESSONS), value, mode === 'replace')))
  for (const [key, value] of Object.entries(page)) {
    if (key === MEMORY || key === CHECKINS || key === LESSONS || key === SIGHTS) continue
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
