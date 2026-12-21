import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { parseFile, planImport } from '@shared/trades/import'
import { entryNet } from '@shared/trades/math'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Entry, EntryData } from '@shared/trades/types'
import {
  alreadySaid,
  matchingEntries,
  missingDetail,
  prepareThought,
  receipt,
  thought
} from '../../../src/renderer/src/q/capture/thought'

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
    // Q asks only what the import needs (market and side): the stop and the reason are his to
    // write on the trade's page, so Q no longer asks for them (before: "Where was your planned stop…").
    expect(receipt(data, config, false)).not.toContain('planned stop')
    expect(receipt(data, config, false)).not.toMatch(/\?$/)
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

  it.each(['My entry time was 8:35.', 'Entry time 8:35', 'Entry was at 8:35 CT', 'I got in at 8:35.'])(
    'understands a clear answer about entry time (%s)',
    (words) => {
      const note = thought('Long MES', now, config, null)
      const updated = thought(words, now, config, null, note)
      expect(updated.entryMin).toBe(515)
      const span = updated.reader.spans['entryTime:08:35']![0]!
      expect(updated.rawText.slice(span.from, span.to)).toBe('8:35')
    }
  )

  it.each(['I entered at 8:35 or 8:36', 'I entered at 9:35 ET', 'Entry at 9:35 New York time'])(
    'does not silently assume an entry minute on the journal clock (%s)',
    (words) => {
      const note = thought('Long MES', now, config, null)
      const reply = prepareThought(words, now, config, null, note)
      expect(reply.warning).toContain('Chicago')
      expect(reply.data.entryMin).toBeNull()
    }
  )

  it.each([
    'Long MES, entered at 9:35 ET',
    'Long MES, got in at 9:35 AM (ET)',
    'Long MES entry time 9:35 New York time',
    'Short MNQ, entered at 10:11 Pacific',
    'Long MES, entered at 8:35 CT or 8:36 CT'
  ])('stops a first log before matching an ambiguous or foreign entry clock (%s)', (words) => {
    const prepared = prepareThought(words, now, config, null)
    expect(prepared.warning).toBe('Give one entry time in Chicago time so I can match the trade. Nothing saved.')
    expect(prepared.data.entryMin).toBeNull()
  })

  it.each([
    ['Long MES, got in at 8:35 -2R', 515],
    ['Long MES, got in at 8:35 CT -150', 515],
    ['Long MES, got in at 8:35 - 2 contracts', 515],
    ['Long MES, entered at 8:35 after the New York open', 515],
    ['Long MES, entered at 8:35. Out at 9:35 ET', 515],
    ['Long MES, entered at 8:35 AM CT', 515],
    ['Long MES, entered at 1:35 p.m. Chicago time', 815],
    ['Long MES entry time 1:35 PM Central', 815],
    ['Long MES on the New York open. I should have entered at 9:35 ET.', null],
    ['Long MES, after the London sweep.', null]
  ])('still accepts unambiguous notes and preserves the transcript (%s)', (words, minute) => {
    const prepared = prepareThought(words, now, config, null)
    expect(prepared.warning).toBeUndefined()
    expect(prepared.data).toMatchObject({ rawText: words, entryMin: minute, instrument: 'MES' })
  })

  it('compares clocks to the actual profile and preserves AM/PM source positions on follow-up', () => {
    const eastern = defaultJournalConfig('America/New_York', now)
    const first = prepareThought('Long MES. Entered at 9:35 AM ET.', now, eastern, null)
    expect(first.warning).toBeUndefined()
    expect(first.data.entryMin).toBe(575)
    expect(prepareThought('Long MES, entered at 8:35 CT', now, eastern, null).warning).toContain('New York')
    const blank = thought('Long MES.', now, eastern, null)
    const update = prepareThought('My entry time was 1:15 p.m. ET after a sweep.', now, eastern, null, blank)
    expect(update.warning).toBeUndefined()
    expect(update.data.entryMin).toBe(795)
    const span = update.data.reader.spans['entryTime:13:15']![0]!
    expect(update.data.rawText.slice(span.from, span.to)).toBe('1:15 p.m.')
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
    const timedReply = thought('I entered at 8:35.', options.now, cfg, null, lateNote)
    const clarified = planImport([file], { config: cfg, entries: [entry(sanitizeEntryData(timedReply, now))] }, options)
    expect(clarified.counts).toMatchObject({ fills: 1, new: 7 })
    expect(clarified.entries.find((item) => item.entryId === logged.id)!.data.entryMin).toBe(515)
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
    const conflicting = prepareThought('I entered at 8:54.', now, cfg, null, linked)
    expect(conflicting.warning).toContain('entry time')
    expect(conflicting.data).toBe(linked)
    const missing = thought('I entered at 8:35.', now, cfg, null, { ...linked, entryMin: null })
    expect(missing).toMatchObject({ imported: linked.imported, entryMin: null, legs: linked.legs })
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
