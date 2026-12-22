/**
 * An earlier check-in and the page, after the second look (docs/Q.md "Check-ins you saved before
 * stay"): where they differ, his later word is decided once, at first sight, and kept with the
 * check-in, so a change to the page that has nothing to do with that answer (a picture, a star, the
 * journal's clock) moves nothing, while a change to that answer moves that answer only. The trade's
 * page lists the very differences Behavior settles, what he told Q at the moment included. Every
 * word and number here is made up.
 */
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { z } from 'zod'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ now: Date.parse('2026-12-31T15:00:00-06:00'), disk: new Map<string, string>(), moments: [] as unknown[], config: null as unknown }))
vi.stubGlobal('localStorage', {
  getItem: (key: string) => h.disk.get(key) ?? null,
  setItem: (key: string, value: string) => void h.disk.set(key, value),
  removeItem: (key: string) => void h.disk.delete(key)
})
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => ({ notes: {} }), useStore: () => undefined, appNow: () => h.now }))
vi.mock('../../src/renderer/src/trades/select', () => ({ useConfig: () => h.config, allEntries: () => [] }))
vi.mock('../../src/renderer/src/q/research/moments', () => ({
  useMoments: () => h.moments,
  useMomentsLoaded: () => true,
  loadMoments: async () => {},
  readMoments: () => h.moments
}))

import { CT } from '@shared/bias/clock'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import { reclocked, tradingDayAt } from '@shared/trades/time'
import type { Entry, EntryData, JournalConfig, Shot } from '@shared/trades/types'

const { backupText, changeCheckins, CHECKIN_KEY, decodeCheckins, emptyCheckins, keepSight, mergeBackup, moveTradeCheckin, readCheckins, SEEN_KEY, setCheckin, tidyCheckins, tradeKey } = await import('../../src/renderer/src/q/behavior/checkins')
const { firstSight, givenAgain, pageSays, report, settle, tradeSide } = await import('../../src/renderer/src/q/behavior/report')
const { indexJournal } = await import('../../src/renderer/src/q/insights/model')
// Through vi.importActual: the node project has no JSX or DOM, so its type check does not follow the renderer.
const { TradeCheckin } = await vi.importActual<{ TradeCheckin: FunctionComponent<{ entry: Entry }> }>('../../src/renderer/src/q/behavior/TradeCheckin')

const MINUTE = 60_000
const DAY = '2026-12-17'
const NEW_YORK = 'America/New_York'
const ct = (clock: string, day = DAY): number => Date.parse(`${day}T${clock}:00-06:00`)
const config = defaultJournalConfig(CT, ct('08:00'))
const shot: Shot = { id: 'shot-0001', attachmentId: 'pic-0001', role: 'after', caption: '', width: null, height: null }
type Checkins = ReturnType<typeof emptyCheckins>
type Moment = { id: string; kind: 'idea' | 'entry' | 'exit' | 'pass' | 'note'; at: number; writtenAt?: number; text: string; symbol?: string; direction?: 'long' | 'short'; entryId?: string }

/** An MES long his file brought at 9:42 on `DAY`, out sixteen minutes later; last changed at `updatedAt`. */
function fileTrade(id: string, patch: Partial<EntryData>, updatedAt: number): Entry {
  const tIn = ct('09:42')
  const tOut = tIn + 16 * MINUTE
  const data: EntryData = {
    ...newEntryData(tIn, config),
    draft: false,
    day: tradingDayAt(tIn, CT),
    entryMin: 9 * 60 + 42,
    exitMin: 9 * 60 + 58,
    instrument: 'MES',
    direction: 'long',
    rawText: '',
    imported: { source: 'tradesyncer', at: tOut, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: id }], tIn, tOut },
    ...patch
  }
  return { id, revision: 1, createdAt: tIn, updatedAt, deletedAt: null, data }
}
/** Changed at `at`: the same trade with `patch` on its page. */
const changed = (entry: Entry, at: number, patch: Partial<EntryData>): Entry => ({ ...entry, updatedAt: at, data: { ...entry.data, ...patch } })

const inputs = (entries: Entry[], notes: Checkins, moments: Moment[] = [], cfg: JournalConfig = config, days: Record<string, Entry> = {}) => ({
  config: cfg,
  journal: indexJournal(entries, cfg, '2026-12-31', h.now, CT),
  entries,
  days,
  moments,
  notes,
  now: h.now
})
const taken = (...args: Parameters<typeof inputs>) => report(inputs(...args)).taken[0]!

