import { CT } from '@shared/bias/clock'
import { momentsOf } from '@shared/trades/moments'
import { tradingDayAt, windowsAt, journalClock } from '@shared/trades/time'
import type { Entry, JournalConfig } from '@shared/trades/types'
import { indexJournal } from '../insights/model'
import { chartsBefore, pictureIds, readsBefore, readsBeforeReady } from '../notes/collect'
import { loadMoments, readMoments } from '../research/moments'
import type { Series } from '../research/data'
import { indexPictures } from './imageCache'
import { type Channel, type NotesBefore, type Setup, words, savedSetup, indexMarks, keyOf, priorTrades, rank, minScore } from './model'
import { referencePictures } from './references'
import { structureAt, windowSize } from './structure'

export interface Search {
  text: string
  image?: string
  entryId?: string
  excludeId?: string
  photoKey?: string
  latest?: boolean
  at?: number
  mode?: Channel
}

export function querySetup(
  args: Search,
  entries: readonly Entry[],
  config: JournalConfig,
  series: Series | undefined,
  now: number
) {
  const journal = indexJournal(entries, config, tradingDayAt(now, CT), now, CT)
  const marks = readMoments()
  const indexed = indexMarks(marks)
  const written = notesBeforeEntry(config)
  const original = args.entryId ? entries.find((e) => e.id === args.entryId) : undefined
  const setup = original ? savedSetup(original, journal, config, series, indexed, written) : null
  if (args.entryId && (!original || !setup || setup.at > now))
    throw Error('Choose a saved trade with a known entry time in the past.')
  const hints = words(args.text, journal, config)
  if (hints.ambiguous) throw Error('Use one market and direction per search. Remove conflicting words from the description.')
  const last = series?.bars.at(-1)
  if (args.latest && (!series || !last)) throw Error('Import price history to look for similar candle patterns.')
  const at = setup?.at ?? (args.latest && series && last ? Math.min(now, last.time + series.intervalMs) : (args.at ?? now))
  if (!Number.isFinite(at) || at > now) throw Error('Use a time before now.')
  const focus = (args.latest ? series?.symbol : setup?.symbol) || hints.symbol
  if (focus && hints.symbol && focus !== hints.symbol)
    throw Error('The selected chart and the market in your description differ. Use the same symbol.')
  if (setup?.side && hints.side && setup.side !== hints.side) throw Error('The trade direction and your description differ.')
  const geometry = setup?.geometry ?? structureAt(series, focus, at)
  const tags = Array.from(new Set([...hints.tags, ...(setup?.tags ?? [])]))
  const query: Setup = {
    symbol: focus || '',
    side: setup?.side || hints.side,
    at,
    tags,
    session:
      hints.session ||
      setup?.session ||
      (geometry || args.image
        ? (windowsAt(journalClock(at, config.profile.timeZone).minutes, config.windows, 'session')[0]?.name ?? '')
        : ''),
    charts: args.image ? [{ kind: 'query', id: 'local' }] : referencePictures(setup?.charts ?? [], args.photoKey),
    geometry
  }
  const live = new Set<string>()
  for (const entry of entries)
    if (entry.deletedAt === null)
      for (const shot of entry.data.shots) live.add(keyOf({ kind: 'shot', id: shot.attachmentId }))
  for (const id of pictureIds()) live.add(keyOf({ kind: 'shot', id }))
  for (const m of marks) if (m.image) live.add(keyOf({ kind: 'voice', id: m.id }))
  return { journal, indexed, live, query, written }
}

/**
 * His notes before an entry: his market reads in his notes with q on, written since the session
 * before the entry closed (4 PM CT the trading day before; Friday's for Monday, so his weekend prep
 * counts), read from only the words he had provably written before it, none written or changed at
 * or after it (collect.ts `readsBefore`). Apart from the stretch the trade's page shows (Notes
 * around a trade), whatever that setting: a read from the morning counts for a trade in the
 * afternoon. savedSetup (model.ts) keeps a read only when the market and the side it names are
 * the trade's. The charts he had put in those notes by then are his charts from before the entry,
 * whatever they are labeled: there is no label to set (`chartsBefore`).
 */
