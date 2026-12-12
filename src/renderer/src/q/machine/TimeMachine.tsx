import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  CalendarDays,
  ChartCandlestick,
  Crosshair,
  Eye,
  FastForward,
  FileUp,
  Layers2,
  Minus,
  MousePointer2,
  Pause,
  Play,
  RotateCcw,
  Shuffle,
  SkipForward,
  Square,
  TrendingUp,
  Undo2,
  Waypoints
} from 'lucide-react'
import type { CandleBar } from '@shared/qCandles'
import { Chart, type CrossSync, type Drawing, type Layers, type Point, type Tool } from './Chart'
import {
  ct,
  calendarSpan,
  frameLabel,
  frames,
  minute,
  recentRanges,
  levels,
  linkedSession,
  pickSession,
  price,
  rollup,
  timeline,
  type Level,
  type Session,
  type Timeline
} from './timeline'
import { evaluate, evaluationProblem, positionProblem, type Attempt, type Bias, type Position } from './grade'
import { Archive, LiveScore, PreviousTrade, knownDays, markSeen, readAttempts, saveAttempt } from './Review'
import Prints from './Prints'
import './machine.css'

type Props = {
  bars: CandleBar[]
  symbol: string
  intervalMs: number
  replayAt?: number
  entryId?: string
  onBack: () => void
  onData: () => void
}
type Round = { s: Session; blind: boolean; entryId?: string; id: string }
function numeric(v: string) {
  return /^-?(?:\d+\.?\d*|\.\d+)$/.test(v.trim()) && Math.abs(Number(v)) <= 1e15 ? Number(v) : NaN
}
const tools = [
  ['move', 'Pan', MousePointer2],
  ['level', 'Level', Minus],
  ['ray', 'Ray', TrendingUp],
  ['box', 'Box', Square],
  ['segment', 'Line', Waypoints]
] as const
const layersList: [keyof Layers, string][] = [
  ['levels', 'Session levels'],
  ['gaps', 'FVG'],
  ['events', 'Structure'],
  ['vwap', 'VWAP'],
  ['volume', 'Volume']
]
const newRound = (s: Session, blind: boolean, entryId?: string): Round => ({ s, blind, entryId, id: crypto.randomUUID() })

