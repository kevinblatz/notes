import { openJournal } from '../review'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, Camera, ChartCandlestick, CircleAlert, FileImage, ScanSearch, Search, X } from 'lucide-react'
import { references, chooseReference, hasEvidence, initialSource, referencePictures } from './references'
import { SavedTrade } from './SavedTrade'
import { stamp, localInput, decisionTime, intervalLabel } from './context'
import { openEntry } from '../../trades/actions'
import { useAllEntries, useConfig } from '../../trades/select'
import { appNow } from '../../state/store'
import { useJournal } from '../insights/evidence'
import type { Series } from '../research/data'
import { loadMoments, useMoments } from '../research/moments'
import { clearIndex, localImage } from './imageCache'
import { useShared } from '../notes/collect'
import { explainEmpty, notesBeforeEntry, search, type Report } from './search'
import { type Channel, keyOf } from './model'
import { MIN_SAMPLE } from '../sample'
import Compare from './Compare'
import './matches.css'

interface Props {
  image?: string
  query?: string
  entryId?: string
  initialAt?: number
  excludeId?: string
  series?: Series
  onBack: () => void
  onData: () => void
  openTrades: () => void
  onReplay?: (entryId: string) => void
}
const sources = [
  ['trade', 'Saved trades'],
  ['quick', 'Quick comparison']
] as const
type Source = (typeof sources)[number][0]

function fileData(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 6 * 1024 * 1024)
    throw Error('Use a PNG, JPEG or WebP up to 6 MB.')
  return new Promise<string>((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => (typeof reader.result === 'string' ? done(reader.result) : fail())
    reader.onerror = () => fail(Error('Couldn’t read that image.'))
    reader.readAsDataURL(file)
  })
}

