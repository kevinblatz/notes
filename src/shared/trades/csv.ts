/**
 * The journal as a spreadsheet: one row per leg (an entry without legs: one row), so money can
 * be added per account. The facts of the entry repeat on each of its rows.
 *
 * Written for Excel and for any other reader: UTF-8 with a byte-order mark, CRLF line ends,
 * RFC 4180 quoting. Numbers are left as plain numbers (a point for decimals, no thousands mark,
 * no currency sign). A text cell that would be taken for a formula (it starts with = + - @) gets
 * a leading apostrophe: his paragraphs are free text and must never run as one.
 */
import { BOOK_NAME, bookOf } from './book'
import { inNoFigure, inScope, isSaidOnly, legAccounts, legContracts, legNet, outcomeOf, planOf, pointsOf, realizedR } from './math'
import { isLive, labelOf, sessionKey } from './query'
import { clockText, journalClock, weekdayOf } from './time'
import type { ClockMinutes, Entry, EntryData, JournalConfig, Leg, Phase, Scope } from './types'

type Cell = { text: string; number: boolean }

const BOM = '﻿'
const CRLF = '\r\n'
const NO_CELL: Cell = { text: '', number: false }

const text = (value: string | null | undefined): Cell => (value ? { text: value, number: false } : NO_CELL)
const count = (value: number | null): Cell => (value === null ? NO_CELL : { text: String(Math.trunc(value)), number: true })
const yesNo = (value: boolean): Cell => text(value ? 'yes' : 'no')

/** Hundredths as a plain decimal: 610425 is 6104.25, 1600 is 16, −450 is -4.5. */
function decimal(value: number | null): Cell {
  if (value === null) return NO_CELL
  const whole = Math.trunc(Math.abs(value) / 100)
  const rest = Math.abs(value) % 100
  const fraction = rest === 0 ? '' : `.${String(rest).padStart(2, '0').replace(/0$/, '')}`
  return { text: `${value < 0 ? '-' : ''}${whole}${fraction}`, number: true }
}

/** Cents as dollars, always to the cent: 48000 is 480.00. */
function dollars(cents: number | null): Cell {
  if (cents === null) return NO_CELL
  return { text: `${cents < 0 ? '-' : ''}${Math.trunc(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`, number: true }
}

const time = (min: ClockMinutes | null): Cell => (min === null ? NO_CELL : text(clockText(min)))

/** A text cell made safe for a spreadsheet: it can never start a formula. */
export function neutralise(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
}

