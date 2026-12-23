import { useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent } from 'react'
import { ArrowLeft, ArrowUpRight, ChartCandlestick, ChevronLeft, ChevronRight, FileUp, Info, Minus, Plus } from 'lucide-react'
import { analyzeCandles, type CandleBar, type CandleMarker, type CandleReport } from '@shared/qCandles'
import { exercise, tapeKeys, type Tape } from '../learn/cases'
import './candleReview.css'

type Props = { onUse: (summary: string) => void; onBack: () => void }
export type Source = { csv: string; sample?: Tape; name: string }

/**
 * Whether the check opens a source with its last candle skipped. A file he loads may end in a candle
 * that is still forming, so it is skipped until he says otherwise. Practice bars are drawn by the
 * app and all closed, so every one shows: "Bar 18 trades one tick through it" needs bar 18 on screen.
 */
export const skipsLast = (source: Pick<Source, 'sample'>) => !source.sample
type Layer = 'ema9' | 'ema21' | 'vwap'
const layers: Record<Layer, [string, string]> = {
  ema9: ['EMA 9', '#2d61aa'],
  ema21: ['EMA 21', '#8560a4'],
  vwap: ['VWAP', '#975609']
}
const series = Object.keys(layers) as Layer[]
const names: Record<CandleMarker['kind'], string> = {
  fvg: 'Fair value gap',
  ifvg: 'Inverse gap',
  sweep: 'Sweep',
  bos: 'Break of structure',
  mss: 'Structure shift',
  ob: 'Order block',
  rejection: 'Rejection',
  mitigation: 'Mitigation',
  break: 'Break'
}
const fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 })
const price = (n: number | null) => (n === null ? '—' : fmt.format(n))
const band = (m: CandleMarker) => price(m.low) + (m.high === m.low ? '' : ' – ' + price(m.high))
const up = '#00765f',
  down = '#aa3a2a'
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(v, high))
const zones = [
  ...new Set(['America/Chicago', 'America/New_York', 'Europe/London', 'UTC', Intl.DateTimeFormat().resolvedOptions().timeZone])
]

