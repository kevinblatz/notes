/**
 * Stats, Edge (spec 4.1): where is it. One table for the dimension he picks: label, entries,
 * W-L-BE, win rate (a dot with its whisker), average R (a bar from a centre zero), net. Rows
 * sort by how many entries they hold, never by how they did. A dimension where one entry can sit
 * under several rows says so, and the fixed line about luck is always there.
 *
 * The dimension he picks is kept while Stats is open; a row opens its entries in the Log.
 */
import { ChevronDown } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { breakdown, LUCK_LINE, type BreakdownRow, type Figure } from '@shared/trades/stats'
import type { Dimension } from '@shared/trades/types'
import { dimensionName, money, r, type Unit } from '../format'
import { useLensEntries, useQueryContext, useUnit } from '../select'
import { Picker } from '../ui/Picker'
import { cellText, percent, tally } from './figures'
import { openKey } from './open'

export const EDGE_DIMENSIONS: readonly Dimension[] = ['setup', 'confluence', 'session', 'killzone', 'timeframe', 'weekday', 'hour', 'market', 'direction', 'bias', 'account']

/** Kept while the window is open, so coming back from the Log finds the same table. */
let lastDimension: Dimension = 'setup'

/** Win rate as a dot on a 0 to 100 % track, with its range as a whisker. Drawn only from 10. */
function RateMark({ figure }: { figure: Figure }) {
  if (figure.tier === 'few' || figure.value === null) return null
  const x = (rate: number): number => 2 + rate * 56
  return (
    <svg className="edge-mark" width={60} height={12} viewBox="0 0 60 12" aria-hidden="true">
      <line className="edge-track" x1={2} x2={58} y1={6} y2={6} />
      <line className="edge-half" x1={x(0.5)} x2={x(0.5)} y1={3} y2={9} />
      {figure.low !== null && figure.high !== null ? <line className="edge-whisker" x1={x(figure.low)} x2={x(figure.high)} y1={6} y2={6} /> : null}
      <circle className="edge-dot" cx={x(figure.value)} cy={6} r={3} />
    </svg>
  )
}

/** Average R as a bar from a centre zero, to the scale of the largest in the table. Up and right for above zero, left for below. */
function RBar({ figure, scale }: { figure: Figure; scale: number }) {
  if (figure.tier === 'few' || figure.value === null || scale <= 0) return null
  const half = 28
  const length = Math.max(1, (Math.min(Math.abs(figure.value), scale) / scale) * (half - 2))
  const positive = figure.value >= 0
  return (
    <svg className="edge-mark" width={60} height={12} viewBox="0 0 60 12" aria-hidden="true">
      <line className="edge-zero" x1={30} x2={30} y1={1} y2={11} />
      <rect className={`edge-bar is-${figure.value > 0 ? 'gain' : figure.value < 0 ? 'loss' : 'flat'}`} x={positive ? 30 : 30 - length} y={positive ? 3 : 5} width={length} height={4} rx={1} />
    </svg>
  )
}

function Cell({ figure, write }: { figure: Figure; write: (value: number) => string | null }) {
  const { text, tier } = cellText(figure, write)
  return <span className={`num${tier === 'early' ? ' is-muted' : ''}${text === 'too few' || text === '—' ? ' is-few' : ''}`}>{text}</span>
}

function Row({ row, dim, unit, scale }: { row: BreakdownRow; dim: Dimension; unit: Unit; scale: number }) {
  const net = row.net.value !== null && row.net.n > 0 ? money(row.net.value, unit) : null
  return (
    <tr className="edge-row" onClick={() => openKey(dim, row.key)} data-testid="edge-row" data-key={row.key}>
      <th scope="row">
        <button type="button" className="edge-open" title={`${row.label}: open these ${row.entries} in the Log`}>
          {row.label}
        </button>
      </th>
      <td className="num">{row.entries}</td>
      <td className="num edge-tally">{tally(row.wins, row.losses, row.breakevens)}</td>
      <td className="edge-figure">
        <RateMark figure={row.winRate} />
        <Cell figure={row.winRate} write={percent} />
      </td>
      <td className="edge-figure">
        <RBar figure={row.averageR} scale={scale} />
        <Cell figure={row.averageR} write={r} />
      </td>
      {unit === 'money' ? <td className="num is-strong">{net ?? ''}</td> : null}
    </tr>
  )
}

export function EdgePage({ width }: { width: number }) {
  const entries = useLensEntries()
  const ctx = useQueryContext()
  const unit = useUnit()
  const [dim, setDim] = useState<Dimension>(lastDimension)
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const table = useMemo(() => breakdown(entries, dim, ctx), [entries, dim, ctx])
  const scale = useMemo(() => Math.max(0, ...table.rows.filter((row) => row.averageR.tier !== 'few' && row.averageR.value !== null).map((row) => Math.abs(row.averageR.value!))), [table])
  const narrow = width < 560

  const choose = (next: Dimension): void => {
    lastDimension = next
    setDim(next)
  }

  return (
    <section className="stats-section edge" aria-label="Edge" data-testid="stats-edge" data-dim={dim} data-narrow={narrow || undefined}>
      <div className="stats-section-head">
        <h2 className="stats-heading">By</h2>
        <button ref={button} type="button" className="lens-button edge-pick" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="edge-dimension">
          <span className="lens-button-text">{dimensionName(dim)}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        <Picker
          anchor={button.current}
          open={open}
          onClose={() => setOpen(false)}
          label="Break down by"
          options={EDGE_DIMENSIONS.map((item) => ({ id: item, label: dimensionName(item) }))}
          selected={[dim]}
          onChange={(ids) => {
            if (ids[0]) choose(ids[0] as Dimension)
            setOpen(false)
            requestAnimationFrame(() => button.current?.focus())
          }}
        />
      </div>
      {table.rows.length === 0 ? (
        <p className="stats-quiet">Nothing to break down yet.</p>
      ) : (
        <table className="stats-table edge-table" data-testid="edge-table">
          <caption className="sr-only">{`Entries by ${dimensionName(dim).toLowerCase()}, most entries first`}</caption>
          <thead>
            <tr>
              <th scope="col">{dimensionName(dim)}</th>
              <th scope="col" className="num">
                Entries
              </th>
              <th scope="col" className="num edge-tally">
                W L BE
              </th>
              <th scope="col" className="edge-figure">
                Win rate
              </th>
              <th scope="col" className="edge-figure">
                Average R
              </th>
              {unit === 'money' ? (
                <th scope="col" className="num">
                  Net
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <Row key={row.key} row={row} dim={dim} unit={unit} scale={scale} />
            ))}
          </tbody>
        </table>
      )}
      <div className="stats-notes">
        <p>Rows sort by how many entries they hold. Win rate and average R show from 10 trades; from 10 to 29 they are early.</p>
        {table.overlapping ? <p data-testid="edge-overlap">Rows overlap: one entry can sit in several.</p> : null}
        <p data-testid="edge-luck">{LUCK_LINE}</p>
      </div>
    </section>
  )
}
