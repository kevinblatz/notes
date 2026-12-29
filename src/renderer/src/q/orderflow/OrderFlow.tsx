import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, FileUp, Layers3 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { FlowBuilder, flowSummary, type Flow } from '@shared/qOrderFlow'
import './flow.css'

// An openly synthetic, tiny lesson on repeated time brackets vs high printed size.
const sample = `time,price,size,side,symbol
2025-01-06T14:31:00Z,100.00,18,buy,DEMO
2025-01-06T14:33:15Z,100.25,9,sell,DEMO
2025-01-06T14:37:09Z,100.50,60,buy,DEMO
2025-01-06T14:39:04Z,100.75,34,buy,DEMO
2025-01-06T14:40:00Z,100.75,8,sell,DEMO
2025-01-06T14:42:52Z,101.00,15,buy,DEMO
2025-01-06T14:47:15Z,101.25,4,buy,DEMO
2025-01-06T14:53:25Z,101.00,44,sell,DEMO
2025-01-06T14:55:10Z,100.75,20,sell,DEMO
2025-01-06T15:04:08Z,100.50,45,sell,DEMO
2025-01-06T15:15:10Z,100.25,6,sell,DEMO
2025-01-06T15:22:10Z,100.00,14,sell,DEMO
2025-01-06T15:26:00Z,99.75,8,sell,DEMO
2025-01-06T15:29:10Z,99.50,5,sell,DEMO
2025-01-06T15:32:00Z,99.75,7,buy,DEMO
2025-01-06T15:36:05Z,100.00,11,buy,DEMO
2025-01-06T15:38:41Z,100.25,7,buy,DEMO
2025-01-06T16:01:00Z,100.00,3,sell,DEMO`

const number = new Intl.NumberFormat('en-US')
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 })
const format = (n: number) => (n >= 1e5 || n <= -1e5 ? compact.format(n) : number.format(n))
const delta = (n: number) => (n > 0 ? '+' : '') + format(n)
const stamp = (t: number) =>
  new Date(t).toLocaleString('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short'
  })
const pageSize = 16

