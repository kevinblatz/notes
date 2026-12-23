/**
 * What he told Q at the chart, listed once (q/notes/around.ts): with his notes on the page of the trade
 * it is about, and nowhere a second time when an entry holds it as its own words already. Everything
 * here is made up.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { EntryData } from '@shared/trades/types'
import { toldApart, toldAround } from '../../src/renderer/src/q/notes/around'
import type { Moment } from '../../src/renderer/src/q/research/decisions'
import { blankData } from './trades/harness'

const DAY = '2026-12-16'
/** A moment of that Wednesday on Chicago's clock (CST). */
const ct = (clock: string): number => Date.parse(`${DAY}T${clock}:00-06:00`)
const { profile } = { ...defaultJournalConfig('America/Chicago', ct('06:00')) }
const told = (id: string, kind: Moment['kind'], clock: string, text: string, patch: Partial<Moment> = {}): Moment => ({ id, kind, at: ct(clock), writtenAt: ct(clock), text, group: id, ...patch })
const trade = (patch: Partial<EntryData> = {}) => ({ id: 't1', data: blankData({ day: DAY, loggedAt: ct('16:00'), entryMin: 8 * 60 + 53, exitMin: 9 * 60 + 14, instrument: 'MES', direction: 'long', ...patch }) })
const ids = (moments: readonly Moment[]): string[] => moments.map((m) => m.id)
const none = (): string => ''

describe('no words twice', () => {
  it('a setup he passed on is its entry: neither the pass nor the idea before it is listed beside it', () => {
    const moments = [
      told('look', 'idea', '09:30', 'Looking at an MNQ short', { group: 'g1' }),
      told('pass', 'pass', '09:36', 'I’m passing, no shift', { group: 'g1', entryId: 'missed' }),
      told('other', 'idea', '09:50', 'Looking at an MES long')
    ]
    expect(ids(toldApart(moments, none))).toEqual(['other'])
    // The entry is in the Trash: its link is gone (`reconcileMoments`), and his words stand again.
    expect(ids(toldApart(moments.map((m) => ({ ...m, entryId: undefined })), none))).toEqual(['look', 'pass', 'other'])
  })

  it('a trade he logged with Q holds its words, also after he changed them there; a bookmark on it does not', () => {
    const moments = [told('log', 'note', '09:20', 'Long MES, half size', { entryId: 't1' }), told('mark', 'note', '09:01', 'this is where I should have added', { entryId: 't1', writtenAt: ct('16:12') })]
    expect(ids(toldApart(moments, () => 'Long MES half size, off the retest'))).toEqual(['mark'])
  })

  it('from an old version, with no written time or linked by his hand: told by the words themselves', () => {
    const moments = [told('log', 'note', '09:20', 'Long MES, half size', { entryId: 't1', writtenAt: undefined }), told('pass', 'pass', '09:36', 'I’m passing, too late', { entryId: 'missed', manual: true })]
    expect(ids(toldApart(moments, (id) => (id === 't1' ? 'Long MES, half size\nsweep of the London low' : 'skipped the 9:35 short')))).toEqual(['pass'])
    expect(ids(toldApart(moments, () => 'I’m passing, too late'))).toEqual(['log'])
  })
})

describe('on the trade’s page', () => {
  it('what is linked to it, whenever it was, and what is linked to none from the stretch his notes are taken from', () => {
    const moments = [
      told('plan', 'idea', '07:58', 'Looking at an MES long', { entryId: 't1', auto: true }),
      told('early', 'idea', '08:10', 'Looking at an MNQ long'),
      told('near', 'idea', '08:40', 'Looking at an MNQ short'),
      told('in', 'entry', '08:53', 'I’m in', { entryId: 't1', auto: true }),
      told('else', 'entry', '09:02', 'I’m in', { entryId: 't2', auto: true }),
      told('no', 'exit', '09:05', 'I’m out', { manual: true }),
      told('after', 'note', '09:40', 'Bookmark this'),
      told('late', 'note', '10:02', 'Bookmark this')
    ]
    expect(ids(toldAround(moments, trade(), profile))).toEqual(['plan', 'near', 'in', 'after'])
    // His own stretch: nothing from before it, and only what is linked when no time of the trade is known.
    expect(ids(toldAround(moments, trade(), { ...profile, notesAround: { beforeMin: 0, afterMin: 0 } }))).toEqual(['plan', 'in'])
    expect(ids(toldAround(moments, trade({ entryMin: null, exitMin: null }), profile))).toEqual(['plan', 'in'])
  })

  it('not what the trade’s own words are, and never the setup beside it that he passed on', () => {
    const moments = [
      told('log', 'note', '08:54', 'Long MES off the retest', { entryId: 't1' }),
      told('look', 'idea', '09:00', 'Looking at an MNQ short', { group: 'g1' }),
      told('pass', 'pass', '09:04', 'I’m passing', { group: 'g1', entryId: 'missed' }),
      told('in', 'entry', '08:53', 'I’m in at 7304', { entryId: 't1', auto: true })
    ]
    expect(ids(toldAround(moments, trade({ rawText: 'Long MES off the retest' }), profile))).toEqual(['in'])
    expect(ids(toldAround(moments, trade({ rawText: 'I’m in at 7304\nstop under the wick' }), profile))).toEqual([])
    // Nor on the page of the setup itself: its words hold both.
    expect(ids(toldAround(moments, { id: 'missed', data: trade({ missed: true, entryMin: 9 * 60 + 4, rawText: 'Looking at an MNQ short\nI’m passing' }).data }, profile))).toEqual([])
  })
})
