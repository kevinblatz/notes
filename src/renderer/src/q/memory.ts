import type { LabRoute } from './research/routes'
import { create } from 'zustand'
import { z } from 'zod'
import type { QAnnotation } from '@shared/qAi'
import { chatText } from '@shared/trades/quotedNotes'
import { appNow } from '../state/store'

export interface Navigation {
  openQ: () => void
  openTrades: () => void
  openNews: () => void
}
export type Screen = 'lab' | 'home' | 'insights' | 'learn' | 'settings' | 'history' | 'flow' | 'candles'
export type Lane = 'ask' | 'log' | 'followup' | 'remember'
const fact = z.object({
  id: z.string(),
  text: z.string().min(1).max(20000),
  at: z.number(),
  kind: z.enum(['Rule', 'Reference', 'Preference'])
})
export type Fact = z.infer<typeof fact>
/**
 * Answers about his notes (q/notes) keep ids and times only: the words are read again from the
 * note each time the answer is shown, so a note switched off or put in the Trash leaves old
 * answers too. An entry is kept by its time (q/notes/collect.ts `EntryRef`), a read by its time
 * too. A damaged value drops only itself (one item of a list, never the rest), never the whole
 * memory, and an older version of the app reads the line without it.
 */
const id = z.string().max(200)
/** A list that keeps each item it can read, up to `max`: a damaged item drops only itself. */
const listOf = <T extends z.ZodType>(item: T, max: number) =>
  z.array(z.unknown()).transform((values) =>
    values
      .flatMap((value) => {
        const parsed = item.safeParse(value)
        return parsed.success ? [parsed.data] : []
      })
      .slice(0, max)
  )
const timeline = z.object({
  from: z.number(),
  to: z.number(),
  label: z.string().max(200),
  items: listOf(
    z.object({
      kind: z.enum(['entry', 'picture', 'trade', 'moment']),
      at: z.number(),
      noteId: id.optional(),
      n: z.number().int().min(1).max(1000).optional(),
      attachmentId: id.optional(),
      entryId: id.optional(),
      momentId: id.optional()
    }),
    100
  )
})
export type TimelineAnswer = z.infer<typeof timeline>
const read = z.object({ noteId: id, at: z.number(), timeKnown: z.boolean().optional() })
const reads = z.object({ target: read.optional().catch(undefined), items: listOf(read, 5) })
export type ReadsAnswer = z.infer<typeof reads>
const chat = z.object({
  id: z.string(),
  thread: z.string(),
  who: z.enum(['Q', 'You']),
  text: z.string().max(24000),
  at: z.number(),
  topic: z.string().optional(),
  evidence: z.string().optional(),
  source: z.string().optional(),
  decision: z.string().optional(),
  research: z
    .enum(['replay', 'machine', 'matches', 'scenarios', 'behavior', 'prices', 'moments', 'home'])
    .transform((value) => (value === 'machine' ? undefined : value))
    .optional(), // Preserve earlier messages without a retired link.
  researchQuery: z.string().optional(),
  entry: z.string().optional(),
  chartCount: z.number().optional(),
  engine: z.string().optional(),
  engineModel: z.string().optional(),
  heard: z.string().max(12000).optional(),
  timeline: timeline.optional().catch(undefined),
  reads: reads.optional().catch(undefined)
})
/** One chat line as it is kept. */
export const chatLine = chat
/**
 * His notes around a trade, quoted in a message he sent (a review draft, Add context with Q), are
 * kept as one line that says how many entries there were, never their words (shared/trades/
 * quotedNotes.ts `chatText`): the words stay in his notes, so a note he switches off leaves nothing
 * of itself in Q's memory, in its backup or in a conversation sent to a model later.
 */
const withoutNoteWords = <T extends { text: string; evidence?: string; researchQuery?: string; heard?: string }>(line: T): T => {
  const next = { ...line, text: chatText(line.text) }
  // The question an answer was looked up with, and what Q heard, are his message too.
  for (const field of ['evidence', 'researchQuery', 'heard'] as const) if (typeof line[field] === 'string') next[field] = chatText(line[field]!)
  return (['text', 'evidence', 'researchQuery', 'heard'] as const).every((field) => next[field] === line[field]) ? line : next
}
/**
 * A chat line as Q holds it. `images` and `marks` stay in this window only, and so does `shown`: a
 * model's answer to a message that quoted his notes, shown in place of its kept `text`
 * (shared/trades/quotedNotes.ts `NOTES_ANSWER`), since it can repeat their words.
 */
