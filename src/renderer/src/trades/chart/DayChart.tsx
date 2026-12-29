/**
 * The day's pictures, the one place for them on its page (DAY.md 5.3.4, IMPORT.md 5.2):
 *
 *   the chart he pasted   a screenshot of the day, kept on the day's own record with role 'chart'. It
 *                         is read once (its price and time scales, checked against the day's fills) and
 *                         shown whole with every trade it holds drawn and numbered as on the day's cards.
 *                         More than one is fine: each is read and drawn on its own. Not read for sure:
 *                         the picture as it is, one calm line why, and Set the scales by hand
 *   the day by itself     a market none of his charts shows is drawn from the candles the app kept
 *                         (feed.ts), 8:25 to a quarter of an hour after the last exit. When his fills do
 *                         not lie in them there is no such chart, and nothing is said
 *   other pictures        what he put on the day before it had trades (role 'morning')
 *
 * Pointing at a box lifts it and names it, a click opens the trade, and the day's card for that trade
 * lights with it (both ways), through the cards' own data attributes (data-entry-id).
 *
 * A picture pasted or dropped anywhere on the page, or snapped while it shows, comes here (actions.ts
 * `attach`): as the day's chart once there are trades to draw on it. A day with no picture and no trades
 * shows a place for one; any other day only a quiet line under what is there. What this date's page in
 * the other calendar has and this one has not is not asked for: a dim line opens that page, and his chart
 * there is not drawn here a second time from the kept candles.
 */