function sampleName(key: Tape) {
  return 'Practice · ' + exercise(key).title
}
export function sample(key: Tape): Source {
  const src = exercise(key)
  const rows = src.bars.map((bar, i) => [new Date(src.first + i * 300000).toISOString(), ...bar.slice(0, 5)].join(','))
  return { name: sampleName(key), csv: ['time,open,high,low,close,volume', ...rows].join('\n'), sample: key }
}
function dates(timeZone: string) {
  const options = { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const
  const short = new Intl.DateTimeFormat('en-GB', options)
  const full = new Intl.DateTimeFormat('en-GB', {
    ...options,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    second: '2-digit'
  })
  return { short: (b: CandleBar) => short.format(b.time), full: (b: CandleBar) => full.format(b.time) }
}

function Plot({
  report,
  marker,
  focus,
  seek,
  date
}: {
  report: CandleReport
  marker?: CandleMarker
  focus: number
  seek: (index: number) => void
  date: ReturnType<typeof dates>
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(450)
  const [zoom, setZoom] = useState(1)
  const [hover, setHover] = useState<number | null>(null)
  const [shown, setShown] = useState<Layer[]>([])
  useEffect(() => {
    const watcher = new ResizeObserver((entries) => resize(Math.max(230, Math.round(entries[0]!.contentRect.width))))
    watcher.observe(ref.current!)
    return () => watcher.disconnect()
  }, [])
  const { bars } = report
  const count = Math.min(bars.length, Math.max(6, Math.floor((width - 66) / (10 * zoom))))
  const left = clamp(focus - Math.floor(count * 0.58), 0, bars.length - count)
  const right = left + count - 1
  const visible = bars.slice(left, right + 1)
  const selected = hover !== null && hover >= left && hover <= right ? hover : focus
  const bar = bars[selected]!
  const inFrame = marker && marker.start <= right && Math.max(marker.end, marker.confirmed) >= left
  const range = visible.flatMap((b) => [b.low, b.high, ...shown.map((k) => b[k]).filter((v): v is number => v !== null)])
  if (marker && inFrame) range.push(marker.high, marker.low)
  const hi = Math.max(...range),
    lo = Math.min(...range)
  const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.001 || 1
  const axis = Math.max(58, Math.max(price(hi).length, price(lo).length) * 7 + 10)
  const plot = width - axis - 5,
    step = plot / count
  const body = Math.max(1.5, Math.min(17, step * 0.59))
  const height = clamp(width * 0.49, 194, 292)
  const vol = Math.max(0, ...visible.map((b) => b.volume ?? 0))
  const base = height + (vol ? 49 : 11)
  const x = (i: number) => 5 + (i - left + 0.5) * step
  const y = (v: number) => 14 + (height * (hi + pad - v)) / (hi - lo + 2 * pad)
  const coordinate = (e: PointerEvent<SVGSVGElement>) => {
    const bounds = e.currentTarget.getBoundingClientRect()
    return clamp(left + Math.floor((((e.clientX - bounds.left) * width) / bounds.width - 5) / step), left, right)
  }
  const level = marker?.direction === 'bearish' ? down : up
  const start = marker ? Math.max(5, x(marker.start) - step / 2) : 0
  const stop = marker ? Math.min(plot + 5, x(Math.max(marker.end, marker.confirmed)) + step / 2) : 0
  const move = (i: number) => {
    setHover(null)
    seek(clamp(i, 0, bars.length - 1))
  }
  const label = [
    date.full(bar),
    'open ' + price(bar.open),
    'high ' + price(bar.high),
    'low ' + price(bar.low),
    'close ' + price(bar.close),
    'volume ' + price(bar.volume)
  ].join(', ')
  return (
    <div className="qcr-plot" ref={ref}>
      <div className="qcr-tools">
        {series.map((key) => (
          <button
            type="button"
            key={key}
            className="qcr-layer"
            disabled={!bars.some((b) => b[key] !== null)}
            aria-pressed={shown.includes(key)}
            onClick={() => setShown(shown.includes(key) ? shown.filter((k) => k !== key) : [...shown, key])}
          >
            <i style={{ background: layers[key][1] }} />
            {layers[key][0]}
          </button>
        ))}
        <span className="qcr-space" />
        <button
          type="button"
          aria-label="Zoom out"
          disabled={zoom <= 0.5 || count === bars.length}
          onClick={() => setZoom(Math.max(0.5, zoom / 2))}
        >
          <Minus size={14} />
        </button>
        <button
          type="button"
          aria-label="Zoom in"
          disabled={count <= 6}
          onClick={() => setZoom(Math.max(zoom, (width - 66) / (count * 10)) * 2)}
        >
          <Plus size={14} />
        </button>
      </div>
      <div className="qcr-data">
        <span>
          O <b>{price(bar.open)}</b>
        </span>
        <span>
          H <b>{price(bar.high)}</b>
        </span>
        <span>
          L <b>{price(bar.low)}</b>
        </span>
        <span>
          C <b>{price(bar.close)}</b>
        </span>
        {bar.volume !== null && (
          <span>
            Vol <b>{price(bar.volume)}</b>
          </span>
        )}
        {shown.map((k) => (
          <span key={k} style={{ color: layers[k][1] }}>
            {layers[k][0]} {price(bar[k])}
          </span>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${width} ${base + 34}`}
        className="qcr-candles"
        role="img"
        aria-label={label + (marker && inFrame ? '. Highlighted level ' + band(marker) : '')}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse') setHover(coordinate(e))
        }}
        onPointerLeave={() => setHover(null)}
        onPointerUp={(e) => move(coordinate(e))}
      >
        <title>{label}</title>
        {Array.from({ length: 5 }, (_, i) => {
          const p = hi - ((hi - lo) * i) / 4
          if (hi === lo && i !== 2) return null
          const tick = Number(p.toFixed(Math.max(0, Math.min(8, 2 - Math.floor(Math.log10(hi - lo || 1))))))
          return (
            <g key={i}>
              <path d={`M5 ${y(p)}h${plot}`} stroke="#e1e9e8" strokeDasharray="3 4" />
              <text x={width - 2} y={y(p) + 4} textAnchor="end">
                {price(tick)}
              </text>
            </g>
          )
        })}
        {marker && inFrame && (
          <g>
            <rect
              x={start}
              y={y(marker.high)}
              width={stop - start}
              height={Math.max(2, y(marker.low) - y(marker.high))}
              fill={level}
              opacity=".15"
            />
            {[...new Set([marker.low, marker.high])].map((p) => (
              <path key={p} d={`M${start} ${y(p)}H${plot + 5}`} stroke={level} strokeWidth="1.1" strokeDasharray="5 3" />
            ))}
            {[...new Set([marker.start, marker.end, marker.confirmed])]
              .filter((i) => i >= left && i <= right)
              .map((i) => (
                <rect
                  key={i}
                  x={x(i) - step * 0.45}
                  y="10"
                  width={step * 0.9}
                  height={height + 9}
                  fill={level}
                  opacity={i === marker.confirmed ? 0.12 : 0.05}
                />
              ))}
            {marker.confirmed >= left && marker.confirmed <= right && (
              <path d={`M${x(marker.confirmed) - 5} 2h10l-5 7z`} fill={level} />
            )}
          </g>
        )}
        <path d={`M${x(selected)} 12V${base + 9}`} stroke="#6a8081" strokeDasharray="2 3" />
        {visible.map((b, j) => {
          const i = j + left,
            color = b.close >= b.open ? up : down
          const volume = vol ? ((b.volume ?? 0) / vol) * 29 : 0
          return (
            <g key={i}>
              <path d={`M${x(i)} ${y(b.high)}V${y(b.low)}`} stroke={color} strokeWidth={1.3} />
              <rect
                x={x(i) - body / 2}
                width={body}
                y={y(Math.max(b.open, b.close))}
                height={Math.max(1.5, Math.abs(y(b.open) - y(b.close)))}
                rx={0.7}
                fill={color}
              />
              {volume > 0 && (
                <rect x={x(i) - body / 2} width={body} y={base + 8 - volume} height={volume} fill={color} opacity=".35" />
              )}
            </g>
          )
        })}
        {shown.map((k) => (
          <polyline
            key={k}
            stroke={layers[k][1]}
            fill="none"
            strokeWidth={1.5}
            strokeLinejoin="round"
            points={visible.map((b, i) => (b[k] === null ? '' : x(left + i) + ',' + y(b[k]!))).join(' ')}
          />
        ))}
        <circle cx={x(selected)} cy={y(bar.close)} r="3.1" stroke="#fff" strokeWidth={1.2} fill="#142c33" />
        <path d={`M5 ${height + 20}h${plot}`} stroke="#e1e9e8" />
        {vol > 0 && (
          <text x={width - 2} y={base + 6} textAnchor="end">
            Vol
          </text>
        )}
        {[left, Math.floor((left + right) / 2), right].map((i, j) => (
          <text
            key={i}
            x={j === 0 ? 5 : j === 2 ? 5 + plot : x(i)}
            y={base + 25}
            textAnchor={j === 0 ? 'start' : j === 1 ? 'middle' : 'end'}
          >
            {date.short(bars[i]!)}
          </text>
        ))}
      </svg>
      <div className="qcr-tools qcr-nav">
        <button type="button" disabled={focus === 0} aria-label="Previous candle" onClick={() => move(focus - 1)}>
          <ChevronLeft size={16} />
        </button>
        <input
          type="range"
          min={0}
          max={bars.length - 1}
          value={focus}
          aria-label="Inspect candle"
          aria-valuetext={label}
          onChange={(e) => move(e.target.valueAsNumber)}
        />
        <button type="button" disabled={focus === bars.length - 1} aria-label="Next candle" onClick={() => move(focus + 1)}>
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="qcr-clock">
        #{selected + 1} / {bars.length} · {date.full(bar)} · {report.timeZone}
      </div>
    </div>
  )
}

function Review({ report, source, onUse }: { report: CandleReport; source: Source; onUse: Props['onUse'] }) {
  const [kind, setKind] = useState('')
  const [index, setIndex] = useState(0)
  const [page, setPage] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const date = useMemo(() => dates(report.timeZone), [report.timeZone])
  const events = useMemo(
    () => report.markers.filter((m) => !kind || m.kind === kind).sort((a, b) => b.confirmed - a.confirmed),
    [report, kind]
  )
  const marker = events[index]
  const origin = useMemo(() => {
    if (!marker || (marker.kind !== 'mitigation' && marker.kind !== 'ifvg')) return
    return report.markers.findLast(
      (m) =>
        m.confirmed < marker.confirmed &&
        m.end >= marker.confirmed &&
        (m.kind === 'fvg' || m.kind === 'ifvg') &&
        m.low === marker.low &&
        m.high === marker.high
    )
  }, [marker, report])
  const related = useMemo(
    () => (marker ? report.markers.filter((m) => m !== marker && m.confirmed === marker.confirmed) : []),
    [marker, report]
  )
  const [focus, seek] = useState(marker?.confirmed ?? report.bars.length - 1)
  const initial = report.bars[0]!,
    last = report.bars.at(-1)!
  const when = (i: number) => date.full(report.bars[i]!)
  const sourceLabel = source.sample ? source.name + ' · made-up bars · 5 min' : 'Uploaded candles'
  const perPage = 6
  function choose(list: CandleMarker[], i: number, scroll = false) {
    const item = list[i]
    if (!item) return
    setIndex(i)
    setPage(Math.floor(i / perPage))
    seek(item.confirmed)
    if (scroll) ref.current?.scrollIntoView({ block: 'start' })
  }
  function share() {
    const chosen = marker
      ? [
          'Selected event: ' + marker.label + ' (' + marker.direction + '), level ' + band(marker) + '.',
          'First known at the close of bar #' +
            (marker.confirmed + 1) +
            ' opening ' +
            when(marker.confirmed) +
            ' ' +
            report.timeZone +
            '. Status at end of file: ' +
            marker.status +
            '.',
          marker.detail,
          ...related.slice(0, 5).map((m) => 'Same bar · ' + m.label + ' · ' + band(m))
        ]
      : []
    onUse(['Candle review · ' + sourceLabel, ...chosen, report.context || report.summary].join('\n').slice(0, 4300))
  }
  return (
    <>
      <div className="qcr-chart" ref={ref}>
        <div className="qcr-title">
          <div>
            <strong>{source.name}</strong>
            <p>
              {source.sample ? 'Practice · made-up bars · 5 min' : 'Your CSV'} · {report.bars.length} bars
            </p>
          </div>
          <span className="qcr-badge">
            {events.length} {events.length === 1 ? 'event' : 'events'}
          </span>
        </div>
        <Plot
          marker={marker && origin ? { ...marker, start: origin.confirmed } : marker}
          focus={focus}
          seek={seek}
          report={report}
          date={date}
        />
        {marker && (
          <div className="qcr-event" data-side={marker.direction}>
            <div className="qcr-title">
              <h3>{marker.label}</h3>
              <div className="qcr-tools">
                <button aria-label="Newer event" disabled={index === 0} onClick={() => choose(events, index - 1)}>
                  <ChevronLeft size={15} />
                </button>
                <span>
                  {index + 1}/{events.length}
                </span>
                <button aria-label="Older event" disabled={index === events.length - 1} onClick={() => choose(events, index + 1)}>
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
            <div className="qcr-level">
              {band(marker)} · {marker.direction} · {marker.status}
            </div>
            <p>{marker.detail}</p>
            {!!related.length && (
              <p>
                Also confirmed on this candle ·{' '}
                {related
                  .slice(0, 5)
                  .map((m) => m.label + ' at ' + band(m))
                  .join(' · ')}
              </p>
            )}
            <button className="qcr-jump" onClick={() => choose(events, index, true)}>
              ▼ Confirmed at close of #{marker.confirmed + 1} · {date.short(report.bars[marker.confirmed]!)}
            </button>
          </div>
        )}
        {!marker && <p>No rule matched the included candles. Try a longer export or another example.</p>}
        <div className="qcr-actions">
          <button className="qcr-primary" onClick={share}>
            Ask Q about this <ArrowUpRight size={15} />
          </button>
          <small>Attach the summary to a draft. The CSV stays here.</small>
        </div>
      </div>
      {!!events.length && (
        <section className="qcr-box">
          <div className="qcr-title">
            <h3>Chart events</h3>
            <select
              aria-label="Filter events"
              value={kind}
              onChange={(e) => {
                const next = e.target.value
                setKind(next)
                choose(
                  report.markers.filter((m) => !next || m.kind === next).sort((a, b) => b.confirmed - a.confirmed),
                  0
                )
              }}
            >
              <option value="">All patterns</option>
              {[...new Set(report.markers.map((m) => m.kind))].map((k) => (
                <option key={k} value={k}>
                  {names[k]}
                </option>
              ))}
            </select>
          </div>
          <p>Newest first. Select an event to inspect its level and the candles behind it.</p>
          <div className="qcr-list">
            {events.slice(page * perPage, (page + 1) * perPage).map((m, j) => {
              const i = page * perPage + j
              return (
                <button
                  key={i}
                  aria-pressed={index === i}
                  data-side={m.direction}
                  title={when(m.confirmed)}
                  onClick={() => choose(events, i, true)}
                >
                  <span className="qcr-stamp">
                    {date.short(report.bars[m.confirmed]!)}
                    <small>#{m.confirmed + 1}</small>
                  </span>
                  <span>
                    <strong>{m.label}</strong>
                    <small>{band(m)}</small>
                  </span>
                  <span>
                    {m.direction === 'bullish' ? '↑' : '↓'} {m.status}
                  </span>
                </button>
              )
            })}
          </div>
          {events.length > perPage && (
            <div className="qcr-tools qcr-pager">
              <button disabled={page === 0} onClick={() => setPage(page - 1)}>
                Newer
              </button>
              <span>
                {page + 1} / {Math.ceil(events.length / perPage)}
              </span>
              <button disabled={(page + 1) * perPage >= events.length} onClick={() => setPage(page + 1)}>
                Older
              </button>
            </div>
          )}
        </section>
      )}
      <section className="qcr-box">
        <h3>What the data shows</h3>
        <p>{report.summary}</p>
        <p>
          {date.full(initial)} – {date.full(last)} · {report.timeZone}. Times label candle opens. A pattern is known only after
          the indicated candle closes. Status uses the full included history.
        </p>
        {report.notices.map((line, i) => (
          <p key={i} className="qcr-warn">
            {line}
          </p>
        ))}
        <details>
          <summary>Rules and source</summary>
          {report.definitions.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          {source.sample && <p>{exercise(source.sample).method}</p>}
        </details>
      </section>
    </>
  )
}

const emptySource: Source = { name: 'Optional practice bars', csv: '' }

export default function CandleReview({ onUse, onBack }: Props) {
  const [source, setSource] = useState<Source>(emptySource)
  const [excludeLast, setExclude] = useState(true)
  const [timeZone, setZone] = useState('America/Chicago')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [revision, setRevision] = useState(0)
  const picker = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const result = useMemo(() => {
    if (!source.csv) return {}
    try {
      return { report: analyzeCandles(source.csv, { excludeLast, timeZone }) }
    } catch (err) {
      return { problem: err instanceof Error ? err.message : 'Check the timestamps and OHLC columns.' }
    }
  }, [source, excludeLast, timeZone])
  function show(next: Source) {
    setError('')
    setExclude(skipsLast(next))
    setSource(next)
    setRevision((n) => n + 1)
  }
  function resetUpload() {
    request.current++
    setSource(emptySource)
    setExclude(true)
    setLoading(false)
    setError('')
  }
  async function load(file?: File) {
    if (!file) return
    resetUpload()
    const ticket = request.current
    setLoading(true)
    try {
      if (!/\.csv$/i.test(file.name) || file.size > 5_000_000) throw new Error('Choose a CSV up to 5 MB.')
      const csv = await file.text()
      if (!csv.trim()) throw new Error('That CSV is empty. Choose a candle export with a header and data rows.')
      if (ticket === request.current) show({ name: file.name, csv })
    } catch (err) {
      if (ticket === request.current) setError(err instanceof Error ? err.message : 'Could not read the CSV.')
    } finally {
      if (ticket === request.current) setLoading(false)
    }
  }
  function drop(e: DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (e.dataTransfer.files.length !== 1) {
      resetUpload()
      setError('Drop one CSV at a time.')
      return
    }
    void load(e.dataTransfer.files[0])
  }
  return (
    <section
      className="qcr"
      aria-label="Candle review"
      onDragOver={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      onDrop={drop}
    >
      <header className="qcr-title">
        <button aria-label="Back to Q" className="qcr-back" onClick={onBack}>
          <ArrowLeft size={18} />
        </button>
        <h2>Chart review</h2>
        <button className="qcr-primary" disabled={loading} onClick={() => picker.current?.click()}>
          <FileUp size={16} />
          {loading ? 'Reading…' : 'Load CSV'}
        </button>
        <input
          type="file"
          hidden
          accept=".csv,text/csv"
          ref={picker}
          aria-label="TradingView CSV"
          onChange={(e) => {
            void load(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </header>
      <div className="qcr-source">
        <div className="qcr-title">
          <ChartCandlestick size={18} />
          <select
            aria-label="Practice example"
            disabled={loading}
            value={source.sample ?? ''}
            onChange={(e) => show(sample(e.target.value as Tape))}
          >
            {!source.sample && (
              <option value="" disabled>
                {source.name}
              </option>
            )}
            {tapeKeys.map((key) => (
              <option value={key} key={key}>
                {sampleName(key)}
              </option>
            ))}
          </select>
          <select aria-label="Chart time zone" value={timeZone} onChange={(e) => setZone(e.target.value)}>
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.split('/').at(-1)!.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
        </div>
        <div className="qcr-help">
          <label>
            <input
              type="checkbox"
              disabled={loading || !source.csv}
              checked={excludeLast}
              onChange={(e) => setExclude(e.target.checked)}
            />{' '}
            Skip last candle
          </label>
          <details>
            <summary>
              <Info size={14} /> CSV format
            </summary>
            <p>
              Export chart data in TradingView, then load or drop one CSV here. Include time, open, high, low, close and optional
              volume. Use Unix timestamps or ISO dates with a time zone. Limit 20,000 rows and 5 MB.
            </p>
            <p>
              Leave the last candle out if it’s still forming. This local review checks price patterns. It cannot see resting
              orders or confirm an entry.
            </p>
          </details>
        </div>
      </div>
      {(error || result.problem) && (
        <p className="qcr-warn" role="alert">
          {error || result.problem}
        </p>
      )}
      {loading && <p role="status">Reading candles on this device…</p>}
      {!source.csv && !loading && (
        <div className="qcr-box">
          <h3>Use your own chart</h3>
          <p>
            Drop your TradingView candle export here. Q checks the levels and timestamps locally. You can also open a practice
            example from the list above: made-up bars, not market data.
          </p>
        </div>
      )}
      {result.report && <Review key={revision + timeZone + excludeLast} report={result.report} source={source} onUse={onUse} />}
    </section>
  )
}