function Ladder({ flow, onUse }: { flow: Flow; onUse: (s: string) => void }) {
  const { levels, v, t } = flow
  const dp = String(flow.tick).split('.')[1]?.length ?? 0
  const px = (p: number) => p.toFixed(dp)
  const valuePeak = levels.findIndex((l) => l.price === v.poc)
  const timePeak = levels.findIndex((l) => l.price === t.poc)
  const valueMax = levels[valuePeak]!.volume
  const timeMax = levels[timePeak]!.tpo
  const maxStart = Math.max(0, levels.length - pageSize)
  const startAt = (i: number) => Math.max(0, Math.min(i - Math.floor(pageSize / 2), maxStart))
  const [start, setStart] = useState(startAt(valuePeak))
  const [index, setIndex] = useState(valuePeak)
  const picked = levels[index]!
  function move(i: number) {
    setStart(startAt(i))
    setIndex(i)
  }
  function page(step: number) {
    const next = Math.max(0, Math.min(start + step * pageSize, maxStart))
    setStart(next)
    setIndex(next + Math.floor(pageSize / 2))
  }
  const shown = levels.slice(start, start + pageSize).reverse()
  const enabled = flow.delta !== null
  return (
    <div className="qof-card">
      <div className="qof-line">
        <strong>{flow.symbol === 'DEMO' ? 'Synthetic practice tape' : flow.symbol || 'Imported tape'}</strong>
        <small>
          {number.format(flow.count)} prints · {number.format(flow.volume)} contracts
        </small>
      </div>
      <p>
        {stamp(flow.first)} to {stamp(flow.last)}
      </p>
      <div className="qof-kpis">
        <button type="button" onClick={() => move(valuePeak)}>
          <small>Volume POC</small>
          <b>{px(v.poc)}</b>
          <small>
            Value {px(v.low)} – {px(v.high)}
          </small>
        </button>
        <button type="button" onClick={() => move(timePeak)}>
          <small>{flow.minutes}m TPO POC</small>
          <b>{px(t.poc)}</b>
          <small>
            Value {px(t.low)} – {px(t.high)}
          </small>
        </button>
        <div>
          <small>Net delta</small>
          <b>{enabled ? delta(flow.delta!) : '—'}</b>
          <small>{enabled ? 'Buy − sell' : 'Missing sides'}</small>
        </div>
      </div>
      <div className="qof-ladder">
        {start < maxStart && (
          <button type="button" className="qof-jump" onClick={() => page(1)}>
            <ChevronUp size={15} /> Higher prices
          </button>
        )}
        <div className="qof-row qof-label">
          <span>Price</span>
          <span>Volume</span>
          <span>TPO</span>
          <span>Delta</span>
        </div>
        {shown.map((row, i) => {
          const at = start + shown.length - 1 - i
          const d = row.buy - row.sell
          const inValue = row.price >= v.low && row.price <= v.high
          const inTime = row.price >= t.low && row.price <= t.high
          return (
            <button className="qof-row" type="button" key={at} onClick={() => setIndex(at)} aria-pressed={index === at}>
              <span>{px(row.price)}</span>
              <span className="qof-bar">
                <i style={{ width: (row.volume / valueMax) * 100 + '%', opacity: inValue ? 1 : 0.38 }} />
                <b>{format(row.volume)}</b>
              </span>
              <span className="qof-bar qof-time">
                <i style={{ width: (row.tpo / timeMax) * 100 + '%', opacity: inTime ? 1 : 0.38 }} />
                <b>{format(row.tpo)}</b>
              </span>
              <span className={enabled && d ? (d > 0 ? 'qof-positive' : 'qof-negative') : ''}>
                {enabled ? (row.buying ? '↑' : row.selling ? '↓' : '') + delta(d) : '—'}
              </span>
            </button>
          )
        })}
        {start > 0 && (
          <button type="button" className="qof-jump" onClick={() => page(-1)}>
            <ChevronDown size={15} /> Lower prices
          </button>
        )}
      </div>
      <div className="qof-detail">
        <strong>{px(picked.price)}</strong>
        <p>
          {number.format(picked.volume)} contracts across {picked.tpo} time {picked.tpo === 1 ? 'bracket' : 'brackets'}.
          {enabled && ' Bought at ask ' + number.format(picked.buy) + ' · sold at bid ' + number.format(picked.sell) + '.'}
          {picked.buying && ' Buy imbalance against the bid one tick below.'}
          {picked.selling && ' Sell imbalance against the ask one tick above.'}
        </p>
      </div>
      {!enabled && (
        <p>{number.format(flow.unknown)} prints lack aggressor side. Delta and imbalances are hidden for the entire file.</p>
      )}
      {flow.symbol === 'DEMO' && (
        <div className="qof-practice">
          <p>
            Practice question · Why did 100.00 appear in more time brackets than 100.50, even though more contracts traded at
            100.50?
          </p>
          <details>
            <summary>Check my reasoning</summary>
            <p>
              The tape shows 105 contracts at 100.50 and only 46 at 100.00. But 100.00 saw prints in more separate brackets. The
              first measure tells you how much traded. The second tells you how many time periods included that price.
            </p>
            <p>
              Neither number tells you where price goes next. Change the bracket length and check whether the points of control
              move.
            </p>
          </details>
        </div>
      )}
      <details>
        <summary>Reading this profile</summary>
        <p>
          The point of control (POC) is the busiest price. Green bars count traded size. Blue bars count distinct {flow.minutes}
          -minute UTC brackets with a trade there. No trades are assumed between prints.
        </p>
        <p>
          Bright bars show the value area. Starting at the POC, include the busier neighbor until at least 70% is covered. Ties
          add both sides. Equal POCs favor the center, then the lower price.
        </p>
        <p>
          ↑ Buy volume at the ask was at least triple the bid one tick below. ↓ Sell volume at the bid was at least triple the ask
          one tick above. Both volumes must be nonzero. This compares the entire file, so events may have occurred at different
          times.
        </p>
      </details>
      <button type="button" className="qof-primary" onClick={() => onUse(flowSummary(flow, index))}>
        Attach summary to Q <ArrowRight size={16} />
      </button>
      <small>
        Sending your question shares the instrument, time range, computed figures and selected price with your chosen AI engine.
        The CSV stays on this device.
      </small>
    </div>
  )
}

