/**
 * The entry page's arithmetic (trades/entry/model.ts): where Back leads, "3 of 23", the
 * headline's figures (math.ts's, never its own), and the pictures in the filmstrip's order.
 */
import { describe, expect, it } from 'vitest'
import { MAX_CAPTION } from '@shared/trades/sanitize'
import type { Leg, Shot } from '@shared/trades/types'
import {
  backLabel,
  entryDots,
  headlineOfEntry,
  titleWords,
  orderedShots,
  positionIn,
  roleCounts,
  shownShot,
  stepShot,
  withoutShot,
  withShotBack,
  withShotCaption,
  withShotRole
} from '../../../src/renderer/src/trades/entry/model'
import type { TradesPage, WayBack } from '../../../src/renderer/src/trades/store'
import { account, entry, filed, journal, TODAY } from './fixtures'

const shot = (id: string, role: Shot['role']): Shot => ({ id, attachmentId: `att-${id}`, role, caption: '', width: 320, height: 200 })
const leg = (id: string, accountId: string | null, patch: Partial<Leg> = {}): Leg => ({ id, accountId, unnamed: accountId === null ? { count: 2, kind: 'evaluation', firm: null } : null, contracts: 2, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null, ...patch })

describe('the back bar', () => {
  it('Back names the page underneath, else the view of the strip', () => {
    expect(backLabel([{ kind: 'entry', entryId: 'a' }], 'log', TODAY)).toBe('Trades')
    expect(backLabel([{ kind: 'entry', entryId: 'a' }], 'calendar', TODAY)).toBe('Calendar')
    expect(backLabel([{ kind: 'day', day: TODAY }, { kind: 'entry', entryId: 'a' }], 'calendar', TODAY)).toBe('Today')
    expect(backLabel([{ kind: 'day', day: '2026-11-19' }, { kind: 'entry', entryId: 'a' }], 'calendar', TODAY)).toBe('Thu Nov 19')
    expect(backLabel([{ kind: 'study', ids: ['a'], index: 0 }, { kind: 'entry', entryId: 'a' }], 'study', TODAY)).toBe('Study')
    expect(backLabel([{ kind: 'compare', pinnedId: 'a', otherIds: ['b'] }, { kind: 'entry', entryId: 'b' }], 'log', TODAY)).toBe('Side by side')
    // Opened from the other calendar: the page Back returns to there, not the one under it here.
    const here: TradesPage[] = [{ kind: 'day', day: TODAY }, { kind: 'entry', entryId: 'b' }]
    const way: WayBack = { book: 'eval', pages: [{ kind: 'day', day: TODAY }, { kind: 'compare', pinnedId: 'a', otherIds: ['b'] }], depth: 2 }
    expect(backLabel(here, 'log', TODAY, way)).toBe('Side by side')
    expect(backLabel([...here, { kind: 'entry', entryId: 'c' }], 'log', TODAY, way)).toBe('Entry')
  })

  it('"3 of 23" in the order given, with the neighbours; none when the entry is not in it', () => {
    expect(positionIn(['a', 'b', 'c'], 'b')).toEqual({ index: 1, total: 3, previous: 'a', next: 'c' })
    expect(positionIn(['a', 'b', 'c'], 'a')).toEqual({ index: 0, total: 3, previous: null, next: 'b' })
    expect(positionIn(['a', 'b', 'c'], 'c')?.next).toBeNull()
    expect(positionIn(['a'], 'z')).toBeNull()
  })
})

