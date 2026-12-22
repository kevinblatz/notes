/**
 * Similar setups lets the time decide which chart is from before an entry (q/matches/model.ts
 * `savedSetup`, q/notes/collect.ts `chartsBefore`): a chart he put in a note with q on before the
 * entry counts by itself, and so does a picture on the trade whose own time scale ends before it.
 * No label is asked for, and nothing put in, written or shown later counts. Every trade, note and
 * price here is made up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ state: { notes: {} as Record<string, unknown> } }))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => store.state, useStore: () => undefined, appNow: () => Date.now() }))
vi.mock('../../src/renderer/src/state/actions', () => ({ toast: () => undefined, switchTab: async () => true }))
vi.mock('../../src/renderer/src/trades/store', () => ({ entryById: () => null, getTrades: () => ({ config: null, entries: {}, loaded: true }) }))
// Q's Moments are in IndexedDB, which node has not got.
vi.mock('../../src/renderer/src/q/research/moments', () => ({ loadMoments: async () => {}, readMoments: () => [] }))

import { CT } from '@shared/bias/clock'
import { IMAGE_NODE } from '@shared/content'
import { setQ } from '@shared/qSwitch'
import type { ChartFit } from '@shared/trades/chart'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import { momentOf, tradingDayAt } from '@shared/trades/time'
import type { Entry, EntryData, JournalConfig, Shot } from '@shared/trades/types'
import type { Note, RichDoc, RichNode } from '@shared/types'
import type { Picture } from '../../src/renderer/src/q/matches/model'

const { chartsBefore, pictureIds } = await import('../../src/renderer/src/q/notes/collect')
const { indexJournal } = await import('../../src/renderer/src/q/insights/model')
const { indexMarks, NOTE_CHARTS, savedSetup } = await import('../../src/renderer/src/q/matches/model')
const { chooseReference, hasEvidence, referencePictures, references } = await import('../../src/renderer/src/q/matches/references')
const { notesBeforeEntry, querySetup } = await vi.importActual<{
  notesBeforeEntry: (config: JournalConfig) => import('../../src/renderer/src/q/matches/model').NotesBefore
  querySetup: typeof import('../../src/renderer/src/q/matches/search').querySetup
}>('../../src/renderer/src/q/matches/search')

const MINUTE = 60_000
const DAY = '2026-12-17'
/** A Chicago wall-clock time (CST) on `day`. */
const ct = (clock: string, day = DAY): number => Date.parse(`${day}T${clock}:00-06:00`)
const config = defaultJournalConfig(CT, ct('06:00'))

const p = (words: string, at?: number): RichNode => ({ type: 'paragraph', ...(at === undefined ? {} : { attrs: { writtenAt: at } }), content: [{ type: 'text', text: words }] })
const picture = (attachmentId: string, at?: number, attrs: Record<string, unknown> = {}): RichNode => ({ type: IMAGE_NODE, attrs: { attachmentId, caption: '', ...(at === undefined ? {} : { writtenAt: at }), ...attrs } })
const docOf = (...content: RichNode[]): RichDoc => ({ type: 'doc', content })
let revision = 1
function keep(id: string, content: RichDoc, on = true): void {
  const made: Note = { id, kind: 'note', title: 'Thursday', content, plainText: '', captions: '', tags: [], collapsed: false, createdAt: ct('06:00'), updatedAt: ct('16:00'), deletedAt: null, revision: revision++, extra: {} }
  store.state = { notes: { ...store.state.notes, [id]: { ...made, extra: setQ(made, on, ct('06:00')) } } }
}

/** An MES long out of his copier's file: in at `tIn`, out six minutes later. */
function trade(id: string, tIn: number, patch: Partial<EntryData> = {}): Entry {
  const minuteOf = (at: number): number => Math.round((at - momentOf(tradingDayAt(at, CT), 0, CT)) / MINUTE)
  const tOut = tIn + 6 * MINUTE
  const data: EntryData = {
    ...newEntryData(tIn, config),
    draft: false,
    day: tradingDayAt(tIn, CT),
    entryMin: minuteOf(tIn),
    exitMin: minuteOf(tOut),
    instrument: 'MES',
    direction: 'long',
    imported: { source: 'tradesyncer', at: tOut, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: id }], tIn, tOut },
    ...patch
  }
  return { id, revision: 1, createdAt: tIn, updatedAt: tOut, deletedAt: null, data }
}
/** A one-minute chart whose time scale reaches from an hour before `last` to `last` (the start of its last candle). */
const fit = (last: number): ChartFit => ({ v: 1, by: 'hand', barMs: MINUTE, offsetMin: 0, plot: { x0: 0, x1: 700, y0: 0, y1: 500 }, price: { y0: 0, p0: 600100, y1: 500, p1: 600000 }, time: { x0: 0, x1: 700, t0: last - 60 * MINUTE, t1: last } })
const shot = (id: string, patch: Partial<Shot> = {}): Shot => ({ id, attachmentId: id, role: 'entry', caption: '', width: 900, height: 600, ...patch })

const setupOf = (entry: Entry) => savedSetup(entry, indexJournal([entry], config, '2026-12-18', ct('16:00', '2026-12-18'), CT), config, undefined, indexMarks([]), notesBeforeEntry(config))!
const ids = (charts: readonly Picture[]): string[] => charts.map((pic) => pic.id)

beforeEach(() => {
  store.state = { notes: {} }
})

