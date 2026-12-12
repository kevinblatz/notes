import { ctParts } from '@shared/bias/clock'
import { clockText } from '@shared/trades/time'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Check, Database, FileUp, Newspaper, Trash2 } from 'lucide-react'
import { catalog, chooseSeries, dropSeries, saveSeries, type Series, type SeriesInfo } from './data'
import { mergeBars, parseDataset, describeSeries, symbolOf } from './series'
import { appNow } from '../../state/store'
import { issue } from '../coach'
import { watching, watchKey } from './watch'
import { panelNames, type Panel } from './routes'

export const intervalText = (t: number) =>
  t % 3600000 === 0 ? t / 3600000 + 'h' : t % 60000 === 0 ? t / 60000 + 'm' : t / 1000 + 's'
const date = (time: number) => {
  const { day, minutes } = ctParts(time)
  return day + ' ' + clockText(minutes)
}
function stats(meta: SeriesInfo) {
  return (
    <>
      <strong>
        {meta.symbol} · {intervalText(meta.intervalMs)} · {meta.count.toLocaleString()} bars
      </strong>
      <small>
        {date(meta.first)} – {date(meta.last)} CT
      </small>
      <small>
        {meta.name} · {meta.gaps} breaks including session gaps
      </small>
    </>
  )
}
export default function PriceLibrary({
  selected,
  onBack,
  onUse,
  returnTo
}: {
  selected?: Series
  onBack: () => void
  onUse: (s: Series) => void
  returnTo: Panel
}) {
  const [market, change] = useState(selected?.symbol ?? 'MNQ')
  const [drop, setDrop] = useState(false)
  const [extend, setExtend] = useState(false)
  const [watch, setWatch] = useState(watching)
  const [busy, wait] = useState('')
  const [warning, warn] = useState('')
  const [remove, setRemove] = useState('')
  const [items, setItems] = useState<SeriesInfo[]>([])
  const [review, setReview] = useState<{ series: Series; meta: SeriesInfo }>()
  const file = useRef<HTMLInputElement>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    void catalog()
      .then(setItems)
      .catch((e) => warn(issue(e)))
    return () => {
      alive.current = false
    }
  }, [])
  async function run(status: string, task: () => Promise<void>) {
    if (busy) return
    wait(status)
    warn('')
    try {
      await task()
    } catch (e) {
      warn(issue(e))
    } finally {
      wait('')
    }
  }
  function propose(name: string, parts: ReturnType<typeof parseDataset>[]) {
    const merged = mergeBars(extend && selected ? [selected, ...parts] : parts)
    if (merged.bars.at(-1)!.time + merged.intervalMs > appNow())
      throw new Error('Last bar is incomplete or in the future. Check the time zone or skip the last row.')
    const series = { ...merged, id: crypto.randomUUID() }
    const meta = describeSeries(series, extend ? 'Combined · ' + name : name, Date.now())
    setReview({ series, meta })
  }
  async function open(files: File[]) {
    if (!files.length) return
    setReview(undefined)
    await run('Checking candles…', async () => {
      if (files.length > 24 || files.some((f) => f.size > 5500000) || files.reduce((n, f) => n + f.size, 0) > 50000000)
        throw new Error('Select up to 24 CSV files, up to 5 MB each and 50 MB total.')
      const parts = []
      for (const item of files) {
        if (!alive.current) return
        parts.push(parseDataset(await item.text(), market, drop))
      }
      propose(files.length === 1 ? files[0]!.name : files.length + ' CSV exports', parts)
    })
  }
  function feed(symbol: 'MNQ' | 'MES') {
    setReview(undefined)
    void run('Checking the News feed…', async () => {
      const data = await window.tn.bias({ symbol, mode: 'fresh', history: true })
      if (!data.history || data.history.length < 3)
        throw new Error('No verified one-minute ' + symbol + ' history available. Check News or import a candle CSV.')
      const bars = data.history.map((b) => ({
        time: b.t,
        open: b.o,
        high: b.h,
        low: b.l,
        close: b.c,
        volume: b.v ?? null,
        ema9: null,
        ema21: null,
        atr: null,
        vwap: null
      }))
      propose('News · Yahoo Finance · delayed', [{ symbol, bars, intervalMs: 60000 }])
    })
  }
  const dest = returnTo === 'home' ? 'machine' : returnTo
  return (
    <div className="qlab">
      <button className="qb-link" onClick={onBack} disabled={!!busy}>
        <ArrowLeft size={15} /> {panelNames[returnTo]}
      </button>
      <div className="lab-top">
        <div>
          <div className="lab-eyebrow">Market data · Chicago time</div>
          <h1>Price history</h1>
        </div>
        <Database size={24} />
      </div>
      <p>One active set powers practice, price comparisons and simulations. Order exports belong in Trades.</p>
      <fieldset disabled={!!busy} className="lab-section">
        <h2>
          <Newspaper size={18} /> Recent futures
        </h2>
        <p>
          Use the existing News feed for up to five days of delayed one-minute bars. No key required. Confirm the dates and
          contract before comparing a trade.
        </p>
        <div className="lab-actions">
          {(['MNQ', 'MES'] as const).map((s) => (
            <button className="qb-action" key={s} onClick={() => feed(s)}>
              Load {s} <ArrowUpRight size={15} />
            </button>
          ))}
        </div>
        <h2>
          <FileUp size={18} /> From a chart export
        </h2>
        <p>
          Oldest first. Include time, open, high, low, close and optional volume. Use Unix timestamps or ISO times with a time
          zone. Use 1s to 1h bars, up to 20,000 per file. Start with 1m to compare more timeframes.
        </p>
        <div className="lab-actions">
          <label>
            Symbol{' '}
            <input
              value={market}
              aria-label="Candle symbol"
              maxLength={26}
              onChange={(e) => {
                change(e.target.value.toUpperCase())
                setReview(undefined)
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={drop}
              onChange={(e) => {
                setDrop(e.target.checked)
                setReview(undefined)
              }}
            />{' '}
            Skip final row of each file
          </label>
        </div>
        <input
          ref={file}
          aria-label="Candle CSV files"
          hidden
          type="file"
          multiple
          accept=".csv,text/csv"
          onChange={(e) => {
            void open(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
        <button
          className="lab-drop"
          onClick={() => {
            try {
              symbolOf(market)
              file.current?.click()
            } catch (e) {
              warn(issue(e))
            }
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            void open(Array.from(e.dataTransfer.files))
          }}
        >
          <FileUp size={20} /> Choose or drop candle CSVs
        </button>
        {selected && (
          <label>
            <input
              type="checkbox"
              checked={extend}
              onChange={(e) => {
                setExtend(e.target.checked)
                setReview(undefined)
              }}
            />{' '}
            Combine with active {selected.symbol} {intervalText(selected.intervalMs)} set in a new copy
          </label>
        )}
        {review && (
          <div className="lab-review">
            <div>{stats(review.meta)}</div>
            <p>Missing intervals stay empty. Check the roll date, adjustment method and that times mark bar opens.</p>
            <div className="lab-actions">
              <button
                className="lab-solid"
                onClick={() =>
                  void run('Saving…', async () => {
                    await saveSeries(review.series, review.meta.name)
                    if (alive.current) onUse(review.series)
                  })
                }
              >
                Save &amp; open {panelNames[dest]}
              </button>
              <button className="qb-link" onClick={() => setReview(undefined)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </fieldset>
      {busy && <p role="status">{busy}</p>}
      {warning && (
        <p role="alert" className="lab-warn">
          {warning}
        </p>
      )}
      <h2>Saved on this computer</h2>
      {!items.length && <p>Your first saved set will appear here. Keep your original files for backup.</p>}
      {items.map((item) => (
        <div key={item.id} className="lab-saved">
          <button
            className="lab-wide"
            disabled={!!busy}
            onClick={() =>
              void run('Loading…', async () => {
                const data = await chooseSeries(item.id)
                if (alive.current) onUse(data)
              })
            }
          >
            {item.id === selected?.id && (
              <span>
                <Check size={14} /> Active
              </span>
            )}
            {stats(item)}
          </button>
          {remove === item.id ? (
            <div className="lab-actions">
              <button
                disabled={!!busy}
                className="qb-action"
                onClick={() =>
                  void run('Removing…', async () => {
                    await dropSeries(item.id)
                    setItems(await catalog())
                    setRemove('')
                    if (item.id === selected?.id) onBack()
                  })
                }
              >
                Delete set
              </button>
              <button className="qb-link" onClick={() => setRemove('')}>
                Cancel
              </button>
            </div>
          ) : (
            <button aria-label={'Remove ' + item.name} className="qb-icon" onClick={() => setRemove(item.id)}>
              <Trash2 size={16} />
            </button>
          )}
        </div>
      ))}
      <h2>Order exports</h2>
      <label>
        <input
          type="checkbox"
          checked={watch}
          onChange={(e) => {
            try {
              localStorage.setItem(watchKey, e.target.checked ? 'on' : 'off')
              setWatch(watching())
            } catch {
              warn('Could not save your preference.')
            }
          }}
        />{' '}
        Tell me about new Tradesyncer files in Downloads
      </label>
      <p>Q checks file names and dates while the app is visible. You review and approve imports before the journal changes.</p>
    </div>
  )
}
