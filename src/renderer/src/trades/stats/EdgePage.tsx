/**
 * Stats, Edge (spec 4.1, DAY.md 5.8): where is it. "Break my results down by" a cut he picks
 * (a session, a setup, confluences together …), and one table: each row is the trades that share
 * it and what they made. Tag, trades, wins and losses, win rate (a dot with its whisker), what
 * they made, the average (a bar from a centre zero). Rows sort by how many trades they hold,
 * never by how they did. A cut where one trade can sit under several rows says so, and the fixed
 * line about luck is always there; how the rows are ordered and from when a figure shows is on hover
 * of the heading. A cut with nothing to show yet says what to do instead.
 *
 * The cut he picks is kept while the window is open; a row opens its trades in the list.
 */
import { ChevronDown } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { cutBreakdown, cutFilters, LUCK_LINE, type BreakdownRow, type Cut, type Figure } from '@shared/trades/stats'
import { MIN_SAMPLE } from '@shared/sampleSize'
import { count, money, rAverage, shortTally, toneOf, toneOfR, type Tone, type Unit } from '../format'
import { useLensEntries, useQueryContext, useShowRules, useUnit } from '../select'
import { Money, Signed } from '../ui/Money'
import { CutPicker } from './CutPicker'
import { atLeastText, CUT_LEAD, CUT_LINE, cutGroups, cutName, emptyText, firstCut, offersCut } from './cuts'
import { cellText, meanCents, percent, rateRange } from './figures'
import { openInLog } from './open'

/** The cut he picked, kept while the window is open, so coming back from the list finds the same table. Null: not picked yet. */
let lastCut: Cut | null = null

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

/** An average as a bar from a centre zero, to the scale of the largest in the table. Right for above zero, left for below. */
function AverageBar({ figure, scale }: { figure: Figure; scale: number }) {
  if (figure.tier === 'few' || figure.value === null || scale <= 0) return null
  const half = 28
  const length = Math.max(1, (Math.min(Math.abs(figure.value), scale) / scale) * (half - 2))
  const positive = figure.value >= 0
  return (
    <svg className="edge-mark" width={60} height={12} viewBox="0 0 60 12" aria-hidden="true">
      <line className="edge-zero" x1={30} x2={30} y1={1} y2={11} />
      <rect className={`edge-bar is-${figure.value > 0 ? 'gain' : figure.value < 0 ? 'loss' : 'flat'}`} x={positive ? 30 : 30 - length} y={4} width={length} height={4} rx={1} />
    </svg>
  )
}

/**
 * A figure in a cell. Under 10 it is not shown: the win rate says "too few", and the averages
 * beside it (`quiet`) a dash with the same words on hover, so a row does not say it three times.
 */
function Cell({ figure, write, title, quiet = false, toned }: { figure: Figure; write: (value: number) => string | null; title?: string | null; quiet?: boolean; toned?: (value: number) => Tone }) {
  const { text, tier } = cellText(figure, write)
  const few = text === 'too few'
  return (
    <span className={`num${tier === 'early' ? ' is-muted' : ''}${few || text === '—' ? ' is-few' : ''}`} title={few && quiet ? 'Too few trades to say' : title ?? undefined}>
      {few && quiet ? '—' : toned && figure.value !== null && !few ? <Signed tone={toned(figure.value)}>{text}</Signed> : text}
    </span>
  )
}

/** The largest average in the table, for the bars' scale. */
const scaleOf = (rows: readonly BreakdownRow[], pick: (row: BreakdownRow) => Figure): number =>
  Math.max(0, ...rows.map(pick).filter((figure) => figure.tier !== 'few' && figure.value !== null).map((figure) => Math.abs(figure.value!)))

function Row({ row, cut, unit, scale, withR }: { row: BreakdownRow; cut: Cut; unit: Unit; scale: number; withR: boolean }) {
  const open = (): void => openInLog(cutFilters(cut, row.key))
  return (
    <tr className="edge-row" onClick={open} data-testid="edge-row" data-key={row.key} data-trades={row.trades}>
      <th scope="row">
        <button type="button" className="edge-open" title={`${row.label}: open ${row.trades === 1 ? 'this trade' : `these ${row.trades} trades`} in Trades`}>
          {row.label}
        </button>
      </th>
      <td className="num" data-testid="edge-trades">
        {row.trades}
      </td>
      <td className="num edge-tally" data-testid="edge-tally">
        {shortTally(row)}
      </td>
      <td className="edge-figure" data-testid="edge-rate">
        <RateMark figure={row.winRate} />
        <Cell figure={row.winRate} write={percent} title={rateRange(row.winRate)} />
      </td>
      {unit === 'money' ? (
        <td className="num edge-made" data-testid="edge-made">
          {row.net.value !== null && row.net.n > 0 ? <Money cents={row.net.value} size="sm" /> : null}
        </td>
      ) : null}
      <td className="edge-figure edge-average" data-testid="edge-average">
        <AverageBar figure={unit === 'money' ? row.average : row.averageR} scale={scale} />
        {unit === 'money' ? <Cell figure={row.average} write={(cents) => money(meanCents(cents))} toned={toneOf} quiet /> : <Cell figure={row.averageR} write={rAverage} toned={toneOfR} quiet />}
      </td>
      {withR ? (
        <td className="edge-figure edge-r" data-testid="edge-average-r">
          <Cell figure={row.averageR} write={rAverage} toned={toneOfR} quiet />
        </td>
      ) : null}
    </tr>
  )
}