import '../../styles/trades-chart.css'
import { X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { dayStretch, missingIn, pictureOf } from '@shared/candles/picture'
import { attachmentUrl } from '@shared/types'
import { otherBook } from '@shared/trades/book'
import { importedRoot } from '@shared/trades/import/entry'
import { zoneOffsetMinutes } from '@shared/trades/time'
import type { Book, DayKey, Entry, Shot } from '@shared/trades/types'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { IconButton } from '../../components/ui'
import { announce, openImagePreview } from '../../state/actions'
import { addDayPictures, openEntry, updateDay } from '../actions'
import { count } from '../format'
import { Elsewhere } from '../day/Elsewhere'
import { chartOn, picturesOn } from '../day/model'
import { useDayRecord, useDayTrades } from '../select'
import { useTrades } from '../store'
import { ShotImage } from '../ui/ShotImage'
import { fillsOf, knownRefusal, readDayChart, refusalWords, removeChart, useChartState } from './actions'
import type { CandleShot } from './Candles'
import { Drawing, type DrawnTrade } from './Drawing'
import { feedMarkets, useFeedDay, type FeedMarket } from './feed'
import { HandFit } from './HandFit'
import { MAC } from '../../lib/platform'
import { coverage, heldBox, missingLines, type ChartShot } from './scene'
import { drawnOn, useDayMarks, type DayMark } from './useDayMarks'
import { usePictureSize } from './TradeChart'
import { fitLine } from './words'

export interface DayChartProps {
  day: DayKey
  /** Whose page of the date (DayPage's own). */
  book: Book
  trades: readonly Entry[]
  record: Entry | null
}

const NO_SHOTS: readonly Shot[] = []

export function DayChart({ day, book, trades, record }: DayChartProps) {
  const other = otherBook(book)
  const input = useRef<HTMLInputElement>(null)
  const [adjusting, setAdjusting] = useState<string | null>(null)
  const shots = record?.data.shots ?? NO_SHOTS
  const charts = useMemo(() => shots.filter((shot) => shot.role === 'chart'), [shots])
  const others = useMemo(() => shots.filter((shot) => shot.role !== 'chart'), [shots])
  const theirs = useDayRecord(day, other)
  const chartThere = charts.length === 0 && chartOn(theirs)
  const elsewhere = chartThere || shots.length === 0 ? picturesOn(theirs) : null
  const marks = useDayMarks(day)
  const held = useFeedDay(trades.some((entry) => entry.data.imported) ? day : null)
  const feed = useTrades((state) => feedMarkets(day, state, held))
  // His own chart always wins: a market one of them shows is not drawn a second time, nor a day whose chart is on the other calendar's page.
  const drawn = useMemo(() => {
    if (chartThere) return []
    const onHis = (mark: DayMark): boolean => charts.some((shot) => shot.chart && heldBox(shot.chart, mark.mark) !== null)
    return feed.flatMap((market) => {
      const its = marks.filter((mark) => importedRoot(mark.entry.data) === market.root)
      return its.length > 0 && !its.some(onHis) ? [{ market, marks: its }] : []
    })
  }, [charts, chartThere, feed, marks])

  const remove = (id: string): void => {
    announce('Picture removed.')
    void updateDay(day, (data) => ({ ...data, shots: data.shots.filter((shot) => shot.id !== id) }), { undoLabel: 'Remove picture', book, hold: true })
  }
  const adjustingShot = adjusting === null ? null : charts.find((shot) => shot.id === adjusting) ?? null
  const choose = (): void => input.current?.click()
  const nothing = shots.length === 0 && trades.length === 0 && elsewhere === null

  return (
    <section className={`day-chart${nothing ? ' is-empty' : ''}`} data-testid="day-chart" aria-label="Pictures of the day">
      {charts.map((shot) => (
        <ChartPicture key={shot.id} day={day} shot={shot} onAdjust={() => setAdjusting(shot.id)} />
      ))}
      {drawn.map(({ market, marks: its }) => (
        <ErrorBoundary key={market.root} where="the day drawn by itself" instead={null}>
          <FeedChart market={market} marks={its} named={drawn.length > 1} />
        </ErrorBoundary>
      ))}
      {others.length > 0 ? (
        <div className="dp-morning-shots">
          {others.map((shot) => (
            <figure key={shot.id} className="dp-shot" data-testid="day-morning-shot">
              <ShotImage shot={shot} variant="full" onOpen={() => openImagePreview(shot.attachmentId, shot.caption)} className="dp-shot-image" />
              <IconButton label="Remove picture" className="dp-shot-remove" onClick={() => remove(shot.id)}>
                <X size={14} />
              </IconButton>
            </figure>
          ))}
        </div>
      ) : null}
      {nothing ? (
        <div className="day-chart-invite" data-testid="day-chart-invite">
          <InviteMark />
          <div className="day-chart-invite-words">
            <p className="day-chart-invite-title">Paste a chart</p>
            <p className="day-chart-invite-how">
              {MAC ? <kbd>⌘V</kbd> : <><kbd>Ctrl</kbd>+<kbd>V</kbd></>}, drop it here, or{' '}
              <button type="button" className="link-button" data-testid="day-chart-choose" onClick={choose}>
                choose a file
              </button>
            </p>
          </div>
        </div>
      ) : (
        <p className="day-chart-more">
          {elsewhere ? <Elsewhere day={day} book={other} what={elsewhere} testId="day-chart-elsewhere" /> : null}
          <button type="button" className="link-button dp-quiet-link" data-testid="day-chart-choose" onClick={choose}>
            Add picture
          </button>
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        tabIndex={-1}
        aria-hidden="true"
        data-testid="day-chart-file"
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])]
          event.currentTarget.value = ''
          if (files.length > 0) void addDayPictures(day, files, trades.length > 0 ? 'chart' : 'morning', book)
        }}
      />
      {adjustingShot ? <HandFit day={day} shot={adjustingShot} onClose={() => setAdjusting(null)} /> : null}
    </section>
  )
}

/** Three candles and a position box, drawn in the tokens: what pasting a chart will give. */
function InviteMark() {
  return (
    <svg className="day-chart-invite-mark" viewBox="0 0 56 40" aria-hidden="true">
      <rect className="is-gain" x="22" y="8" width="30" height="12" />
      <rect className="is-loss" x="22" y="20" width="30" height="7" />
      <line className="is-entry" x1="22" x2="52" y1="20" y2="20" />
      <g className="is-candles">
        <line x1="8" x2="8" y1="14" y2="34" />
        <rect x="5" y="18" width="6" height="11" />
        <line x1="17" x2="17" y1="16" y2="30" />
        <rect x="14" y="19" width="6" height="7" />
        <line x1="28" x2="28" y1="6" y2="24" />
        <rect x="25" y="9" width="6" height="11" />
      </g>
    </svg>
  )
}

// ---------------------------------------------------------------- the day drawn by itself

/** The day page's shape for it: as wide as the page, half as high. */
const FEED_ASPECT = 2

