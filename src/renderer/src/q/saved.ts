/**
 * Q's memory as it is kept (`tn.q.coach.1`): the rules and references he told it, the newest of the
 * chat, his choices for Q and the reminders already said.
 *
 * It is read piece by piece: what cannot be read leaves out only itself, and is counted (`lost`).
 * It is written so that 0.9.0 and before still open it, which read it whole or not at all: never a
 * value of theirs they would refuse, never more than their 400 chat lines. What they do not know
 * they leave out when they save, which is how the next start of this version sees that one of them
 * ran since (`whole`). The chat itself is in the notes file, whole (@shared/qDays.ts).
 */
import { z } from 'zod'
import type { QAnnotation } from '@shared/qAi'
import { LAST_YEAR } from '@shared/bias/clock'
import { chatText } from '@shared/trades/quotedNotes'

export const MAX_FACT = 20_000
export const MAX_FACTS = 1500
/** How many of the newest chat lines are kept with the memory. */
export const NEWEST = 400
const MAX_REMINDERS = 80

const fact = z.object({
  id: z.string().min(1).catch(() => crypto.randomUUID()),
  text: z.string().min(1).max(MAX_FACT),
  at: z.number().catch(0),
  kind: z.enum(['Rule', 'Reference', 'Preference']).catch('Rule')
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
/** Something besides the words of a line: damaged, or of a later version, the line is read without it. */
const besides = <T extends z.ZodType>(value: T) => value.optional().catch(undefined)
/** One chat line as it is kept. */
export const chatLine = z.object({
  id: z.string().min(1).max(200).catch(() => crypto.randomUUID()),
  thread: z.string().catch(''),
  who: z.enum(['Q', 'You']),
  text: z.string().max(24000),
  at: z.number().min(0).max(LAST_YEAR),
  topic: besides(z.string()),
  evidence: besides(z.string()),
  source: besides(z.string()),
  decision: besides(z.string()),
  // 0.9.0 and before refuse all of Q's memory for a name that is not here: a new one stays out of it.
  research: besides(
    z
      .enum(['replay', 'machine', 'matches', 'scenarios', 'behavior', 'prices', 'moments', 'home'])
      .transform((value) => (value === 'machine' || value === 'moments' ? undefined : value)) // Preserve earlier messages without a retired link.
  ),
  researchQuery: besides(z.string()),
  entry: besides(z.string()),
  /** The rule this line says is saved: its Undo takes it back. */
  fact: besides(z.string()),
  chartCount: besides(z.number()),
  engine: besides(z.string()),
  engineModel: besides(z.string()),
  heard: besides(z.string().max(12000)),
  timeline: besides(timeline),
  reads: besides(reads)
})
export type KeptLine = z.infer<typeof chatLine>
/**
 * A chat line as Q holds it. `images` and `marks` stay in this window only, and so does `shown`: a
 * model's answer to a message that quoted his notes, shown in place of its kept `text`
 * (shared/trades/quotedNotes.ts `NOTES_ANSWER`), since it can repeat their words.
 */
export type Line = KeptLine & { images?: string[]; marks?: QAnnotation[]; shown?: string }
/**
 * His notes around a trade, quoted in a message he sent (a review draft, Add context with Q), are
 * kept as one line that says how many entries there were, never their words (shared/trades/
 * quotedNotes.ts `chatText`): the words stay in his notes, so a note he switches off leaves nothing
 * of itself in Q's memory, in its backup or in a conversation sent to a model later.
 */
export const withoutNoteWords = <T extends { text: string; evidence?: string; researchQuery?: string; heard?: string }>(line: T): T => {
  const next = { ...line, text: chatText(line.text) }
  // The question an answer was looked up with, and what Q heard, are his message too.
  for (const field of ['evidence', 'researchQuery', 'heard'] as const) if (typeof line[field] === 'string') next[field] = chatText(line[field]!)
  return (['text', 'evidence', 'researchQuery', 'heard'] as const).every((field) => next[field] === line[field]) ? line : next
}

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
  /** Nothing reads it: a reminder of 0.9.0's, of the hour it called his best. It stays because 0.9.0 refuses all of Q's memory without it. */
  watchTime: z.boolean(),
  activatedAt: z.number().catch(1)
})
export type Preferences = z.infer<typeof options>
const FIRST: Preferences = {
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

export interface Saved {
  facts: Fact[]
  lines: KeptLine[]
  prefs: Preferences
  thread: string
  reminders: string[]
  /** What could not be read, until he has seen it. */
  told: string
}
export const nothingSaved = (): Saved => ({ facts: [], lines: [], prefs: FIRST, thread: crypto.randomUUID(), reminders: [], told: '' })

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The items of a list that can be read, and how many cannot. A list that is none counts as one. */
function items<T extends z.ZodType>(value: unknown, item: T): { read: z.infer<T>[]; lost: number } {
  if (value === undefined) return { read: [], lost: 0 }
  if (!Array.isArray(value)) return { read: [], lost: 1 }
  const read = value.flatMap((one) => {
    const parsed = item.safeParse(one)
    return parsed.success ? [parsed.data] : []
  })
  return { read, lost: value.length - read.length }
}

/** Each choice by itself; one that cannot be read is as `base` has it. */
function choices(value: unknown, base: Preferences): { read: Preferences; lost: number } {
  if (!isObject(value)) return { read: base, lost: value === undefined ? 0 : 1 }
  const read: Record<string, unknown> = { ...base }
  let lost = 0
  for (const [name, choice] of Object.entries(options.shape)) {
    if (value[name] === undefined) continue
    const parsed = choice.safeParse(value[name])
    if (parsed.success) read[name] = parsed.data
    else lost++
  }
  return { read: read as Preferences, lost }
}

/** What could not be read, in one line for him; '' when nothing was lost. */
function lostWords(rules: number, settings: number, lines: number): string {
  if (rules > 0) return `${rules === 1 ? 'One of your rules' : `${rules} of your rules`} could not be read. A copy is kept.`
  if (settings > 0) return `${settings === 1 ? 'One setting' : `${settings} settings`} could not be read. Your rules are all here.`
  if (lines > 0) return `${lines === 1 ? 'One chat line' : `${lines} chat lines`} could not be read. Your rules are all here.`
  return ''
}
/** Nothing of it could be read. */
export const ALL_LOST = 'What Q remembered could not be read. A copy is kept.'

export interface Read {
  saved: Saved
  lost: string
  /** Written by a version that has the whole chat in the notes file; one before that left the mark out. */
  whole: boolean
}

/**
 * Everything of a stored or exported memory that can be read. Null: it is no memory of Q's. A
 * choice that is not there is as `base` has it; `settings` false leaves them all as they are there.
 */
export function readSaved(text: string, base: Preferences = FIRST, settings = true): Read | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(raw) || (!Array.isArray(raw.facts) && !Array.isArray(raw.lines))) return null
  const facts = items(raw.facts, fact)
  const earlier = items(raw.earlier, chatLine)
  const lines = items(raw.lines, chatLine)
  // There is a memory, so he has used Q: its reminders do not wait until he opens it again.
  const prefs = choices(settings ? raw.prefs : undefined, { ...base, activatedAt: base.activatedAt || 1 })
  const told = typeof raw.told === 'string' ? raw.told : ''
  const lost = lostWords(facts.lost, prefs.lost, lines.lost + earlier.lost)
  return {
    saved: {
      facts: facts.read,
      lines: [...earlier.read, ...lines.read].map(withoutNoteWords),
      prefs: prefs.read,
      thread: typeof raw.thread === 'string' && raw.thread ? raw.thread : crypto.randomUUID(),
      reminders: items(raw.reminders, z.string()).read,
      told: lost || told
    },
    lost,
    whole: raw.chat === 1
  }
}

