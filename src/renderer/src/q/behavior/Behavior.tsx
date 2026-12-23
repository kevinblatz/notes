import { openJournal } from '../review'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  ChartNoAxesCombined,
  CircleCheck,
  Clock3,
  FilePlus2,
  ListChecks,
  Play,
  SlidersHorizontal
} from 'lucide-react'
import { CT, ctClockLabel } from '@shared/bias/clock'
import { displayTime } from './time'
import { appNow } from '../../state/store'
import { openEntry } from '../../trades/actions'
import { BookTag } from '../../trades/BookSwitch'
import { useBookEntries, useConfig } from '../../trades/select'
import { useTrades } from '../../trades/store'
import { useAsked, useJournal } from '../insights/evidence'
import { basisText, valueText, type Basis } from '../insights/model'
import { type Series } from '../research/data'
import { useMoments, useMomentError, loadMoments } from '../research/moments'
import { EarlierCheckins, useCheckins } from './Editor'
import { tradeKey, type Checkins } from './checkins'
import { useKeptBars } from './kept'
import { sections, definition, filters, topicOf, titles, position, unprovenLine, type Section } from './questions'
import { issues, type Coverage, type Horizon, type PathRead } from './path'
import {
  avgFollowing,
  directionStats,
  hasPath,
  hasRead,
  limitedComparison,
  pathTitle,
  perDay,
  periods,
  report,
  results,
  tradeCount,
  rateText,
  profitLine,
  type Decision,
  type Group,
  type Report,
  type Scope,
  type Span,
  type Topic
} from './report'
import { MIN_DAYS, MIN_SAMPLE, percent } from '../sample'
import './behavior.css'

interface Props {
  entryId?: string
  query?: string
  openTrades: () => void
  onReplay?: (id: string) => void
  onData: () => void
  onBack: () => void
  series?: Series
}
interface Context {
  notes: Checkins
  r: Report
  props: Props
  /** The app has one-minute prices of his own days (kept.ts). */
  kept: boolean
  active?: Topic
}
const metric = (n: number | null) => (n === null || n === 0 ? '' : n > 0 ? 'up' : 'down')
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 })
const price = (n: number) => decimal.format(n)
function Move({ name, p }: { name: string; p: PathRead }) {
  return (
    <div className="qbh-move">
      <small>
        {name} · {ctClockLabel(p.at)}–{ctClockLabel(p.until)} CT
      </small>
      <b>
        {price(p.open)} → {price(p.close)} · {pathTitle(p)}
      </b>
      <small>
        {price(p.adverse)} pts against · {price(p.favorable)} pts with the direction, from the bar open
      </small>
    </div>
  )
}