export default function Matches({
  image: initial,
  query = '',
  entryId,
  initialAt,
  excludeId,
  series,
  onBack,
  onData,
  openTrades,
  onReplay
}: Props) {
  const { loaded, error, journal } = useJournal()
  const config = useConfig(),
    entries = useAllEntries()
  const moments = useMoments()
  // His notes with q on: a market read written before a trade's entry is part of its pre-entry
  // evidence, so the trade is ready when it is the only evidence; drawn again when the notes change.
  const notesVersion = useShared()
  const [text, edit] = useState(query)
  const [mode, method] = useState<Channel>('blend')
  const [image, setImage] = useState(localImage(initial))
  const [at, setAt] = useState('')
  const [captured, setCaptured] = useState<number>()
  const [historical, setHistorical] = useState(initialAt !== undefined || excludeId !== undefined)
  const [source, setSource] = useState<Source>(initialSource(entryId, query, initial))
  const [latest, setLatest] = useState(false)
  const [selectedPhoto, selectPhoto] = useState<string>()
  const [attachTo, selectTarget] = useState(excludeId ?? '')
  const [chosen, choose] = useState(entryId ?? '')
  const [favorites, favoritesOnly] = useState(false)
  const [report, display] = useState<Report>()
  const [warning, note] = useState('')
  const [busy, working] = useState('')
  const [notice, setNotice] = useState('')
  const req = useRef<AbortController | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const submitted = useRef(false)
  const list = useMemo(
    () => references(entries, config.profile.timeZone, appNow(), entryId),
    [entries, config.profile.timeZone, entryId]
  )
  const saved = useMemo(
    () =>
      source === 'trade'
        ? chooseReference(favorites ? list.filter((r) => r.starred) : list, chosen, journal, config, series, moments, notesBeforeEntry(config))
        : undefined,
    // `notesVersion` changes whenever his notes do.
    [source, favorites, list, chosen, journal, config, series, moments, notesVersion]
  )
  const selectedId = saved?.ref.entry.id
  const pictures = useMemo(() => referencePictures(saved?.setup?.charts ?? []), [saved])
  const selected = pictures.find((pic) => keyOf(pic) === selectedPhoto) ?? pictures[0]
  const photoKey = selected ? keyOf(selected) : undefined
  const ready = hasEvidence(saved?.setup)
  const canMix = [photoKey, saved?.setup?.geometry, saved?.setup?.tags.length].filter(Boolean).length > 1
  const quick = source === 'quick'
  const chart = quick && !latest

  function switchTrade(id: string) {
    clear()
    choose(id)
    selectPhoto(undefined)
    method('blend')
  }
  function clear() {
    req.current?.abort()
    req.current = null
    display(undefined)
    note('')
    working('')
    setNotice('')
  }
  async function read(file?: File) {
    if (!file || busy) return
    if (!quick) {
      setNotice('Add pictures in Trades. Use Quick comparison to check a chart temporarily.')
      return
    }
    clear()
    working('Opening chart…')
    try {
      const value = await fileData(file)
      setImage(value)
      setHistorical(false)
      setCaptured(undefined)
      setAt('')
      setLatest(false)
    } catch (err) {
      note(err instanceof Error ? err.message : 'I couldn’t open this file.')
    } finally {
      working('')
    }
  }
  async function capture() {
    clear()
    working('Capturing TradingView…')
    try {
      const snap = await window.tn.qChart()
      if (!snap.ok) {
        note(snap.message)
        return
      }
      setImage(localImage(snap.dataUrl))
      setHistorical(false)
      setCaptured(appNow())
      setAt('')
      if (!snap.pageOnly) setNotice('Check the preview. It includes the browser window. The image stays on this computer.')
    } catch {
      note('Open TradingView or paste a screenshot here.')
    } finally {
      working('')
    }
  }
  async function run(event?: FormEvent) {
    event?.preventDefault()
    if (!loaded || busy) return
    clear()
    const active = new AbortController()
    req.current = active
    working('Checking prior trades…')
    try {
      await loadMoments()
      if (active.signal.aborted) return
      const report = await search(
        {
          text: quick ? text : '',
          image: chart ? image : undefined,
          entryId: quick ? undefined : selectedId,
          photoKey: quick ? undefined : photoKey,
          latest: quick && latest,
          at: chart ? (historical ? initialAt : at ? decisionTime(at) : captured) : undefined,
          excludeId: chart && historical ? excludeId : undefined,
          mode
        },
        entries,
        config,
        series,
        appNow(),
        active.signal,
        (i, n) => working('Reading charts · ' + i + ' of ' + n)
      )
      if (active.signal.aborted) return
      display(report)
      if (event) requestAnimationFrame(() => results.current?.scrollIntoView({ block: 'start' }))
    } catch (err) {
      if (!active.signal.aborted)
        note(
          err instanceof Error && err.name === 'Error'
            ? err.message
            : 'Comparison unavailable. Check local storage and try again.'
        )
    } finally {
      if (!active.signal.aborted) {
        working('')
        req.current = null
      }
    }
  }
  useEffect(() => {
    void loadMoments().catch(() => note('The decision log could not be opened. Check your storage.'))
    return () => req.current?.abort()
  }, [])
  // The journal view follows the selected trade and its media automatically.
  // Temporary queries run only on explicit submit or when routed from Q.
  useEffect(() => {
    if (!loaded) return
    if (quick) {
      if (submitted.current || entryId || !(initial || query)) return
    } else if (!selectedId || !ready) return
    const frame = requestAnimationFrame(() => {
      submitted.current = true
      void run()
    })
    return () => cancelAnimationFrame(frame)
  }, [loaded, quick, selectedId, photoKey, mode, ready, favorites])
  function onOpen(id: string) {
    openEntry(id)
    openTrades()
  }
  const last = series?.bars.at(-1)
  const locked = !!busy || !loaded || (quick ? (latest ? !series : !text.trim() && !image) : !ready)
  return (
    <section
      className="qm"
      aria-label="Find similar setups"
      onDragOver={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void read(e.dataTransfer.files[0])
      }}
      onPaste={(e) => {
        const first = e.clipboardData.files[0]
        if (first) {
          e.preventDefault()
          e.stopPropagation()
          void read(first)
        }
      }}
    >
      <div className="qm-top">
        <button type="button" className="qm-link" onClick={onBack}>
          <ArrowLeft size={15} /> Back
        </button>
        <button type="button" className="qm-link" onClick={onData}>
          <ChartCandlestick size={16} />
          {series ? series.symbol + ' · ' + intervalLabel(series.intervalMs) + ' history' : 'Add price history'}
        </button>
      </div>
      <h2>Similar setups</h2>
      <p className="qm-sub">Log trades and add pictures once in Trades. Q compares them here automatically.</p>
      <form className="qm-form" onSubmit={run}>
        <div className="qm-switch qm-tabs">
          {sources.map(([id, name]) => (
            <button
              key={id}
              disabled={!!busy}
              type="button"
              aria-pressed={source === id}
              onClick={() => {
                if (id === source) return
                clear()
                setSource(id)
                method('blend')
              }}
            >
              {name}
            </button>
          ))}
        </div>
        {!quick && (
          <SavedTrade
            list={list}
            current={saved}
            requested={chosen}
            choose={switchTrade}
            favorites={favorites}
            toggleFavorites={() => {
              switchTrade('')
              favoritesOnly(!favorites)
            }}
            pics={pictures}
            selected={photoKey}
            select={(id) => {
              clear()
              selectPhoto(id)
            }}
            onOpen={onOpen}
            openTrades={() => void openJournal()}
            onData={onData}
            interval={series?.intervalMs}
          />
        )}
        {quick && <p className="qm-soft">Temporary search only. This won’t create a trade or attach a picture.</p>}
        {quick && series && last && !image && (
          <label className="qm-latest">
            <input
              type="checkbox"
              checked={latest}
              disabled={!!busy}
              onChange={(e) => {
                clear()
                setLatest(e.target.checked)
                method('blend')
              }}
            />
            Use the last closed {series.symbol} {intervalLabel(series.intervalMs)} bars · {stamp(last.time + series.intervalMs)}
          </label>
        )}
        {chart && (
          <>
            <div className="qm-drop">
              {image ? (
                <div className="qm-preview">
                  <img alt="Chart for comparison" src={image} />
                  <button
                    type="button"
                    aria-label="Remove reference"
                    disabled={!!busy}
                    onClick={() => {
                      clear()
                      setImage(undefined)
                      setHistorical(false)
                      setCaptured(undefined)
                      setAt('')
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              ) : (
                <ScanSearch strokeWidth={1.45} size={34} />
              )}
              <div className="qm-inputs">
                <div className="qm-actions">
                  <button type="button" disabled={!!busy} onClick={() => void capture()}>
                    <Camera size={16} /> Capture chart
                  </button>
                  <button type="button" disabled={!!busy} onClick={() => file.current?.click()}>
                    <FileImage size={15} /> Upload
                  </button>
                  <input
                    type="file"
                    aria-label="Upload chart image"
                    hidden
                    ref={file}
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      void read(e.currentTarget.files?.[0])
                      e.currentTarget.value = ''
                    }}
                  />
                </div>
                <p className="qm-soft">
                  {image
                    ? 'Only use candles you could see before entry.'
                    : 'Or paste or drop a chart here. You can also search by description.'}
                </p>
              </div>
            </div>
            {historical && initialAt !== undefined && Number.isFinite(initialAt) && (
              <p className="qm-soft">Saved at {stamp(initialAt)}. Only trades closed before this capture qualify.</p>
            )}
            {image && !historical && (
              <label className="qm-time">
                <span>Optional cutoff for an older chart (Chicago). Blank uses {captured ? 'capture time' : 'now'}.</span>
                <input
                  aria-label="Reference chart time"
                  type="datetime-local"
                  value={at}
                  max={localInput(appNow())}
                  disabled={!!busy}
                  onChange={(e) => {
                    clear()
                    setAt(e.target.value)
                  }}
                />
              </label>
            )}
          </>
        )}
        {chart && image && list.length > 0 && (
          <details className="qm-attach">
            <summary>Want this picture in your journal?</summary>
            <p>Open the saved trade and attach the original picture there. This preview stays temporary.</p>
            <div className="qm-trade-select">
              <select aria-label="Open saved trade for pictures" value={attachTo} onChange={(e) => selectTarget(e.target.value)}>
                <option value="">Choose a trade</option>
                {list.map((item) => (
                  <option key={item.entry.id} value={item.entry.id}>
                    {item.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="qm-link"
                disabled={!list.some((item) => item.entry.id === attachTo)}
                onClick={() => onOpen(attachTo)}
              >
                Open trade
              </button>
            </div>
          </details>
        )}
        {quick && (
          <input
            type="text"
            aria-label="Setup description"
            placeholder="MNQ long, London sweep and FVG"
            maxLength={1500}
            value={text}
            onChange={(e) => {
              clear()
              edit(e.target.value)
            }}
            disabled={!!busy}
          />
        )}
        {(quick || (ready && (canMix || (!report && !busy)))) && (
          <div className="qm-run">
            {(quick || canMix) && (
              <select
                value={mode}
                disabled={!!busy}
                aria-label="Compare by"
                onChange={(e) => {
                  clear()
                  method(e.target.value as Channel)
                }}
              >
                <option value="blend">All available evidence</option>
                {(chart || photoKey) && <option value="visual">Pictures only</option>}
                {(quick || saved?.setup?.geometry) && <option value="structure">Candles only</option>}
                {(quick || !!saved?.setup?.tags.length) && <option value="tags">Setup terms only</option>}
              </select>
            )}
            {(quick || (!report && !busy)) && (
              <button type="submit" className="qm-primary" disabled={locked}>
                <Search size={16} /> {quick ? 'Find matches' : 'Compare again'}
              </button>
            )}
          </div>
        )}
        {busy && (
          <p className="qm-progress" role="status">
            {busy}
            {req.current && (
              <button type="button" className="qm-link" onClick={clear}>
                Cancel
              </button>
            )}
          </p>
        )}
        {notice && (
          <p className="qm-soft" role="status">
            {notice}
          </p>
        )}
        {(error || warning) && (
          <p role="alert" className="qm-warn">
            <CircleAlert size={16} />
            {error || warning}
          </p>
        )}
      </form>
      <div className="qm-results" ref={results}>
        {report ? (
          <>
            <div className="qm-asof">Closed before {stamp(report.query.at)} · all accounts</div>
            {report.matches.length ? (
              <Compare report={report} onOpen={onOpen} onReplay={onReplay} />
            ) : (
              <div className="qm-empty">
                <h3>No close matches yet</h3>
                <p>{explainEmpty(report)}</p>
              </div>
            )}
          </>
        ) : (
          quick &&
          !busy &&
          loaded && (
            <div className="qm-empty">
              <h3>
                {journal.rows.length} {journal.rows.length === 1 ? 'result' : 'results'} in Trades
              </h3>
              <p>
                In Trades, set the picture role to <strong>Before</strong> only if it shows the setup before entry. Linked
                pre-entry ideas can also supply charts. Add price history for candle comparisons.
              </p>
              <button type="button" className="qm-link" onClick={() => void openJournal()}>
                Open Trades
              </button>
            </div>
          )
        )}
      </div>
      <details className="qm-method">
        <summary>How Q compares setups</summary>
        {report && (
          <div className="qm-audit">
            <b>{report.count} earlier trades after time, market and side checks</b>
            <p>
              {report.withCharts} with pictures · {report.withBars} with complete price windows · {report.withWords} with
              pre-entry terms.
            </p>
            <p>
              {report.eligible} comparable · {report.misses} images unreadable or too sparse.
            </p>
            {report.query.tags.length > 0 && <p>Terms · {report.query.tags.join(' · ')}</p>}
          </div>
        )}
        <p>
          Only closed trades with known times qualify. Copied accounts count once. Q uses prior ideas, screenshots labeled Before
          and the last 24 uninterrupted closed bars for the same symbol. It skips later review notes. When uploading older charts,
          set their original time. A picture labeled Entry shows the fill and is excluded, even if it looks similar.
        </p>
        <p>
          The local image index compares the visible price path and color distribution. Use similar zoom and clean screenshots. Q
          relies on the Before label you set. It cannot verify what an image shows.
        </p>
        <p>
          Candle matching compares normalized movement, pullbacks, sweeps and three-candle gaps. Session levels start at 17:00
          Chicago when history is complete. VWAP uses typical candle prices and bar volume.
        </p>
        <p>
          Q counts every earlier trade scoring at least 66 out of 100 and lists the closest 50. Scores measure resemblance and
          cannot predict a win. Blended scores favor candles and images over words. Missing evidence lowers the score. A shared
          session alone never qualifies.
        </p>
        <p>
          Results appear only after ranking, and every figure counts all the close matches, not only the 50 listed. Wins always
          show with their count. A win rate, which includes flat results, shows
          only from {MIN_SAMPLE} known outcomes, with its range. Median MAE measures the adverse move in R during fully held
          candles with explicit risk, so it may miss an extreme. Time comparisons require two half-hour groups with {MIN_SAMPLE}{' '}
          measured trades each. Added signals compare mean R in groups of at least {MIN_SAMPLE} trades each, using only
          observations where that condition can be checked. These are selected examples.
        </p>
        <button
          className="qm-link"
          type="button"
          disabled={!!busy}
          onClick={() =>
            void clearIndex()
              .then(() => setNotice('Picture index cleared. Q rebuilds it next time.'))
              .catch(() => note('Couldn’t clear the picture index.'))
          }
        >
          Clear picture index
        </button>
      </details>
    </section>
  )
}
