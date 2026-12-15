import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, CirclePlay, Expand, X } from 'lucide-react'
import { CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, createChart, type UTCTimestamp } from 'lightweight-charts'
import { intervalLabel, spanLabel, stamp as date, wall } from './context'
import { rowResult, valueText } from '../insights/model'
import { describe, extraContext, keyOf, limit, type Match, type Picture, type Setup } from './model'
import { MIN_SAMPLE, countOf } from '../sample'
import { pictureUrl } from './imageCache'
import type { Report } from './search'
import { contextBars, type History } from './structure'

const green = '#008371',
  red = '#bd493d'
const stamp = (ms: number) => Math.floor(ms / 1000) as UTCTimestamp

function Tape({ bars, intervalMs }: { bars: History['bars']; intervalMs: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [detail, setDetail] = useState(bars.at(-1)!)
  useEffect(() => {
    setDetail(bars.at(-1)!)
    const host = ref.current!
    const asTime = (t: unknown) => wall(Number(t) * 1000, intervalMs < 60000)
    const chart = createChart(host, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#fff' },
        textColor: '#647879',
        attributionLogo: true,
        fontFamily: 'system-ui',
        fontSize: 11
      },
      crosshair: { mode: CrosshairMode.Normal },
      grid: { vertLines: { color: '#f2f5f5' }, horzLines: { color: '#edf2f2' } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.09, bottom: 0.24 } },
      timeScale: {
        timeVisible: true,
        secondsVisible: intervalMs < 60000,
        borderVisible: false,
        tickMarkFormatter: asTime,
        minBarSpacing: 1
      },
      localization: { timeFormatter: asTime }
    })
    const main = chart.addSeries(CandlestickSeries, {
      upColor: green,
      downColor: red,
      wickUpColor: green,
      wickDownColor: red,
      borderVisible: false,
      priceLineVisible: false
    })
    main.setData(bars.map(({ time, open, high, low, close }) => ({ time: stamp(time), open, high, low, close })))
    const volume = chart.addSeries(HistogramSeries, {
      priceScaleId: 'volume',
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat: { type: 'volume' }
    })
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })
    volume.setData(
      bars.flatMap((b) =>
        b.volume === null ? [] : [{ time: stamp(b.time), value: b.volume, color: (b.close >= b.open ? green : red) + '44' }]
      )
    )
    chart.subscribeCrosshairMove(({ time }) => setDetail(bars.find((b) => stamp(b.time) === time) ?? bars.at(-1)!))
    const fit = () => {
      const margin = ((intervalMs < 60000 ? 30 : 22) * bars.length) / Math.max(120, host.clientWidth - 125)
      chart.timeScale().setVisibleLogicalRange({ from: -margin - 0.5, to: bars.length + margin - 0.5 })
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(host)
    host.addEventListener('dblclick', fit)
    return () => {
      observer.disconnect()
      host.removeEventListener('dblclick', fit)
      chart.remove()
    }
  }, [bars, intervalMs])
  return (
    <div className="qm-bars">
      <div className="qm-range">
        {spanLabel(bars[0]!.time, bars.at(-1)!.time + intervalMs, intervalMs)} · {bars.length} bars
      </div>
      <div className="qm-quotes">
        <b>{wall(detail.time, intervalMs < 60000)}</b>
        {(['open', 'high', 'low', 'close'] as const).map((k) => (
          <span key={k}>
            {k[0]!.toUpperCase()} <b>{detail[k].toFixed(2)}</b>
          </span>
        ))}
        {detail.volume !== null && (
          <span>
            V <b>{detail.volume.toLocaleString('en-US')}</b>
          </span>
        )}
      </div>
      <div className="qm-plot" ref={ref} />
    </div>
  )
}

function PictureView({ pic, own, label }: { pic: Picture; own?: string; label: string }) {
  const [loaded, set] = useState<string>()
  const full = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    let alive = true
    set(undefined)
    pictureUrl(pic, own)
      .then((url) => {
        if (alive) set(url ?? '')
      })
      .catch(() => {
        if (alive) set('')
      })
    return () => {
      alive = false
    }
  }, [pic, own])
  if (!loaded) return <div className="qm-placeholder">{loaded === undefined ? 'Opening chart…' : 'Image missing'}</div>
  return (
    <>
      <button className="qm-image" type="button" aria-label={'Enlarge ' + label} onClick={() => full.current?.showModal()}>
        <img src={loaded} alt={label} onError={() => set('')} />
        <span>
          <Expand size={15} />
        </span>
      </button>
      <dialog
        className="qm-enlarge"
        ref={full}
        onClick={(e) => {
          if (e.target === e.currentTarget) full.current?.close()
        }}
      >
        <div>
          <strong>{label}</strong>
          <button type="button" aria-label="Close full chart" onClick={() => full.current?.close()}>
            <X size={22} />
          </button>
        </div>
        <div className="qm-big">
          <img src={loaded} alt={label} />
        </div>
      </dialog>
    </>
  )
}