function Playback({
  t,
  round,
  symbol,
  onRestart,
  onRandom,
  onRetry
}: {
  t: Timeline
  round: Round
  symbol: string
  onRestart: () => void
  onRandom: () => void
  onRetry: (attempt: Attempt) => void
}) {
  const { s, entryId } = round
  const [blind, mask] = useState(round.blind)
  const [cursor, setCursor] = useState(s.start)
  const [playing, play] = useState(false)
  const [speed, pace] = useState(1)
  const [drawings, draw] = useState<Drawing[]>([])
  const [anchor, mark] = useState<Point>()
  const [tool, choose] = useState<Tool>('move')
  const [layers, toggle] = useState<Layers>({ levels: false, gaps: false, events: false, vwap: false, volume: true })
  const [showTape, show] = useState(false)
  const [tapeOpened, openTape] = useState(false)
  const [profile, changeProfile] = useState<number[]>([])
  const [tick, step] = useState(/^(?:M?NQ|M?ES)/i.test(symbol) ? '0.25' : '0.01')
  const tickSize = numeric(tick) > 0 ? numeric(tick) : 0
  const [target, aim] = useState('')
  const [trigger, requireClose] = useState('')
  const [stop, invalid] = useState('')
  const [confidence, rate] = useState(3)
  const [thesis, justify] = useState('')
  const [reason, explain] = useState('')
  const [bias, lock] = useState<Bias>()
  const [position, enter] = useState<Position>()
  const [error, warn] = useState('')
  const [archive, save] = useState(() => readAttempts().rows)
  const [failed, fault] = useState('')
  const [seenError, setSeenError] = useState(false)
  const [attempt, record] = useState<Attempt>()
  const sync = useRef<CrossSync>({})
  const done = cursor >= s.last
  const advanced = cursor > s.start
  useEffect(() => {
    if (advanced) {
      try {
        markSeen(symbol, s.day)
      } catch {
        setSeenError(true)
      }
    }
  }, [advanced, s.day, symbol])
  const here = t.bars[cursor]!
  const until = here.time + t.step
  const score = useMemo(() => (bias ? evaluate(t, bias, position, cursor) : undefined), [t, bias, position, cursor])
  const intervals = useMemo(() => frames(t), [t])
  const [primary, resolution] = useState(t.step)
  const [focus, zoom] = useState<{ first: number; last: number }>()
  const ranges = useMemo(() => recentRanges(t, s, cursor), [t, s, cursor])
  const [context, setContext] = useState(() => {
    const useful = intervals.find((ms) => ms >= t.step * 3 && ms <= 4 * 60 * minute)
    return useful && window.matchMedia('(min-width: 1040px)').matches ? useful : 0
  })
  const quick = intervals.filter((ms) => ms === t.step || [5, 15, 60, 240, 1440].includes(ms / minute))
  function view(ms: number) {
    resolution(ms)
    if (context && context <= ms) setContext(intervals.find((n) => n > ms) ?? 0)
  }
  const series = useMemo(() => rollup(t, s, cursor, primary), [t, s, cursor, primary])
  const secondary = useMemo(() => (context ? rollup(t, s, cursor, context) : undefined), [t, s, cursor, context])
  const shown = useMemo(() => {
    const list: Level[] = []
    if (bias || Number.isFinite(numeric(target)))
      list.push({ name: 'Target', price: bias?.target ?? numeric(target), color: '#0b816d' })
    if (bias?.trigger !== undefined || Number.isFinite(numeric(trigger)))
      list.push({ name: 'Close', price: bias?.trigger ?? numeric(trigger), color: '#8153a2' })
    if (position || Number.isFinite(numeric(stop)))
      list.push({ name: 'Stop', price: position?.stop ?? numeric(stop), color: '#c14044' })
    if (position) list.push({ name: 'Entry', price: t.bars[position.index]!.close, color: '#173c72' })
    if (showTape) profile.forEach((price, i) => list.push({ price, name: ['POC', 'VAL', 'VAH'][i]!, color: '#916124' }))
    if (layers.levels) list.push(...levels(t, s, cursor))
    return list
  }, [bias, target, trigger, position, stop, t, layers.levels, s, cursor, showTape, profile])
  const pins = useMemo(() => {
    const out: { time: number; text: string; up: boolean; color?: string }[] = []
    if (bias && bias.index !== position?.index)
      out.push({ time: t.bars[bias.index]!.time, text: 'Call', up: bias.target > t.bars[bias.index]!.close })
    if (position && score) {
      out.push({ time: t.bars[position.index]!.time, text: 'Entry', up: score.up })
      if (score.trade && score.trade.exit !== 'open')
        out.push({
          time: t.bars[score.trade.last]!.time,
          text: score.trade.exit === 'draw' ? 'Target' : score.trade.exit === 'stop' ? 'Stop' : '?',
          up: !score.up
        })
    }
    return out
  }, [bias, position, score, t])
  useEffect(() => {
    if (!playing || done) return
    const timer = window.setTimeout(() => setCursor((i) => Math.min(i + 1, s.last)), 1000 / speed)
    return () => window.clearTimeout(timer)
  }, [playing, done, cursor, speed, s.last])
  useEffect(() => {
    if (
      done ||
      (!position && score?.triggerHit === cursor) ||
      score?.firstHit === cursor ||
      (score?.trade?.exit && score.trade.exit !== 'open' && score.trade.last === cursor)
    )
      play(false)
  }, [done, score, cursor, position])
  useEffect(() => {
    if (!done || !bias || !score || attempt || failed) return
    const p = score.trade
    const result: Attempt = {
      id: round.id,
      at: Date.now(),
      day: s.day,
      symbol,
      entryId,
      blind,
      start: t.bars[s.start]!.time + t.step,
      call: t.bars[bias.index]!.time + t.step,
      target: bias.target,
      up: score.up,
      confidence: bias.confidence,
      thesis: bias.thesis,
      trigger: bias.trigger,
      hit: score.firstHit !== null,
      gap: score.discontinuous,
      trade:
        p && position
          ? {
              entry: p.entry,
              stop: position.stop,
              time: t.bars[position.index]!.time + t.step,
              reason: position.reason,
              adverse: p.adverse,
              favorable: p.favorable,
              followed: p.followed,
              exit: p.exit,
              r: p.r
            }
          : undefined
    }
    record(result)
    try {
      save(saveAttempt(result))
    } catch {
      fault('Could not save this attempt locally. Check free storage or the practice history.')
    }
  }, [done, bias, position, score, s, round, symbol, t, attempt, failed, entryId, blind])
  function select(tool: Tool) {
    choose(tool)
    mark(undefined)
    if (tool !== 'move') play(false)
    warn('')
  }
  function pick(p: Point) {
    if (tool === 'move') return
    if (tool === 'target') aim(String(p.price))
    if (tool === 'trigger') requireClose(String(p.price))
    if (tool === 'stop') invalid(String(p.price))
    if (tool === 'level' || tool === 'ray') draw([...drawings.slice(-49), { kind: tool, from: p }])
    if (tool === 'box' || tool === 'segment') {
      if (!anchor) return mark(p)
      draw([...drawings.slice(-49), { kind: tool, from: anchor, to: p }])
    }
    select('move')
  }
  const shift = (bars = 1) => {
    play(false)
    select('move')
    setCursor((i) => Math.min(s.last, i + bars))
  }
  function start() {
    if (done) return
    select('move')
    play(!playing)
  }
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      const target = event.target
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        (target instanceof HTMLElement &&
          target.closest('input,select,textarea,button,summary,[contenteditable=true],[role=dialog]')) ||
        document.querySelector('dialog[open],[role=dialog]')
      )
        return
      if (event.key === 'ArrowRight' && !done) {
        event.preventDefault()
        shift()
      }
      if (event.code === 'Space' && !done) {
        event.preventDefault()
        if (!event.repeat) start()
      }
      if (event.key === 'Escape') {
        play(false)
        select('move')
      }
    }
    const stopOnHide = () => {
      if (document.hidden) play(false)
    }
    window.addEventListener('keydown', keys)
    document.addEventListener('visibilitychange', stopOnHide)
    return () => {
      window.removeEventListener('keydown', keys)
      document.removeEventListener('visibilitychange', stopOnHide)
    }
  })
  function call() {
    if (done || bias) return
    play(false)
    const next: Bias = {
      index: cursor,
      target: numeric(target),
      confidence,
      thesis: thesis.trim(),
      trigger: trigger.trim() ? numeric(trigger) : undefined
    }
    const problem = evaluationProblem(t, next)
    if (problem) return warn(problem)
    select('move')
    lock(next)
  }
  function commit() {
    if (done || !bias || position) return
    play(false)
    const next = { index: cursor, stop: numeric(stop), reason: reason.trim() }
    const problem = positionProblem(t, bias, next)
    if (problem) return warn(problem)
    select('move')
    enter(next)
  }
  function field(name: string, kind: 'target' | 'trigger' | 'stop', value: string, set: (v: string) => void) {
    return (
      <div className="qm-field">
        <label>
          {name}
          <input
            aria-label={name}
            inputMode="decimal"
            placeholder="Price"
            value={value}
            onChange={(e) => {
              set(e.target.value)
              warn('')
            }}
          />
        </label>
        <button
          onClick={() => select(tool === kind ? 'move' : kind)}
          aria-label={'Mark ' + name.toLowerCase() + ' on chart'}
          title="Click a level on either chart"
          aria-pressed={tool === kind}
        >
          <Crosshair size={16} />
        </button>
      </div>
    )
  }
  const currentLevel = numeric(target)
  const qty = s.last - cursor
  const chartProps = {
    symbol,
    sync,
    layers,
    focus,
    drawings,
    levels: shown,
    pins,
    tool,
    anchor,
    onPick: pick,
    tick: tickSize,
    blind: blind && !done,
    source: t.step
  }
  const scope = entryId ? 'Your trade' : !blind ? 'Practice' : 'Blind session'
  const title = done ? s.day : scope
  const barsInSession = cursor - s.first + 1
  return (
    <>
      <section className="qm-controls">
        <div className="qm-row">
          <b className="qm-scope">{title}</b>
          <strong className="qm-time">{ct(until, t.step < 60000)} CT</strong>
          {blind && !done && (
            <button
              className="qm-showdates"
              title="Show calendar dates and switch to practice"
              onClick={() => {
                play(false)
                mask(false)
                try {
                  markSeen(symbol, s.day)
                } catch {
                  setSeenError(true)
                }
              }}
            >
              <CalendarDays size={14} /> Show dates
            </button>
          )}
          {!blind && !done && <small>{s.day}</small>}
          <span className="qm-grow" />
          <button title="Restart this session as practice" onClick={onRestart}>
            <RotateCcw size={14} /> Retry
          </button>
          <button onClick={onRandom}>
            <Shuffle size={14} /> New blind
          </button>
        </div>
        <div className="qm-row">
          <button className="qm-primary" disabled={done} onClick={start}>
            {playing ? <Pause size={15} /> : <Play size={15} />}
            {playing ? 'Pause' : 'Play'}
          </button>
          <button disabled={done} onClick={() => shift()} title="One source candle">
            <SkipForward size={15} /> +{frameLabel(t.step)}
          </button>
          <button disabled={done} onClick={() => shift(5)} title="Advance five source candles">
            <FastForward size={15} /> +5 bars
          </button>
          <label className="qm-select">
            <select aria-label="Playback speed" value={speed} onChange={(e) => pace(+e.target.value)}>
              {[0.25, 0.5, 1, 2, 4, 8].map((n) => (
                <option key={n} value={n}>
                  {n}×
                </option>
              ))}
            </select>
          </label>
          <span className="qm-grow" />
          <button disabled={done} onClick={() => shift(qty)} title="Show everything to the end of this recorded session">
            <Eye size={15} /> Reveal
          </button>
        </div>
      </section>
      <div className="qm-stage">
        <div className="qm-left">
          <section className="qm-frame">
            <div className="qm-row qm-tools">
              <div className="qm-intervals">
                <select value={primary} aria-label="Main timeframe" onChange={(e) => view(+e.target.value)}>
                  {intervals.map((ms) => (
                    <option key={ms} value={ms}>
                      {frameLabel(ms)}
                    </option>
                  ))}
                </select>
                {quick
                  .filter((ms) => ms !== primary)
                  .map((ms) => (
                    <button key={ms} aria-label={'View ' + frameLabel(ms)} onClick={() => view(ms)}>
                      {frameLabel(ms)}
                    </button>
                  ))}
              </div>
              {intervals.at(-1)! > primary && (
                <label className="qm-context" title="Compare the same moment on a higher timeframe">
                  <Layers2 size={15} />
                  <select value={context} aria-label="Higher timeframe" onChange={(e) => setContext(+e.target.value)}>
                    <option value={0}>Compare</option>
                    {intervals
                      .filter((ms) => ms > primary)
                      .map((ms) => (
                        <option key={ms} value={ms}>
                          + {frameLabel(ms)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <span className="qm-grow" />
              <div className="qm-row qm-draw">
                {tools.map(([id, name, Icon]) => (
                  <button
                    key={id}
                    title={name}
                    aria-label={name}
                    aria-pressed={tool === id}
                    onClick={() => select(tool === id ? 'move' : id)}
                  >
                    <Icon size={16} />
                  </button>
                ))}
                <button
                  title="Undo drawing"
                  aria-label="Undo drawing"
                  disabled={!anchor && !drawings.length}
                  onClick={() => {
                    if (!anchor) draw(drawings.slice(0, -1))
                    select('move')
                  }}
                >
                  <Undo2 size={16} />
                </button>
              </div>
            </div>
            {tool !== 'move' && (
              <p className="qm-guide">
                {tool === 'box' || tool === 'segment'
                  ? anchor
                    ? 'Choose the second point.'
                    : 'Choose the first point of your ' + tool + '.'
                  : 'Click the chart to mark your ' + tool + '.'}{' '}
                <button onClick={() => select('move')}>Cancel</button>
              </p>
            )}
            <Chart {...chartProps} series={series} ms={primary} other={false} />
            {secondary && <Chart {...chartProps} series={secondary} ms={context} other />}
            <div className="qm-row qm-studies">
              {layersList.map(([key, name]) => (
                <button key={key} aria-pressed={layers[key]} onClick={() => toggle({ ...layers, [key]: !layers[key] })}>
                  {name}
                </button>
              ))}
              <button
                aria-pressed={showTape}
                onClick={() => {
                  play(false)
                  openTape(true)
                  show(!showTape)
                }}
              >
                Footprint
              </button>
            </div>
            {layers.vwap && series.at(-1)!.vwap === null && (
              <p className="qm-warning">VWAP requires volume throughout the loaded session.</p>
            )}
            {layers.levels && (
              <small className="qm-pad">
                Opening range develops from 08:30 to 08:45 CT. A level reflects only the bars loaded and revealed so far.
              </small>
            )}
          </section>
          <div className="qm-meta">
            <span>
              Chicago · {barsInSession} × {frameLabel(t.step)} in session
              {series[0]!.ago > 0 ? ' · ' + series[0]!.ago + ' prior session' + (series[0]!.ago === 1 ? '' : 's') : ''}
            </span>
            <label>
              Snap
              <input aria-label="Price tick" value={tick} onChange={(e) => step(e.target.value)} inputMode="decimal" />
            </label>
          </div>
          {!tickSize && <p className="qm-warning">Enter a positive tick to snap drawings or use market prints.</p>}
        </div>
        <aside
          className="qm-side"
          onFocusCapture={(e) => {
            if ((e.target as HTMLElement).matches('input,textarea,select')) play(false)
          }}
        >
          <section className="qm-card">
            <div className="qm-row">
              <span className="qm-cap">{done ? 'Debrief' : position ? 'Watching' : bias ? '02 · Entry' : '01 · Direction'}</span>
              <span className="qm-grow" />
              {attempt && !failed && <small>Saved locally</small>}
            </div>
            {!bias && !done && (
              <>
                <h3>Where is price headed?</h3>
                <p>Choose a destination first. Use the crosshairs to pick prices directly on either chart.</p>
                {field('Target', 'target', target, aim)}
                {field('Confirmation close · optional', 'trigger', trigger, requireClose)}
                <label className="qm-text">
                  Why this level?
                  <textarea
                    value={thesis}
                    onChange={(e) => justify(e.target.value)}
                    maxLength={600}
                    rows={2}
                    placeholder="Which high or low matters?"
                  />
                </label>
                <div className="qm-row">
                  <small>Confidence</small>
                  <span className="qm-grow" />
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      className="qm-rate"
                      key={n}
                      aria-label={n + ' of 5 confidence'}
                      aria-pressed={confidence === n}
                      onClick={() => rate(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <button className="qm-primary" onClick={call}>
                  {Number.isFinite(currentLevel) && currentLevel !== here.close
                    ? 'Lock ' + (currentLevel > here.close ? 'bullish' : 'bearish') + ' call'
                    : 'Lock bias'}
                </button>
              </>
            )}
            {bias && score && (
              <>
                <h3>
                  {score.up ? 'Up' : 'Down'} to {price(bias.target)}
                </h3>
                <p>
                  Called at {ct(t.bars[bias.index]!.time + t.step, t.step < 60000)} CT · {bias.confidence}/5 confidence
                </p>
                {bias.thesis && <p className="qm-thesis">{bias.thesis}</p>}
                {bias.trigger !== undefined && (
                  <p>
                    Close {score.up ? 'above' : 'below'} {price(bias.trigger)} ·{' '}
                    {score.triggerHit === null ? 'Waiting' : ct(t.bars[score.triggerHit]!.time + t.step, t.step < 60000) + ' CT'}
                  </p>
                )}
                {!position && score.firstHit === null && !done && (
                  <>
                    <p>
                      Advance until your entry or pass. Practice entry uses the last closed source candle at{' '}
                      <b>{price(here.close)}</b>.
                    </p>
                    {field('Stop', 'stop', stop, invalid)}
                    <label className="qm-text">
                      Why enter now?
                      <textarea
                        value={reason}
                        onChange={(e) => explain(e.target.value)}
                        maxLength={600}
                        rows={2}
                        placeholder="What just confirmed it?"
                      />
                    </label>
                    <button className="qm-primary" onClick={commit}>
                      Test {score.up ? 'long' : 'short'} at {price(here.close)}
                    </button>
                    <button onClick={() => shift(qty)}>Pass and reveal</button>
                  </>
                )}
                {position && score.trade && (
                  <>
                    <p>
                      {score.up ? 'Long' : 'Short'} at {price(score.trade.entry)} · Stop {price(position.stop)} ·{' '}
                      {Number((score.trade.reward / score.trade.risk).toFixed(2))}R planned
                    </p>
                    {position.reason && <p className="qm-thesis">{position.reason}</p>}
                  </>
                )}
                {(position || done || score.firstHit !== null) && <LiveScore score={score} t={t} done={done} />}
                {!position && score.firstHit !== null && (
                  <p>The destination printed without an entry. How would you recognize that move sooner?</p>
                )}
                {done && score.firstHit === null && !score.discontinuous && (
                  <p className="qm-question">Which nearby level held price back in this recording?</p>
                )}
                {!done && score.firstHit !== null && <button onClick={() => shift(qty)}>Finish and save</button>}
              </>
            )}
            {done && !bias && (
              <>
                <h3>Session revealed</h3>
                <p>Lock your destination before the last candle for a scored attempt.</p>
              </>
            )}
            {done && (
              <button className="qm-primary" onClick={onRandom}>
                Start another session
              </button>
            )}
            {seenError && (
              <p role="alert" className="qm-warning">
                Could not store this session as viewed. First-attempt totals may include repeats.
              </p>
            )}
            {(error || failed) && (
              <p role="alert" className="qm-warning">
                {error || failed}
              </p>
            )}
            <small>Practice only. No orders or changes to Trades.</small>
          </section>
          {done && entryId && <PreviousTrade entryId={entryId} attempt={attempt} />}
          <section className="qm-card qm-ranges">
            <div className="qm-row">
              <b>Session ranges</b>
              <span className="qm-grow" />
              <small>Chicago</small>
            </div>
            <div className="qm-range">
              <span>Zoom to</span>
              <span>High</span>
              <span>Low</span>
            </div>
            {ranges.map((r) => (
              <button
                key={r.ago}
                className="qm-range"
                onClick={() => {
                  play(false)
                  zoom({ ...r })
                }}
                disabled={r.last < series[0]!.from}
                title={'Focus ' + r.count + ' loaded candles'}
              >
                <span>
                  <b>{blind && !done ? (r.ago ? 'D−' + r.ago : 'Replay') : calendarSpan(r.first, r.last + t.step)}</b>
                  <small>
                    {ct(r.first, t.step < 60000)}–{ct(r.last + t.step, t.step < 60000)}
                  </small>
                </span>
                <span>{price(r.high)}</span>
                <span>{price(r.low)}</span>
              </button>
            ))}
            <small>
              Loaded candles only. {ranges.length > 1 && blind && !done ? 'D−1 is the previous recorded session. ' : ''}Gaps
              compress on the chart.
            </small>
          </section>
        </aside>
      </div>
      {tapeOpened && (
        <div hidden={!showTape}>
          <Prints
            from={t.bars[s.first]!.time}
            current={series.at(-1)!.time}
            until={until}
            tick={tickSize}
            symbol={symbol}
            onChange={changeProfile}
          />
        </div>
      )}
      {done && (
        <Archive
          rows={archive.filter((r) => r.symbol === symbol)}
          sessions={t.sessions.map((s) => s.day)}
          symbol={symbol}
          onRetry={onRetry}
        />
      )}
      <details className="qm-info">
        <summary>How replay and scoring work</summary>
        <p>
          Mouse wheel zooms. Drag the chart to pan or drag the price axis to scale. The corner icons fit the revealed history or
          return to the latest close. With focus away from fields, Space toggles play and → steps forward. At 1× you see one
          source candle a second.
        </p>
        <p>
          All times are Chicago, adjusted for daylight saving. A session rolls at 17:00 CT. D−1 marks the previous loaded session.
          Show dates switches to practice. Use Compare to follow a second timeframe at the same cutoff. The two charts share the
          crosshair and drawings.
        </p>
        <p>
          Each quote gives the observed time span for that candle. A partial candle lacks source bars or is still forming. The 2h,
          4h and 1D candles start from 17:00 CT. Higher intervals can include more history. Gaps compress on the timeline. The
          source interval sets the replay step on both charts.
        </p>
        <p>
          Levels use prior session extremes, Asia 19:00–23:00, London 01:00–04:00 and the first 15 minutes from 08:30 CT. Only
          whole, observed candles count. VWAP weights typical source prices by volume from the first loaded bar of the session.
        </p>
        <p>
          FVG marks up to six untouched gaps between first and third wicks. A break closes past a two-sided pivot confirmed after
          two candles. A sweep wicks through and closes back inside. These rules use up to 360 completed displayed candles and
          reset on gaps. They describe price, without confirming intent.
        </p>
        <p>
          A call succeeds if a later candle reaches your target by the end of this recorded segment. An entry tests which level
          printed first from the next candle onward. Stops gapped through use the opening price. A target pays at the marked
          level. Fees and fills are excluded.
        </p>
        <p>
          Closing the drill discards an unfinished attempt. Only completed calls save here. Once a session has been advanced or
          revealed, repeats are labeled Practice and stay separate from first blind attempts.
        </p>
      </details>
    </>
  )
}

function Rounds({ t, symbol, replayAt, entryId }: { t: Timeline; symbol: string; replayAt?: number; entryId?: string }) {
  function randomRound(recent?: string) {
    const dates = knownDays(symbol)
    const s = pickSession(t.sessions, dates, recent)
    return newRound(s, !dates.includes(s.day) && s.day !== recent)
  }
  const [round, set] = useState<Round | null>(() => {
    if (replayAt !== undefined) {
      const linked = linkedSession(t, replayAt)
      return linked ? newRound(linked, false, entryId) : null
    }
    return randomRound()
  })
  function random() {
    warn('')
    set(randomRound(round?.s.day))
  }
  const [problem, warn] = useState('')
  function retry(attempt: Attempt) {
    const s = t.sessions.find((s) => s.day === attempt.day)
    if (!s) return
    const start = t.bars.findIndex((b) => b.time + t.step === attempt.start)
    if (start < s.first || start >= s.last)
      return warn('This dataset does not contain the start of that drill. Choose the original file.')
    warn('')
    set(newRound({ ...s, start }, false, attempt.entryId))
  }
  if (!round)
    return (
      <section className="qm-card">
        <h3>More history needed</h3>
        <p>Load {symbol} candles covering the original entry, some earlier context and the rest of the session.</p>
        <button className="qm-primary" onClick={random}>
          Practice a different session
        </button>
      </section>
    )
  return (
    <>
      <Playback
        key={round.id}
        symbol={symbol}
        t={t}
        round={round}
        onRandom={random}
        onRestart={() => set(newRound(round.s, false, round.entryId))}
        onRetry={retry}
      />
      {problem && (
        <p role="alert" className="qm-warning">
          {problem}
        </p>
      )}
    </>
  )
}
export default function TimeMachine({ bars, symbol, intervalMs, replayAt, entryId, onBack, onData }: Props) {
  const source = useMemo(() => {
    try {
      const t = timeline(bars, intervalMs)
      if (!t.sessions.length) throw new Error('Choose a dataset with at least three candles in one session.')
      return { t }
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Choose another source.' }
    }
  }, [bars, intervalMs])
  return (
    <div className="qm" data-testid="q-time-machine">
      <header className="qm-row qm-title">
        <button onClick={onBack} aria-label="Back from Time Machine">
          <ArrowLeft size={18} />
        </button>
        <h2>Time Machine</h2>
        <span className="qm-grow" />
        <button onClick={onData}>
          <FileUp size={15} /> Price data
        </button>
      </header>
      {source.t ? (
        <Rounds
          key={[symbol, bars[0]?.time, bars.at(-1)?.time, intervalMs, bars.length, replayAt, entryId].join('.')}
          t={source.t}
          symbol={symbol}
          replayAt={replayAt}
          entryId={entryId}
        />
      ) : (
        <section className="qm-card qm-empty">
          <ChartCandlestick size={26} />
          <h3>Practice a historical session</h3>
          <p>
            {bars.length
              ? source.error
              : 'Choose an intraday candle dataset. Mark your destination, wait for a trigger and replay one candle at a time.'}
          </p>
          <button className="qm-primary" onClick={onData}>
            Choose price data
          </button>
        </section>
      )}
      <footer>
        TradingView Lightweight Charts™ · © 2026{' '}
        <button onClick={() => void window.tn.openExternal('https://www.tradingview.com/')}>TradingView, Inc.</button>
      </footer>
    </div>
  )
}
