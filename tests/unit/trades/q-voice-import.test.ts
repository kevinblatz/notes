import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData, sanitizeJournalConfig } from '@shared/trades/sanitize'
import type { Entry, EntryData } from '@shared/trades/types'
import { parseSpeech } from '../../../src/renderer/src/q/capture/spoken'
import { matchingEntries, thought } from '../../../src/renderer/src/q/capture/thought'
import {
  applyImport,
  idBook,
  readFiles,
  reviewOf,
  startingChoices,
  stepsOf,
  type GivenFile
} from '../../../src/renderer/src/trades/import/flow'

function fixture(name: string): GivenFile {
  return { name, text: readFileSync(resolve(__dirname, '../../fixtures/tradesyncer/', name), 'utf8') }
}
const leader = fixture('leader-alone.csv')
const copies = fixture('day-four-accounts.csv')
const newest = fixture('page-1-of-2.csv')
const earlier = fixture('page-2-of-2.csv')

// Real speech routing, trade reader and review sheet logic. Keep the journal
// in memory and apply only the rows that a review would actually write.
function journal(words: string, day = 18, zone = 'America/Chicago') {
  const now = Date.UTC(2026, 10, day, 15, 55)
  let i = 0
  const newId = () => 'test-id-' + ++i
  let config = defaultJournalConfig(zone, now)
  const spoken = parseSpeech(words, false)
  expect(spoken.kind).toBe('log')
  const note = thought(spoken.body, now, config, null)
  const row = (data: EntryData): Entry => ({
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    revision: 1,
    data: sanitizeEntryData(data, now)
  })
  const original = row(note)
  const entries = [original]
  function review(...files: GivenFile[]) {
    const read = readFiles(files, zone)
    expect(read.problems).toEqual([])
    return reviewOf(read.files, { config, entries }, startingChoices(), { now, ids: idBook(newId), newId })
  }
  function apply(sheet: ReturnType<typeof review>) {
    return applyImport(stepsOf(sheet), {
      async saveConfig(recipe) {
        config = sanitizeJournalConfig(recipe(config))
        return true
      },
      async applyBatch(batch) {
        const made = (batch.create ?? []).map(row)
        for (const { id, recipe } of batch.update ?? []) {
          const prior = entries.find((e) => e.id === id)!
          prior.data = sanitizeEntryData(recipe(prior.data), now)
        }
        entries.push(...made)
        return { ok: true, made: made.map((e) => e.id) }
      },
      undoBatchStep: async () => true,
      toast: () => {},
      openDay: () => {}
    })
  }
  return { entries, original, note, review, apply }
}

