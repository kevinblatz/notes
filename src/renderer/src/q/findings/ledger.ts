/**
 * What Q keeps of the patterns it finds: which cut, since when, how far it got and when he was told.
 * No words, no prices and no trades: everything else is worked out from his journal each time.
 *
 *   noted(ledger, findings)          what the last reading found, kept for the next one
 *   toTell(findings, ledger, day)    the one pattern a week line may tell on that day
 *   told(ledger, finding, day)       he was told, so he is not told again
 *   heldFrom(ledger)                 the part of it a level depends on (level.ts)
 *   joined(ledger, other)            put with the one of a Memory file (notesFile.ts)
 *
 * It is needed for two things only. A pattern is told once at each level, in the week it got there. And
 * a pattern that rests on words he wrote weeks later cannot count the trades in between as proof.
 * Without it, patterns start again as new.
 */
import type { DayKey } from '@shared/trades/types'
import type { Finding, Findings, Held, Level } from './level'

export interface Kept {
  /** The cut (cuts.ts): ids and numbers. */
  id: string
  version: number
  /** The first day it was "so far", whatever became of it. */
  firstSeen: DayKey
  level: Level
  /** The day he was told, for each level. */
  lastTold: Partial<Record<Level, DayKey>>
}
export interface Ledger {
  version: 1
  /** The last day Q has read. */
  ran: DayKey | null
  rows: Kept[]
}

/** A cut as it was defined when it was found. */
export const keyOf = (cut: { id: string; version: number }): string => `${cut.id}@${cut.version}`

export const FOUND_KEY = 'tn.q.found.1'
const ROWS_MAX = 200
const LEVELS: readonly Level[] = ['count', 'early', 'holds', 'faded']

export const emptyLedger = (): Ledger => ({ version: 1, ran: null, rows: [] })

const isDay = (value: unknown): value is DayKey => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whatever a file or an older program left there: the parts that can be read, and never an error. */
export function ledgerFrom(raw: unknown): Ledger {
  if (!isObject(raw) || raw.version !== 1 || !Array.isArray(raw.rows)) return emptyLedger()
  const rows = new Map<string, Kept>()
  for (const row of raw.rows) {
    if (!isObject(row) || typeof row.id !== 'string' || !/^[\w:+-]{1,200}$/.test(row.id) || !Number.isSafeInteger(row.version) || !isDay(row.firstSeen)) continue
    const level = LEVELS.find((one) => one === row.level)
    if (!level) continue
    const days = isObject(row.lastTold) ? row.lastTold : {}
    const lastTold: Kept['lastTold'] = {}
    for (const one of LEVELS) if (isDay(days[one])) lastTold[one] = days[one]
    const kept: Kept = { id: row.id, version: row.version as number, firstSeen: row.firstSeen, level, lastTold }
    rows.set(keyOf(kept), kept)
  }
  return { version: 1, ran: isDay(raw.ran) ? raw.ran : null, rows: [...rows.values()].slice(-ROWS_MAX) }
}

export function readLedger(storage: Pick<Storage, 'getItem'>): Ledger {
  try {
    return ledgerFrom(JSON.parse(storage.getItem(FOUND_KEY) ?? 'null'))
  } catch {
    return emptyLedger()
  }
}

export function writeLedger(storage: Pick<Storage, 'setItem'>, ledger: Ledger): void {
  try {
    storage.setItem(FOUND_KEY, JSON.stringify(ledger))
  } catch {
    // No room: the patterns start again as new the next time.
  }
}

const wasTold = (row: Kept): boolean => !!(row.lastTold.early ?? row.lastTold.holds)

export const heldFrom = (ledger: Ledger): Held => ({ ran: ledger.ran, rows: new Map(ledger.rows.map((row) => [keyOf(row), { firstSeen: row.firstSeen, told: wasTold(row) }])) })

/** The ledger after a reading of everything he has. The same object when nothing changed. */
export function noted(ledger: Ledger, findings: Findings): Ledger {
  if (findings.upTo === null) return ledger
  const rows = new Map(ledger.rows.map((row) => [keyOf(row), row]))
  let changed = false
  for (const { id, version, seen, level } of findings.found) {
    const key = keyOf({ id, version })
    const row = rows.get(key)
    if (row?.level === level) continue
    // The last one touched goes last, so the ones that go when there are too many are the oldest.
    rows.delete(key)
    rows.set(key, row ? { ...row, level } : { id, version, firstSeen: seen, level, lastTold: {} })
    changed = true
  }
  const ran = ledger.ran !== null && ledger.ran > findings.upTo ? ledger.ran : findings.upTo
  return changed || ran !== ledger.ran || rows.size > ROWS_MAX ? { version: 1, ran, rows: [...rows.values()].slice(-ROWS_MAX) } : ledger
}

const rowOf = (ledger: Ledger, finding: Finding): Kept | undefined => ledger.rows.find((row) => keyOf(row) === keyOf(finding))

/**
 * The one pattern the line under a week may tell on `day`: what it told that day, so the page never
 * changes; else one he was told that no longer holds; else the first of the list that is new to him.
 */
export function toTell(findings: Findings, ledger: Ledger, day: DayKey): Finding | null {
  const at = (finding: Finding): DayKey | undefined => {
    if (finding.level === 'count') return undefined
    const { lastTold = {} } = rowOf(ledger, finding) ?? {}
    return lastTold[finding.level] ?? (finding.level === 'early' ? lastTold.holds : undefined)
  }
  const fresh = findings.list.filter((finding) => at(finding) === undefined)
  return findings.list.find((finding) => at(finding) === day) ?? fresh.find((finding) => finding.level === 'faded') ?? fresh[0] ?? null
}

export function told(ledger: Ledger, finding: Finding, day: DayKey): Ledger {
  const { level } = finding
  if (level === 'count' || rowOf(ledger, finding)?.lastTold[level]) return ledger
  const row = rowOf(ledger, finding) ?? { id: finding.id, version: finding.version, firstSeen: finding.seen ?? day, level, lastTold: {} }
  return { ...ledger, rows: [...ledger.rows.filter((one) => one !== row), { ...row, lastTold: { ...row.lastTold, [level]: day } }].slice(-ROWS_MAX) }
}

/** Both, for a file of Q's memory put with the one here: the first day of the two, and what he was told by either he was told. */
export function joined(ledger: Ledger, other: Ledger): Ledger {
  const rows = new Map(other.rows.map((row) => [keyOf(row), row]))
  for (const row of ledger.rows) {
    const theirs = rows.get(keyOf(row))
    rows.delete(keyOf(row))
    rows.set(keyOf(row), theirs ? { ...row, firstSeen: theirs.firstSeen < row.firstSeen ? theirs.firstSeen : row.firstSeen, lastTold: { ...theirs.lastTold, ...row.lastTold } } : row)
  }
  const ran = [ledger.ran, other.ran].filter((day) => day !== null).sort().at(-1) ?? null
  return { version: 1, ran, rows: [...rows.values()].slice(-ROWS_MAX) }
}
