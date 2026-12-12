import { useState, type PointerEvent } from 'react'
import { ArrowUpRight, ChevronRight, Eye, Film, History, LockKeyhole, NotebookPen } from 'lucide-react'
import { ctMinutes } from '@shared/bias/clock'
import { clockText } from '@shared/trades/time'
import { openEntry } from '../../trades/actions'
import { basisText, valueText, type Basis } from '../insights/model'
import type { Props } from './Scenarios'
import type { Case, Outcome, RuleSet, Summary } from './research'

const tone = (v: number) => (v > 0 ? 'qx-pos' : v < 0 ? 'qx-neg' : '')
type Display = { basis: Basis; navigation: Props }

function Lines({ report, fmt }: { report: Summary; fmt: (n: number) => string }) {
  const [selected, select] = useState<number | null>(null)
  let lo = 0,
    hi = 0
  const points = [{ day: 'Start', before: 0, after: 0 }]
  for (const d of report.days) {
    const last = points.at(-1)!
    const before = last.before + d.actual,
      after = last.after + d.replay
    lo = Math.min(lo, before, after)
    hi = Math.max(hi, before, after)
    points.push({ day: d.day, before, after })
  }
  if (points.length < 3 || lo === hi) return null
  const x = (i: number) => 8 + (i * 584) / (points.length - 1)
  const y = (n: number) => 9 + ((hi - n) * 102) / (hi - lo)
  const at = Math.min(selected ?? points.length - 1, points.length - 1)
  const here = points[at]!
  const line = (k: 'before' | 'after') => points.map((p, i) => x(i) + ',' + y(p[k])).join(' ')
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    if (!rect.width) return
    select(
      Math.min(
        points.length - 1,
        Math.max(0, Math.round(((((e.clientX - rect.left) * 600) / rect.width - 8) * (points.length - 1)) / 584))
      )
    )
  }
  return (
    <div className="qx-plot">
      <div className="qx-row">
        <small>Cumulative · {here.day}</small>
        <div className="qb-spacer" />
        <span>Recorded {fmt(here.before)}</span>
        <span>Replay {fmt(here.after)}</span>
      </div>
      <svg
        aria-hidden
        viewBox="0 0 600 120"
        preserveAspectRatio="none"
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => select(null)}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <line key={i} x1={8} x2={592} y1={9 + 25.5 * i} y2={9 + 25.5 * i} stroke="#e8efed" />
        ))}
        <line x1={8} x2={592} y1={y(0)} y2={y(0)} stroke="#b9c7c6" strokeDasharray="4 4" />
        <polyline points={line('before')} stroke="#849599" strokeDasharray="5 3" />
        <polyline points={line('after')} stroke="#00765f" />
        <line x1={x(at)} x2={x(at)} y1={8} y2={112} stroke="#afbebb" strokeDasharray="3 4" />
        <circle cx={x(at)} cy={y(here.before)} r={4} fill="#849599" />
        <circle cx={x(at)} cy={y(here.after)} r={4} fill="#00765f" />
      </svg>
      <input
        aria-label="Inspect cumulative result by day"
        aria-valuetext={here.day + ' · recorded ' + fmt(here.before) + ' · replay ' + fmt(here.after)}
        type="range"
        min={0}
        max={points.length - 1}
        step={1}
        value={at}
        onChange={(e) => select(Number(e.target.value))}
      />
      <div className="qx-row">
        <small>{report.days[0]?.day}</small>
        <span className="qb-spacer" />
        <small>{report.days.at(-1)?.day}</small>
      </div>
    </div>
  )
}

function TradeActions({ row, view }: { row: Case; view: Display }) {
  const {
    basis,
    navigation: { onReplay, onPractice, openTrades }
  } = view
  return (
    <article className="qx-row-detail">
      <div className="qx-row">
        <b>
          {clockText(ctMinutes(row.time))} CT · {row.title}
        </b>
        <span className="qb-spacer" />
        <span>
          {valueText(row.actual, basis)} → {valueText(row.replay, basis)}
        </span>
      </div>
      <p>{row.reason}</p>
      {row.detail && <pre>{row.detail}</pre>}
      <div className="qx-row">
        <button
          className="qb-link"
          onClick={() => {
            openEntry(row.id)
            openTrades()
          }}
        >
          <ArrowUpRight size={13} />
          View trade
        </button>
        {onReplay && (
          <button className="qb-link" onClick={() => onReplay(row.id)}>
            <Film size={13} />
            Replay
          </button>
        )}
        {onPractice && (
          <button className="qb-link" onClick={() => onPractice(row.id)}>
            <History size={13} />
            Practice
          </button>
        )}
      </div>
    </article>
  )
}

