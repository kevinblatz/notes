/**
 * The Stats charts: static inline SVG, sized by the width the page measured (one ResizeObserver
 * for all of Stats), coloured only through CSS variables, never animated, drawn by no library.
 *
 *   EquityChart   the running total, stepped, from zero, with the strip of how far it fell beneath
 *   DaysChart     one column per trading day, up and down from zero; a column opens that day in the Log
 *   RChart        one dot per trade in half-R bins, the mean with its range; a dot opens its entry
 *   AccountLine   an account's running net, small, on its card
 *
 * Each chart has a title, and a text alternative (role="img") that says its main reading. Marks
 * that open something are one Tab stop: ← → (and Home / End) move between them, Enter opens.
 * Gain and loss are told apart by position and shape as well as by colour.
 */
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import type { DayPoint, EquitySeries, RDistribution } from '@shared/trades/stats'
import { R_BIN } from '@shared/trades/stats'
import type { DayKey } from '@shared/trades/types'
import { count, day as dayLabel, money, r as rText, rAverage, rToneOf, toneOf, toneOfR, type Unit } from '../format'
import { Signed } from '../ui/Money'
import { binSpan, columnsOf, extentWithZero, linear, niceAxis, pileDots, steppedPath, underwaterPath } from './chartGeometry'

/** A value in the chart's unit: "+$1,880" or "+2.4R". */
export function valueText(value: number, unit: Unit): string {
  return unit === 'r' ? rText(value) : (money(value) ?? '')
}

/** Axis labels: round values in the unit, zero written plainly. */
function tickText(value: number, unit: Unit): string {
  if (value === 0) return unit === 'r' ? '0R' : '$0'
  return valueText(value, unit)
}

/** ← → Home End between the marks of one chart: the chart is one Tab stop. */
function onMarksKey(event: ReactKeyboardEvent<SVGSVGElement>): void {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  const marks = Array.from(event.currentTarget.querySelectorAll<SVGElement>('[data-chart-mark]'))
  const at = marks.indexOf(document.activeElement as SVGElement)
  if (marks.length === 0) return
  event.preventDefault()
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? marks.length - 1 : Math.max(0, Math.min(marks.length - 1, at + (event.key === 'ArrowLeft' ? -1 : 1)))
  for (const [index, mark] of marks.entries()) mark.setAttribute('tabindex', index === next ? '0' : '-1')
  marks[next]!.focus()
}

const openKeys = (run: () => void) => (event: ReactKeyboardEvent): void => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    run()
  }
}

export function ChartFrame({ title, note, children, testId }: { title: string; note?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <figure className="chart" data-testid={testId}>
      <figcaption className="chart-head">
        <h3 className="chart-title">{title}</h3>
        {note ? <span className="chart-note">{note}</span> : null}
      </figcaption>
      {children}
    </figure>
  )
}

/** Said instead of a line through two points. */
export function TooLittle({ children }: { children: ReactNode }) {
  return (
    <p className="chart-few" data-testid="chart-few">
      {children}
    </p>
  )
}

const GUTTER = 58
const LINE_HEIGHT = 150
const STRIP_HEIGHT = 34