describe('the headline', () => {
  const config = { ...journal(), accounts: [account('e1', { color: 'blue' }), account('e2', { color: 'violet' })] }
  const ctx = { config, today: TODAY }

  it('day · market direction · setup, the mark, net, R and accounts, from math.ts', () => {
    const won = filed(entry('w', { day: '2026-11-25', instrument: 'MES', direction: 'long', setup: 'silver-bullet', entryPrice: 610400, stopPrice: 609600, exitPrice: 612000, legs: [leg('a', 'e1'), leg('b', 'e2'), leg('c', 'e1', { status: 'skipped' })] }))
    const head = headlineOfEntry(won, ctx, 'money')
    expect(head.title).toMatch(/^Wed Nov 25 · MES long · /)
    expect(head).toMatchObject({ mark: 'up', run: false, missed: false, net: '+$320', netNote: 'before fees', r: '+2R', rValue: 200, accounts: '2 accounts' })
    expect(head.dots).toEqual([
      { id: 'e1', color: 'blue' },
      { id: 'e2', color: 'violet' }
    ])
    // Dollars hidden: R alone.
    expect(headlineOfEntry(won, ctx, 'r')).toMatchObject({ net: null, netNote: null, r: '+2R' })
  })

  it('a run has no single R; something not taken has no money; only words has only a day', () => {
    const run = filed(entry('r', { kind: 'run', legs: [leg('a', 'e1', { netCents: 140000, netFrom: 'typed' })] }))
    expect(headlineOfEntry(run, ctx, 'money')).toMatchObject({ run: true, r: null, net: '+$1,400', accounts: null })
    const missed = entry('m', { missed: true, r: 200, legs: [leg('a', 'e1', { netCents: 500, netFrom: 'typed' })] })
    expect(headlineOfEntry(missed, ctx, 'money')).toMatchObject({ missed: true, r: null, net: null })
    const words = entry('o', { rawText: 'slept badly' })
    // Words with no trade in them are titled from those words.
    expect(headlineOfEntry(words, ctx, 'money')).toMatchObject({ title: 'Fri Nov 27 · slept badly', mark: 'none', net: null, r: null, dots: [], noResult: 'no-trade' })
    // A trade from his file with nothing to show for it yet says so in words.
    const open = filed(entry('y', { rawText: 'long nq off the 5m fvg', instrument: 'NQ', direction: 'long' }))
    expect(headlineOfEntry(open, ctx, 'money')).toMatchObject({ mark: 'none', net: null, r: null, noResult: 'yet' })
    expect(headlineOfEntry(missed, ctx, 'money').noResult).toBeNull()
  })

  it('words with no trade are titled from his first words, never from last time\'s market', () => {
    const mindset = entry('w', { rawText: 'honestly idk whats wrong with me today, felt anxous all morning', instrument: 'MES', origins: { day: { from: 'default' }, instrument: { from: 'default' } } })
    expect(headlineOfEntry(mindset, ctx, 'money').title).toBe('Fri Nov 27 · honestly idk whats wrong with me today')
    expect(titleWords('didnt trade today. pce at 830 and i dont trust it')).toBe('didnt trade today')
    expect(titleWords('ok so the thing is i keep looking at the pnl during the trade and it makes me want to close early')).toBe('ok so the thing is i keep looking at the pnl during the…')
    expect(titleWords('   ')).toBe('')
    // The market in his words makes it a trade: the usual title.
    const said = entry('t', { rawText: 'mes long, felt anxious', instrument: 'MES', direction: 'long', origins: { day: { from: 'default' }, instrument: { from: 'words', key: 'instrument:MES' } } })
    expect(headlineOfEntry(said, ctx, 'money').title).toBe('Fri Nov 27 · MES long')
  })

  it('counted accounts are hollow dots, one per account', () => {
    expect(entryDots({ legs: [leg('u', null)] }, config)).toEqual([
      { id: 'u:0', color: null },
      { id: 'u:1', color: null }
    ])
  })
})

describe('pictures', () => {
  const shots = [shot('a', 'after'), shot('e', 'entry'), shot('h', 'htf'), shot('e2', 'entry')]

  it('walks by role, HTF to After, then as added', () => {
    expect(orderedShots(shots).map((item) => item.id)).toEqual(['h', 'e', 'e2', 'a'])
    expect(roleCounts(shots)).toEqual({ htf: 1, before: 0, entry: 2, exit: 0, after: 1, morning: 0, chart: 0 })
  })

  it('shows the picture asked for, else the first of its role, else the first', () => {
    expect(shownShot(shots, 'e2', null)?.id).toBe('e2')
    expect(shownShot(shots, 'gone', 'entry')?.id).toBe('e')
    expect(shownShot(shots, null, 'before')?.id).toBe('h')
    expect(shownShot([], null, 'entry')).toBeNull()
  })

  it('steps one at a time and stops at the ends', () => {
    expect(stepShot(shots, 'e', 1)?.id).toBe('e2')
    expect(stepShot(shots, 'e2', 1)?.id).toBe('a')
    expect(stepShot(shots, 'a', 1)?.id).toBe('a')
    expect(stepShot(shots, 'h', -1)?.id).toBe('h')
  })

  it('role, caption, remove and put back', () => {
    const data = entry('p', { shots }).data
    expect(withShotRole(data, 'a', 'exit').shots.find((item) => item.id === 'a')?.role).toBe('exit')
    expect(withShotRole(data, 'a', 'after')).toBe(data)
    expect(withShotCaption(data, 'h', 'daily\nbias').shots.find((item) => item.id === 'h')?.caption).toBe('daily bias')
    expect(withShotCaption(data, 'h', 'x'.repeat(400)).shots.find((item) => item.id === 'h')?.caption).toHaveLength(400)
    expect(withShotCaption(data, 'h', 'x'.repeat(4000)).shots.find((item) => item.id === 'h')?.caption).toHaveLength(MAX_CAPTION)
    expect(withShotCaption(data, 'h', '')).toBe(data)
    const removed = withoutShot(data, 'e')
    expect(removed.shots.map((item) => item.id)).toEqual(['a', 'h', 'e2'])
    expect(withShotBack(removed, shots[1]!, 1).shots.map((item) => item.id)).toEqual(['a', 'e', 'h', 'e2'])
    expect(withShotBack(data, shots[1]!, 1)).toBe(data)
  })
})