function Score({ report, price, view }: { report: Summary; price: boolean; view: Display }) {
  const [length, show] = useState(8)
  const fmt = (v: number) => valueText(v, view.basis)
  const { days, count, delta } = report
  const n = days.length
  const percentage = (value: number, total: number) => (total ? Math.round((100 * value) / total) + '%' : '—')
  const stats = [
    ['Positive trades', percentage(report.baselineWins, count) + ' → ' + percentage(report.scenarioWins, count - report.skipped)],
    ['Largest drop at day close', fmt(-report.maxDrop) + ' → ' + fmt(-report.altDrop)],
    ['Better / worse days', report.better + ' / ' + report.worse],
    ['Difference per day', fmt(delta / n)],
    price
      ? ['Improvements / setbacks', fmt(report.improvement) + ' / ' + fmt(-report.sacrifice)]
      : ['Losses avoided', report.avoided + ' · ' + fmt(report.improvement)],
    price ? ['Skipped entries', String(report.skipped)] : ['Gains missed', report.missed + ' · ' + fmt(-report.sacrifice)]
  ]
  return (
    <>
      <div className="qx-row">
        <small>
          {days[0]?.day}
          {n > 1 ? ' to ' + days.at(-1)!.day : ''} · {count} trade{count === 1 ? '' : 's'} · {n} day{n === 1 ? '' : 's'}
        </small>
        <span className="qb-spacer" />
        <small>{price ? 'Gross price R' : basisText(view.basis)}</small>
      </div>
      <div className="qx-totals">
        <div>
          <span>Recorded</span>
          <strong>{fmt(report.actual)}</strong>
        </div>
        <div>
          <span>Replay</span>
          <strong>{fmt(report.replay)}</strong>
        </div>
        <div>
          <span>Difference</span>
          <strong className={tone(delta)}>{fmt(delta)}</strong>
        </div>
      </div>
      <p className="qx-note">
        {!report.changed
          ? 'This rule left every result unchanged.'
          : price
            ? report.changed + ' of ' + count + ' trades changed. Each replay is an independent price comparison.'
            : 'Kept ' + (count - report.skipped) + ' of ' + count + ' trades. ' + report.skipped + ' skipped.'}
        {delta > 0 && report.withoutBest <= 0 ? ' One day accounts for the entire advantage.' : ''}
        {n < 10 ? ' Fewer than ten days. Treat this as an early check.' : ''}
      </p>
      <Lines report={report} fmt={fmt} />
      <div className="qx-stats">
        {stats.map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <details className="qx-more">
        <summary>
          Inspect {count} trade{count === 1 ? '' : 's'} · Chicago time
        </summary>
        <div className="qx-sessions">
          {days
            .slice()
            .reverse()
            .slice(0, length)
            .map((d) => (
              <details key={d.day}>
                <summary>
                  {d.day} · {d.rows.length} trade{d.rows.length === 1 ? '' : 's'} <b className={tone(d.delta)}>{fmt(d.delta)}</b>
                </summary>
                {d.rows.map((row) => (
                  <TradeActions key={row.id} row={row} view={view} />
                ))}
              </details>
            ))}
        </div>
        {n > length && (
          <button className="qb-action" onClick={() => show(length + 20)}>
            More days
          </button>
        )}
      </details>
    </>
  )
}

function Method({ price, report, view }: { price: boolean; report: Outcome; view: Display }) {
  const [length, show] = useState(10)
  const counts = new Map<string, number>()
  for (const omission of report.excluded) counts.set(omission.reason, (counts.get(omission.reason) ?? 0) + 1)
  const n = report.excluded.length
  return (
    <details className="qx-card qx-method" open={!report.training && !report.test && !!n}>
      <summary>
        How it works · {n} {price ? 'trades' : 'days'} left out
      </summary>
      {n > 0 && (
        <>
          <div className="qx-stats">
            {[...counts]
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => (
                <div key={k}>
                  <span>{k}</span>
                  <b>{v}</b>
                </div>
              ))}
          </div>
          <details className="qx-more">
            <summary>Check missing data</summary>
            {report.excluded.slice(0, length).map(({ day, id, reason }, i) => (
              <div key={i} className="qx-row">
                <small>
                  {day} · {reason}
                </small>
                {id && (
                  <button
                    className="qb-link"
                    onClick={() => {
                      openEntry(id)
                      view.navigation.openTrades()
                    }}
                  >
                    View trade
                    <ArrowUpRight size={13} />
                  </button>
                )}
              </div>
            ))}
            {n > length && (
              <button className="qb-action" onClick={() => show(length + 20)}>
                Show more
              </button>
            )}
          </details>
        </>
      )}
      <p>
        Entry and exit times follow Chicago daylight saving time. All accounts, including sim. One copied idea counts once. Only
        closed journal days enter this experiment. Check for missing pages and late edits. Positive means above zero in this unit.
        The largest drop uses cumulative balances at day close.
      </p>
      {price ? (
        <>
          <p>
            Recorded means the actual signed exit minus entry divided by the original price risk. Use a non-default stop price or
            distance, plus actual entry and exit prices. Choose a recorded target or set an R multiple rounded outward to a tick.
            Check that these levels were known at entry and the feed matches the contract and roll.
          </p>
          <p>
            Replays assume one fixed position per idea. The clock starts at the entry candle’s open and expires at the last close.
            Each trade runs independently, even if paths overlap. No scaling, commissions or automatic slippage. Extra cost
            subtracts quarter-point ticks from every simulated round trip.
          </p>
          <p>
            Stops gap through to the open. Targets receive the limit price. The model needs all bars through the time limit. It
            omits unresolved stop and target touches inside one bar, partial entry bars that touch a level and sessions that would
            cross the daily boundary.
          </p>
          <p>
            Each trade needs an individual, closed journal record. Grouped runs and unscored notes never enter the candidate list.
          </p>
        </>
      ) : (
        <>
          <p>
            Use one unit throughout. Net uses the journal’s complete net results. Before fees requires all copies to be before
            fees. Auto picks a unit from the earlier dates. Recorded setup labels may reflect hindsight.
          </p>
          <p>
            A retained trade keeps its original fills and costs. A skipped trade contributes zero and cannot trigger the next
            rule. Loss streaks reset on flat or positive results. Pauses start at the previous loss’s exit. Drawdown starts at
            zero each day and counts the trade crossing the limit.
          </p>
          <p>
            Q omits entire days with overlapping trades, grouped runs, incomplete results or invalid times. Missing exports can
            change the result.
          </p>
        </>
      )}
    </details>
  )
}

