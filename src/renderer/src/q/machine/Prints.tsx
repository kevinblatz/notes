import { useEffect, useMemo, useState } from 'react'
import { FileUp, X } from 'lucide-react'
import type { Flow } from '@shared/qOrderFlow'
import { ct, price } from './timeline'
import { parseTape, profileReader, type Tape } from './tape'

type Props = { symbol: string; from: number; current: number; until: number; tick: number; onChange: (levels: number[]) => void }
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 4 })
function Ladder({ flow }: { flow: Flow }) {
  const center = flow.levels.findIndex((l) => l.price === flow.v.poc)
  const [offset, set] = useState(0)
  const page = 10
  const max = Math.max(0, flow.levels.length - page)
  const bottom = Math.max(0, Math.min(max, center + offset - Math.floor(page / 2)))
  const peak = flow.levels[center]!.volume
  return (
    <>
      <div className="qm-metrics">
        <div>
          <small>Most volume</small>
          <b>{price(flow.v.poc)}</b>
        </div>
        <div>
          <small>Value area</small>
          <b>
            {price(flow.v.low)} – {price(flow.v.high)}
          </b>
        </div>
        <div>
          <small>Delta</small>
          <b>{flow.delta === null ? 'No sides' : price(flow.delta)}</b>
        </div>
        <div>
          <small>30m TPO center</small>
          <b>{price(flow.t.poc)}</b>
        </div>
      </div>
      <div className="qm-row">
        <small>
          {flow.count.toLocaleString()} prints · {ct(flow.first, true)} – {ct(flow.last, true)} CT
        </small>
        <span className="qm-grow" />
        <button disabled={bottom >= max} onClick={() => set(bottom + page - center + Math.floor(page / 2))}>
          Higher
        </button>
        <button onClick={() => set(0)}>Center</button>
        <button disabled={!bottom} onClick={() => set(bottom - page - center + Math.floor(page / 2))}>
          Lower
        </button>
      </div>
      <div className="qm-ladder">
        <div>
          <b>Price</b>
          <b>Bid</b>
          <b>Ask</b>
          <b>Delta</b>
          <b>Volume</b>
        </div>
        {flow.levels
          .slice(bottom, bottom + page)
          .reverse()
          .map((l) => (
            <div key={l.price} className={l.price === flow.v.poc ? 'qm-peak' : ''}>
              <b>{price(l.price)}</b>
              <span className={l.selling ? 'qm-red' : ''} title={flow.delta !== null ? String(l.sell) : undefined}>
                {flow.delta !== null ? compact.format(l.sell) : '—'}
              </span>
              <span className={l.buying ? 'qm-green' : ''} title={flow.delta !== null ? String(l.buy) : undefined}>
                {flow.delta !== null ? compact.format(l.buy) : '—'}
              </span>
              <span>{flow.delta !== null ? compact.format(l.buy - l.sell) : '—'}</span>
              <span className="qm-printVol" title={price(l.volume)}>
                <i
                  style={{
                    width: (l.volume / peak) * 100 + '%',
                    opacity: l.price >= flow.v.low && l.price <= flow.v.high ? 0.8 : 0.26
                  }}
                />
                <b>{compact.format(l.volume)}</b>
              </span>
            </div>
          ))}
      </div>
      <small>
        Only supplied prints count. The shaded range holds at least 70% of volume.{' '}
        {flow.delta === null
          ? 'Some aggressor sides are unknown, so bid, ask and delta are hidden.'
          : 'Bid and ask show aggressive sales and purchases. Bold color highlights 3:1 diagonal imbalances.'}
      </small>
    </>
  )
}

export default function Prints({ symbol, from, current, until, tick, onChange }: Props) {
  const [tape, setTape] = useState<Tape>()
  const [loading, setLoading] = useState(false)
  const [error, warn] = useState('')
  const [bar, focus] = useState(false)
  const reader = useMemo(() => (tape ? profileReader(tape) : undefined), [tape])
  const flow = useMemo(() => reader?.(bar ? Math.max(current, from) : from, until), [bar, reader, current, from, until])
  useEffect(() => {
    onChange(flow ? [flow.v.poc, flow.v.low, flow.v.high] : [])
    return () => onChange([])
  }, [flow, onChange])
  async function read(file: File) {
    warn('')
    setLoading(true)
    try {
      if (file.size > 25_000_000) throw new Error('Use a print CSV up to 25 MB.')
      const next = parseTape(await file.text(), tick, symbol)
      if (
        !next.symbol &&
        !window.confirm('This tape does not identify a market. Confirm it matches ' + symbol + ' and this candle contract.')
      )
        return
      setTape(next)
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not open the tape.')
    } finally {
      setLoading(false)
    }
  }
  return (
    <section className="qm-card qm-prints">
      <div className="qm-row">
        <h3>Volume at price</h3>
        <span className="qm-grow" />
        {tape ? (
          <button onClick={() => setTape(undefined)}>
            <X size={14} /> Unload
          </button>
        ) : (
          <label className="qm-file">
            <FileUp size={15} />
            {loading ? 'Reading…' : 'Market prints'}
            <input
              type="file"
              accept=".csv"
              aria-label="Load market prints"
              disabled={loading}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void read(f)
              }}
            />
          </label>
        )}
      </div>
      {!tape ? (
        <small>
          Load a CSV of {symbol} prints at tick size {tick}. Include time with a zone, price, size and optional side and symbol
          columns. Use buy or sell for the aggressor side. The tape stays in this session.
        </small>
      ) : (
        <>
          <div className="qm-row">
            <button aria-pressed={!bar} onClick={() => focus(false)}>
              Session
            </button>
            <button aria-pressed={bar} onClick={() => focus(true)}>
              Latest candle
            </button>
            <small>Tick {tape.tick}</small>
          </div>
          {flow ? <Ladder key={String(bar)} flow={flow} /> : <small>No market prints overlap this revealed window.</small>}
        </>
      )}
      {error && (
        <p className="qm-warning" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
