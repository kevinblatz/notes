import { useMemo, useState } from 'react'
import { ArrowLeft, CalendarDays, ChartCandlestick, FlaskConical, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { INSTRUMENT_KEYS } from '@shared/risk'
import { CT } from '@shared/bias/clock'
import { clockText, shiftWindows } from '@shared/trades/time'
import { appNow } from '../../state/store'
import { BookTag } from '../../trades/BookSwitch'
import { useBookEntries, useConfig } from '../../trades/select'
import { useAsked, useJournal } from '../insights/evidence'
import { basisText, type Basis } from '../insights/model'
import { describeRule, type Policy } from '../insights/scenarioModel'
import type { Series } from '../research/data'
import { initialStudy } from './answer'
import { basePlan, priceStudy, type Plan, type PlanMode } from './prices'
import { mismatchedLimit, policyStudy, type RuleSet, type Span } from './research'
import { Results } from './Results'
import { MIN_SAMPLE } from '../sample'
import './workbench.css'

export interface Props {
  series?: Series
  onData: () => void
  onBack: () => void
  query?: string
  openTrades: () => void
  onReplay?: (id: string) => void
}

const firstLoss: RuleSet = { stop: { kind: 'losses', amount: 1 } }
const opening = { window: { startMin: 525, endMin: 570 } }
const drop: RuleSet = { drop: { count: 3, minimum: MIN_SAMPLE } }
const presets = [
  ['After one loss', firstLoss],
  ['08:45–09:30 CT', opening],
  ['Cut weak setups', drop]
] as const
const delays: Record<PlanMode, string> = {
  hold: 'Original stop',
  delay: 'Next 5m close',
  breakeven: 'Breakeven stop',
  retry: 'One re-entry'
}
const descriptions: Record<PlanMode, string> = {
  hold: 'Keep the stop where it started. Exit at the first stop, target or time limit.',
  delay:
    'Wait until the next 5-minute close, then use the following open. Pass if the stop or target was hit first or the open is outside the plan.',
  breakeven: 'Move the stop to the entry price one bar after the trigger is touched. A gap can still turn a scratch into a loss.',
  retry:
    'After a stop, wait for a later candle to close back at or beyond entry in the original direction. Try once at the next open if still inside the plan. Keep the original levels. Both attempts count.'
}
const defaults: Record<Policy, number> = { losses: 1, cooldown: 15, trades: 3, drawdown: 200 }
function minute(v: string) {
  if (!v) return -1
  const [h, m] = v.split(':').map(Number)
  return h! * 60 + m!
}
function num(v: string, scale = 1) {
  if (!v) return NaN
  const n = Number(v) * scale
  return Math.abs(n - Math.round(n)) < 1e-6 ? Math.round(n) : NaN
}
function Numeric({
  label,
  value,
  change,
  scale = 1,
  min = 1,
  max = 1000,
  step = 1
}: {
  label: string
  value: number
  change: (n: number) => void
  scale?: number
  min?: number
  max?: number
  step?: number
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value / scale : ''}
        onChange={(e) => change(num(e.target.value, scale))}
      />
    </label>
  )
}