function FeedChart({ market, marks, named }: { market: FeedMarket; marks: readonly DayMark[]; named: boolean }) {
  const zone = useTrades((s) => s.config.profile.timeZone)
  const picture = useMemo(() => {
    const spans = marks.map(({ mark }) => mark)
    return pictureOf(market.candles, {
      ...dayStretch(market.day, spans),
      aspect: FEED_ASPECT,
      offsetMin: zoneOffsetMinutes(spans[0]!.tIn, zone),
      prices: spans.flatMap((mark) => [mark.stop, mark.target]).filter((price) => price !== null)
    })
  }, [market, marks, zone])
  const shot = useMemo((): CandleShot | null => picture && { id: `feed-${market.root}`, chart: picture.fit, candles: picture.candles }, [picture, market])
  const drawn = useMemo(() => (shot ? drawnOn(shot.chart, marks) : []), [shot, marks])
  const [active, setActive] = useLitCards(drawn)
  if (!picture || !shot || drawn.length === 0) return null
  const missing = missingIn(picture)
  return (
    <figure className="day-chart-figure is-drawn is-feed" data-testid="day-chart-feed" data-market={market.root}>
      <div className="day-chart-frame" style={{ aspectRatio: `${picture.size.width} / ${picture.size.height}` }}>
        <Drawing
          shot={shot}
          size={picture.size}
          crop={{ x: 0, y: 0, ...picture.size }}
          view="day"
          trades={drawn}
          active={active}
          onActive={setActive}
          onOpen={(id) => openEntry(id)}
          label={drawnLabel(drawn.length)}
          testId="day-chart-drawing"
        />
      </div>
      <figcaption className="day-chart-line" data-testid="day-chart-feed-line">
        {[named ? market.root : null, 'Drawn from the free feed', missing > 0 ? `${count(missing, 'minute', 'minutes')} missing` : null].filter(Boolean).join(' · ')}
      </figcaption>
    </figure>
  )
}

const drawnLabel = (trades: number): string => `The day’s chart with ${trades === 1 ? 'one trade' : `${trades} trades`} drawn on it`

/** The day's card for the trade pointed at lights with its box, and a card pointed at lights its box. */
function useLitCards(drawn: readonly DrawnTrade[]): [string | null, (id: string | null) => void] {
  const [active, setActive] = useState<string | null>(null)
  useEffect(() => {
    const cards = document.querySelectorAll<HTMLElement>('[data-testid="day-card"][data-entry-id]')
    cards.forEach((card) => {
      if (card.dataset.entryId === active) card.setAttribute('data-chart-lit', '')
      else card.removeAttribute('data-chart-lit')
    })
  }, [active])
  useEffect(() => {
    const held = new Set(drawn.map((trade) => trade.mark.id))
    const cardOf = (target: EventTarget | null): string | null => {
      const card = target instanceof Element ? target.closest<HTMLElement>('[data-testid="day-card"][data-entry-id]') : null
      const id = card?.dataset.entryId ?? null
      return id !== null && held.has(id) ? id : null
    }
    const enter = (event: Event): void => {
      const id = cardOf(event.target)
      if (id !== null) setActive(id)
    }
    const leave = (event: Event): void => {
      const from = cardOf(event.target)
      const to = cardOf((event as PointerEvent | FocusEvent).relatedTarget)
      if (from !== null && to !== from) setActive((was) => (was === from ? null : was))
    }
    document.addEventListener('pointerover', enter)
    document.addEventListener('pointerout', leave)
    document.addEventListener('focusin', enter)
    document.addEventListener('focusout', leave)
    return () => {
      document.removeEventListener('pointerover', enter)
      document.removeEventListener('pointerout', leave)
      document.removeEventListener('focusin', enter)
      document.removeEventListener('focusout', leave)
      document.querySelectorAll('[data-chart-lit]').forEach((card) => card.removeAttribute('data-chart-lit'))
    }
  }, [drawn])
  return [active, setActive]
}

// ---------------------------------------------------------------- one chart picture

