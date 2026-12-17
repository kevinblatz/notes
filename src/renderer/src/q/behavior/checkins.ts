import { z } from 'zod'
import { isDayKey, isTimeZone } from '@shared/trades/time'
import type { Entry } from '@shared/trades/types'

export const moods = ['Calm', 'Focused', 'Confident', 'Anxious', 'Fearful', 'Rushed', 'Tired', 'Frustrated', 'FOMO'] as const
const at = z.number().int().nonnegative().safe()
const day = z
  .object({
    sleep: z.number().min(0).max(24).optional(),
    feeling: z.enum(moods).optional(),
    payout: z.literal(true).optional(),
    at
  })
  .strict()
const trade = z
  .object({
    confidence: z.number().int().min(1).max(5).optional(),
    feeling: z.enum(moods).optional(),
    timing: z.enum(['early', 'on plan', 'late']).optional(),
    exit: z.enum(['cut early', 'stopped', 'on plan', 'other']).optional(),
    revenge: z.enum(['yes', 'no']).optional(),
    at
  })
  .strict()

export type DayNote = z.infer<typeof day>
export type TradeNote = z.infer<typeof trade>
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
type StoragePort = { getItem(key: string): string | null; setItem(key: string, value: string): void }

export function decodeCheckins(raw: string): Checkins {
  if (raw.length > 6_000_000) throw new Error('Check-in file exceeds 6 MB.')
  return schema.parse(JSON.parse(raw))
}

export function readCheckins(port: StoragePort): Checkins {
  const raw = port.getItem(CHECKIN_KEY)
  return raw === null ? emptyCheckins() : decodeCheckins(raw)
}

// Keep the records separate from the execution ledger and cloud model context.
// Read the latest storage before applying a change. Surface any failure to the user.
export function changeCheckins(port: StoragePort, edit: (next: Checkins) => void): Checkins {
  const next = readCheckins(port)
  edit(next)
  const json = JSON.stringify(next)
  const valid = decodeCheckins(json)
  port.setItem(CHECKIN_KEY, json)
  return valid
}

/**
 * A trade's check-in moved to another trade: a said-only entry linked by hand to the trade his
 * file brought (trades/said/SaidOnly.tsx). Only when that trade has none of its own, so an answer
 * he gave there is never overwritten; the other then stays where it is. True when it moved.
 */
export function moveTradeCheckin(notes: Checkins, from: string, to: string): boolean {
  const note = notes.trades[from]
  if (!note || from === to || notes.trades[to]) return false
  notes.trades[to] = note
  delete notes.trades[from]
  return true
}

export function mergeBackup(current: Checkins, backup: Checkins): Checkins {
  return { version: 1, days: { ...backup.days, ...current.days }, trades: { ...backup.trades, ...current.trades } }
}

export function setCheckin<T extends { at: number }>(items: Record<string, T>, id: string, note: T) {
  if (Object.entries(note).some(([k, v]) => k !== 'at' && v !== undefined)) items[id] = note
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