function write(cell: Cell): string {
  if (cell.number) return cell.text
  const safe = neutralise(cell.text)
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const TAKE_AGAIN = { yes: 'yes', change: 'with a change', no: 'no' } as const

type Row = { entry: Entry; data: EntryData; leg: Leg | null; config: JournalConfig; scope: Scope }

const names = (ids: readonly string[], list: ReadonlyArray<{ id: string; name: string }>): Cell => text([...new Set(ids)].map((id) => list.find((item) => item.id === id)?.name ?? id).join('; '))
const statesOf = (row: Row, phase: Phase | null): Cell => names(row.data.states.filter((state) => state.phase === phase).map((state) => state.id), row.config.states)
const accountOf = (row: Row) => (row.leg?.accountId ? row.config.accounts.find((account) => account.id === row.leg!.accountId) ?? null : null)

/** A moment on the journal's clock: "2026-11-19 16:02". */
function moment(ms: number | null, zone: string): Cell {
  if (ms === null) return NO_CELL
  const clock = journalClock(ms, zone)
  return text(`${clock.date} ${clockText(clock.minutes)}`)
}

/** A leg's money, as the journal counts it: something he watched and did not take has none, nor has anything no file brought (a trade he only typed or told Q). */
const netOfRow = (leg: Leg, data: EntryData, config: JournalConfig): number | null => (inNoFigure(data) ? null : legNet(leg, data, config.profile)?.cents ?? null)

/** The fees taken off that money (the file's, typed, or his usual fee), so net and fees add up to what the fills made. */
const feesOfRow = (leg: Leg, data: EntryData, config: JournalConfig): number | null => (inNoFigure(data) ? leg.feesCents : legNet(leg, data, config.profile)?.fees ?? leg.feesCents)

/** How a leg's net is known, or why it has none. */
function netBasis(leg: Leg, data: EntryData, config: JournalConfig): string {
  if (data.missed) return 'not taken'
  if (isSaidOnly(data)) return 'said only'
  if (leg.status === 'skipped') return 'skipped'
  if (leg.status === 'copier-missed') return 'copier missed'
  const net = legNet(leg, data, config.profile)
  if (!net) return ''
  if (net.basis === 'typed') return leg.netFrom === 'split' ? 'split by size' : leg.netFrom === 'file' ? (net.beforeFees ? 'from file, before fees' : 'from file') : 'typed'
  return net.beforeFees ? 'worked out, before fees' : 'worked out'
}

/** A run's "4 to 5 trades": a number when it is one, words when it is a range (a spreadsheet reads "4-5" as a date). */
function tradesInRun(data: EntryData): Cell {
  if (data.kind !== 'run') return NO_CELL
  const low = data.tradeCountMin ?? data.tradeCountMax
  const high = data.tradeCountMax ?? data.tradeCountMin
  if (low === null || high === null) return NO_CELL
  return low === high ? count(low) : text(`${low} to ${high}`)
}

const COLUMNS: ReadonlyArray<readonly [string, (row: Row) => Cell]> = [
  ['entry id', ({ entry }) => text(entry.id)],
  ['day', ({ data }) => text(data.day)],
  ['weekday', ({ data }) => text(WEEKDAYS[weekdayOf(data.day)])],
  ['kind', ({ data }) => text(data.kind)],
  // Which calendar it is in (book.ts): Eval or Funded.
  ['calendar', ({ data }) => text(BOOK_NAME[bookOf(data)])],
  ['missed', ({ data }) => yesNo(data.missed)],
  ['time in', ({ data }) => time(data.kind === 'run' ? data.windowStartMin ?? data.entryMin : data.entryMin)],
  ['time out', ({ data }) => time(data.kind === 'run' ? data.windowEndMin ?? data.exitMin : data.exitMin)],
  ['session', ({ data, config }) => {
    const session = sessionKey(data, config)
    return session === null ? NO_CELL : text(labelOf('session', session, { config, today: data.day }))
  }],
  ['instrument', ({ data, leg }) => text(leg?.instrument ?? data.instrument)],
  ['direction', ({ data }) => text(data.direction)],
  ['bias', ({ data }) => text(data.bias)],
  ['setup', ({ data, config }) => (data.setup === null ? NO_CELL : names([data.setup], config.setups))],
  ['confluences', ({ data, config }) => text(data.confluences.map((item) => `${item.tf ? `${item.tf} ` : ''}${config.confluences.find((listed) => listed.id === item.id)?.name ?? item.id}`).join('; '))],
  ['timeframes', ({ data }) => text(data.timeframes.map((item) => item.id).join('; '))],
  ['in', ({ data }) => decimal(data.entryPrice)],
  ['stop', ({ data }) => decimal(data.stopPrice)],
  ['target', ({ data }) => decimal(data.targetPrice)],
  ['out', ({ data }) => decimal(data.exitPrice)],
  // A trade only said (typed, or told to Q) has no result until a file confirms it, and its points
  // are one ("long MES 6915.50 stop 6910.50, out 6925.50" exports no 10). A setup he did not take
  // keeps its points: what it would have made, as he studies it.
  ['points', ({ data }) => decimal(isSaidOnly(data) ? null : pointsOf(data))],
  // Something he watched and did not take has no result of his own, as everywhere in the journal;
  // nor has a trade only said (typed, or told to Q) until a file confirms it.
  ['R', ({ data, config, scope }) => decimal(inNoFigure(data) ? null : realizedR(data, { config, scope }))],
  ['outcome', ({ data, config, scope }) => text(inNoFigure(data) ? null : outcomeOf(data, { config, scope }))],
  ['trades in run', ({ data }) => tradesInRun(data)],
  // A run's winners and losers are its result: none while it is only said ("took 4-5 trades in the hour, 3 winners 1 loser").
  ['winners', ({ data }) => count(data.kind === 'run' && !isSaidOnly(data) ? data.winners : null)],
  ['losers', ({ data }) => count(data.kind === 'run' && !isSaidOnly(data) ? data.losers : null)],
  ['account', (row) => (row.leg === null ? NO_CELL : text(row.leg.accountId === null ? 'not named' : accountOf(row)?.name ?? row.leg.accountId))],
  ['account kind', (row) => text(row.leg === null ? null : row.leg.accountId === null ? row.leg.unnamed?.kind : accountOf(row)?.kind)],
  ['firm', (row) => text(row.leg === null ? null : row.leg.accountId === null ? row.leg.unnamed?.firm : accountOf(row)?.firm)],
  ['accounts in row', ({ leg }) => (leg === null ? NO_CELL : count(legAccounts(leg)))],
  ['contracts', ({ data, leg }) => count(leg === null ? data.contracts : legContracts(leg, data))],
  ['net', ({ data, leg, config }) => dollars(leg === null ? null : netOfRow(leg, data, config))],
  ['net basis', ({ data, leg, config }) => (leg === null ? NO_CELL : text(netBasis(leg, data, config)))],
  ['fees', ({ data, leg, config }) => dollars(leg === null ? null : feesOfRow(leg, data, config))],
  ['plan followed', ({ data }) => (planOf(data).answered === 0 ? NO_CELL : count(planOf(data).followed))],
  ['plan answered', ({ data }) => (planOf(data).answered === 0 ? NO_CELL : count(planOf(data).answered))],
  ['rules broken', ({ data }) => text(data.rules.filter((rule) => rule.answer === 'broken').map((rule) => rule.text).join('; '))],
  ['mistakes', ({ data, config }) => names(data.mistakes.map((item) => item.id), config.mistakes)],
  ['states', (row) => statesOf(row, null)],
  ['states before', (row) => statesOf(row, 'before')],
  ['states during', (row) => statesOf(row, 'during')],
  ['states after', (row) => statesOf(row, 'after')],
  ['take again', ({ data }) => text(data.review.takeAgain === null ? null : TAKE_AGAIN[data.review.takeAgain])],
  ['model', ({ data }) => yesNo(data.review.model)],
  ['looked at', ({ data, config }) => moment(data.review.lookedAt, config.profile.timeZone)],
  ['logged at', ({ data, config }) => moment(data.loggedAt, config.profile.timeZone)],
  ['pictures', ({ data }) => count(data.shots.length)],
  ['paragraph', ({ data }) => text(data.rawText)]
]

export const CSV_COLUMNS: readonly string[] = COLUMNS.map(([name]) => name)

/**
 * The entries given (the ones showing), in their order. Drafts and trashed entries are never written.
 * `scope`: the accounts he is looking at; the others' rows are left out, as their money is in the list.
 */
export function entriesToCsv(entries: readonly Entry[], config: JournalConfig, scope: Scope = { type: 'all' }): string {
  const lines = [CSV_COLUMNS.join(',')]
  for (const entry of entries) {
    if (!isLive(entry)) continue
    const seen = entry.data.legs.filter((leg) => inScope(leg, scope, config))
    const legs: Array<Leg | null> = seen.length > 0 ? seen : [null]
    for (const leg of legs) {
      const row: Row = { entry, data: entry.data, leg, config, scope }
      lines.push(COLUMNS.map(([, cell]) => write(cell(row))).join(','))
    }
  }
  return BOM + lines.join(CRLF) + CRLF
}
