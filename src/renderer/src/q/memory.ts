/**
 * What Q holds while the app runs: what he told it and their chat (saved.ts says how it is kept),
 * and where he is in it. Everything he tells Q is stored at once in the browser's storage, with the
 * newest of the chat, and a second later in the notes file (notesFile.ts), the chat whole.
 */
import type { LabRoute } from './research/routes'
import { create } from 'zustand'
import { tradeDay } from '@shared/bias/clock'
import { appNow } from '../state/store'
import { ALL_LOST, MAX_FACT, MAX_FACTS, NEWEST, nothingSaved, readSaved, withoutNoteWords, writtenOut, type Fact, type Line, type Preferences, type Saved } from './saved'

export { chatLine, type Fact, type Line, type Preferences, type ReadsAnswer, type TimelineAnswer } from './saved'

export interface Navigation {
  openQ: () => void
  openTrades: () => void
  openNews: () => void
}
export type Screen = 'lab' | 'home' | 'insights' | 'learn' | 'settings' | 'history' | 'flow' | 'candles'
export type Lane = 'ask' | 'log' | 'followup' | 'remember'

export const KEY = 'tn.q.coach.1'
/** Before the date: a memory of which something could not be read, as it was. */
const UNREAD = 'tn.q.coach.unread.'

/** Puts a memory that could not all be read aside, once. False: there is no room for it. */
function setAside(raw: string): boolean {
  const day = new Date().toISOString().slice(0, 10)
  for (let n = 1; ; n++) {
    const name = UNREAD + day + (n > 1 ? '.' + n : '')
    try {
      const there = localStorage.getItem(name)
      if (there === null) localStorage.setItem(name, raw)
      else if (there !== raw) continue
      return true
    } catch {
      return false
    }
  }
}

/** `raw`: as it was stored. `broken`: none of it could be read. `older`: a version that has not the whole chat in the notes file saved it. */
function load(): { raw: string | null; saved: Saved; broken: boolean; older: boolean; aside: boolean } {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {
    // Without the browser's storage Q starts empty, and says so when it saves.
  }
  if (raw === null) return { raw, saved: nothingSaved(), broken: false, older: false, aside: true }
  const read = readSaved(raw)
  const aside = read?.lost === '' || setAside(raw)
  return read ? { raw, saved: read.saved, broken: false, older: !read.whole, aside } : { raw, saved: { ...nothingSaved(), told: ALL_LOST }, broken: true, older: false, aside }
}
export const initial = load()
let aside = initial.aside
/** Whether the stored memory may be written over: not while something in it could not be read and has no copy. */
export const canWrite = (): boolean => (aside ||= setAside(initial.raw!))

interface State extends Omit<Saved, 'lines'> {
  lab?: LabRoute
  review?: { id: string; header: string }
  listenRequested: boolean
  pendingVoice?: { raw: string; draft: string; lane: Lane }
  error: string
  lines: Line[]
  screen: Screen
  draft: string
  lane: Lane
  link: string
  /** A short job a button started: a picture on its way, a file. */
  busy: string
  /** What Q is doing with what he sent. Nothing waits for it. */
  working: string
  images: string[]
  warning: string
  topic: string
  query: string
  settings: 'model' | 'voice' | 'memory' | 'reminders'
  study: string
  flow: string
}
export const useQ = create<State>(() => ({
  ...initial.saved,
  listenRequested: false,
  error: !aside ? 'Q could not read saved memory. Storage is paused to preserve your existing data.' : '',
  screen: 'home',
  draft: '',
  lane: 'ask',
  link: '',
  busy: '',
  working: '',
  images: [],
  warning: '',
  query: '',
  topic: '',
  settings: 'model',
  study: '',
  flow: ''
}))
export const q = useQ.getState
export const patch = useQ.setState

let saved = (): void => undefined
/** What is done each time something was stored (notesFile.ts). */
export const whenSaved = (then: () => void): void => void (saved = then)
export function save() {
  if (!canWrite()) return
  // With the storage nearly full a shorter chat still fits; the notes file has all of it.
  for (const newest of [NEWEST, 60, 0]) {
    try {
      localStorage.setItem(KEY, writtenOut(q(), newest))
      if (q().error) patch({ error: '' })
      saved()
      return
    } catch {
      // Less of it, then.
    }
  }
  patch({ error: 'Q’s memory could not be saved: the disk may be full. Your notes and trades are separate.' })
}
export function preference(change: Partial<Preferences>) {
  patch({ prefs: { ...q().prefs, ...change } })
  save()
}