export function EquityChart({ series, width, share = null }: { series: EquitySeries; width: number; share?: string | null }) {
  const unit: Unit = series.unit
  const values = series.points.map((point) => point.value)
  const what = unit === 'r' ? 'trades with R' : 'trades with money'
  if (values.length < 2) {
    return (
      <ChartFrame title="Equity" testId="chart-equity">
        <TooLittle>Too few {what} to draw a line yet ({values.length}).</TooLittle>
      </ChartFrame>
    )
  }
  const [low, high] = extentWithZero(values)
  const axis = niceAxis(low, high, 4, unit === 'r' ? 50 : 100)
  const plot = Math.max(80, width - GUTTER - 4)
  const x = linear(0, values.length + 1, GUTTER, GUTTER + plot)
  const y = linear(axis.min, axis.max, LINE_HEIGHT - 6, 8)
  const unders = series.points.map((point) => point.under)
  const deepest = Math.min(0, ...unders)
  const yUnder = linear(deepest === 0 ? -1 : deepest, 0, STRIP_HEIGHT - 2, 2)
  const last = values[values.length - 1]!
  const label = `Equity, stepped by trade over ${count(values.length, 'trade', 'trades')}: from 0 to ${valueText(last, unit)}, highest ${valueText(Math.max(0, ...values), unit)}, deepest fall from a high ${valueText(deepest, unit)}.`
  const end = <Signed tone={share !== null ? 'flat' : unit === 'r' ? toneOfR(last) : toneOf(last)}>{valueText(last, unit)}</Signed>
  return (
    <ChartFrame title="Equity" note={share !== null ? <>{share} · {end}</> : end} testId="chart-equity">
      <svg className="chart-svg" width={width} height={LINE_HEIGHT} viewBox={`0 0 ${width} ${LINE_HEIGHT}`} role="img" aria-label={label}>
        {axis.ticks.map((tick) => (
          <g key={tick}>
            <line className={tick === 0 ? 'chart-zero' : 'chart-grid'} x1={GUTTER} x2={GUTTER + plot} y1={y(tick)} y2={y(tick)} />
            <text className="chart-label" x={GUTTER - 8} y={y(tick)} dy="0.32em" textAnchor="end">
              {tickText(tick, unit)}
            </text>
          </g>
        ))}
        <path className="chart-line" d={steppedPath(values, x, y)} />
      </svg>
      <svg className="chart-svg chart-strip" width={width} height={STRIP_HEIGHT} viewBox={`0 0 ${width} ${STRIP_HEIGHT}`} role="img" aria-label={deepest === 0 ? 'Fall: never below a high.' : `Fall: how far the running total sat under its best after each trade, deepest ${valueText(deepest, unit)}.`}>
        <line className="chart-zero" x1={GUTTER} x2={GUTTER + plot} y1={yUnder(0)} y2={yUnder(0)} />
        <text className="chart-label" x={GUTTER - 8} y={yUnder(0)} dy="0.32em" textAnchor="end">
          Fall
        </text>
        {deepest < 0 ? (
          <>
            <path className="chart-under" d={underwaterPath(unders, x, yUnder)} />
            <text className="chart-label" x={GUTTER - 8} y={STRIP_HEIGHT - 4} textAnchor="end" data-testid="chart-under-deepest">
              {tickText(deepest, unit)}
            </text>
          </>
        ) : null}
      </svg>
    </ChartFrame>
  )
}

const DAYS_HEIGHT = 120