function Rules({
  rules,
  set,
  basis,
  unit,
  setBasis
}: {
  rules: RuleSet
  set: (r: RuleSet) => void
  basis: Basis | undefined
  unit: Basis
  setBasis: (u: Basis | undefined) => void
}) {
  const config = useConfig()
  const { stop, window, drop: omitted } = rules
  const asLimit = (amount: number) => ({
    kind: 'drawdown' as const,
    amount,
    unit: unit === 'r' ? ('r' as const) : ('money' as const)
  })
  const update = (changes: Partial<RuleSet>) => set({ ...rules, ...changes })
  const clock = (m: number) => (m < 0 ? '' : clockText(m))
  // Journal presets live on the source clock. Always render editable times
  // in Central, preserving the original window IDs and saved profile.
  const windows = shiftWindows(config.windows, config.profile.timeZone, CT, appNow())
  const savedWindow = windows.find((w) => w.startMin === window?.startMin && w.endMin === window.endMin)
  return (
    <>
      <div className="qx-row qx-presets">
        {presets.map(([label, r]) => (
          <button key={label} aria-pressed={JSON.stringify(rules) === JSON.stringify(r)} onClick={() => set(r)}>
            {label}
          </button>
        ))}
      </div>
      <div className="qx-grid">
        <label>
          Daily rule
          <select
            value={stop?.kind ?? ''}
            onChange={(e) => {
              const kind = e.target.value as Policy
              update({
                stop: !kind
                  ? undefined
                  : kind === 'drawdown'
                    ? asLimit(unit !== 'r' ? 20000 : defaults[kind])
                    : { kind, amount: defaults[kind] }
              })
            }}
          >
            <option value="">No daily limit</option>
            <option value="losses">Losing streak</option>
            <option value="trades">Trade limit</option>
            <option value="cooldown">Pause after a loss</option>
            <option value="drawdown">Drawdown limit</option>
          </select>
        </label>
        {stop && (
          <Numeric
            label={
              stop.kind === 'drawdown'
                ? unit === 'r'
                  ? 'Drop in R'
                  : 'Drop in dollars'
                : stop.kind === 'cooldown'
                  ? 'Minutes'
                  : stop.kind === 'trades'
                    ? 'Trades'
                    : 'Losses in a row'
            }
            value={mismatchedLimit(stop, unit) ? NaN : stop.amount}
            change={(amount) => update({ stop: stop.kind === 'drawdown' ? asLimit(amount) : { ...stop, amount } })}
            scale={stop.kind === 'drawdown' ? 100 : 1}
            step={stop.kind === 'drawdown' ? 0.01 : 1}
            min={stop.kind === 'drawdown' ? 0.01 : 1}
            max={stop.kind === 'cooldown' ? 1440 : 1e10}
          />
        )}
        {config.ui.lens.unit !== 'r' && (
          <label>
            Result
            <select
              value={basis ?? ''}
              onChange={(e) => {
                const target = e.target.value as Basis
                if (stop?.kind === 'drawdown') update({ stop: { kind: 'drawdown', amount: NaN } })
                setBasis(target || undefined)
              }}
            >
              <option value="">Auto · {basisText(unit)}</option>
              <option value="net">Net only</option>
              <option value="gross">Before fees only</option>
              <option value="r">R only</option>
            </select>
          </label>
        )}
        <label>
          Entry window · CT
          <select
            value={window ? savedWindow?.id || 'custom' : ''}
            onChange={(e) => {
              const w = windows.find((x) => x.id === e.target.value)
              update({
                window: e.target.value
                  ? { startMin: w?.startMin ?? opening.window.startMin, endMin: w?.endMin ?? opening.window.endMin }
                  : undefined
              })
            }}
          >
            <option value="">All hours</option>
            <option value="custom">Custom</option>
            {windows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        {window && (
          <>
            <label>
              Start · CT
              <input
                type="time"
                value={clock(window.startMin)}
                onChange={(e) => update({ window: { ...window, startMin: minute(e.target.value) } })}
              />
            </label>
            <label>
              End · CT, excluded
              <input
                type="time"
                value={clock(window.endMin)}
                onChange={(e) => update({ window: { ...window, endMin: minute(e.target.value) } })}
              />
            </label>
          </>
        )}
      </div>
      <details className="qx-more" open={omitted || rules.side || rules.symbol ? true : undefined}>
        <summary>
          <SlidersHorizontal size={14} /> Instrument, side and setups
        </summary>
        <div className="qx-grid">
          <label>
            Keep instrument
            <select value={rules.symbol ?? ''} onChange={(e) => update({ symbol: e.target.value || undefined })}>
              <option value="">All markets</option>
              {INSTRUMENT_KEYS.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Keep side
            <select value={rules.side ?? ''} onChange={(e) => update({ side: (e.target.value as RuleSet['side']) || undefined })}>
              <option value="">Both sides</option>
              <option value="long">Long only</option>
              <option value="short">Short only</option>
            </select>
          </label>
          <label>
            Setup rule
            <select value={omitted ? 'drop' : ''} onChange={(e) => update({ drop: e.target.value ? drop.drop : undefined })}>
              <option value="">Keep all</option>
              <option value="drop">Skip weakest</option>
            </select>
          </label>
          {omitted && (
            <>
              <Numeric label="Skip up to" value={omitted.count} change={(count) => update({ drop: { ...omitted, count } })} />
              <Numeric
                label="Min. samples per setup"
                min={MIN_SAMPLE}
                value={omitted.minimum}
                change={(minimum) => update({ drop: { ...omitted, minimum } })}
              />
            </>
          )}
        </div>
        {omitted && (
          <p>
            Rank primary setups by average result across earlier trades after market, side and time filters. Only negative
            averages qualify. Untagged ideas stay in.
          </p>
        )}
      </details>
      <p className="qx-mini">
        {window ? 'By entry time in Chicago. ' : ''}
        {stop && !mismatchedLimit(stop, unit) && Number.isFinite(stop.amount)
          ? describeRule(stop, unit) + ' each day.'
          : 'Daily rules reset on your journal clock.'}
      </p>
    </>
  )
}

function Bracket({ series, onData, plan, set }: { series?: Series; onData: () => void; plan: Plan; set: (p: Plan) => void }) {
  const update = (changes: Partial<Plan>) => set({ ...plan, ...changes })
  return (
    <>
      <div className="qx-row qx-source">
        <ChartCandlestick size={16} />
        <span>
          {series && series.id !== 'practice'
            ? series.symbol + ' · ' + series.intervalMs / 60000 + 'm · ' + series.bars.length.toLocaleString() + ' candles'
            : 'Use your actual 1m or 5m bars'}
        </span>
        <button className="qb-action" onClick={onData}>
          {series ? 'Choose data' : 'Load candles'}
        </button>
      </div>
      <div className="qx-grid">
        <label>
          Order rule
          <select value={plan.kind} onChange={(e) => update({ kind: e.target.value as PlanMode })}>
            {Object.entries(delays).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {plan.kind === 'breakeven' && (
          <Numeric
            label="Trigger at +R"
            scale={100}
            min={0.01}
            step={0.01}
            max={20}
            value={plan.triggerR100}
            change={(triggerR100) => update({ triggerR100 })}
          />
        )}
        <label>
          Target
          <select
            value={plan.targetR100 === null ? 'recorded' : 'custom'}
            onChange={(e) => update({ targetR100: e.target.value === 'recorded' ? null : 200 })}
          >
            <option value="recorded">Recorded price</option>
            <option value="custom">Fixed R multiple</option>
          </select>
        </label>
        {plan.targetR100 !== null && (
          <Numeric
            label="Target in R"
            min={0.01}
            max={20}
            step={0.01}
            scale={100}
            value={plan.targetR100}
            change={(targetR100) => update({ targetR100 })}
          />
        )}
        <Numeric
          label="Time limit · minutes"
          min={10}
          max={240}
          step={5}
          value={plan.horizonMin}
          change={(horizonMin) => update({ horizonMin })}
        />
        <Numeric
          label="Extra cost · ticks per trade"
          min={0}
          max={20}
          value={plan.friction}
          change={(friction) => update({ friction })}
        />
      </div>
      <p>{descriptions[plan.kind]}</p>
    </>
  )
}

export default function Scenarios(props: Props) {
  const { onBack, series, onData, query: asked = '' } = props
  // A rule is tried on the days of one calendar, never on two calendars' dollars added up.
  const { book, query } = useAsked(asked)
  const { journal, loaded, error } = useJournal(book)
  const entries = useBookEntries(book)
  const seed = useMemo(() => initialStudy(query, journal.today), [query, journal.today])
  const [price, setPrice] = useState(seed.price)
  const [plan, setPlan] = useState<Plan>(seed.plan)
  const [rules, setRules] = useState<RuleSet>(seed.rules)
  const [span, setSpan] = useState<Span>(seed.span)
  const [basis, setBasis] = useState<Basis | undefined>(seed.basis)
  const seriesKey = series?.id
  const report = useMemo(
    () =>
      price ? priceStudy(journal, entries, span, series, plan, appNow()) : policyStudy(journal, entries, span, rules, basis),
    [price, journal, entries, span, series, plan, rules, basis]
  )
  const key = JSON.stringify([price, span, price ? [plan, seriesKey] : [rules, basis]])
  return (
    <section
      className="qx"
      aria-label="What if"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') e.stopPropagation()
      }}
    >
      <header className="qx-row qx-heading">
        <button className="qb-icon" onClick={onBack} aria-label="Back to research">
          <ArrowLeft size={19} />
        </button>
        <h1>What if?</h1>
        <BookTag book={book} testId="scenarios-book" />
        <small>Chicago time</small>
        <span className="qb-spacer" />
        <button
          className="qb-link"
          onClick={() => {
            setSpan({})
            setRules(firstLoss)
            setPlan(basePlan)
            setBasis(undefined)
          }}
        >
          <RotateCcw size={14} />
          Reset
        </button>
      </header>
      <nav className="qx-tabs" aria-label="Experiment">
        <button aria-pressed={!price} onClick={() => setPrice(false)}>
          <FlaskConical size={16} />
          Trading rules
        </button>
        <button aria-pressed={price} onClick={() => setPrice(true)}>
          <ChartCandlestick size={17} />
          Entry &amp; exit
        </button>
      </nav>
      <article className="qx-card">
        {price ? (
          <Bracket series={series} onData={onData} plan={plan} set={setPlan} />
        ) : (
          <Rules rules={rules} set={setRules} basis={basis} unit={report.basis} setBasis={setBasis} />
        )}
        <details className="qx-more">
          <summary>
            <CalendarDays size={14} />
            {span.from || span.to ? (span.from || 'First day') + ' – ' + (span.to || 'Last day') : 'All closed days'} ·{' '}
            {span.testFrom ? 'Test from ' + span.testFrom : '70 / 30 split'}
          </summary>
          <div className="qx-grid">
            {(['from', 'to', 'testFrom'] as const).map((k) => (
              <label key={k}>
                {k === 'from' ? 'From' : k === 'to' ? 'Through' : 'Test starts'}
                <input
                  type="date"
                  value={span[k] ?? ''}
                  onChange={(e) => setSpan({ ...span, [k]: e.target.value || undefined })}
                />
              </label>
            ))}
          </div>
          <p>
            Leave the test date blank to reserve the latest 30% of closed journal days, rounded up when possible. Today stays out.
            Set your rule before looking at later results.
          </p>
        </details>
      </article>
      {!loaded || error ? (
        <p role="status">{error ? 'Open Trades to check your journal.' : 'Loading journal…'}</p>
      ) : (
        <Results key={key} report={report} price={price} drop={rules.drop} navigation={props} />
      )}
    </section>
  )
}
