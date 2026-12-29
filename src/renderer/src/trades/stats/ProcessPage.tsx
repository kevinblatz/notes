/**
 * Stats, Process (spec 4.1): what the plan has to do with the result.
 *
 *   plan against result   the 2 × 2 by its four names; counts only until a box holds 10 and the
 *                         four hold the one minimum (30, shared/sampleSize.ts)
 *   each rule             followed n and average R, not this time n and average R
 *   went with             mistakes and mind states: in k of n, average R with and without.
 *                         Said as "went with", never as a cause.
 *   tells                 worked out, never typed: entries and what they added up to
 *
 * A table lists the rows with 10 trades or more; the others wait behind "Show 25 more". The plan
 * and the rules are here only while he tracks them (useShowRules). How a table is read is on hover
 * of its heading. Every box, rule answer, row and tell opens its entries in the Log.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { processMatrix, ruleTable, tellTable, wentWith, type Figure, type ProcessBox, type WentWithRow } from '@shared/trades/stats'
import { count, rAverage, toneOfR, type Unit } from '../format'
import { useLensEntries, useQueryContext, useShowRules, useUnit } from '../select'
import { Money, Signed } from '../ui/Money'
import { cellText, leftOutLines, percent } from './figures'
import { openInLog, openKey } from './open'
import { MIN_SAMPLE } from '@shared/sampleSize'

/** A row needs this many trades to be listed at once. */
const ROW_NEEDS = 10

/** The rows of a table with enough trades behind them, and the button that shows the rest: "Show 25 more". */
function useRows<T>(rows: readonly T[], tradesOf: (row: T) => number): { shown: readonly T[]; more: ReactNode } {
  const [all, setAll] = useState(false)
  const enough = rows.filter((row) => tradesOf(row) >= ROW_NEEDS)
  const rest = rows.length - enough.length
  return {
    shown: all ? rows : enough,
    more:
      rest === 0 ? null : (
        <p className="stats-more">
          {enough.length === 0 && !all ? <span>None with {ROW_NEEDS} trades yet.</span> : null}
          <button type="button" className="link-button" aria-expanded={all} onClick={() => setAll(!all)} data-testid="process-more">
            {all ? 'Show fewer' : enough.length === 0 ? `Show ${rest}` : `Show ${rest} more`}
          </button>
        </p>
      )
  }
}

/** An average R in a cell: the value, "too few", or "no R" when none of the trades has one (a bare "—" said nothing). */
function averageRText(figure: Figure): string {
  return figure.n === 0 ? 'no R' : cellText(figure, rAverage).text
}

/** The same in the colour of its sign. */
function AverageR({ figure }: { figure: Figure }) {
  const text = averageRText(figure)
  return figure.value === null || figure.tier === 'few' ? <>{text}</> : <Signed tone={toneOfR(figure.value)}>{text}</Signed>
}

/** "14 · +0.6R", "5 · too few", "0". */
function nAndR(n: number, figure: Figure): string {
  if (n === 0) return '0'
  return `${n} · ${averageRText(figure)}`
}

/** Plan and mark, as processMatrix sorts them: a run is in a box by the sign of its money, so 'outcome' could not find it. */
const BOX_FILTERS: Record<ProcessBox['key'], [string, string]> = {
  'followed-won': ['followed', 'up'],
  'followed-lost': ['followed', 'down'],
  'broke-won': ['broke', 'up'],
  'broke-lost': ['broke', 'down']
}

function Matrix() {
  const entries = useLensEntries()
  const ctx = useQueryContext()
  const matrix = useMemo(() => processMatrix(entries, ctx), [entries, ctx])
  const box = (key: ProcessBox['key']): ProcessBox => matrix.boxes.find((item) => item.key === key)!
  const open = (key: ProcessBox['key']): void => {
    const [plan, mark] = BOX_FILTERS[key]
    openInLog([
      { dim: 'plan', values: [plan], not: false },
      { dim: 'mark', values: [mark], not: false }
    ])
  }
  const cell = (key: ProcessBox['key']) => {
    const item = box(key)
    return (
      <button type="button" className={`process-box is-${key}`} onClick={() => open(key)} aria-label={`${item.label}: ${count(item.count, 'trade', 'trades')}${item.share !== null ? `, ${percent(item.share)}` : ''}`} data-testid="process-box" data-key={key} data-count={item.count}>
        <span className="process-count num">{item.count}</span>
        <span className="process-name">{item.label}</span>
        {item.share !== null ? <span className="process-share num">{percent(item.share)}</span> : null}
      </button>
    )
  }
  const allEnough = matrix.boxes.every((item) => item.enough)
  return (
    <section className="stats-section" aria-labelledby="process-matrix">
      <h2 className="stats-heading" id="process-matrix">
        Plan against result
      </h2>
      <div className="process-matrix" role="group" aria-label="Plan against result">
        <span />
        <span className="process-axis">Won</span>
        <span className="process-axis">Lost</span>
        <span className="process-axis is-row">Plan followed</span>
        {cell('followed-won')}
        {cell('followed-lost')}
        <span className="process-axis is-row">Broke a rule</span>
        {cell('broke-won')}
        {cell('broke-lost')}
      </div>
      <div className="stats-notes">
        {allEnough ? null : <p>Counts only: a box shows its share once it holds 10 and the four hold {MIN_SAMPLE} together.</p>}
        {matrix.leftOut.length > 0 ? <p>Left out: {leftOutLines(matrix.leftOut).join(', ')}.</p> : null}
      </div>
    </section>
  )
}