export function DaysChart({ days, unit, width, onOpen }: { days: readonly DayPoint[]; unit: Unit; width: number; onOpen: (day: DayKey) => void }) {
  const shown = days.filter((point) => (unit === 'r' ? point.rTrades > 0 : point.moneyEntries > 0))
  const values = shown.map((point) => (unit === 'r' ? point.r : point.net))
  if (shown.length < 2) {
    return (
      <ChartFrame title="Days" testId="chart-days">
        <TooLittle>Too few days to draw yet ({shown.length}).</TooLittle>
      </ChartFrame>
    )
  }
  // Which way a day went is its money's to say, in $ and in R alike.
  const went = shown.map((point) => (point.moneyEntries > 0 ? point.net : point.r))
  const up = went.filter((value) => value > 0).length
  const down = went.filter((value) => value < 0).length
  const flat = went.length - up - down
  const [low, high] = extentWithZero(values)
  const axis = niceAxis(low, high, 3, unit === 'r' ? 50 : 100)
  const plot = Math.max(80, width - GUTTER - 4)
  const y = linear(axis.min, axis.max, DAYS_HEIGHT - 18, 6)
  const columns = columnsOf(values, plot, y)
  const slot = plot / values.length
  const reading = `${up} up, ${down} down${flat > 0 ? `, ${flat} flat` : ''}`
  return (
    <ChartFrame title="Days" note={`${count(values.length, 'day', 'days')} · ${reading}`} testId="chart-days">
      <svg className="chart-svg" width={width} height={DAYS_HEIGHT} viewBox={`0 0 ${width} ${DAYS_HEIGHT}`} role="group" aria-label={`Net by trading day: ${reading}. Each day opens its trades.`} onKeyDown={onMarksKey}>
        {axis.ticks.map((tick) => (
          <g key={tick}>
            <line className={tick === 0 ? 'chart-zero' : 'chart-grid'} x1={GUTTER} x2={GUTTER + plot} y1={y(tick)} y2={y(tick)} />
            <text className="chart-label" x={GUTTER - 8} y={y(tick)} dy="0.32em" textAnchor="end">
              {tickText(tick, unit)}
            </text>
          </g>
        ))}
        {columns.map((column) => {
          const point = shown[column.index]!
          const name = `${dayLabel(point.day)}: ${valueText(values[column.index]!, unit)}, ${unit === 'r' && point.rTrades < point.trades ? `${point.rTrades} of ${point.trades} trades have R` : count(point.trades, 'trade', 'trades')}`
          const tone = unit === 'r' ? rToneOf({ ...point, netEntries: point.moneyEntries }) : toneOf(point.net)
          return (
            <g
              key={point.day}
              className="chart-hit"
              role="button"
              tabIndex={column.index === 0 ? 0 : -1}
              aria-label={name}
              data-chart-mark
              data-day={point.day}
              data-testid="chart-day"
              onClick={() => onOpen(point.day)}
              onKeyDown={openKeys(() => onOpen(point.day))}
            >
              <title>{name}</title>
              <rect className="chart-hit-area" x={GUTTER + column.index * slot} y={2} width={slot} height={DAYS_HEIGHT - 16} />
              <rect className={`chart-bar is-${tone}`} x={GUTTER + column.x} y={column.y} width={column.width} height={column.height} rx={1} />
            </g>
          )
        })}
        <text className="chart-label" x={GUTTER} y={DAYS_HEIGHT - 2}>
          {dayLabel(shown[0]!.day)}
        </text>
        <text className="chart-label" x={GUTTER + plot} y={DAYS_HEIGHT - 2} textAnchor="end">
          {dayLabel(shown[shown.length - 1]!.day)}
        </text>
      </svg>
    </ChartFrame>
  )
}

const R_HEIGHT = 156
const DOT = 3.5

