// Claude, save as tests/unit/trades/q-review-acceptance.test.ts
// Run npm test -- tests/unit/trades/q-review-acceptance.test.ts
// Fix the underlying causes and rerun all 14 tests.
// 10 failed on 9986f51. After locally merging Q 0.8.1,
// nine still failed. Only the Sunday rollover was resolved.

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { planImport, parseFile, newAccountsFor } from '@shared/trades/import'
import { newEntryData } from '@shared/trades/reader/apply'
import { planQuickReading, takenAfterAll } from '../../../src/renderer/src/trades/box/reading'
import { readDay } from '@shared/trades/dayreader'
import { tradingDayAt } from '@shared/trades/time'
import { speller } from './harness'

const zone = 'America/Chicago', now = Date.parse('2026-11-18T20:00:00Z')
const at = Date.parse('2026-11-18T14:45:00Z')
const config = defaultJournalConfig(zone, now)
let n = 0
const newId = () => 'synthetic-' + ++n
const csv = readFileSync(resolve(__dirname, '../../fixtures/tradesyncer/day-four-accounts.csv'), 'utf8')
const parsed = parseFile(csv, { name: 'orders_history_1.csv', zone })
if ('error' in parsed) throw Error(parsed.error)
const file = parsed
config.accounts = newAccountsFor(file.accounts, config, { newId })

const row = () => ({
  id: newId(), createdAt: at, updatedAt: at, revision: 1, deletedAt: null
})

function box(rawText: string) {
  const data = { ...newEntryData(at, config, null, { newId }), draft: false, rawText }
  const saved = { ...row(), data }
  return { ...saved, data: planQuickReading(saved, config, [], speller, { newId }).data }
}

function match(e: ReturnType<typeof box>) {
  const p = planImport([file], { entries: [e], config }, { newId, now })
  return p.entries.find(x => x.entryId === e.id)
}

const day = (s: string) => readDay(s, [], {
  day: '2026-11-18', zone, offsets: [-300, -360], instrument: 'MES', config
}).made.map(t => [t.direction, t.entry, t.exit])

it.each([
  'skipped MNQ long',
  'Never took the MNQ long',
  'MNQ chart looking bullish at 8:45',
  'watching MNQ'
])('1–4 No MES match for %s', s => {
  expect(match(box(s))?.data.instrument).not.toBe('MES')
})

const pass = 'MES short 6915.5. I didn’t take it.'

it('5 No fill after a denial', () => {
  expect(match(box(pass))?.action).toBeUndefined()
})

it('6 No trade from that day note', () => {
  expect(day(pass)).toEqual([])
})

it('7 Keep taken and passed ideas separate', () => {
  const s = 'I took the MES short at 6915.50, then saw a MNQ long but passed on it'
  expect(day(s)).toEqual([['short', 691550, null]])
  expect(box(s).data.missed).toBe(false)
})

it('8 Missed exit is different from a skipped entry', () => {
  expect(box('missed my exit on the MES short').data.missed).toBe(false)
})

it('9 A corrected long cannot match a short', () => {
  const e = box('missed the MES long at 6915.50')
  expect(e.data.missed).toBe(true)
  e.data = takenAfterAll(e.data, config, { newId })
  expect(match(e)?.data.direction).not.toBe('short')
})

it('10 Sunday 17:30 CT belongs to Monday', () => {
  expect(tradingDayAt(Date.parse('2026-11-15T23:30:00Z'), zone))
    .toBe('2026-11-16')
})

it('Control A', () => {
  expect(match(box('missed the MNQ long'))?.data.instrument).not.toBe('MES')
})

it('Control B', () => {
  expect(match(box('MES short 6915.5, I didn’t take it.'))?.action).toBeUndefined()
})

it('Control C matches a real fill', () => {
  expect(match(box('I shorted MES at 6915.50'))?.data).toMatchObject({
    instrument: 'MES', direction: 'short', entryMin: 524
  })
})

it('Control D keeps eight trades across four accounts on reimport', () => {
  const first = planImport([file], { entries: [], config }, { newId, now })
  expect(first.entries).toHaveLength(8)
  expect(first.entries.every(e => e.data.imported?.trades.length === 4)).toBe(true)
  const entries = first.entries.map(({ data }) => ({
    ...row(), createdAt: now, updatedAt: now, data
  }))
  expect(planImport([file], { entries, config }, { newId, now }).counts)
    .toMatchObject({ same: 8, new: 0 })
})
