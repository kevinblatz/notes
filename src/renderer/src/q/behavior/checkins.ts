import { z } from 'zod'
import { isDayKey, isTimeZone } from '@shared/trades/time'
import type { Entry } from '@shared/trades/types'

export const moods = ['Calm', 'Focused', 'Confident', 'Anxious', 'Fearful', 'Rushed', 'Tired', 'Frustrated', 'FOMO'] as const
const at = z.number().int().nonnegative().safe()
/** Which of the two counts where an earlier check-in and the page differ. */
const side = z.enum(['check-in', 'page'])
/**
 * First sight (report.ts `firstSight`): what the page said when this version first compared an
 * earlier check-in with it, and, where the two differed, which counted then: his later word, by when
 * the page had last changed. Read with the check-in and moved with it by a link by hand, but stored
 * beside the check-ins, never in them (`SEEN_KEY`): 0.9.0 reads the saved check-ins and a backup
 * file strictly, and a field it does not know would pause all of Behavior there.
 * From then on an answer moves to the page only when the page's answer changes (report.ts `settle`,
 * and `givenAgain` for one he takes off and gives again), so a change that has nothing to do with it
 * (a picture, a star, the import's fills, the journal's clock) moves nothing.
 */
const daySeen = z.object({ at, sleep: z.number().min(0).max(24).optional(), counts: side.optional() }).strict()
const tradeSeen = z
  .object({
    at,
    page: z
      .object({
        revenge: z.literal(true).optional(),
        exit: z.enum(['cut early', 'stopped', 'on plan']).optional(),
        timing: z.enum(['early', 'late']).optional(),
        confidence: z.number().min(0).max(5).optional()
      })
      .strict(),
    counts: z.object({ revenge: side.optional(), exit: side.optional(), timing: side.optional(), confidence: side.optional() }).strict()
  })
  .strict()
const day = z
  .object({
    sleep: z.number().min(0).max(24).optional(),
    feeling: z.enum(moods).optional(),
    payout: z.literal(true).optional(),
    at,
    seen: daySeen.optional()
  })
  .strict()
const trade = z
  .object({
    confidence: z.number().int().min(1).max(5).optional(),
    feeling: z.enum(moods).optional(),
    timing: z.enum(['early', 'on plan', 'late']).optional(),
    exit: z.enum(['cut early', 'stopped', 'on plan', 'other']).optional(),
    revenge: z.enum(['yes', 'no']).optional(),
    at,
    seen: tradeSeen.optional()
  })
  .strict()

export type DayNote = z.infer<typeof day>
export type TradeNote = z.infer<typeof trade>
export type DaySeen = z.infer<typeof daySeen>
export type TradeSeen = z.infer<typeof tradeSeen>
/** First sights to keep (report.ts `firstSight`), by the check-in's key. */
export interface Sight {
  trades: Record<string, TradeSeen>
  days: Record<string, DaySeen>
}
// Creating a timezone formatter once per past session is expensive on a multi-year backup.
const zones = new Set<string>()
const validDay = z
  .string()
  .max(100)
  .refine((key) => {
    if (!isDayKey(key.slice(-10)) || key.at(-11) !== '|') return false
    const zone = key.slice(0, -11)
    if (zones.has(zone)) return true
    if (!isTimeZone(zone)) return false
    if (zones.size < 32) zones.add(zone)
    return true
  })
const validTrade = z.string().regex(/^[A-Za-z0-9_.:-]{1,180}\|\d{1,16}$/)
const schema = z
  .object({
    version: z.literal(1),
    days: z.record(validDay, day),
    trades: z.record(validTrade, trade)
  })
  .strict()

export type Checkins = z.infer<typeof schema>
export const emptyCheckins = (): Checkins => ({ version: 1, days: {}, trades: {} })
export const dayKey = (zone: string, date: string) => zone + '|' + date
export const tradeKey = (entry: Pick<Entry, 'id' | 'createdAt'>) => entry.id + '|' + entry.createdAt
export const CHECKIN_KEY = 'tn.q.behavior.1'
/** The first sights, by the check-in's key (`Sights`). */
export const SEEN_KEY = 'tn.q.behavior.seen.1'
type StoragePort = { getItem(key: string): string | null; setItem(key: string, value: string): void }

/** `of`: when the check-in it was made of was saved. One saved again since (in an older version, which knows no sights) is not seen yet. */
const sights = z
  .object({
    version: z.literal(1),
    days: z.record(validDay, z.object({ of: at, seen: daySeen }).strict()),
    trades: z.record(validTrade, z.object({ of: at, seen: tradeSeen }).strict())
  })
  .strict()
type Sights = z.infer<typeof sights>

/** Nothing stored, or nothing that can be read: no check-in is seen yet (they are only compared again). */
function readSights(port: StoragePort): Sights | null {
  try {
    return sights.parse(JSON.parse(port.getItem(SEEN_KEY) ?? 'null'))
  } catch {
    return null
  }
}