function Side({
  label,
  setup,
  bars,
  interval,
  show,
  pic,
  own
}: {
  label: string
  setup: Setup
  bars?: History['bars']
  interval?: number
  show: 'tape' | 'picture' | 'none'
  pic?: Picture
  own?: string
}) {
  const tags = [...new Set([...setup.tags, ...(setup.geometry?.features ?? [])])]
  return (
    <section className="qm-side">
      <div className="qm-which">
        <b>{label}</b>
        <span>{[setup.symbol, setup.side].filter(Boolean).join(' ')}</span>
      </div>
      <p className="qm-soft">
        {[date(setup.at), setup.session, show === 'picture' && pic?.intervalMs ? intervalLabel(pic.intervalMs) + ' chart' : '']
          .filter(Boolean)
          .join(' · ')}
      </p>
      {show === 'tape' && bars && interval ? (
        <Tape bars={bars} intervalMs={interval} />
      ) : show === 'picture' && pic ? (
        <PictureView key={keyOf(pic)} pic={pic} own={own} label={label} />
      ) : null}
      {tags.length > 0 && (
        <div className="qm-tags">
          {tags.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
      )}
    </section>
  )
}

const filters = [
  ['all', 'All'],
  ['win', 'Wins'],
  ['loss', 'Losses'],
  ['breakeven', 'Flat']
] as const
type Filter = (typeof filters)[number][0]
function title(m: Match) {
  return m.row.title + ' · ' + date(m.setup.at)
}

function Comparison({ match, report }: { match: Match; report: Report }) {
  const [prefer, set] = useState<'picture' | 'tape'>('picture')
  const { query, series } = report
  const [context, selectContext] = useState(0)
  const picture = match.picture !== null && !!match.chart
  const bars = match.candles !== null
  const view = picture && (!bars || prefer === 'picture') ? 'picture' : bars ? 'tape' : 'none'
  const options = useMemo(() => {
    if (view !== 'tape' || !series || !query.geometry || !match.setup.geometry) return []
    const base = series.intervalMs
    const modes = [
      {
        id: 0,
        interval: base,
        label: intervalLabel(base) + ' · scored',
        reference: query.geometry.bars,
        prior: match.setup.geometry.bars
      }
    ]
    for (const interval of new Set([base, 60000, 300000, 900000, 1800000, 3600000])) {
      if (interval < base || interval % base !== 0) continue
      const reference = contextBars(series, query.at, interval)
      const prior = contextBars(series, match.setup.at, interval)
      const count = Math.min(reference.length, prior.length)
      if (count < (interval === base ? 25 : 8)) continue
      modes.push({
        id: interval,
        interval,
        label: intervalLabel(interval) + (interval === base ? ' · wider' : ''),
        reference: reference.slice(-count),
        prior: prior.slice(-count)
      })
    }
    return modes
  }, [query, series, match, view])
  const currentView = options.find((o) => o.id === context) ?? options[0]
  const session =
    report.mode === 'blend' && query.session && match.setup.session ? Number(query.session === match.setup.session) : null
  const scores = [
    ['Image', match.picture],
    ['Candles', match.candles],
    ['Terms', match.context],
    ['Session', session]
  ] as const
  return (
    <>
      <div className="qm-pair-head">
        <div>
          <b>{Math.round(match.score * 100)} / 100</b> similarity
        </div>
        {bars && picture && (
          <div className="qm-switch">
            <button type="button" aria-pressed={view === 'picture'} onClick={() => set('picture')}>
              Pictures
            </button>
            <button type="button" aria-pressed={view === 'tape'} onClick={() => set('tape')}>
              Candles
            </button>
          </div>
        )}
      </div>
      <div className="qm-scores">
        {scores
          .filter(([, score]) => score !== null)
          .map(([name, score]) => (
            <span key={name}>
              {name} {Math.round(score! * 100)}
              <meter value={score!} min={0} max={1} />
            </span>
          ))}
      </div>
      {options.length > 1 && (
        <div className="qm-switch qm-intervals" role="group" aria-label="Chart time frame">
          {options.map((o) => (
            <button type="button" key={o.id} aria-pressed={o === currentView} onClick={() => selectContext(o.id)}>
              {o.label}
            </button>
          ))}
        </div>
      )}
      <div className="qm-grid">
        <Side
          label="Your reference"
          setup={query}
          bars={currentView?.reference}
          interval={currentView?.interval}
          show={view}
          pic={query.charts[0]}
          own={report.image}
        />
        <Side
          label="Earlier trade"
          setup={match.setup}
          bars={currentView?.prior}
          interval={currentView?.interval}
          show={view}
          pic={match.chart}
        />
      </div>
      {view === 'tape' && (
        <p className="qm-soft">
          Scored on the last 24 closed {intervalLabel(series!.intervalMs)} candles.{' '}
          {currentView?.id ? 'Wider views add context only. ' : options.length === 1 ? 'More history unlocks wider views. ' : ''}
          Double-click to reset.
        </p>
      )}
      {view === 'picture' && (
        <p className="qm-soft">
          Matching uses visible shapes. Check the original intervals and zoom. Q cannot read the clock or time frame from pixels.
        </p>
      )}
      {match.common.length > 0 && (
        <p className="qm-common">
          <strong>In common</strong> {match.common.join(' · ')}
        </p>
      )}
      {match.row.mistakes.length > 0 && (
        <p className="qm-mistake">
          <strong>Recorded mistake</strong> {match.row.mistakes.join(' · ')}
        </p>
      )}
    </>
  )
}

export default function Compare({
  report,
  onOpen,
  onReplay
}: {
  report: Report
  onOpen: (id: string) => void
  onReplay?: (id: string) => void
}) {
  const [filter, set] = useState<Filter>('all')
  const [selected, select] = useState(0)
  const { matches, unit, series } = report
  // The figures below read every close match; the list to browse is the closest `limit` of them.
  const list = matches.filter((m) => filter === 'all' || m.row.outcome === filter).slice(0, limit)
  const match = list[selected]!
  const context = extraContext(matches, report.query)
  const { win, r, median, hour, mistakes, recurrent, adverseN } = describe(matches, series)
  return (
    <section className="qm-report">
      <div className="qm-total">
        <span>
          <b>{matches.length}</b>
          <small>Close matches</small>
        </span>
        <span>
          <b>{r.known ? countOf(r.wins, r.known) : '—'}</b>
          <small>Wins · {win}</small>
        </span>
        <span>
          <b>{valueText(r.mean, 'r')}</b>
          <small>Mean R · {r.measured}</small>
        </span>
        <span>
          <b>{median === null ? '—' : median.toFixed(2) + 'R'}</b>
          <small>Median MAE · {adverseN}</small>
        </span>
      </div>
      <p className="qm-soft">
        {r.wins} won · {r.losses} lost · {r.known - r.wins - r.losses} flat
        {r.known !== matches.length ? ' · ' + (matches.length - r.known) + ' unknown' : ''}.{' '}
        {r.known < MIN_SAMPLE ? 'Small sample. Treat these as examples.' : 'This history does not predict your next trade.'}
        {matches.length > limit ? ' The closest ' + limit + ' are listed below; the figures count all ' + matches.length + '.' : ''}
      </p>
      {(hour || mistakes || recurrent || context) && (
        <div className="qm-insight">
          {recurrent && (
            <p>
              <b>{recurrent.name}</b> appeared in {recurrent.count} matches.
            </p>
          )}
          {mistakes && (
            <p>
              Most repeated mistake · <b>{mistakes.name}</b> on {mistakes.count} trades.
            </p>
          )}
          {context && <p>{context}</p>}
          {hour && (
            <p>
              Highest mean R · <b>{hour.label}</b> · {valueText(hour.avg, 'r')} across {hour.count} trades.
            </p>
          )}
        </div>
      )}
      <div className="qm-band">
        <h3>Compare</h3>
        <div className="qm-switch">
          {filters.map(([key, label]) =>
            key === 'all' || matches.some((m) => m.row.outcome === key) ? (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => {
                  set(key)
                  select(0)
                }}
              >
                {label}
              </button>
            ) : null
          )}
        </div>
      </div>
      <div className="qm-choose">
        <button aria-label="Previous match" type="button" disabled={selected === 0} onClick={() => select(selected - 1)}>
          <ChevronLeft size={18} />
        </button>
        <select aria-label="Historical trade" value={selected} onChange={(e) => select(+e.target.value)}>
          {list.map((m, i) => (
            <option key={m.row.id} value={i}>
              {i + 1}. {title(m)} · {Math.round(100 * m.score)} · {rowResult(m.row, unit)}
            </option>
          ))}
        </select>
        <button
          aria-label="Next match"
          type="button"
          disabled={selected === list.length - 1}
          onClick={() => select(selected + 1)}
        >
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="qm-pair">
        <Comparison match={match} report={report} />
        <div className="qm-footer">
          <strong data-result={match.row.outcome}>{rowResult(match.row, unit)}</strong>
          <div className="qm-actions">
            {onReplay && (
              <button type="button" onClick={() => onReplay(match.row.id)}>
                <CirclePlay size={15} /> Replay
              </button>
            )}
            <button type="button" onClick={() => onOpen(match.row.id)}>
              Trade <ArrowUpRight size={15} />
            </button>
          </div>
        </div>
      </div>
      {list.length > 1 && (
        <div className="qm-list" aria-label="Ranked matches">
          {list.map((item, i) => (
            <button
              type="button"
              key={item.row.id}
              aria-pressed={i === selected}
              onClick={(e) => {
                select(i)
                e.currentTarget.closest('.qm-report')?.querySelector('.qm-band')?.scrollIntoView({ block: 'start' })
              }}
            >
              <b>{Math.round(item.score * 100)}</b>
              <span>
                {title(item)}
                {item.common.length > 0 && <small>{item.common.slice(0, 3).join(' · ')}</small>}
              </span>
              <strong data-result={item.row.outcome}>{rowResult(item.row, unit)}</strong>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