describe('Spoken Q notes through Tradesyncer review', () => {
  it('links a late spoken entry to the correct minute and keeps one trade across copy accounts and repeated exports', async () => {
    const j = journal('Hey Q, log a trade. Long M E S at eight thirty five after the London sweep. -$75.')
    expect(j.note).toMatchObject({ entryMin: 515, entryPrice: null, exitPrice: null, legs: [] })
    expect(j.note.rawText).toContain('-$75.')
    const one = j.review(leader, leader)
    expect(one.plan.counts).toMatchObject({ fills: 1, new: 7 })
    expect(await j.apply(one)).toBe('done')
    const all = j.review(copies)
    expect(all.plan.counts.joins).toBe(8)
    expect(await j.apply(all)).toBe('done')
    expect(j.original.data).toMatchObject({
      rawText: j.note.rawText,
      entryPrice: 690200,
      exitPrice: 691200,
      entryMin: 515
    })
    expect(j.original.data.legs.map((leg) => leg.netCents)).toEqual([25000, 25000, 25000, 25000])
    expect(matchingEntries(j.note, j.entries).map((e) => e.id)).toEqual([j.original.id])
    expect(await j.apply(j.review(copies, leader))).toBe('nothing')
    expect(j.entries).toHaveLength(8)
  })

  it.each([
    ['America/Chicago', 'eight thirty', 'eight thirty five', '2026-11-19', 510],
    ['America/New_York', 'nine thirty', 'nine thirty five', '2026-11-19', 570],
    // 23:30 in Tokyo belongs to the next trading day.
    ['Asia/Tokyo', '23:30', '23:35', '2026-11-20', 1410]
  ] as const)('never crosses the missing-page boundary in %s', async (zone, time, first, day, minute) => {
    const j = journal('HeyQ log a trade, long MES at ' + time + '.', 19, zone)
    expect(j.note).toMatchObject({ entryMin: minute, day })
    const partial = j.review(newest)
    expect(partial.plan.completeFrom).toBe(Date.UTC(2026, 10, 19, 14, 35, 10))
    expect(partial.plan.counts).toMatchObject({ fills: 0, new: 8 })
    expect(await j.apply(partial)).toBe('done')
    expect(j.original.data.imported).toBeUndefined()
    const complete = j.review(newest, earlier)
    expect(complete.plan.counts).toMatchObject({ fills: 1, new: 1, same: 8 })
    expect(await j.apply(complete)).toBe('done')
    expect(j.original.data).toMatchObject({ entryMin: minute, day, entryPrice: 689975, exitPrice: 690300 })
    expect(j.entries).toHaveLength(10)
    expect(await j.apply(j.review(earlier, newest))).toBe('nothing')
    // A cutoff ten seconds after the minute must still allow that minute.
    const boundary = journal('Q log long MES at ' + first, 19, zone)
    expect(boundary.review(newest).plan.counts.fills).toBe(1)
  })

  it('waits for the close of a trade still open, and an older export that shows it open changes nothing', async () => {
    const j = journal('Q log this trade. Short MES at eight forty four after a sweep.')
    const rows = leader.text.split(/\r?\n/)
    // First trade complete, second entry only.
    const open = { name: 'mid-trade.csv', text: [rows[0], ...rows.slice(-4)].join('\r\n') }
    const early = j.review(open)
    expect(early.warnings).toEqual(['1 trade is still open: import again after it closes.'])
    expect(early.plan.counts).toMatchObject({ new: 1, fills: 0 })
    expect(await j.apply(early)).toBe('done')
    // His words wait for the whole trade: never half of it, and never the other trade.
    expect(j.original.data.imported ?? null).toBeNull()
    expect(j.original.data.rawText).toBe(j.note.rawText)
    const closed = j.review(leader)
    expect(closed.plan.counts).toMatchObject({ new: 6, fills: 1, same: 1 })
    expect(await j.apply(closed)).toBe('done')
    const saved = structuredClone(j.original.data)
    expect(saved).toMatchObject({ rawText: j.note.rawText, exitPrice: 691300, exitMin: 527 })
    expect(saved.legs[0]!.netCents).toBe(6250)
    const stale = j.review(open)
    expect(stale.warnings).toEqual([])
    expect(await j.apply(stale)).toBe('nothing')
    expect(j.original.data).toEqual(saved)
    // The three copied accounts have closes. The leader's close is missing.
    const all = copies.text.split(/\r?\n/)
    const mixed = {
      name: 'partial-copies.csv',
      text: [all[0], ...all.slice(-24).filter((row) => !row.startsWith('100000000015,'))].join('\r\n')
    }
    expect(await j.apply(j.review(mixed))).toBe('done')
    expect(j.original.data.legs.map((leg) => leg.netCents)).toEqual([6250, 5625, 5625, 5625])
    expect(j.original.data.exitPrice).toBe(691300)
    const corrected = { ...leader, text: leader.text.replaceAll(',6913,', ',6912.75,') }
    const changes = j.review(corrected)
    expect(changes.plan.counts.refresh).toBe(1)
    // The preview does not change the note until accepted.
    expect(j.original.data.exitPrice).toBe(691300)
    expect(await j.apply(changes)).toBe('done')
    expect(j.original.data.exitPrice).toBe(691275)
  })
})
