/**
 * The day's chart on the day page (DAY.md 5.3.4, IMPORT.md 5.2): the screenshot of the day he
 * pastes, kept on the day's own record with role 'chart'. Each picture is read once (its price
 * and time scales, checked against the day's fills) and shown whole with every trade it holds
 * drawn and numbered as on the day's cards, with one line under it. More than one chart a day is
 * fine (a 5-minute and a 1-minute chart): each is read and drawn on its own.
 *
 *   no chart yet         an inviting, quiet place: paste (Ctrl+V), drop, or choose a file; one dim line
 *                        instead when this date's page in the other calendar has the chart
 *   reading              the picture, quietly, and "Reading the chart…"
 *   read                 the drawing; pointing at a box lifts it and names it, a click opens the
 *                        trade, and the day's card for that trade lights with it (both ways)
 *   not read for sure    the picture as it is, one calm line why, and Set the scales by hand
 *
 * While it shows it takes pasted, dropped and snapshot pictures (a picture sink): they become the
 * day's chart. The card coupling is through the cards' own data attributes (data-entry-id), so
 * the day page passes nothing but the day.
 */
import '../../styles/trades-chart.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { otherBook } from '@shared/trades/book'
import type { DayKey, Shot } from '@shared/trades/types'
import { addDayPictures, addDayShots, openEntry, registerPictureSink } from '../actions'
import { Elsewhere } from '../day/Elsewhere'
import { chartOn } from '../day/model'
import { dayTradesOf, useDayRecord, useDayTrades, useShowingBook } from '../select'
import { getTrades, useTrades } from '../store'
import { readDayChart, removeChart, refusalWords, knownRefusal, fillsOf, useChartState } from './actions'
import { Drawing } from './Drawing'
import { HandFit } from './HandFit'
import { coverage, missingLines, type ChartShot } from './scene'
import { drawnOn, useDayMarks } from './useDayMarks'
import { usePictureSize } from './TradeChart'
import { fitLine } from './words'
import { attachmentUrl } from '@shared/types'

export interface DayChartProps {
  day: DayKey
}

const imagesOf = (files: FileList | readonly File[] | null): File[] => [...(files ?? [])].filter((file) => file.type.startsWith('image/'))

export function DayChart({ day }: DayChartProps) {
  const record = useDayRecord(day)
  const other = otherBook(useShowingBook())
  const elsewhere = chartOn(useDayRecord(day, other))
  const input = useRef<HTMLInputElement>(null)
  const [dropping, setDropping] = useState(false)
  const [adjusting, setAdjusting] = useState<string | null>(null)
  const charts = useMemo(() => (record?.data.shots ?? []).filter((shot) => shot.role === 'chart'), [record])

  // While the day's chart shows, a picture that arrives is the day's chart, once the day has trades
  // to draw on it. Before that (the morning, before the open) it is not taken here: the day page
  // puts it with the morning pictures.
  useEffect(() => registerPictureSink((metas, book) => dayTradesOf(day, getTrades(), book).length > 0 && addDayShots(day, metas, 'chart', book) > 0), [day])

  const take = (files: FileList | readonly File[] | null): void => {
    const pictures = imagesOf(files)
    if (pictures.length > 0) void addDayPictures(day, pictures, 'chart')
  }
  const adjustingShot = adjusting === null ? null : charts.find((shot) => shot.id === adjusting) ?? null

  return (
    <section
      className={`day-chart${charts.length === 0 ? ' is-empty' : ''}${dropping ? ' is-dropping' : ''}`}
      data-testid="day-chart"
      aria-label="The day’s chart"
      onDragOver={(event) => {
        if ([...event.dataTransfer.items].some((item) => item.kind === 'file' && item.type.startsWith('image/'))) {
          event.preventDefault()
          setDropping(true)
        }
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDropping(false)
      }}
      onDrop={(event) => {
        setDropping(false)
        const pictures = imagesOf(event.dataTransfer.files)
        if (pictures.length === 0) return
        event.preventDefault()
        event.stopPropagation()
        take(pictures)
      }}
      onPaste={(event) => {
        const pictures = imagesOf(event.clipboardData.files)
        if (pictures.length === 0) return
        event.preventDefault()
        event.stopPropagation()
        take(pictures)
      }}
    >
      {charts.length === 0 && elsewhere && !dropping ? (
        <Elsewhere day={day} book={other} what="The day’s chart is" testId="day-chart-elsewhere" />
      ) : charts.length === 0 ? (
        <div className="day-chart-invite" data-testid="day-chart-invite">
          <InviteMark />
          <div className="day-chart-invite-words">
            <p className="day-chart-invite-title">Paste the day’s chart and I draw every trade on it</p>
            <p className="day-chart-invite-how">
              <kbd>Ctrl</kbd>+<kbd>V</kbd>, drop it here, or{' '}
              <button type="button" className="link-button" data-testid="day-chart-choose" onClick={() => input.current?.click()}>
                choose a file
              </button>
            </p>
          </div>
        </div>
      ) : (
        charts.map((shot) => <ChartPicture key={shot.id} day={day} shot={shot} onAdjust={() => setAdjusting(shot.id)} />)
      )}
      {charts.length > 0 ? (
        <p className="day-chart-more">
          <button type="button" className="link-button dp-quiet-link" data-testid="day-chart-choose" onClick={() => input.current?.click()}>
            Add another chart
          </button>
          <span className="day-chart-hint"> a 1-minute and a 5-minute chart of the day can sit side by side</span>
        </p>
      ) : null}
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
          take(event.currentTarget.files)
          event.currentTarget.value = ''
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
  const [active, setActive] = useState<string | null>(null)
  const fit = shot.chart
  const drawn = useMemo(() => drawnOn(fit, all), [fit, all])
  const cover = useMemo(() => coverage(fit, all.map(({ mark, number }) => ({ mark, number }))), [fit, all])
  const missing = missingLines(cover)

  // The day's card for the trade pointed at lights with its box, and a card pointed at lights its box.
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
          label={`The day’s chart with ${drawn.length === 1 ? 'one trade' : `${drawn.length} trades`} drawn on it`}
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