export function RChart({ dist, width, nameOf, onOpen, share = null }: { dist: RDistribution; width: number; nameOf: (id: string) => string; onOpen: (id: string) => void; share?: string | null }) {
  const { dots, mean } = dist
  if (dots.length === 0) {
    return (
      <ChartFrame title="R distribution" testId="chart-r">
        <TooLittle>No trades with a stop to measure R against yet.</TooLittle>
      </ChartFrame>
    )
  }
  const span = binSpan(dots.map((dot) => dot.bin), R_BIN)
  const plot = Math.max(80, width - 8)
  const left = 4
  const bins = (span.to - span.from) / R_BIN + 1
  const slot = plot / bins
  const pileHeight = R_HEIGHT - 48
  const places = pileDots(dots, span.from, span.to, R_BIN, plot, pileHeight, DOT)
  const edgeX = (value: number): number => left + ((value - span.from) / R_BIN) * slot
  const wholeRs: number[] = []
  for (let value = Math.ceil(span.from / 100) * 100; value <= span.to + R_BIN; value += 100) wholeRs.push(value)
  const step = wholeRs.length > 9 ? 2 : 1
  const showMean = mean.value !== null && mean.tier !== 'few'
  const meanLine = mean.value === null || mean.tier === 'few' ? null : `average ${rAverage(mean.value)}${mean.tier === 'early' ? ', early' : ''}${mean.low !== null && mean.high !== null ? `, about ${rAverage(mean.low)} to ${rAverage(mean.high)}` : ''}`
  const above = dots.filter((dot) => dot.r > 0).length
  const below = dots.filter((dot) => dot.r < 0).length
  return (
    <ChartFrame title="R distribution" note={[share, meanLine].filter(Boolean).join(' · ') || undefined} testId="chart-r">
      <svg className="chart-svg" width={width} height={R_HEIGHT} viewBox={`0 0 ${width} ${R_HEIGHT}`} role="group" aria-label={`R of each trade in half-R bins: ${above} above zero, ${below} below${meanLine ? `; ${meanLine}` : ''}. Each dot opens its trade.`} onKeyDown={onMarksKey}>
        <line className="chart-zero" x1={edgeX(0)} x2={edgeX(0)} y1={4} y2={pileHeight + 2} />
        <line className="chart-axis" x1={left} x2={left + plot} y1={pileHeight + 2} y2={pileHeight + 2} />
        {wholeRs
          .filter((_, index) => index % step === 0)
          .map((value) => (
            <g key={value}>
              <line className="chart-axis" x1={edgeX(value)} x2={edgeX(value)} y1={pileHeight + 2} y2={pileHeight + 6} />
              <text className="chart-label" x={edgeX(value)} y={pileHeight + 18} textAnchor="middle">
                {value === 0 ? '0' : rText(value)}
              </text>
            </g>
          ))}
        {places.map((place) => {
          const dot = dots[place.index]!
          const name = `${rText(dot.r)}, ${nameOf(dot.id)}`
          const kind = dot.r > 0 ? 'gain' : dot.r < 0 ? 'loss' : 'flat'
          return (
            <g
              key={dot.id}
              className="chart-hit"
              role="button"
              tabIndex={place.index === 0 ? 0 : -1}
              aria-label={name}
              data-chart-mark
              data-testid="chart-r-dot"
              onClick={() => onOpen(dot.id)}
              onKeyDown={openKeys(() => onOpen(dot.id))}
            >
              <title>{name}</title>
              <circle className="chart-hit-area" cx={left + place.cx} cy={place.cy} r={DOT + 3} />
              {kind === 'flat' ? (
                // Breakeven: a bar as wide as a dot, thick enough to be seen beside the dots.
                <rect className="chart-dot is-flat" x={left + place.cx - DOT - 1} y={place.cy - 1.5} width={DOT * 2 + 2} height={3} rx={1.5} />
              ) : (
                <circle className={`chart-dot is-${kind}`} cx={left + place.cx} cy={place.cy} r={kind === 'loss' ? DOT - 0.6 : DOT} />
              )}
            </g>
          )
        })}
        {showMean ? (
          <g className="chart-mean" aria-hidden="true">
            {mean.low !== null && mean.high !== null ? <line x1={edgeX(Math.max(span.from, mean.low))} x2={edgeX(Math.min(span.to + R_BIN, mean.high))} y1={R_HEIGHT - 10} y2={R_HEIGHT - 10} /> : null}
            <line className="chart-mean-tick" x1={edgeX(mean.value!)} x2={edgeX(mean.value!)} y1={R_HEIGHT - 16} y2={R_HEIGHT - 4} />
            {(() => {
              // The words go on whichever side of the whisker has room for them.
              const start = edgeX(Math.max(span.from, mean.low ?? mean.value!))
              const end = edgeX(Math.min(span.to + R_BIN, mean.high ?? mean.value!))
              const before = start - left > 130
              return (
                <text className="chart-label" x={before ? start - 8 : end + 8} y={R_HEIGHT - 10} dy="0.32em" textAnchor={before ? 'end' : 'start'}>
                  average and its range
                </text>
              )
            })()}
          </g>
        ) : null}
      </svg>
    </ChartFrame>
  )
}

/** An account's running net by entry, small: no axes, the zero line drawn. */
export function AccountLine({ values, width }: { values: readonly number[]; width: number }) {
  if (values.length < 2) return null
  const height = 36
  const [low, high] = extentWithZero(values)
  const x = linear(0, values.length + 1, 1, width - 1)
  const y = linear(low, high === low ? low + 1 : high, height - 3, 3)
  return (
    <svg className="chart-svg account-line" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <line className="chart-zero" x1={0} x2={width} y1={y(0)} y2={y(0)} />
      <path className="chart-line" d={steppedPath(values, x, y)} />
    </svg>
  )
}