/** The check-ins as every version reads them, and their first sights apart. */
function apart(notes: Checkins): { plain: Checkins; seen: Sights } {
  const seen: Sights = { version: 1, days: {}, trades: {} }
  const plain = emptyCheckins()
  for (const [key, { seen: own, ...note }] of Object.entries(notes.days)) {
    plain.days[key] = note
    if (own) seen.days[key] = { of: note.at, seen: own }
  }
  for (const [key, { seen: own, ...note }] of Object.entries(notes.trades)) {
    plain.trades[key] = note
    if (own) seen.trades[key] = { of: note.at, seen: own }
  }
  return { plain, seen }
}

/** The file Export makes: the check-ins alone, which any version can merge back (their first sights are made again then). */
export const backupText = (notes: Checkins): string => JSON.stringify(apart(notes).plain)

export function decodeCheckins(raw: string): Checkins {
  if (raw.length > 6_000_000) throw new Error('Check-in file exceeds 6 MB.')
  return schema.parse(JSON.parse(raw))
}

export function readCheckins(port: StoragePort): Checkins {
  const raw = port.getItem(CHECKIN_KEY)
  if (raw === null) return emptyCheckins()
  const notes = decodeCheckins(raw)
  const seen = readSights(port)
  for (const [key, sight] of Object.entries(seen?.days ?? {})) if (notes.days[key]?.at === sight.of) notes.days[key]!.seen = sight.seen
  for (const [key, sight] of Object.entries(seen?.trades ?? {})) if (notes.trades[key]?.at === sight.of) notes.trades[key]!.seen = sight.seen
  return notes
}

// Keep the records separate from the execution ledger and cloud model context.
// Read the latest storage before applying a change. Surface any failure to the user.
export function changeCheckins(port: StoragePort, edit: (next: Checkins) => void): Checkins {
  const next = readCheckins(port)
  edit(next)
  const valid = decodeCheckins(JSON.stringify(next))
  const { plain, seen } = apart(valid)
  const before = readSights(port)
  const some = (held: Sights | null): boolean => held !== null && Object.keys(held.days).length + Object.keys(held.trades).length > 0
  const changed = (some(before) || some(seen)) && JSON.stringify(before) !== JSON.stringify(seen)
  if (changed) port.setItem(SEEN_KEY, JSON.stringify(seen))
  try {
    port.setItem(CHECKIN_KEY, JSON.stringify(plain))
  } catch (error) {
    // Nothing was changed: the sights are as they were too.
    if (changed) port.setItem(SEEN_KEY, JSON.stringify(before ?? { version: 1, days: {}, trades: {} }))
    throw error
  }
  return valid
}

/** Saved check-ins that hold a first sight inside (a build between 0.9.0 and this one kept them so) are written as every version reads them. */
export function tidyCheckins(port: StoragePort): void {
  const raw = port.getItem(CHECKIN_KEY)
  if (raw === null) return
  const notes = decodeCheckins(raw)
  if ([...Object.values(notes.days), ...Object.values(notes.trades)].some((note) => note.seen)) changeCheckins(port, () => undefined)
}

/**
 * A trade's check-in moved to another trade: a said-only entry linked by hand to the trade his
 * file brought (trades/said/SaidOnly.tsx). Only when that trade has none of its own, so an answer
 * he gave there is never overwritten; the other then stays where it is. True when it moved.
 */
export function moveTradeCheckin(notes: Checkins, from: string, to: string): boolean {
  const note = notes.trades[from]
  if (!note || from === to || notes.trades[to]) return false
  // Its first sight goes with it: the link brings his words and tags onto this page, and an answer
  // they give as before keeps the later word it had. One this page gives otherwise is the page's.
  notes.trades[to] = note
  delete notes.trades[from]
  return true
}

/** Keeps first sights on the check-ins that have none: one already kept never changes. True when any was added. */
export function keepSight(notes: Checkins, sight: Sight): boolean {
  let added = false
  for (const [key, seen] of Object.entries(sight.trades)) {
    const note = notes.trades[key]
    if (note && !note.seen) {
      note.seen = seen
      added = true
    }
  }
  for (const [key, seen] of Object.entries(sight.days)) {
    const note = notes.days[key]
    if (note && !note.seen) {
      note.seen = seen
      added = true
    }
  }
  return added
}

export function mergeBackup(current: Checkins, backup: Checkins): Checkins {
  return { version: 1, days: { ...backup.days, ...current.days }, trades: { ...backup.trades, ...current.trades } }
}

export function setCheckin<T extends { at: number }>(items: Record<string, T>, id: string, note: T) {
  if (Object.entries(note).some(([k, v]) => k !== 'at' && k !== 'seen' && v !== undefined)) items[id] = note
  else delete items[id]
}

/** Show exactly the explicit overrides on the trade, apart from the journal tags. */
export function checkinText(note: TradeNote) {
  return [
    note.confidence ? 'Confidence ' + note.confidence + '/5' : '',
    note.feeling,
    note.timing && 'Entry ' + note.timing,
    note.exit && 'Exit ' + note.exit,
    note.revenge && (note.revenge === 'yes' ? 'Revenge' : 'No revenge')
  ]
    .filter(Boolean)
    .join(' · ')
}