function ChartPicture({ day, shot, onAdjust }: { day: DayKey; shot: Shot; onAdjust: () => void }) {
  const trades = useDayTrades(day)
  const zone = useTrades((s) => s.config.profile.timeZone)
  const status = useChartState((s) => s.status[shot.id] ?? null)
  const reading = useChartState((s) => s.readings[shot.id] ?? null)
  const size = usePictureSize(shot)
  const fills = useMemo(() => fillsOf(trades, zone), [trades, zone])
  // A refusal holds for the fills it was read with: trades added to the day read the picture again, once.
  const refused = shot.chart ? null : knownRefusal(shot, { fills, date: day })
  const busy = status?.kind === 'reading' || status?.kind === 'failed'

  // Read once: a picture with no fit and nothing remembered about it.
  useEffect(() => {
    if (!shot.chart && refused === null && !busy) void readDayChart(day, shot.id)
  }, [day, shot.id, shot.chart, refused, busy])

  if (shot.chart && size) return <DrawnChart day={day} shot={shot as ChartShot} size={size} onAdjust={onAdjust} />

  const picture = <img className="day-chart-plain" src={attachmentUrl(shot.attachmentId, 'full')} alt="The day’s chart" draggable={false} />
  if (refused !== null || status?.kind === 'failed') {
    const words = status?.kind === 'failed' ? 'I could not open this picture to read it.' : refusalWords(refused!, reading)
    return (
      <figure className="day-chart-figure is-refused" data-testid="day-chart-picture" data-shot={shot.id} data-state="refused" data-refusal={refused ?? 'failed'}>
        <div className="day-chart-frame">{picture}</div>
        <figcaption className="day-chart-line">
          <span className="day-chart-why" data-testid="day-chart-why">
            {words}
          </span>
          <span className="day-chart-actions">
            <button type="button" className="link-button" data-testid="day-chart-by-hand" onClick={onAdjust}>
              Set the scales by hand
            </button>
            <button type="button" className="link-button dp-quiet-link" data-testid="day-chart-remove" onClick={() => void removeChart(day, shot.id)}>
              Remove
            </button>
          </span>
        </figcaption>
      </figure>
    )
  }
  return (
    <figure className="day-chart-figure is-reading" data-testid="day-chart-picture" data-shot={shot.id} data-state="reading" aria-busy="true">
      <div className="day-chart-frame">
        {picture}
        <p className="day-chart-reading" role="status" data-testid="day-chart-reading">
          Reading the chart…
        </p>
      </div>
    </figure>
  )
}

function DrawnChart({ day, shot, size, onAdjust }: { day: DayKey; shot: ChartShot; size: { width: number; height: number }; onAdjust: () => void }) {
  const all = useDayMarks(day)
  const reading = useChartState((s) => s.readings[shot.id] ?? null)
  const fit = shot.chart
  const drawn = useMemo(() => drawnOn(fit, all), [fit, all])
  const [active, setActive] = useLitCards(drawn)
  const cover = useMemo(() => coverage(fit, all.map(({ mark, number }) => ({ mark, number }))), [fit, all])
  const missing = missingLines(cover)

  const sure = fit.by === 'auto' && reading !== null && reading.covered > 0 && reading.onCandles >= reading.covered
  const tally = all.length > 0 ? `${drawn.length} of ${all.length} ${all.length === 1 ? 'trade' : 'trades'} ${sure ? 'on their candles' : 'on this chart'}` : 'No trades to draw yet'

  return (
    <figure className="day-chart-figure is-drawn" data-testid="day-chart-picture" data-shot={shot.id} data-state="drawn" data-by={fit.by}>
      <div className="day-chart-frame" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
        <Drawing
          shot={shot}
          size={size}
          crop={{ x: 0, y: 0, width: size.width, height: size.height }}
          view="day"
          trades={drawn}
          active={active}
          onActive={setActive}
          onOpen={(id) => openEntry(id)}
          label={drawnLabel(drawn.length)}
          testId="day-chart-drawing"
        />
      </div>
      <figcaption className="day-chart-line">
        <span className="day-chart-facts" data-testid="day-chart-line">
          {fitLine(fit)} · {tally}
          {fit.by === 'hand' ? ' · scales set by hand' : ''}
        </span>
        <span className="day-chart-actions">
          <button type="button" className="link-button" data-testid="day-chart-adjust" onClick={onAdjust}>
            Adjust
          </button>
          <button type="button" className="link-button dp-quiet-link" data-testid="day-chart-remove" onClick={() => void removeChart(day, shot.id)}>
            Remove
          </button>
        </span>
        {missing.length > 0 ? (
          <span className="day-chart-missing" data-testid="day-chart-missing">
            {missing.join('. ')}.
          </span>
        ) : null}
      </figcaption>
    </figure>
  )
}