beforeEach(() => {
  h.disk.clear()
  h.moments = []
  h.config = config
})

describe('his later word, where an earlier check-in and the page differ, is decided once', () => {
  it('a picture, a star or the journal’s clock moves nothing; the first sight is kept with the check-in, in its backup too', () => {
    const tagged = fileTrade('t-later-1', { r: 100, mistakes: [{ id: 'revenge' }], rawText: 'Hit my target.' }, ct('10:00'))
    const notes = emptyCheckins()
    notes.trades[tradeKey(tagged)] = { at: ct('16:00'), revenge: 'no', exit: 'cut early' }
    const flags = taken([tagged], notes).flags
    expect(flags).toEqual(expect.arrayContaining(['No revenge', 'Cut early']))
    // First sight: what the page said, and which of the two counted, by when the page last changed.
    expect(keepSight(notes, firstSight(inputs([tagged], notes)))).toBe(true)
    const seen = notes.trades[tradeKey(tagged)]!.seen!
    expect(seen).toEqual({ at: h.now, page: { revenge: true, exit: 'on plan' }, counts: { revenge: 'check-in', exit: 'check-in' } })
    expect(keepSight(notes, firstSight(inputs([tagged], notes)))).toBe(false)
    // Export and Merge backup keep it.
    expect(decodeCheckins(JSON.stringify(notes)).trades[tradeKey(tagged)]!.seen).toEqual(seen)
    expect(mergeBackup(emptyCheckins(), decodeCheckins(JSON.stringify(notes))).trades[tradeKey(tagged)]!.seen).toEqual(seen)
    // 5 PM a chart picture, 5:30 a star, 6 PM the journal's clock goes to New York: no answer of the page changed.
    const picture = changed(tagged, ct('17:00'), { shots: [shot] })
    expect(taken([picture], notes).flags).toEqual(flags)
    const starred = changed(picture, ct('17:30'), { starredAt: ct('17:30') })
    expect(taken([starred], notes).flags).toEqual(flags)
    const york = defaultJournalConfig(NEW_YORK, ct('08:00'))
    const moved = changed(starred, ct('18:00'), reclocked(starred.data, CT, NEW_YORK))
    expect(taken([moved], notes, [], york).flags).toEqual(flags)
  })

  it('a change to one answer on the page moves that answer only', () => {
    const page = fileTrade('t-later-2', { r: 100, rawText: 'Hit my target.' }, ct('10:00'))
    const notes = emptyCheckins()
    notes.trades[tradeKey(page)] = { at: ct('16:00'), revenge: 'no', exit: 'cut early' }
    keepSight(notes, firstSight(inputs([page], notes)))
    expect(taken([page], notes)).toMatchObject({ revenge: false, exit: 'cut early' })
    // 5 PM: he tags it Revenge trade. Revenge is the page's now; the exit stays his check-in's.
    const tagged = changed(page, ct('17:00'), { mistakes: [{ id: 'revenge' }] })
    const d = taken([tagged], notes)
    expect(d).toMatchObject({ revenge: true, exit: 'cut early' })
    expect(d.flags).toEqual(expect.arrayContaining(['Revenge', 'Cut early']))
  })

  it('a page he changed after the check-in, before this version, still counts at first sight, and keeps counting', () => {
    const tagged = fileTrade('t-later-3', { r: 100, mistakes: [{ id: 'revenge' }] }, ct('17:00'))
    const notes = emptyCheckins()
    notes.trades[tradeKey(tagged)] = { at: ct('16:00'), revenge: 'no' }
    keepSight(notes, firstSight(inputs([tagged], notes)))
    expect(notes.trades[tradeKey(tagged)]!.seen!.counts).toEqual({ revenge: 'page' })
    expect(taken([changed(tagged, ct('18:00'), { shots: [shot] })], notes)).toMatchObject({ revenge: true })
  })

  it('an answer he takes off the page and gives again is his later word: the page counts for it from then on', () => {
    const tagged = fileTrade('t-later-4', { r: 100, mistakes: [{ id: 'revenge' }], rawText: 'Hit my target.' }, ct('10:00'))
    const notes = emptyCheckins()
    const key = tradeKey(tagged)
    notes.trades[key] = { at: ct('16:00'), revenge: 'no', exit: 'cut early' }
    keepSight(notes, firstSight(inputs([tagged], notes)))
    const first = notes.trades[key]!.seen!
    const says = (entry: Entry) => pageSays(entry.data)
    /** He changes the page: what the trade's page keeps with the check-in then. */
    const change = (from: Entry, to: Entry): void => {
      const next = givenAgain(notes.trades[key]!.seen!, says(from), says(to), says(to))
      if (next) notes.trades[key]!.seen = next
    }
    // A picture gives no answer: nothing to keep.
    const picture = changed(tagged, ct('17:00'), { shots: [shot] })
    expect(givenAgain(first, says(tagged), says(picture), says(picture))).toBeNull()
    // The tag comes off (his check-in alone speaks), and goes back on: he settled it on the page.
    const off = changed(picture, ct('17:10'), { mistakes: [] })
    change(picture, off)
    expect(taken([off], notes)).toMatchObject({ revenge: false, exit: 'cut early' })
    const on = changed(off, ct('17:20'), { mistakes: [{ id: 'revenge' }] })
    change(off, on)
    expect(taken([on], notes)).toMatchObject({ revenge: true, exit: 'cut early' })
    // Kept in the backup like the first sight; the first sight itself was never written over in place.
    expect(decodeCheckins(JSON.stringify(notes)).trades[key]!.seen!.counts).toEqual({ revenge: 'page', exit: 'check-in' })
    expect(first.counts).toEqual({ revenge: 'check-in', exit: 'check-in' })
  })

  it('a trade told to Q, then confirmed by the import or linked by hand to the one on file: neither changes an answer, so neither moves one', () => {
    const told = fileTrade('t-told-link', { r: 100, imported: null, rawText: 'Hit my target.', said: { at: ct('09:50'), via: 'typed' } }, ct('10:00'))
    const notes = emptyCheckins()
    notes.trades[tradeKey(told)] = { at: ct('16:00'), exit: 'cut early', revenge: 'no' }
    // Behavior reads no said-only trade, but its check-in is seen against its page all the same.
    expect(report(inputs([told], notes)).taken).toEqual([])
    keepSight(notes, firstSight(inputs([told], notes)))
    expect(notes.trades[tradeKey(told)]!.seen).toEqual({ at: h.now, page: { exit: 'on plan' }, counts: { exit: 'check-in' } })
    // The import brings its fills at 6 PM, onto the same trade.
    const confirmed = changed(told, ct('18:00'), { imported: fileTrade('t-told-link', {}, 0).data.imported })
    expect(taken([confirmed], notes)).toMatchObject({ exit: 'cut early' })
    // Linked at 6 PM: his words come onto the trade on file, which also has a tag of its own.
    const onFile = { ...fileTrade('t-on-file', { r: 100, mistakes: [{ id: 'revenge' }], rawText: 'Hit my target.' }, ct('18:00')), createdAt: ct('17:00') }
    expect(moveTradeCheckin(notes, tradeKey(told), tradeKey(onFile))).toBe(true)
    // The exit is the answer it was compared with, and his check-in still counts; the tag is a new answer, and the page's.
    expect(taken([onFile], notes)).toMatchObject({ exit: 'cut early', revenge: true })
  })

  it('hours of sleep: decided once against the day’s page; only a change to its hours moves them', () => {
    const dayPage = (updatedAt: number, morning: string, about = ''): Entry => ({
      id: 'day-2026-12-17',
      revision: 1,
      createdAt: ct('07:00'),
      updatedAt,
      deletedAt: null,
      data: { ...newEntryData(ct('07:00'), config), draft: false, kind: 'day', day: DAY, rawText: about, legs: [], rules: [], dayNotes: { morning, writeUps: [] } }
    })
    const trade = fileTrade('t-slept', { r: 100 }, ct('10:00'))
    const notes = emptyCheckins()
    notes.days['America/Chicago|' + DAY] = { at: ct('08:00'), sleep: 8 }
    const sleep = (record: Entry): number | undefined => taken([trade], notes, [], config, { [DAY]: record }).sleep
    const morning = dayPage(ct('07:00'), 'Slept 5 hours.')
    expect(sleep(morning)).toBe(8)
    keepSight(notes, firstSight(inputs([trade], notes, [], config, { [DAY]: morning })))
    expect(notes.days['America/Chicago|' + DAY]!.seen).toEqual({ at: h.now, sleep: 5, counts: 'check-in' })
    // About the day, written at 4 PM: his hours on the page did not change.
    expect(sleep(dayPage(ct('16:00'), 'Slept 5 hours.', 'Patient all morning.'))).toBe(8)
    // He puts 6 hours on the page: the page's now.
    expect(sleep(dayPage(ct('16:30'), 'Slept 6 hours.', 'Patient all morning.'))).toBe(6)
  })
})

