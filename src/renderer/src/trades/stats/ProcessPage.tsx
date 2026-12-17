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
 * Every box, rule answer, row and tell opens its entries in the Log.
 */
import { useMemo } from 'react'
import { processMatrix, ruleTable, tellTable, wentWith, type Figure, type ProcessBox, type WentWithRow } from '@shared/trades/stats'
import { count, money, r, type Unit } from '../format'
import { useLensEntries, useQueryContext, useUnit } from '../select'
import { cellText, leftOutLines, percent } from './figures'
import { openInLog, openKey } from './open'
import { MIN_SAMPLE } from '@shared/sampleSize'

/** "14 · +0.6R", "5 · too few", "0". */
/** An average R in a cell: the value, "too few", or "no R" when none of the trades has one (a bare "—" said nothing). */
function averageRText(figure: Figure): string {
  return figure.n === 0 ? 'no R' : cellText(figure, r).text
}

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
  if (rows.length === 0) return null
  return (
    <section className="stats-section" aria-labelledby="process-rules">
      <h2 className="stats-heading" id="process-rules">
        Each rule
      </h2>
      <table className="stats-table process-rules" data-testid="process-rules">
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
          {rows.map((row) => (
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
      <p className="stats-notes-line">Average R shows once 10 trades are behind it.</p>
    </section>
  )
}

function WentWith({ dim, title }: { dim: 'mistake' | 'state'; title: string }) {
  const entries = useLensEntries()
  const ctx = useQueryContext()
  const rows = useMemo(() => wentWith(entries, dim, ctx), [entries, dim, ctx])
  if (rows.length === 0) return <p className="stats-quiet">No {dim === 'mistake' ? 'mistakes' : 'mind states'} named yet.</p>
  return (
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
        {rows.map((row: WentWithRow) => (
          <tr key={row.key} className="edge-row" onClick={() => openKey(dim, row.key)}>
            <th scope="row">
              <button type="button" className="edge-open" title={`${row.label}: open these ${row.k} in Trades`}>
                {row.label}
              </button>
            </th>
            <td className="num">
              {row.k} of {row.n}
            </td>
            <td className="num">{averageRText(row.with)}</td>
            <td className="num">{nAndR(row.n - row.k, row.without)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Tells({ unit }: { unit: Unit }) {
  const entries = useLensEntries()
  const ctx = useQueryContext()
  const rows = useMemo(() => tellTable(entries, ctx), [entries, ctx])
  if (rows.length === 0) return null
  return (
    <section className="stats-section" aria-labelledby="process-tells">
      <h2 className="stats-heading" id="process-tells">
        Tells <span className="stats-heading-quiet">worked out from the times and sizes, never typed</span>
      </h2>
      <table className="stats-table" data-testid="process-tells">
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
          {rows.map((row) => (
            <tr key={row.tell} className="edge-row" onClick={() => openKey('tell', row.tell)}>
              <th scope="row">
                <button type="button" className="edge-open">
                  {row.label}
                </button>
              </th>
              <td className="num">{row.entries}</td>
              <td className={`num${unit === 'money' ? ' is-strong' : ''}`}>{unit === 'money' ? (row.net.n > 0 && row.net.value !== null ? money(row.net.value) : '') : averageRText(row.averageR)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="stats-notes-line">Rows overlap: one trade can be second of the day and right after a loss.</p>
    </section>
  )
}

export function ProcessPage() {
  const unit = useUnit()
  return (
    <div className="stats-process" data-testid="stats-process">
      <div className="stats-columns">
        <Matrix />
        <Rules />
      </div>
      <section className="stats-section" aria-labelledby="process-went-with">
        <h2 className="stats-heading" id="process-went-with">
          Went with
        </h2>
        <div className="stats-columns">
          <WentWith dim="mistake" title="Mistake" />
          <WentWith dim="state" title="Mind" />
        </div>
        <p className="stats-notes-line">Rows overlap: one trade can sit in several. “With” is the average R of the trades it went with, from 10 trades.</p>
      </section>
      <Tells unit={unit} />
    </div>
  )
}