export function Results({
  report,
  drop,
  price,
  navigation
}: {
  report: Outcome
  drop: RuleSet['drop']
  price: boolean
  navigation: Props
}) {
  const [test, reveal] = useState(false)
  const view: Display = { basis: report.basis, navigation }
  if (report.error)
    return (
      <div className="qx-card qx-row" role="alert">
        <p>{report.error}</p>
      </div>
    )
  const active = test ? report.test : report.training
  const fmt = (n: number) => valueText(n, report.basis)
  return (
    <>
      {!price && drop && (
        <div className="qx-card">
          <h3>Setups left out</h3>
          {report.dropped.length ? (
            report.dropped.map((s) => (
              <div key={s.key} className="qx-row">
                <b>{s.name}</b>
                <span className="qb-spacer" />
                <span>
                  {fmt(s.mean)} avg · {s.count} trades
                </span>
              </div>
            ))
          ) : (
            <p>
              No primary setup has both a negative average and {drop.minimum} earlier examples. Nothing removed by this filter.
            </p>
          )}
        </div>
      )}
      <article className="qx-card qx-results">
        <div className="qx-row">
          <h2>{test ? 'Later days' : 'Earlier days'}</h2>
          <span className="qb-spacer" />
          {report.split && (
            <button className="qb-action" onClick={() => reveal(!test)}>
              {test ? (
                <>
                  <Eye size={14} />
                  Earlier days
                </>
              ) : (
                <>
                  <LockKeyhole size={14} />
                  Check later days
                </>
              )}
            </button>
          )}
        </div>
        {active ? (
          <Score key={test ? 'later' : 'earlier'} report={active} price={price} view={view} />
        ) : (
          <div className="qx-empty">
            <NotebookPen size={24} />
            <h3>No eligible {test ? 'later' : 'earlier'} trades yet</h3>
            <p>
              {price
                ? 'Match your journal to the same instrument, dates and candle times. Check the recorded stop, entry, target and exit.'
                : 'Use individual completed trades with entry and exit times and a known result. Check the result unit or choose a wider date range.'}
            </p>
            <button className="qb-action" onClick={navigation.openTrades}>
              Open Trades
              <ChevronRight size={14} />
            </button>
          </div>
        )}
        {report.split ? (
          <div className="qx-check">
            <small>
              Later days begin {report.split}.{' '}
              {test
                ? 'These dates were left out of setup ranking. Tuning after this check weakens the test.'
                : 'Decide your rules first. Later outcomes never choose which setups to skip.'}
            </small>
            {test && report.training && report.test && (
              <p>
                Earlier difference {fmt(report.training.delta)} · later {fmt(report.test.delta)}.{' '}
                {report.training.delta * report.test.delta < 0 ? 'The effect reversed direction.' : ''}
              </p>
            )}
          </div>
        ) : (
          <small>Record at least two completed trading days to compare separate periods.</small>
        )}
      </article>
      <Method price={price} report={report} view={view} />
    </>
  )
}