export function notesBeforeEntry(config: JournalConfig): NotesBefore {
  const zone = config.profile.timeZone
  return Object.assign((at: number) => readsBefore(at, zone), { charts: (at: number) => chartsBefore(at, zone) })
}

export async function search(
  args: Search,
  entries: readonly Entry[],
  config: JournalConfig,
  history: Series | undefined,
  now: number,
  signal?: AbortSignal,
  progress?: (done: number, n: number) => void
) {
  await loadMoments()
  const series = history?.id === 'practice' ? undefined : history
  const { journal, indexed, live, query, written } = querySetup(args, entries, config, series, now)
  if (!journal.rows.length)
    throw Error('I don’t see any trades with results yet. Import completed fills to compare earlier trades.')
  const mode = args.mode ?? 'blend'
  const charts = (mode === 'visual' || mode === 'blend') && query.charts.length > 0
  const bars = !!query.geometry && (mode === 'structure' || mode === 'blend')
  const terms = query.tags.length > 0 && (mode === 'tags' || mode === 'blend')
  if (mode === 'visual' && !charts) throw Error('No chart from before this entry. Add a screenshot, or choose another trade.')
  if ((mode === 'structure' || args.latest) && !bars && mode !== 'tags')
    throw Error(
      'I need ' +
        windowSize +
        ' consecutive closed bars immediately before this time for the same market. Check your price file and interval.'
    )
  if (!charts && !bars && !terms)
    throw Error(
      'Add a chart, choose a trade with pre-entry information, or name your setup. Try “MNQ long after a liquidity sweep and FVG”.'
    )
  // His notes are read for every trade first, a little at a time: in one go it held the window for seconds.
  const { timeZone } = config.profile
  await readsBeforeReady(entries.flatMap((entry) => momentsOf(entry.data, timeZone)?.tIn ?? []), timeZone, signal)
  signal?.throwIfAborted()
  const prior = priorTrades(entries, journal, config, series, indexed, query, args.entryId ?? args.excludeId, written)
  const ref = charts ? query.charts[0] : undefined
  const { pictures, misses } = await indexPictures(
    ref,
    args.image,
    prior.flatMap(({ setup }) => setup.charts),
    live,
    signal,
    progress
  )
  signal?.throwIfAborted()
  const result = rank(query, prior, pictures, mode)
  return {
    // Every close match, closest first: the counts, the best half hour and "Worth checking" read all
    // of them. Only the list to browse stops at `limit` (Compare.tsx), so neither is capped by it.
    matches: result.filter((x) => x.score >= minScore),
    query,
    mode,
    misses,
    count: prior.length,
    eligible: result.length,
    total: journal.rows.length,
    withCharts: prior.filter((c) => c.setup.charts.length).length,
    withBars: prior.filter((c) => !!c.setup.geometry).length,
    withWords: prior.filter((c) => c.setup.tags.length).length,
    unit: journal.unit,
    series,
    image: args.image
  }
}

export type Report = Awaited<ReturnType<typeof search>>

export function explainEmpty(report: Report) {
  if (!report.total) return 'I need prior trades with results. Save your ideas and import the completed fills to get started.'
  if (!report.count)
    return 'No completed earlier trades fit this time, market and direction. Check the recorded entry and exit times.'
  if (report.eligible === 0) {
    if (report.query.charts.length && report.mode !== 'structure' && report.mode !== 'tags')
      return 'No earlier trade has a chart from before its entry yet. The charts you put in your notes before an entry count by themselves.'
    if (report.query.geometry && report.mode !== 'tags')
      return 'I couldn’t find enough uninterrupted price history before those entries. Load more history for the same market and interval.'
    return 'No matching setup terms were recorded before entry. Try a chart or name a different setup.'
  }
  return 'I found no close matches. Try a different setup, or compare just the candles or screenshots.'
}