export function OrderFlow({ onUse, onBack }: { onUse: (summary: string) => void; onBack: () => void }) {
  const [flow, setFlow] = useState<Flow | null>(null)
  const [error, setError] = useState('')
  const [tick, setTick] = useState('0.25')
  const [minutes, setMinutes] = useState('30')
  const [busy, setBusy] = useState<number | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const identity = useRef(0)
  useEffect(
    () => () => {
      identity.current++
    },
    []
  )

  async function read(source: File, step = tick, period = minutes) {
    const id = ++identity.current
    setError('')
    setFlow(null)
    setFile(source)
    setBusy(0)
    try {
      if (source.size > 128 * 1024 * 1024) throw new Error('Choose a file up to 128 MB. Split large tapes by session.')
      const parser = new FlowBuilder(Number(step), Number(period))
      const reader = source
        .stream()
        .pipeThrough(new TextDecoderStream('utf-8', { fatal: true }))
        .getReader()
      let bytes = 0
      let last = performance.now()
      try {
        while (true) {
          const chunk = await reader.read()
          if (id !== identity.current) return
          if (chunk.done) break
          parser.push(chunk.value)
          bytes += chunk.value.length
          if (performance.now() - last > 40) {
            setBusy(Math.min(99, Math.floor((100 * bytes) / source.size)))
            await new Promise((resolve) => window.setTimeout(resolve, 0))
            last = performance.now()
          }
        }
        setFlow(parser.finish())
      } finally {
        await reader.cancel().catch(() => undefined)
      }
    } catch (e) {
      if (id === identity.current) setError(e instanceof Error ? e.message : 'Check the CSV and try again.')
    } finally {
      if (id === identity.current) setBusy(null)
    }
  }
  function practice() {
    setTick('0.25')
    setMinutes('30')
    void read(new File([sample], 'synthetic-example.csv', { type: 'text/csv' }), '0.25', '30')
  }
  return (
    <section
      className="qof"
      aria-label="Order flow"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (e.dataTransfer.files.length !== 1) {
          identity.current++
          setFile(null)
          setFlow(null)
          setBusy(null)
          setError('Drop one CSV at a time.')
          return
        }
        const f = e.dataTransfer.files.item(0)
        if (f) void read(f)
      }}
    >
      <div className="qof-line">
        <button type="button" className="qof-link" onClick={onBack}>
          <ArrowLeft size={17} /> Back
        </button>
        <h2>Order flow</h2>
      </div>
      <p>
        Use one contract’s time and sales for the period you want to study. Tradesyncer exports contain your own orders. Use the
        Trades tab for those.
      </p>
      <div className="qof-line">
        <label>
          Tick size
          <select
            value={tick}
            onChange={(e) => {
              setTick(e.target.value)
              if (file) void read(file, e.target.value)
            }}
          >
            {['0.0001', '0.001', '0.01', '0.05', '0.1', '0.25', '0.5', '1', '5'].map((step) => (
              <option key={step}>{step}</option>
            ))}
          </select>
        </label>
        <label>
          TPO period
          <select
            value={minutes}
            onChange={(e) => {
              setMinutes(e.target.value)
              if (file) void read(file, tick, e.target.value)
            }}
          >
            {[5, 15, 30, 60].map((n) => (
              <option value={n} key={n}>
                {n} min
              </option>
            ))}
          </select>
        </label>
      </div>
      <input
        ref={picker}
        hidden
        type="file"
        accept=".csv,text/csv"
        onChange={(e) => {
          const selected = e.target.files?.item(0)
          e.target.value = ''
          if (selected) void read(selected)
        }}
      />
      <div className="qof-line">
        <button type="button" className="qof-upload" onClick={() => picker.current?.click()}>
          <FileUp size={17} />
          {file ? 'Change CSV' : 'Choose or drop CSV'}
        </button>
        <button type="button" className="qof-link" onClick={practice}>
          <Layers3 size={16} /> Try synthetic data
        </button>
      </div>
      <details>
        <summary>CSV template and requirements</summary>
        <p>
          Use one print per line. Include time, price and positive whole size. Symbol and aggressor side are optional. For side
          use buy or sell, or leave blank. Timestamps need an ISO timezone or Unix seconds or milliseconds.
        </p>
        <pre>{sample.split('\n').slice(0, 3).join('\n')}</pre>
        <a download="Q-synthetic-ticks.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent(sample)}>
          Download synthetic example
        </a>
        <p>
          All rows are included. Check for duplicate records and gaps before importing. Q cannot verify completeness or a data
          license.
        </p>
      </details>
      {file && <small>{file.name}</small>}
      {busy !== null && <p role="status">Reading prints on this device · {busy}%</p>}
      {error && (
        <p role="alert" className="qof-negative">
          {error}
        </p>
      )}
      {flow && busy === null && !error && (
        <Ladder key={[flow.v.poc, flow.levels.length, flow.first, flow.minutes, flow.tick].join('|')} flow={flow} onUse={onUse} />
      )}
    </section>
  )
}