/** `after`: the line it answers, when he may have gone on since. It goes under that one, and nowhere when he deleted it. */
export function addLine(who: Line['who'], text: string, extra: Partial<Line> = {}, after?: Line): Line {
  const { lines, thread } = q()
  const line: Line = withoutNoteWords({ who, id: crypto.randomUUID(), thread, at: after?.at ?? appNow(), ...extra, text: text.slice(0, 23999) })
  const place = after ? lines.findIndex((other) => other.id === after.id) + 1 : lines.length
  if (after && place === 0) return line
  const next = lines.toSpliced(place, 0, line)
  // Keep only two recent image pairs in memory. Chat exports and disk history never contain pixels.
  let kept = 0
  for (let i = next.length - 1; i >= 0; i--) {
    const item = next[i]!
    if (item.images && ++kept > 2) next[i] = { ...item, images: undefined, marks: undefined }
  }
  patch({ lines: next })
  save()
  return line
}
/** What stands in the box, and what hangs on it. */
export type Box = Pick<State, 'draft' | 'lane' | 'link' | 'images' | 'flow' | 'pendingVoice' | 'review'>
export function hasDraft({ draft, images, flow }: Pick<Box, 'draft' | 'images' | 'flow'> = q()): boolean {
  return draft.trim() !== '' || images.length > 0 || flow !== ''
}
/** Back in the box: it could not be sent, or the app was closed over it. What he has typed since stays after it. */
export function putBack(box: Box, warning = '') {
  const since = q()
  patch({
    ...box,
    draft: [box.draft, since.draft].filter((text) => text.trim()).join('\n'),
    images: [...box.images, ...since.images],
    flow: box.flow || since.flow,
    pendingVoice: since.draft.trim() ? undefined : box.pendingVoice,
    warning
  })
}

/** When something was last said in a chat. */
const lastSaid = (id: string) => q().lines.findLast((line) => line.thread === id)?.at
/** The trading day he opened this chat on. '': before the app started. */
let opened = ''
/** Opens another chat, or a new one. What stands in the box stays there. */
export function startThread(id: string = crypto.randomUUID()) {
  opened = tradeDay(appNow())
  patch({ thread: id, ...(hasDraft() ? {} : { warning: '', pendingVoice: undefined, link: '', review: undefined, lane: 'ask' as const, draft: '' }) })
  save()
}
/** Back to today's chat from an older one. */
export function toToday() {
  const today = tradeDay(appNow())
  const said = lastSaid(q().thread)
  if (said !== undefined && tradeDay(said) !== today) startThread(q().lines.findLast((line) => tradeDay(line.at) === today)?.thread)
}
/** From 5 PM CT Q is a clean page: each trading day has a chat of its own. One he is in the middle of goes on. */
export function newDay() {
  const { thread, busy, working } = q()
  if (opened !== tradeDay(appNow()) && !busy && !working && appNow() - (lastSaid(thread) ?? 0) >= 3_600_000) toToday()
}
export function remember(text: string, kind: Fact['kind'] = 'Rule') {
  const clean = text.trim()
  if (!clean || clean.length > MAX_FACT) throw new Error('Use between 1 and 20,000 characters per reference.')
  const facts = q().facts
  if (facts.some((f) => f.text === clean)) return 'That is already in my memory.'
  if (facts.length >= MAX_FACTS) throw new Error('Memory is full. Export it and remove some references.')
  patch({ facts: [{ id: crypto.randomUUID(), text: clean, at: appNow(), kind }, ...facts] })
  save()
  return q().error || 'Saved on this device. You can edit or forget it under Memory.'
}
/** A rule or reference taken away. Returns the way back, to where it was. */
export function forget(id: string): () => void {
  const facts = q().facts
  const at = facts.findIndex((f) => f.id === id)
  const gone = facts[at]
  patch({ facts: facts.filter((f) => f.id !== id) })
  save()
  return () => {
    if (!gone || q().facts.some((f) => f.id === id || f.text === gone.text)) return
    patch({ facts: q().facts.toSpliced(at, 0, gone) })
    save()
  }
}

export function relevant(facts: Fact[], query: string) {
  const keys = new Set(
    query
      .toLowerCase()
      .match(/[a-z0-9]{3,}/g)
      ?.filter(
        (k) => !['how', 'the', 'this', 'that', 'for', 'what', 'and', 'was', 'from', 'have', 'you', 'can', 'are'].includes(k)
      )
  )
  return facts
    .map((f) => {
      const words = new Set(f.text.toLowerCase().match(/[a-z0-9]{3,}/g))
      return { f, n: [...keys].filter((k) => words.has(k)).length }
    })
    .filter(({ f, n }) => f.kind !== 'Reference' || n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 8)
    .map(({ f }) => f.kind + ' · ' + f.text.slice(0, 1900))
}
export function navigate(screen: Screen, extra: Partial<State> = {}) {
  patch({ screen, lab: undefined, warning: '', ...extra })
}
export function addReminder(text: string, id: string) {
  const line = id + '|' + text
  if (q().reminders.some((item) => item.startsWith(id + '|'))) return false
  patch({ reminders: [line, ...q().reminders].slice(0, 80) })
  save()
  return true
}