function Rules() {
  const entries = useLensEntries()
  const ctx = useQueryContext()
  const rows = useMemo(() => ruleTable(entries, ctx), [entries, ctx])
  const { shown, more } = useRows(rows, (row) => row.followed.n + row.broken.n)
  if (rows.length === 0) return null
  return (
    <section className="stats-section" aria-labelledby="process-rules">
      <h2 className="stats-heading" id="process-rules" title="How often you followed it, and the average R each way, from 10 trades.">
        Each rule
      </h2>
      <table className="stats-table process-rules" data-testid="process-rules" hidden={shown.length === 0}>
        <thead>
          <tr>
            <th scope="col">Rule</th>
            <th scope="col" className="num">
              Followed
            </th>
            <th scope="col" className="num">
              Not this time
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <tr key={row.ruleId}>
              <th scope="row" className="stats-label">
                {row.text}
              </th>
              <td className="num">
                <button type="button" className="cell-open" disabled={row.followed.n === 0} onClick={() => openKey('rule', `${row.ruleId}:followed`)} aria-label={`${row.text}, followed: ${nAndR(row.followed.n, row.followed.averageR)}`}>
                  {nAndR(row.followed.n, row.followed.averageR)}
                </button>
              </td>
              <td className="num">
                <button type="button" className="cell-open" disabled={row.broken.n === 0} onClick={() => openKey('rule', `${row.ruleId}:broken`)} aria-label={`${row.text}, not this time: ${nAndR(row.broken.n, row.broken.averageR)}`}>
                  {nAndR(row.broken.n, row.broken.averageR)}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {more}
    </section>
  )
}

function WentWith({ dim, title }: { dim: 'mistake' | 'state'; title: string }) {
  const entries = useLensEntries()
  const ctx = useQueryContext()
  const rows = useMemo(() => wentWith(entries, dim, ctx), [entries, dim, ctx])
  const { shown, more } = useRows(rows, (row) => row.k)
  if (rows.length === 0) return <p className="stats-quiet">No {dim === 'mistake' ? 'mistakes' : 'mind states'} named yet.</p>
  return (
    <div>
    <table className="stats-table went-with" data-testid={`went-with-${dim}`}>
      <thead>
        <tr>
          <th scope="col">{title}</th>
          <th scope="col" className="num">
            In
          </th>
          <th scope="col" className="num">
            With
          </th>
          <th scope="col" className="num">
            Without
          </th>
        </tr>
      </thead>
      <tbody>
        {shown.map((row: WentWithRow) => (
          <tr key={row.key} className="edge-row" onClick={() => openKey(dim, row.key)}>
            <th scope="row">
              <button type="button" className="edge-open" title={`${row.label}: open these ${row.k} in Trades`}>
                {row.label}
              </button>
            </th>
            <td className="num">
              {row.k} of {row.n}
            </td>
            <td className="num">
              <AverageR figure={row.with} />
            </td>
            <td className="num">{nAndR(row.n - row.k, row.without)}</td>
          </tr>
        ))}
      </tbody>
    </table>
    {more}
    </div>
  )
}

function Tells({ unit }: { unit: Unit }) {
  const entries = useLensEntries()
  const ctx = useQueryContext()
  const rows = useMemo(() => tellTable(entries, ctx), [entries, ctx])
  const { shown, more } = useRows(rows, (row) => row.trades)
  if (rows.length === 0) return null
  return (
    <section className="stats-section" aria-labelledby="process-tells">
      <h2 className="stats-heading" id="process-tells" title="Worked out from the times and sizes of your trades. One trade can be in several rows: second of the day and right after a loss.">
        Tells
      </h2>
      <table className="stats-table" data-testid="process-tells" hidden={shown.length === 0}>
        <thead>
          <tr>
            <th scope="col">Tell</th>
            <th scope="col" className="num">
              Trades
            </th>
            <th scope="col" className="num">
              {unit === 'money' ? 'Net' : 'Average R'}
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <tr key={row.tell} className="edge-row" onClick={() => openKey('tell', row.tell)}>
              <th scope="row">
                <button type="button" className="edge-open">
                  {row.label}
                </button>
              </th>
              <td className="num">{row.trades}</td>
              <td className="num">{unit === 'money' ? row.net.n > 0 ? <Money cents={row.net.value} size="sm" /> : null : <AverageR figure={row.averageR} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {more}
    </section>
  )
}

export function ProcessPage() {
  const unit = useUnit()
  const showRules = useShowRules()
  return (
    <div className="stats-process" data-testid="stats-process">
      {showRules ? (
        <div className="stats-columns">
          <Matrix />
          <Rules />
        </div>
      ) : null}
      <section className="stats-section" aria-labelledby="process-went-with">
        <h2 className="stats-heading" id="process-went-with" title="The average R of the trades it went with, and of the others, from 10 trades. One trade can be in several rows.">
          Went with
        </h2>
        <div className="stats-columns">
          <WentWith dim="mistake" title="Mistake" />
          <WentWith dim="state" title="Mind" />
        </div>
      </section>
      <Tells unit={unit} />
    </div>
  )
}