describe('a chart he put in his notes before the entry', () => {
  it('counts by itself, with the time he put it there; one put in at the entry or after it does not', () => {
    keep('n1', docOf(p('waiting for the open', ct('08:20')), picture('at-833', ct('08:33')), picture('at-835', ct('08:35')), picture('at-840', ct('08:40'))))
    const entry = trade('t1', ct('08:35'))
    expect(setupOf(entry).charts).toEqual([{ kind: 'shot', id: 'at-833', noteAt: ct('08:33') }])
    expect(hasEvidence(setupOf(entry))).toBe(true)
    // The trade after it has the charts put in before it, the latest first.
    expect(ids(setupOf(trade('t2', ct('08:41'))).charts)).toEqual(['at-840', 'at-835', 'at-833'])
  })

  it('is looked for since the session before closed, like his reads: the evening counts, the afternoon before does not', () => {
    keep('n1', docOf(picture('afternoon', ct('13:00', '2026-12-16')), picture('halt', ct('16:20', '2026-12-16')), picture('evening', ct('20:10', '2026-12-16')), picture('morning', ct('07:50'))))
    expect(chartsBefore(ct('08:35'), CT).map((chart) => chart.attachmentId)).toEqual(['morning', 'evening', 'halt'])
  })

  it('q off means not here, at once; a picture without its own time, and a drawing he can go on drawing on, never count', () => {
    keep('lecture', docOf(picture('slide', ct('08:10'))), false)
    keep('n1', docOf(picture('undated'), picture('sketch', ct('08:15'), { drawing: 2 }), picture('chart', ct('08:20'))))
    expect(ids(setupOf(trade('t1', ct('08:35'))).charts)).toEqual(['chart'])
    expect(pictureIds().sort()).toEqual(['chart', 'sketch'])
    keep('n1', docOf(picture('chart', ct('08:20'))), false)
    expect(setupOf(trade('t1', ct('08:35'))).charts).toEqual([])
    expect(pictureIds()).toEqual([])
  })

  it('whose caption names another market or the other side is not this trade’s', () => {
    keep('n1', docOf(picture('nq', ct('08:10'), { caption: 'NQ 1m before the open' }), picture('short', ct('08:12'), { caption: 'ES short idea' }), picture('es', ct('08:14'), { caption: 'ES 15m' }), picture('bare', ct('08:16'))))
    expect(ids(setupOf(trade('t1', ct('08:35'))).charts)).toEqual(['bare', 'es'])
  })

  it('stands beside the last few before the entry, not a whole morning of them', () => {
    keep('n1', docOf(...Array.from({ length: 20 }, (_, i) => picture(`chart-${i}`, ct('07:00') + i * MINUTE))))
    const charts = ids(setupOf(trade('t1', ct('08:35'))).charts)
    expect(charts).toHaveLength(NOTE_CHARTS)
    expect(charts[0]).toBe('chart-19')
  })

  it('that is on the trade too is there once, as the trade’s own; put on the trade unlabeled, its time in the note still says it', () => {
    keep('n1', docOf(picture('chart', ct('08:33'))))
    expect(setupOf(trade('t1', ct('08:35'), { shots: [shot('chart', { role: 'before' })] })).charts).toEqual([{ kind: 'shot', id: 'chart', intervalMs: undefined }])
    expect(setupOf(trade('t1', ct('08:35'), { shots: [shot('chart')] })).charts).toEqual([{ kind: 'shot', id: 'chart', noteAt: ct('08:33') }])
  })

  it('is what the comparison and the choice of a trade both see, and its picture is known to the index', () => {
    keep('n1', docOf(picture('chart', ct('08:33'))))
    const entry = trade('t1', ct('08:35'))
    const now = ct('16:00', '2026-12-18')
    const journal = indexJournal([entry], config, '2026-12-18', now, CT)
    const chosen = chooseReference(references([entry], CT, now), undefined, journal, config, undefined, [], notesBeforeEntry(config))!
    expect(ids(chosen.setup!.charts)).toEqual(['chart'])
    const { query, live } = querySetup({ text: '', entryId: 't1' }, [entry], config, undefined, now)
    expect(ids(query.charts)).toEqual(['chart'])
    expect(live.has('shot/chart')).toBe(true)
  })
})

describe('a picture on the trade itself', () => {
  it('counts without a label when its own time scale ends before the entry, and never when it passes it', () => {
    const at = ct('08:35')
    const from = (chart: ChartFit, patch: Partial<Shot> = {}) => ids(setupOf(trade('t1', at, { shots: [shot('own', { chart, ...patch })] })).charts)
    // Its last candle began at 8:34 and closed at the entry's minute.
    expect(from(fit(at - MINUTE))).toEqual(['own'])
    // One more second, and it could hold what came after.
    expect(from(fit(at - MINUTE + 1000))).toEqual([])
    expect(from(fit(at + 30 * MINUTE))).toEqual([])
    // His label Before does not make a chart that runs on past the entry one from before it.
    expect(from(fit(at + 30 * MINUTE), { role: 'before' })).toEqual([])
  })

  it('without a time scale, only his label Before counts', () => {
    const shots = [shot('entry'), shot('exit', { role: 'exit' }), shot('htf', { role: 'htf' }), shot('before', { role: 'before' })]
    expect(ids(setupOf(trade('t1', ct('08:35'), { shots })).charts)).toEqual(['before'])
  })

  it('leads over the ones in his notes when Q picks which to compare', () => {
    const own: Picture = { kind: 'shot', id: 'own' }
    const noted: Picture = { kind: 'shot', id: 'noted', noteAt: ct('08:33') }
    expect(ids(referencePictures([noted, own]))).toEqual(['own', 'noted'])
    expect(ids(referencePictures([own, noted], 'shot/noted'))).toEqual(['noted', 'own'])
  })
})