describe('going back to an older version finds his check-ins as it left them', () => {
  /** The check-ins as 0.9.0 reads them: every object strict, so one field it does not know pauses all of Behavior. */
  const at = z.number().int().nonnegative().safe()
  const moods = z.enum(['Calm', 'Focused', 'Confident', 'Anxious', 'Fearful', 'Rushed', 'Tired', 'Frustrated', 'FOMO'])
  const as090 = z
    .object({
      version: z.literal(1),
      days: z.record(z.string(), z.object({ sleep: z.number().min(0).max(24).optional(), feeling: moods.optional(), payout: z.literal(true).optional(), at }).strict()),
      trades: z.record(
        z.string(),
        z
          .object({
            confidence: z.number().int().min(1).max(5).optional(),
            feeling: moods.optional(),
            timing: z.enum(['early', 'on plan', 'late']).optional(),
            exit: z.enum(['cut early', 'stopped', 'on plan', 'other']).optional(),
            revenge: z.enum(['yes', 'no']).optional(),
            at
          })
          .strict()
      )
    })
    .strict()
  const old = (raw: string | undefined): unknown => as090.parse(JSON.parse(raw ?? 'null'))
  const tagged = fileTrade('t-back-1', { r: 100, mistakes: [{ id: 'revenge' }], rawText: 'Hit my target.' }, ct('10:00'))
  const key = tradeKey(tagged)
  const slept = 'America/Chicago|' + DAY
  /** Saved by 0.9.0: a trade's check-in and a day's. */
  const saved = (): Checkins => ({ ...emptyCheckins(), days: { [slept]: { at: ct('08:00'), sleep: 8 } }, trades: { [key]: { at: ct('16:00'), revenge: 'no', exit: 'cut early' } } })
  const sight = (notes: Checkins) => firstSight(inputs([tagged], notes))
  const seen = { at: h.now, page: { revenge: true, exit: 'on plan' }, counts: { revenge: 'check-in', exit: 'check-in' } }

  it('the first sights are kept beside the check-ins, never in them, and are read back with them', () => {
    h.disk.set(CHECKIN_KEY, JSON.stringify(saved()))
    const kept = changeCheckins(localStorage, (notes) => void keepSight(notes, sight(notes)))
    expect(kept.trades[key]!.seen).toEqual(seen)
    expect(old(h.disk.get(CHECKIN_KEY))).toEqual(saved())
    expect(h.disk.get(SEEN_KEY)).toContain('"revenge":"check-in"')
    expect(readCheckins(localStorage)).toEqual(kept)
    // Export: a file the older version merges too.
    expect(old(backupText(kept))).toEqual(saved())
    // A backup file, or check-ins, with the sight inside are read, and put right.
    expect(decodeCheckins(JSON.stringify(kept)).trades[key]!.seen).toEqual(seen)
    h.disk.clear()
    h.disk.set(CHECKIN_KEY, JSON.stringify(kept))
    expect(readCheckins(localStorage)).toEqual(kept)
    tidyCheckins(localStorage)
    expect(old(h.disk.get(CHECKIN_KEY))).toEqual(saved())
    expect(readCheckins(localStorage)).toEqual(kept)
  })

  it('a sight goes with its check-in: moved with it, gone with it, and not kept for one an older version saved again', () => {
    h.disk.set(CHECKIN_KEY, JSON.stringify(saved()))
    changeCheckins(localStorage, (notes) => void keepSight(notes, sight(notes)))
    const other = 't-back-2|' + ct('09:00')
    changeCheckins(localStorage, (notes) => void moveTradeCheckin(notes, key, other))
    expect(readCheckins(localStorage).trades).toMatchObject({ [other]: { exit: 'cut early', seen } })
    expect(h.disk.get(SEEN_KEY)).not.toContain(key)
    // Saved again in 0.9.0, which knows no sights: it is a new answer, not seen yet.
    const again = saved()
    again.trades = { [other]: { at: ct('19:00'), exit: 'stopped' } }
    h.disk.set(CHECKIN_KEY, JSON.stringify(again))
    expect(readCheckins(localStorage).trades[other]).toEqual({ at: ct('19:00'), exit: 'stopped' })
    // Deleted here: its sight goes too.
    changeCheckins(localStorage, (notes) => {
      setCheckin(notes.trades, other, { at: ct('20:00') })
      setCheckin(notes.days, slept, { at: ct('20:00') })
    })
    expect(JSON.parse(h.disk.get(SEEN_KEY)!)).toEqual({ version: 1, days: {}, trades: {} })
  })

  it('first sights that cannot be read are made again: his check-ins are read all the same', () => {
    h.disk.set(CHECKIN_KEY, JSON.stringify(saved()))
    h.disk.set(SEEN_KEY, 'corrupt')
    expect(readCheckins(localStorage)).toEqual(saved())
    changeCheckins(localStorage, (notes) => void keepSight(notes, sight(notes)))
    expect(readCheckins(localStorage).trades[key]!.seen).toEqual(seen)
  })
})

