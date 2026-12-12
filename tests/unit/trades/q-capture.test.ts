import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { parseFile, planImport } from '@shared/trades/import'
import { entryNet } from '@shared/trades/math'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Entry, EntryData } from '@shared/trades/types'
import { alreadySaid, matchingEntries, missingDetail, receipt, thought } from '../../../src/renderer/src/q/capture/thought'

const now = Date.UTC(2026, 10, 18, 14, 37, 20)
const zone = 'America/Chicago'
const config = defaultJournalConfig(zone, now)
const entry = (data: EntryData, id = 'entry-0001'): Entry => ({
  id,
  data,
  revision: 1,
  createdAt: now,
  updatedAt: now,
  deletedAt: null
})

describe('Q thoughts and Tradesyncer review', () => {
  it('retains the transcript and cues without inventing an execution, a prior market, or an account', () => {
    const words = 'Long MES on London sweep, feeling rushed'
    const data = thought(words, now, config, null)
    expect(data).toMatchObject({
      draft: false,
      rawText: words,
      instrument: 'MES',
      direction: 'long',
      loggedAt: now,
      day: '2026-11-18',
      entryMin: null,
      entryPrice: null,
      exitPrice: null,
      legs: [],
      contracts: null
    })
    expect(data.confluences.map((tag) => tag.id)).toContain('sweep')
    expect(receipt(data, config, false)).toContain('planned stop')
    expect(entryNet(data, { type: 'all' }, config).known).toBe(false)
    expect(missingDetail(thought('felt uncertain', now, config, null))).toContain('market')
  })

  it('keeps numerical claims in the original words, including after corrections', () => {
    const data = thought('Long MES, bought 3 at 6902, exit at 6912, +$150. Silver Bullet setup.', now, config, null)
    expect(data).toMatchObject({
      setup: 'silver-bullet',
      entryPrice: null,
      exitPrice: null,
      legs: [],
      contracts: null,
      r: null,
      outcome: null
    })
    const extra = 'Correction, 6 contracts and made $300. I felt frustrated.'
    const corrected = thought(extra, now + 60_000, config, null, data)
    expect(corrected.rawText).toBe(data.rawText + '\n' + extra)
    expect(corrected).toMatchObject({
      setup: 'silver-bullet',
      entryPrice: null,
      exitPrice: null,
      legs: [],
      contracts: null,
      r: null,
      outcome: null
    })
    expect(alreadySaid(corrected, extra)).toBe(true)
    expect(alreadySaid(corrected, data.rawText)).toBe(true)
    expect(corrected.states.length).toBeGreaterThan(0)
    const origin = corrected.states[0]!.origin
    if (origin?.from !== 'words') throw new Error('State is missing its source')
    expect(corrected.reader.spans[origin.key]![0]!.from).toBeGreaterThan(data.rawText.length)
    expect(matchingEntries(data, [entry(corrected)])).toHaveLength(1)
    expect(matchingEntries(data, [{ ...entry(corrected), deletedAt: now }])).toHaveLength(0)
  })

  it('reconciles the in-trade note with one CSV trade over four accounts, preserving the chart and notes on repeat', () => {
    const name = 'day-four-accounts.csv'
    const file = parseFile(readFileSync(resolve(__dirname, '../../fixtures/tradesyncer/', name), 'utf8'), { name, zone })
    if ('error' in file) throw new Error(file.error)
    const cfg = defaultJournalConfig(zone, now)
    cfg.accounts = [1, 2, 3, 4].map((i) => ({
      id: 'acc-' + i,
      name: 'Eval ' + i,
      firm: 'Apex',
      kind: 'evaluation',
      sizeCents: 5_000_000,
      color: 'blue',
      archived: false,
      platformIds: ['APEX-000000-0' + i]
    }))
    const words = 'Long MES. Silver Bullet setup. I feel calm.'
    const note = thought(words, now, cfg, null)
    note.shots.push({ id: 'shot-123', attachmentId: 'attachment-123', width: 920, height: 840, caption: '', role: 'entry' })
    const logged = entry(sanitizeEntryData(note, now))
    let n = 0
    const options = { now: now + 8 * 3_600_000, newId: () => 'leg-' + ++n }
    const lateNote = thought(words, options.now, cfg, null)
    const ambiguous = planImport([file], { config: cfg, entries: [entry(lateNote)] }, options)
    expect(ambiguous.counts.fills).toBe(0)
    expect(ambiguous.warnings.join(' ')).toContain('add its entry time')
    const first = planImport([file], { config: cfg, entries: [logged] }, options)
    expect(first.counts).toMatchObject({ fills: 1, new: 7 })
    const linked = first.entries.find((item) => item.entryId === logged.id)!.data
    expect(linked).toMatchObject({
      rawText: words,
      setup: 'silver-bullet',
      shots: note.shots,
      entryPrice: 690200,
      exitPrice: 691200,
      contracts: 5
    })
    expect(linked.legs).toHaveLength(4)
    const updated = thought('Actually it was NQ short, +$500, out at 6900.', now, cfg, null, linked)
    expect(updated).toMatchObject({
      imported: linked.imported,
      legs: linked.legs,
      instrument: 'MES',
      direction: 'long',
      entryPrice: 690200,
      exitPrice: 691200,
      contracts: 5
    })
    const entries = first.entries.map((item, index) => (item.entryId ? entry(updated) : entry(item.data, 'other-' + index)))
    expect(planImport([file], { config: cfg, entries }, options).counts.same).toBe(8)
    expect(matchingEntries(note, entries).map((item) => item.id)).toEqual([logged.id])
    const repeated = thought(words, now + 14 * 60_000, cfg, null)
    expect(matchingEntries(repeated, entries).map((item) => item.data.entryMin)).toEqual([530])
    expect(matchingEntries(repeated, [logged])).toEqual([])
    expect(
      matchingEntries(repeated, [entry({ ...updated, loggedAt: repeated.loggedAt - 1000 }), ...entries.slice(1)]).map(
        (item) => item.data.entryMin
      )
    ).toEqual([530])
    const ambiguousTime = [...entries, entry({ ...updated, imported: entries[2]!.data.imported }, 'other-copy')]
    expect(matchingEntries(repeated, ambiguousTime)).toHaveLength(2)
    for (const skippedWords of [
      'I am taking no trade today.',
      'MES long, no trade',
      'No trade - long MES on sweep',
      'I didn’t take this one. Long MES',
      'Saw an MES long but I did not take it.',
      'I missed this trade. MES long.',
      'I skipped this trade.',
      'I saw a long setup on MES, but I stayed out.'
    ]) {
      const skipped = sanitizeEntryData(thought(skippedWords, now, cfg, null), now)
      expect(skipped.missed, skippedWords).toBe(true)
      expect(planImport([file], { config: cfg, entries: [entry(skipped)] }, options).counts.fills).toBe(0)
      expect(matchingEntries(skipped, entries)).toEqual([])
    }
    expect(thought('I skipped this trade.', now, cfg, null, linked).missed).toBe(false)
    expect(thought("Long MES. I didn't take profit.", now, cfg, null).missed).toBe(false)
    expect(thought('I did not take profit.', now, cfg, null).missed).toBe(false)
    expect(thought('I missed my target.', now, cfg, null).missed).toBe(false)
    expect(thought('Long MES, the copier missed this trade.', now, cfg, null).missed).toBe(false)
    const timed = thought('Long MES, entered at 8:35 after a sweep', now + 1_200_000, cfg, null)
    expect(timed.entryMin).toBe(515)
    expect(matchingEntries(timed, entries).map((item) => item.id)).toEqual([logged.id])
  })
})