export function EdgePage({ width }: { width: number }) {
  const entries = useLensEntries()
  const ctx = useQueryContext()
  const unit = useUnit()
  const showRules = useShowRules()
  const [picked, setPicked] = useState<Cut | null>(lastCut)
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const first = useMemo(() => firstCut(entries), [entries])
  const cut = picked !== null && offersCut(picked, showRules) ? picked : first
  const groups = useMemo(() => cutGroups(showRules), [showRules])
  const table = useMemo(() => cutBreakdown(entries, cut, ctx), [entries, cut, ctx])
  const scale = useMemo(() => scaleOf(table.rows, (row) => (unit === 'money' ? row.average : row.averageR)), [table, unit])
  const narrow = width < 560
  // With room, and in dollars, the average R keeps its own column beside the average in money.
  const withR = unit === 'money' && width >= 760 && table.rows.some((row) => row.averageR.n > 0)
  const name = cutName(cut)
  const quiet = emptyText(table)
  const least = atLeastText(table)
  const help = [
    CUT_LINE,
    table.order === 'clock' ? (cut === 'hour' ? 'In the order of the clock.' : 'In the order of the week.') : 'Most trades first.',
    `Averages show from 10 trades (early until 30), the win rate from ${MIN_SAMPLE}.`,
    table.overlapping ? 'One trade can sit in several rows, so they do not add up to the total.' : ''
  ]
    .filter(Boolean)
    .join(' ')

  const choose = (next: Cut): void => {
    lastCut = next
    setPicked(next)
    setOpen(false)
    requestAnimationFrame(() => button.current?.focus())
  }

  return (
    <section className="stats-section edge" aria-label="Edge" data-testid="stats-edge" data-dim={cut} data-narrow={narrow || undefined}>
      <div className="edge-head">
        <div className="stats-section-head edge-ask">
          <h2 className="stats-heading" id="edge-lead" title={quiet === null ? help : undefined}>
            {CUT_LEAD}
          </h2>
          <button
            ref={button}
            type="button"
            className="lens-button edge-pick"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-label={`${CUT_LEAD}: ${name}`}
            onClick={() => setOpen(!open)}
            data-testid="edge-dimension"
          >
            <span className="lens-button-text">{name}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>
          <CutPicker anchor={button.current} open={open} onClose={() => setOpen(false)} groups={groups} selected={cut} onPick={choose} />
        </div>
      </div>
      {quiet !== null ? (
        <p className="edge-empty" data-testid="edge-empty" data-empty={table.empty ?? undefined}>
          {quiet}
        </p>
      ) : (
        <>
          <table className="stats-table edge-table" data-testid="edge-table">
            <caption className="sr-only">{`My results by ${name.toLowerCase()}: ${count(table.rows.length, 'row', 'rows')}${table.order === 'count' ? ', most trades first' : ''}`}</caption>
            <thead>
              <tr>
                <th scope="col">{name}</th>
                <th scope="col" className="num">
                  Trades
                </th>
                <th scope="col" className="num edge-tally">
                  Won, lost
                </th>
                <th scope="col" className="edge-figure">
                  Win rate
                </th>
                {unit === 'money' ? (
                  <th scope="col" className="num edge-made">
                    Made
                  </th>
                ) : null}
                <th scope="col" className="edge-figure edge-average">
                  {unit === 'money' ? 'Average' : 'Average R'}
                </th>
                {withR ? (
                  <th scope="col" className="edge-figure edge-r">
                    Average R
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <Row key={row.key} row={row} cut={cut} unit={unit} scale={scale} withR={withR} />
              ))}
            </tbody>
          </table>
          <div className="stats-notes">
            {least !== null ? <p data-testid="edge-at-least">{least}</p> : null}
            <p data-testid="edge-luck">{LUCK_LINE}</p>
          </div>
        </>
      )}
    </section>
  )
}