describe('the trade’s page lists the differences Behavior settles', () => {
  it('a rating he told Q at the entry, over his check-in, is listed as what he told Q', () => {
    const trade = fileTrade('t-told-1', { r: 100 }, ct('12:00'))
    const notes = emptyCheckins()
    const saved = { at: ct('11:00'), confidence: 4 }
    notes.trades[tradeKey(trade)] = saved
    const opening: Moment = { id: 'm-open-01', kind: 'entry', at: ct('09:42') + 20_000, writtenAt: ct('09:42') + 20_000, text: 'I’m in, confidence 2/5', symbol: 'MES', direction: 'long', entryId: 't-told-1' }
    expect(taken([trade], notes, [opening])).toMatchObject({ confidence: 2, confidenceFrom: 'words' })
    // The page side as Behavior builds it, with what he told Q at the moment.
    const row = indexJournal([trade], config, '2026-12-31', h.now, CT).rows[0]
    const side = tradeSide(trade, row, [opening])
    expect(side.page).toEqual({ confidence: 2 })
    expect(settle(side.page, saved, trade.updatedAt, side.told).differs).toEqual([{ field: 'confidence', checkin: 'Confidence 4/5', page: 'Confidence 2/5', counts: 'page', told: true }])
    // On the trade's page.
    h.disk.set(CHECKIN_KEY, JSON.stringify(notes))
    h.moments = [opening]
    const html = renderToStaticMarkup(createElement(TradeCheckin, { entry: trade }))
    expect(html).toContain('data-testid="earlier-checkin-differs"')
    expect(html).toContain('Your check-in said Confidence 4/5; you told Q Confidence 2/5 at the moment. That counts: this trade changed after you saved the check-in.')
    // Saved after the trade last changed, the check-in counts, and the page cannot settle what he told Q.
    notes.trades[tradeKey(trade)] = { ...saved, at: ct('13:00') }
    h.disk.set(CHECKIN_KEY, JSON.stringify(notes))
    const after = renderToStaticMarkup(createElement(TradeCheckin, { entry: trade }))
    expect(after).toContain('you told Q Confidence 2/5 at the moment. Your check-in counts: you saved it later.')
    expect(after).not.toContain('settle it')
    // An exit bookmark he said against his check-in's exit is listed too.
    const plain = fileTrade('t-told-2', { r: 100 }, ct('12:00'))
    notes.trades[tradeKey(plain)] = { at: ct('11:00'), exit: 'on plan' }
    const exit: Moment = { id: 'm-exit-01', kind: 'exit', at: ct('09:58'), writtenAt: ct('09:58'), text: 'Out, cut it early.', symbol: 'MES', entryId: 't-told-2' }
    h.disk.set(CHECKIN_KEY, JSON.stringify(notes))
    h.moments = [exit]
    expect(taken([plain], notes, [exit])).toMatchObject({ exit: 'cut early' })
    expect(renderToStaticMarkup(createElement(TradeCheckin, { entry: plain }))).toContain('Your check-in said Exit on plan; you told Q Exit cut early at the moment.')
  })
})