export type Line = z.infer<typeof chat> & { images?: string[]; marks?: QAnnotation[]; shown?: string }
const options = z.object({
  active: z.boolean(),
  events: z.boolean(),
  coach: z.boolean(),
  clock: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  daily: z.boolean(),
  limit: z.number().int().min(0).max(1000),
  streak: z.number().int().min(0).max(50),
  spoken: z.boolean(),
  cloudMemory: z.boolean(),
  cloudStats: z.boolean(),
  plan: z.string().max(260),
  watchTime: z.boolean(),
  activatedAt: z.number()
})
export type Preferences = z.infer<typeof options>
const persisted = z.object({
  version: z.literal(1),
  facts: z.array(fact).max(1500),
  lines: z.array(chat).max(400),
  prefs: options,
  thread: z.string(),
  reminders: z.array(z.string()).max(80)
})
type Saved = z.infer<typeof persisted>
const key = 'tn.q.coach.1'
const empty = (): Saved => ({
  version: 1,
  facts: [],
  lines: [],
  reminders: [],
  thread: crypto.randomUUID(),
  prefs: {
    active: true,
    events: true,
    coach: true,
    clock: '16:05',
    daily: true,
    limit: 0,
    streak: 2,
    spoken: false,
    cloudMemory: false,
    cloudStats: false,
    watchTime: false,
    plan: '',
    activatedAt: 0
  }
})
function load() {
  try {
    const raw = localStorage.getItem(key)
    const data = raw ? persisted.parse(JSON.parse(raw)) : empty()
    return { data: { ...data, lines: data.lines.map(withoutNoteWords) }, error: '' }
  } catch {
    return { data: empty(), error: 'Q could not read saved memory. Storage is paused to preserve your existing data.' }
  }
}
const initial = load()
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
  busy: string
  images: string[]
  warning: string
  topic: string
  query: string
  settings: 'model' | 'voice' | 'memory' | 'reminders'
  study: string
  flow: string
}
export const useQ = create<State>(() => ({
  ...initial.data,
  listenRequested: false,
  error: initial.error,
  screen: 'home',
  draft: '',
  lane: 'ask',
  link: '',
  busy: '',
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
export function snapshot(): Saved {
  const { facts, lines, thread, reminders, prefs } = q()
  return persisted.parse({ version: 1, facts, lines, thread, reminders, prefs })
}
export function save() {
  if (initial.error) return
  try {
    localStorage.setItem(key, JSON.stringify(snapshot()))
    if (q().error) patch({ error: '' })
  } catch {
    patch({
      error:
        'Q memory could not be saved. Export your memory, then remove old chats or references. Your Trades journal is separate.'
    })
  }
}
export function preference(change: Partial<Preferences>) {
  patch({ prefs: { ...q().prefs, ...change } })
  save()
}
export function addLine(who: Line['who'], text: string, extra: Partial<Line> = {}) {
  const { lines, thread } = q()
  const next = [...lines, withoutNoteWords({ who, id: crypto.randomUUID(), thread, at: appNow(), ...extra, text: text.slice(0, 23999) })].slice(-400)
  // Keep only two recent image pairs in memory. Chat exports and disk history never contain pixels.
  let kept = 0
  for (let i = next.length - 1; i >= 0; i--) {
    const item = next[i]!
    if (item.images && ++kept > 2) next[i] = { ...item, images: undefined, marks: undefined }
  }
  patch({ lines: next })
  save()
}
export function startThread(id: string = crypto.randomUUID()) {
  if (q().busy) return
  patch({
    screen: 'home',
    pendingVoice: undefined,
    thread: id,
    link: '',
    review: undefined,
    lane: 'ask',
    warning: '',
    images: [],
    flow: '',
    draft: '',
    study: '',
    query: ''
  })
  save()
}
export function remember(text: string, kind: Fact['kind'] = 'Rule') {
  const clean = text.trim()
  if (!clean || clean.length > 20000) throw new Error('Use between 1 and 20,000 characters per reference.')
  const facts = q().facts
  if (facts.some((f) => f.text === clean)) return 'That is already in my memory.'
  if (facts.length >= 1500) throw new Error('Memory is full. Export it and remove some references.')
  patch({ facts: [{ id: crypto.randomUUID(), text: clean, at: appNow(), kind }, ...facts] })
  save()
  return q().error || 'Saved on this device. You can edit or forget it under Memory.'
}
/** `settings`: his choices for Q come from there too, not only its memory and chat. */
export function restore(raw: string, settings = false) {
  const parsed = persisted.parse(JSON.parse(raw))
  const merged = {
    ...q(),
    ...(settings ? { prefs: parsed.prefs } : {}),
    facts: [
      ...new Map([...new Map([...parsed.facts, ...q().facts].map((f) => [f.id, f])).values()].map((f) => [f.text, f])).values()
    ],
    lines: [...new Map([...parsed.lines.map(withoutNoteWords), ...q().lines].map((l) => [l.id, l])).values()].sort((a, b) => a.at - b.at).slice(-400)
  }
  if (initial.error) throw new Error('Cannot replace unreadable memory.')
  const checked = persisted.parse(merged)
  localStorage.setItem(key, JSON.stringify(checked))
  patch({ facts: checked.facts, lines: checked.lines, prefs: checked.prefs, error: '' })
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
export function latestReminder() {
  return q().reminders[0]?.split('|').slice(1).join('|') ?? ''
}
