import { useMemo, useState } from 'react'
import { clockText } from '@shared/trades/time'
import { basisText, rangeOf, ranges, valueText, type Basis, type Journal, type Range } from './model'
import {
  describeRule,
  labels,
  policies,
  readThreshold,
  requestedRule,
  runScenario,
  sampleFor,
  type Policy
} from './scenarioModel'
import { MIN_SAMPLE } from '../sample'
import './scenarios.css'

export { scenarioAnswer } from './scenarioModel'

interface Props {
  journal: Journal
  period?: Range
  basis?: Basis
  query?: string
}

function Controls({ journal, period, basis, query = '' }: Props) {
  const sample = useMemo(() => sampleFor(journal, period ?? rangeOf(query), basis), [journal, period, basis, query])
  const inR = sample.basis === 'r'
  const queryRule = requestedRule(query)
  const requested = queryRule && (!queryRule.unit || (queryRule.unit === 'r') === inR) ? queryRule : null
  const [policy, select] = useState<Policy>(requested?.kind ?? 'losses')
  const [limits, update] = useState<Record<Policy, string>>(() => {
    const values = { losses: '2', trades: '3', cooldown: '15', drawdown: inR ? '2' : '200' }
    if (requested) values[requested.kind] = String(requested.amount / (requested.kind === 'drawdown' ? 100 : 1))
    return values
  })
  const sims = useMemo(
    () =>
      policies.map((kind) => {
        const amount = readThreshold(kind, limits[kind])
        const rule = amount ? { kind, amount } : null
        return { kind, rule, result: rule ? runScenario(sample, rule) : null }
      }),
    [sample, limits]
  )
  const { rule, result } = sims.find((item) => item.kind === policy)!
  const fmt = (n: number) => valueText(n, sample.basis)
  const [length, more] = useState(10)
  const unit = { trades: 'trades', losses: 'in a row', cooldown: 'minutes', drawdown: inR ? 'R' : 'dollars' }[policy]
  return (
    <section className="qi-box qscenario" aria-label="Daily rule replay">
      <header>
        <h3>What if I’d stopped sooner?</h3>
        <small>
          {ranges[sample.period]} · {basisText(sample.basis)} · {sample.days.length} eligible{' '}
          {sample.days.length === 1 ? 'day' : 'days'}
        </small>
      </header>
      {sample.days.length ? (
        <>
          <p>Each card shows the change from actual results for one rule. Pick a rule to adjust it and inspect skipped trades.</p>
          <div className="qsc-options" role="group" aria-label="Daily stopping rule">
            {sims.map(({ kind, result }) => (
              <button
                type="button"
                aria-pressed={policy === kind}
                key={kind}
                onClick={() => {
                  select(kind)
                  more(10)
                }}
              >
                <span>{labels[kind]}</span>
                <small>
                  {!result
                    ? 'Set limit'
                    : kind === 'drawdown'
                      ? inR
                        ? limits[kind] + 'R'
                        : '$' + limits[kind]
                      : limits[kind] +
                        (kind === 'cooldown'
                          ? ' min'
                          : kind === 'trades'
                            ? limits[kind] === '1'
                              ? ' trade'
                              : ' trades'
                            : limits[kind] === '1'
                              ? ' loss'
                              : ' losses')}
                </small>
                <strong className={result && result.delta < 0 ? 'qsc-worse' : ''}>{result ? fmt(result.delta) : '—'}</strong>
              </button>
            ))}
          </div>
          <div className="qsc-edit">
            <label>
              {labels[policy]}
              <input
                aria-label={labels[policy] + ' threshold'}
                inputMode={policy === 'drawdown' ? 'decimal' : 'numeric'}
                type="text"
                maxLength={policy === 'drawdown' ? 13 : 5}
                value={limits[policy]}
                aria-invalid={!rule}
                onChange={(e) => {
                  update({ ...limits, [policy]: e.target.value })
                  more(10)
                }}
              />
              {unit}
            </label>
            {policy === 'losses' && (
              <button type="button" onClick={() => update({ ...limits, losses: '1' })}>
                First loss
              </button>
            )}
          </div>
          {!rule ? (
            <p role="alert">
              {policy === 'drawdown'
                ? 'Enter a positive amount with up to two decimal places.'
                : policy === 'cooldown'
                  ? 'Enter 1 to 1,440 whole minutes.'
                  : 'Enter a positive whole count.'}
            </p>
          ) : !result ? (
            <p role="alert">This result is outside the safe range for calculations.</p>
          ) : (
            <>
              <div className="qsc-run" aria-live="polite">
                <p>{describeRule(rule, sample.basis)}. Each session starts fresh.</p>
                <div className="qsc-values">
                  <span>
                    <small>Actual</small>
                    <b>{fmt(result.actual)}</b>
                  </span>
                  <span>
                    <small>Replay</small>
                    <b>{fmt(result.replay)}</b>
                  </span>
                  <span>
                    <small>Difference</small>
                    <b className={result.delta < 0 ? 'qsc-worse' : 'qsc-better'}>{fmt(result.delta)}</b>
                  </span>
                </div>
              </div>
              <div className="qsc-lines">
                <div>
                  Skipped trades{' '}
                  <b>
                    {result.skipped} of {result.count}
                  </b>
                </div>
                <div>
                  Losses avoided{' '}
                  <b>
                    {result.avoided} · {fmt(result.saved)}
                  </b>
                </div>
                <div>
                  Gains missed{' '}
                  <b>
                    {result.missed} · {fmt(-result.givenUp)}
                  </b>
                </div>
                <div>
                  Largest intraday drawdown{' '}
                  <b>
                    {fmt(-result.maxDrop)} → {fmt(-result.replayDrop)}
                  </b>
                </div>
                <div>
                  Days changed{' '}
                  <b>
                    {result.improved} better · {result.worse} worse · {result.changed.length - result.improved - result.worse}{' '}
                    tied
                  </b>
                </div>
              </div>
              {result.changed.length > 0 && (
                <details key={policy}>
                  <summary>
                    Inspect {result.changed.length} affected {result.changed.length === 1 ? 'day' : 'days'}
                  </summary>
                  {result.changed.slice(0, length).map((day) => (
                    <details className="qsc-session" key={day.day}>
                      <summary>
                        {day.day} · {fmt(day.actual)} → {fmt(day.replay)} · {day.skipped.length} skipped
                      </summary>
                      {day.skipped.map((t) => (
                        <div className="qsc-trade" key={t.id}>
                          <span>
                            {t.minute === null ? '' : clockText(t.minute) + ' · '}
                            {t.title}
                          </span>
                          <span>{fmt(t.amount)}</span>
                        </div>
                      ))}
                    </details>
                  ))}
                  {result.changed.length > length && (
                    <button type="button" className="qi-link" onClick={() => more(length + 10)}>
                      More days
                    </button>
                  )}
                </details>
              )}
              {sample.days.length < MIN_SAMPLE && (
                <small>Fewer than {MIN_SAMPLE} eligible days. Treat this as an early check: a single session can dominate the result.</small>
              )}
            </>
          )}
        </>
      ) : (
        <p>Choose an earlier period with completed trades, known entry and exit times, and results in a single unit.</p>
      )}
      <details>
        <summary>
          Method and exclusions · {sample.excluded.length} {sample.excluded.length === 1 ? 'day' : 'days'} left out
        </summary>
        <p>
          Only earlier retained trades can trigger a rule. A loss is a negative result in the selected unit. Flat trades reset a
          losing streak. A cooldown starts at exit and allows entry exactly at expiry.
        </p>
        <p>
          Drawdown uses the decline in closed P/L from each day’s highest balance, starting at zero. The trade crossing a limit
          counts. Open position swings and firm-specific drawdown rules are outside this replay.
        </p>
        <p>
          {journal.scope}. One copied idea counts once. Results assume other fills stay unchanged. Check export completeness and
          test on a later period before drawing conclusions.
        </p>
        {sample.excluded.slice(0, 60).map((item) => (
          <small key={item.day}>
            {item.day} · {item.reason}
          </small>
        ))}
        {sample.excluded.length > 60 && <small>Showing the latest 60 exclusions.</small>}
      </details>
    </section>
  )
}

export default function Scenarios(props: Props) {
  // Never carry a dollar threshold into an R-only view or vice versa.
  return <Controls key={[props.journal.unit, props.basis, props.query].join('|')} {...props} />
}