function TradeRow({ d, context }: { d: Decision; context: Context }) {
  const { props, notes, r } = context
  const [expanded, expand] = useState(false)
  const e = d.entry
  const checked = e && notes.trades[tradeKey(e)]
  const amount = d.row?.[r.basis] ?? null
  const outcome = d.row?.outcome
  const result = !d.row ? 'Passed' : amount !== null ? valueText(amount, r.basis) : (outcome ?? '—')
  return (
    <div className="qbh-trade">
      <button className="qbh-fold" aria-expanded={expanded} onClick={() => expand(!expanded)}>
        <span>
          <b>{d.title}</b> {checked && <CircleCheck aria-label="Earlier check-in saved" size={13} />}
          <small>{displayTime(d)}</small>
        </span>
        <span data-tone={metric(amount)}>{result}</span>
        <ChevronDown size={14} />
      </button>
      {expanded && (
        <div className="qbh-detail">
          {!!d.text && <p className="qbh-quote">{d.text}</p>}
          {d.row && (
            <small>
              {[
                d.row.fromFile ? 'Import' : 'Journal',
                d.row.outcome ?? 'No marked outcome',
                ...d.flags,
                ...d.mood,
                d.sleep !== undefined ? d.sleep + 'h sleep' : '',
                d.size ? d.size + ' contracts per account' : ''
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          )}
          {d.following !== undefined && <small>{d.following} entries in the 30 minutes after exit · all markets</small>}
          {hasRead(d) && d.row && <Move name={d.read.source + ' · ' + d.read.side} p={d.read.path} />}
          {hasPath(d) && <Move name={(d.row ? 'Entry' : 'Pass') + ' · ' + d.direction} p={d.path} />}
          {d.after && <Move name={'After exit · ' + d.direction} p={d.after} />}
          {!hasPath(d) && (
            <small>{typeof d.path === 'string' ? issues[d.path] : 'A direction is needed to check the move.'}</small>
          )}
          {e && (
            <div className="qbh-row">
              <button
                onClick={() => {
                  openEntry(e.id)
                  props.openTrades()
                }}
              >
                Edit in Trades <ArrowUpRight size={13} />
              </button>
              {props.onReplay && d.at !== null && (
                <button onClick={() => props.onReplay?.(e.id)}>
                  <Play size={13} /> Replay
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
function Rows({ items, context }: { items: Decision[]; context: Context }) {
  const [limit, show] = useState(5)
  return (
    <div className="qbh-rows">
      {items.slice(0, limit).map((d) => (
        <TradeRow key={d.id} d={d} context={context} />
      ))}
      {items.length > limit && <button onClick={() => show(limit + 20)}>Show more · {items.length - limit} left</button>}
    </div>
  )
}
function GroupLine({ data, context, topic }: { data: Group; context: Context; topic: Topic }) {
  const { r } = context
  const [open, expand] = useState(false)
  const items = data.items
  const value = results(items, r.basis)
  const movement = topic === 'taken' || topic === 'bias'
  const read = directionStats(items, topic === 'bias' ? 'read' : 'path')
  const numerator = movement ? read.aligned : topic === 'cutAfterLoss' ? items.filter((d) => d.earlyExit).length : value.wins
  const denominator = movement ? read.count : topic === 'cutAfterLoss' ? items.length : value.decided
  // Counts with their n always; a bar and a percentage only from the shared minimum (q/sample.ts).
  const pct = percent(numerator, denominator)
  const note = movement ? 'aligned' : topic === 'cutAfterLoss' ? 'cut early' : 'won'
  return (
    <div className="qbh-group">
      <button disabled={!items.length} className="qbh-fold" aria-expanded={open} onClick={() => expand(!open)}>
        <span>
          <b>{data.label}</b>
          <small>
            {items.length ? items.length + ' · ' + value.days + (value.days === 1 ? ' day' : ' days') : 'No examples'}
            {items.length > 0 && (topic === 'afterWins' || topic === 'payout') && ' · ' + perDay(data) + ' trades/day'}
          </small>
        </span>
        {!!items.length && topic === 'frequency' && (
          <span className="qbh-rate">
            <b>{avgFollowing(data)}</b>
            <small>entries / 30 min</small>
          </span>
        )}
        {!!items.length && topic !== 'frequency' && (
          <span className="qbh-rate">
            <b>
              {numerator} of {denominator} <small>{note}</small>
            </b>
            <span className="qbh-bar">
              <i style={{ width: (pct ?? 0) + '%' }} />
            </span>
            <small>
              {note === 'won' ? value.winRate : rateText(numerator, denominator)}
              {movement && read.flat > 0 ? ' · ' + read.flat + ' flat' : ''}
            </small>
          </span>
        )}
        {!!items.length && !movement && topic !== 'frequency' && (
          <span className="qbh-avg">
            <b data-tone={metric(value.mean)}>{value.meanLabel}</b>
            <small>{value.measured ? 'avg · ' + value.measured : 'unpriced'}</small>
          </span>
        )}
        {!!items.length && <ChevronDown size={15} />}
      </button>
      {open && (
        <div className="qbh-evidence">
          {topic === 'frequency' && <small>Expand an exit below to see its next 30 minutes.</small>}
          {!movement && topic !== 'frequency' && (
            <small>
              {value.measured
                ? value.sumLabel + ' total ' + r.source + ' on ' + value.measured + ' of ' + items.length + '. '
                : 'No ' + r.source + ' result. '}
              {value.known} known outcomes. The win rate is out of those won or lost{value.flats ? ', ' + value.flats + ' BE beside it' : ''}.
            </small>
          )}
          <Rows items={items} context={context} />
        </div>
      )}
    </div>
  )
}

function Panel({ topic, context, children }: { topic: Topic; context: Context; children?: ReactNode }) {
  const { r } = context
  const [all, setAll] = useState(false)
  const groups = r.groups[topic]
  const use = groups.some((g) => g.items.length > 0)
  const limited = use && limitedComparison(groups)
  return (
    <div className="qbh-panel" data-focused={context.active === topic || undefined}>
      <div className="qbh-intro">
        <h3>{titles[topic]}</h3>
        {children}
        <p>{definition(topic, r)}</p>
      </div>
      {!use ? (
        <small className="qbh-none">No eligible examples in this selection.</small>
      ) : (
        <>
          {groups.slice(0, all ? undefined : 5).map((g) => (
            <GroupLine key={g.label} data={g} context={context} topic={topic} />
          ))}
          {groups.length > 5 && <button onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show all ' + groups.length}</button>}
          {limited && (
            <small className="qbh-hint">
              Limited comparison · need two groups with at least {MIN_SAMPLE} trades over {MIN_DAYS} trading days each for a
              first look.
            </small>
          )}
        </>
      )}
    </div>
  )
}

function Direction({ context }: { context: Context }) {
  const { r, props } = context
  const all = r.taken.length + r.passes.length
  const chosen = !!props.series && props.series.id !== 'practice'
  const hasBars = chosen || context.kept
  const coverage = r.paths.length + r.groups.taken[1]!.items.length
  const order: Topic[] = ['bias', 'calls', 'stopped', 'taken', 'timing']
  return (
    <>
      <section className="qbh-path">
        <div className="qbh-row">
          <b>
            {chosen
              ? props.series!.symbol + ' · ' + props.series!.intervalMs / 60000 + ' min candles'
              : hasBars
                ? 'The one-minute prices of your days'
                : 'Compare your read with the next move'}
          </b>
          <button onClick={props.onData}>
            <FilePlus2 size={15} />
            {chosen ? 'Change candles' : 'Load candles'}
          </button>
        </div>
        {!hasBars && (
          <p>
            Each trading day’s one-minute prices are kept by themselves from now on. For older days use a 1–5 minute candle CSV
            covering the same dates and symbol.
          </p>
        )}
        {hasBars && (
          <small>
            {coverage} of {all} decisions have a complete {r.horizon} min move. {r.reads.length} include a testable directional
            read.
          </small>
        )}
        {hasBars && !!r.misses.size && (
          <details>
            <summary>Why some are missing</summary>
            {Array.from(r.misses, ([key, n]) => (
              <small key={key}>
                {key === 'side' ? 'Missing side' : issues[key as Coverage]} · {n}
              </small>
            ))}
          </details>
        )}
      </section>
      <div className="qbh-grid">
        {ordered(order, context.active)
          .filter((topic) => hasBars || topic === 'timing')
          .map((topic) => (
            <Panel topic={topic} key={topic} context={context}>
              {topic === 'calls' && r.agreed.length > 0 && (
                <strong>
                  {r.correctLost.length} losses in {r.agreed.length} aligned trades
                </strong>
              )}
              {topic === 'taken' && r.unproven > 0 && <strong>{unprovenLine(r.unproven)}</strong>}
            </Panel>
          ))}
      </div>
      {r.alignedLoss.length > 0 && (
        <details className="qbh-panel">
          <summary>
            Losses where the {r.horizon} min move favored the trade · {r.alignedLoss.length}
          </summary>
          <p>Direction of the actual trade. A separate bias call is optional.</p>
          <Rows items={r.alignedLoss} context={context} />
        </details>
      )}
    </>
  )
}
function ordered(order: Topic[], first?: Topic) {
  return first && order.includes(first) ? [first, ...order.filter((t) => t !== first)] : order
}
const groupsBySection: Record<Exclude<Section, 'Direction'>, Topic[]> = {
  Mindset: ['confidence', 'sleep', 'mood', 'exits', 'afterExit'],
  'After losses': ['revenge', 'frequency', 'reentry', 'upsize', 'streak', 'cutAfterLoss'],
  Progress: ['trend', 'profit', 'afterWins', 'payout']
}
function Progress({ r }: { r: Report }) {
  const bars = r.trends.slice(-24).map((g) => ({ day: g.label, value: results(g.items, r.basis).total }))
  const maximum = Math.max(...bars.map((g) => Math.abs(g.value ?? 0)), 1)
  if (bars.length < 2) return null
  return (
    <div className="qbh-trend">
      <h3>Daily totals · {r.source}</h3>
      <div
        role="img"
        aria-label={'Daily totals ' + bars.map((g) => g.day + ' ' + valueText(g.value, r.basis)).join(', ')}
        className="qbh-bars"
      >
        {bars.map((g) => (
          <span title={g.day + ' · ' + valueText(g.value, r.basis)} key={g.day}>
            <i data-tone={metric(g.value)} style={{ height: (Math.abs(g.value ?? 0) / maximum) * 48 + '%' }} />
          </span>
        ))}
      </div>
      <div className="qbh-row">
        <small>{bars[0]?.day}</small>
        <small>{bars.length} active days</small>
        <small>{bars.at(-1)?.day}</small>
      </div>
      <small>Only trades with {r.source} results are included. Hover a bar for its total.</small>
    </div>
  )
}
function Readout({ section, context }: { section: Section; context: Context }) {
  const { r } = context
  if (section === 'Direction') return <Direction context={context} />
  const size = r.sizeTrend
  return (
    <>
      {section === 'Progress' && <Progress r={r} />}
      <div className="qbh-grid">
        {ordered(groupsBySection[section], context.active).map((topic) => (
          <Panel key={topic} topic={topic} context={context}>
            {topic === 'profit' && profitLine(r) && <strong>{profitLine(r)}</strong>}
            {topic === 'streak' && <strong>{r.afterLosses.length} trades after 2+ losses</strong>}
            {topic === 'exits' && <strong>{r.nervous.length} anxious + cut early</strong>}
            {topic === 'payout' && !r.seq.payoutDays.length && (
              <strong>Write “payout came in” on that day’s page in Trades</strong>
            )}
          </Panel>
        ))}
        {section === 'Progress' && size && (
          <section className="qbh-panel">
            <div className="qbh-intro">
              <h3>{size.symbol} · did I just size up?</h3>
              <p>
                Equal trade counts, one account per entry with known size. Total {r.source} divided by total entry contracts. The
                middle trade drops out for odd totals.
              </p>
            </div>
            {size.groups.map((g) => (
              <details key={g.label}>
                <summary>
                  {g.label} · {g.size.toFixed(1)} contracts on average · {valueText(g.perContract, r.basis)} per contract
                </summary>
                <Rows items={g.items} context={context} />
              </details>
            ))}
            {size.groups[0]!.items.length < MIN_SAMPLE && (
              <small className="qbh-hint">Fewer than {MIN_SAMPLE} trades in each half.</small>
            )}
          </section>
        )}
      </div>
    </>
  )
}
function picker(t: Topic | undefined) {
  return t ? position[t] : ('Direction' as const)
}

export default function Behavior(props: Props) {
  const { query: asked = '', entryId, series, onBack } = props
  const { book, query } = useAsked(asked)
  const { journal, loaded, error } = useJournal(book)
  const config = useConfig()
  const entries = useBookEntries(book)
  // The calendar's day pages: the plan before the open and About the day (calendar.ts).
  const days = useTrades((s) => s.days)
  // Check-ins he saved before Q stopped asking: kept, shown read only, never asked for again, and a
  // backup of them can always be merged back (a new PC, a fresh profile).
  const input = useCheckins()
  const moments = useMoments(),
    momentError = useMomentError()
  useEffect(() => {
    void loadMoments().catch(() => {})
  }, [])
  const active = topicOf(query)
  const [scope, filter] = useState<Scope>(() => filters(query))
  const [section, select] = useState<Section>(() => picker(active))
  const [day, showDay] = useState(false)
  const [advanced, more] = useState(false)
  const normalized = series?.id === 'practice' ? undefined : series
  const kept = useKeptBars(entries, moments)
  const r = useMemo(
    () => report({ journal, entries, days, config, notes: input.notes, moments, data: normalized, kept, now: appNow() }, scope),
    [journal, entries, days, config, input.notes, moments, normalized, kept, scope]
  )
  const context: Context = { notes: input.notes, r, props, active, kept: kept.length > 0 }
  const all = [...r.taken, ...r.passes].sort((a, b) => b.day.localeCompare(a.day) || (b.at ?? 0) - (a.at ?? 0))
  const focus = entryId ? all.find((d) => d.id === entryId) : undefined
  const symbols = [
    ...new Set(
      [
        ...journal.rows.map((r) => r.symbol),
        ...moments.map((m) => m.symbol),
        ...entries.map((e) => e.data.instrument),
        scope.symbol
      ].filter((s): s is string => !!s)
    )
  ].sort()
  const setups = new Set(entries.map((e) => e.data.setup))
  const codes = config.setups.filter((s) => setups.has(s.id))
  const limited = !!scope.symbol || !!scope.setup || (scope.period && scope.period !== 'all')
  return (
    <section className="qbh" aria-label="Trading behavior">
      <div className="qbh-row qbh-top">
        <button className="qbh-link" onClick={onBack}>
          <ArrowLeft size={16} /> Back
        </button>
        <button aria-expanded={day} onClick={() => showDay(!day)}>
          <ListChecks size={16} /> Earlier check-ins <ChevronDown size={14} />
        </button>
      </div>
      <div className="qbh-title">
        <h1>Behavior</h1>
        <BookTag book={book} testId="behavior-book" />
      </div>
      <p>
        One decision per trade across all accounts in this calendar, including sim. Chicago time (CT). The next trading day starts at 5 PM. Q
        reads your trades and days in Trades: your tags, mistakes, rules and words, and each day’s plan before the open and About
        the day. It asks you for nothing.
      </p>
      {input.error && <p role="alert">{input.error}</p>}
      {momentError && <p role="alert">{momentError}</p>}
      {day && (
        <EarlierCheckins notes={input.notes} save={input.save} zone={CT} today={journal.today} unreadable={input.ok ? undefined : input.error} />
      )}
      {!loaded || !input.ok ? (
        <p>{error || (!loaded ? 'Loading journal…' : '')}</p>
      ) : (
        <>
          <div className="qbh-row qbh-tools">
            <select
              aria-label="Period"
              value={scope.period ?? 'all'}
              onChange={(e) => filter({ ...scope, period: e.target.value as Span })}
            >
              {Object.entries(periods).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <select aria-label="Market" value={scope.symbol ?? ''} onChange={(e) => filter({ ...scope, symbol: e.target.value })}>
              <option value="">All markets</option>
              {symbols.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <button aria-expanded={advanced} onClick={() => more(!advanced)}>
              <SlidersHorizontal size={14} /> Filters
            </button>
            {limited && (
              <button className="qbh-link" onClick={() => filter({})}>
                Clear
              </button>
            )}
          </div>
          {advanced && (
            <div className="qbh-row qbh-tools">
              <label>
                Move window
                <select value={r.horizon} onChange={(e) => filter({ ...scope, horizon: Number(e.target.value) as Horizon })}>
                  {[15, 30, 60].map((min) => (
                    <option key={min} value={min}>
                      {min} min
                    </option>
                  ))}
                </select>
              </label>
              {journal.unit !== 'r' && (
                <label>
                  Results
                  <select
                    value={scope.basis ?? ''}
                    onChange={(e) => filter({ ...scope, basis: (e.target.value || undefined) as Basis | undefined })}
                  >
                    <option value="">Automatic</option>
                    {(['net', 'gross', 'r'] as const).map((b) => (
                      <option key={b} value={b}>
                        {basisText(b)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {codes.length > 0 && (
                <label>
                  Setup
                  <select value={scope.setup ?? ''} onChange={(e) => filter({ ...scope, setup: e.target.value })}>
                    <option value="">All setups</option>
                    {codes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
          {scope.setup && !advanced && <small>Setup · {codes.find((c) => c.id === scope.setup)?.name}</small>}
          {focus && (
            <div className="qbh-panel">
              <h3>Selected trade</h3>
              <TradeRow key={focus.id} d={focus} context={context} />
            </div>
          )}
          {all.length === 0 ? (
            <div className="qbh-start">
              <ChartNoAxesCombined size={28} />
              <h2>{limited ? 'No matches in this selection' : 'How often was your read right?'}</h2>
              <p>
                {limited
                  ? 'Try another period or market.'
                  : 'Import closed trades to study outcomes. Say a bias or a pass before the move, and see here how the market responded.'}
              </p>
              <div className="qbh-row">
                {limited ? (
                  <button className="qbh-main" onClick={() => filter({})}>
                    Show all
                  </button>
                ) : (
                  <>
                    <button className="qbh-main" onClick={() => void openJournal()}>
                      Open Trades <ArrowUpRight size={14} />
                    </button>
                    <button onClick={props.onData}>Candle data</button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="qbh-stats" role="group" aria-label="Results">
                <span>
                  <b>{r.taken.length}</b>
                  <small>
                    Trades · {r.passes.length} passed{r.unproven ? ' · ' + unprovenLine(r.unproven) : ''}
                  </small>
                </span>
                <span>
                  <b>{r.summary.decided ? r.summary.wins + ' of ' + r.summary.decided : '—'}</b>
                  <small>Wins · {r.summary.winRate}</small>
                </span>
                <span>
                  <b data-tone={metric(r.summary.mean)}>{r.summary.meanLabel}</b>
                  <small>
                    Avg {r.source} · {r.summary.measured}
                  </small>
                </span>
              </div>
              <div className="qbh-row qbh-nav" role="group" aria-label="Behavior views">
                {sections.map((tab) => (
                  <button key={tab} aria-pressed={section === tab} onClick={() => select(tab)}>
                    {tab}
                  </button>
                ))}
              </div>
              <div className="qbh-action">
                <Clock3 size={14} /> {r.horizon} min window · {r.source} · {r.taken.length - r.ready.length} missing this result
              </div>
              <Readout
                key={[section, scope.symbol, scope.period, scope.setup, r.horizon, r.basis].join('/')}
                section={section}
                context={context}
              />
              <details className="qbh-panel" open={!!entryId}>
                <summary>
                  Review trades · {tradeCount(r.taken.length)} · {r.passes.length} passes
                </summary>
                <Rows items={all} context={context} />
              </details>
              <small>
                Use these comparisons to choose what to review. Overlapping groups, missing tags, changing market conditions and
                small samples can all affect the result. No metric establishes cause.
              </small>
            </>
          )}
        </>
      )}
    </section>
  )
}