/** Each line and rule through its schema once, however often it is saved. */
const checked = new WeakMap<object, unknown>()
function valid<T extends z.ZodType>(value: object, schema: T): z.infer<T> | null {
  let known = checked.get(value)
  if (known === undefined) {
    const parsed = schema.safeParse(value)
    known = parsed.success ? parsed.data : null
    checked.set(value, known)
  }
  return known as z.infer<T> | null
}
/** A line as it is kept: its words and links, never its pictures. */
export const keptLine = (line: Line): KeptLine | null => valid(line, chatLine)
/** One line of the notes file's, or null when it cannot be read. */
export function readLine(value: unknown): KeptLine | null {
  const parsed = chatLine.safeParse(value)
  return parsed.success ? withoutNoteWords(parsed.data) : null
}

type Held = Omit<Saved, 'lines'> & { lines: Line[] }
const readable = (held: Held, lines: Line[]) => ({
  version: 1,
  chat: 1,
  facts: held.facts.slice(0, MAX_FACTS).flatMap((item) => valid(item, fact) ?? []),
  lines: lines.flatMap((line) => keptLine(line) ?? []),
  prefs: choices(held.prefs, FIRST).read,
  thread: held.thread,
  reminders: held.reminders.slice(0, MAX_REMINDERS)
})
/** What is stored, with the `newest` chat lines. Whatever it is given, 0.9.0 can read it. */
export const writtenOut = (held: Held, newest = NEWEST): string =>
  JSON.stringify({ ...readable(held, newest > 0 ? held.lines.slice(-newest) : []), ...(held.told ? { told: held.told } : {}) })

/** What Export writes: all of the chat and `more`, in a file 0.9.0 reads too (the newest of the chat). */
export function exported(held: Held, more: object = {}): string {
  const earlier = held.lines.slice(0, -NEWEST).flatMap((line) => keptLine(line) ?? [])
  return JSON.stringify({ ...readable(held, held.lines.slice(-NEWEST)), ...(earlier.length > 0 ? { earlier } : {}), ...more }, null, 2)
}
