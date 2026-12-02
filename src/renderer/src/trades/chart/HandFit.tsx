/**
 * Set the scales by hand (IMPORT.md 5.2), and Adjust, prefilled from the fit. The picture large in
 * the app's viewer; two horizontal lines he drags onto two price labels, each with a field for
 * its price; two vertical lines onto two time labels, each with a field for its time (typed as the
 * journal reads times: "942", "9:42", "10am"); the chart's clock as a small menu. The day's trades
 * move live as he does it. The arrow keys nudge the line in focus by a pixel (Shift: ten).
 * Done stores a fit by 'hand'; Cancel and Esc change nothing.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { cleanFit, fitByHand, type ChartFit } from '@shared/trades/chart'
import { momentOf, parseClock, zoneOffsetMinutes } from '@shared/trades/time'
import type { DayKey, Shot } from '@shared/trades/types'
import { attachmentUrl } from '@shared/types'
import { useFocusTrap } from '../../components/ui'
import { useEscape } from '../../lib/escape'
import { price as priceText, zoneName } from '../format'
import { useTrades } from '../store'
import { Stage } from '../ui/Stage'
import { setFit } from './actions'
import { chartTime } from './words'
import { Drawing } from './Drawing'
import { usePictureSize } from './TradeChart'
import { drawnOn, useDayMarks } from './useDayMarks'

export interface HandFitProps {
  day: DayKey
  shot: Shot
  onClose: () => void
}

interface Clock {
  key: string
  label: string
  offset: number
}

/** "7391.50", "7,391.5", "7391" in hundredths; null for anything else. */
export function readPrice(text: string): number | null {
  const clean = text.trim().replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null
  return Math.round(Number(clean) * 100)
}

/** A time typed on a clock `offset` minutes ahead of UTC, on the day's date, as a moment. */
export function readMoment(text: string, day: DayKey, offset: number): number | null {
  const minutes = parseClock(text)
  if (minutes === null) return null
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return Date.UTC(y, m - 1, d) + (minutes - offset) * 60000
}

/** The fit his lines and fields make, or null while something is missing or impossible. */
export function handFitOf(
  plot: ChartFit['plot'],
  lines: { y: [number, number]; x: [number, number] },
  texts: { prices: [string, string]; times: [string, string] },
  day: DayKey,
  offset: number
): ChartFit | null {
  const p0 = readPrice(texts.prices[0])
  const p1 = readPrice(texts.prices[1])
  const t0 = readMoment(texts.times[0], day, offset)
  const t1 = readMoment(texts.times[1], day, offset)
  if (p0 === null || p1 === null || t0 === null || t1 === null) return null
  // A higher price must sit higher up, and a later time further right: anything else is a slip.
  if ((p0 - p1) * (lines.y[1] - lines.y[0]) <= 0 || (t1 - t0) * (lines.x[1] - lines.x[0]) <= 0) return null
  return cleanFit(fitByHand(plot, { y0: lines.y[0], p0, y1: lines.y[1], p1 }, { x0: lines.x[0], t0, x1: lines.x[1], t1 }, offset))
}

const UTC = 'UTC'

export function HandFit({ day, shot, onClose }: HandFitProps) {
  const size = usePictureSize(shot)
  if (!size) return null
  return <HandFitPanel day={day} shot={shot} size={size} onClose={onClose} />
}

function HandFitPanel({ day, shot, size, onClose }: HandFitProps & { size: { width: number; height: number } }) {
  const layer = useRef<HTMLDivElement>(null)
  const journalZone = useTrades((s) => s.config.profile.timeZone)
  const marks = useDayMarks(day)
  const fit = shot.chart ?? null
  const plot: ChartFit['plot'] = fit?.plot ?? { x0: 0, y0: 0, x1: size.width, y1: size.height }

  const clocks = useMemo((): Clock[] => {
    const noon = momentOf(day, 12 * 60, journalZone)
    const at = Number.isFinite(noon) ? noon : Date.parse(`${day}T17:00:00Z`)
    const of = (zone: string): number => (zone === UTC ? 0 : zoneOffsetMinutes(at, zone))
    return [
      { key: 'journal', label: `Your journal’s (${zoneName(journalZone)})`, offset: of(journalZone) },
      { key: 'America/Chicago', label: 'Chicago', offset: of('America/Chicago') },
      { key: 'America/New_York', label: 'New York', offset: of('America/New_York') },
      { key: UTC, label: 'UTC', offset: 0 }
    ]
  }, [day, journalZone])

  const [clock, setClock] = useState(() => (fit ? clocks.find((each) => each.offset === fit.offsetMin)?.key ?? 'journal' : 'journal'))
  const offset = clocks.find((each) => each.key === clock)?.offset ?? clocks[0]!.offset
  const [ys, setYs] = useState<[number, number]>(() => (fit ? [fit.price.y0, fit.price.y1] : [plot.y0 + (plot.y1 - plot.y0) * 0.3, plot.y0 + (plot.y1 - plot.y0) * 0.7]))
  const [xs, setXs] = useState<[number, number]>(() => (fit ? [fit.time.x0, fit.time.x1] : [plot.x0 + (plot.x1 - plot.x0) * 0.3, plot.x0 + (plot.x1 - plot.x0) * 0.7]))
  const [prices, setPrices] = useState<[string, string]>(() => (fit ? [priceText(fit.price.p0), priceText(fit.price.p1)] : ['', '']))
  const [times, setTimes] = useState<[string, string]>(() => (fit ? [chartTime(fit.time.t0, fit.offsetMin), chartTime(fit.time.t1, fit.offsetMin)] : ['', '']))

  const draft = useMemo(() => handFitOf(plot, { y: ys, x: xs }, { prices, times }, day, offset), [plot, ys, xs, prices, times, day, offset])
  const drawn = useMemo(() => (draft ? drawnOn(draft, marks) : []), [draft, marks])

  useEscape(true, onClose)
  useFocusTrap(layer, true)
  useEffect(() => {
    layer.current?.querySelector<HTMLElement>('[data-testid="hand-line"]')?.focus({ preventScroll: true })
  }, [])

  const done = async (): Promise<void> => {
    if (!draft) return
    if (await setFit(day, shot.id, draft)) onClose()
  }

  const setY = (index: 0 | 1, y: number): void => setYs((was) => (index === 0 ? [clampTo(y, 0, size.height), was[1]] : [was[0], clampTo(y, 0, size.height)]))
  const setX = (index: 0 | 1, x: number): void => setXs((was) => (index === 0 ? [clampTo(x, 0, size.width), was[1]] : [was[0], clampTo(x, 0, size.width)]))

  const lines: ReactNode = (
    <g className="hf-lines">
      {([0, 1] as const).map((index) => (
        <Line key={`p${index}`} axis="y" at={ys[index]} size={size} name={`Price line ${index + 1}`} badge={String(index + 1)} onMove={(y) => setY(index, y)} />
      ))}
      {([0, 1] as const).map((index) => (
        <Line key={`t${index}`} axis="x" at={xs[index]} size={size} name={`Time line ${index === 0 ? 'A' : 'B'}`} badge={index === 0 ? 'A' : 'B'} onMove={(x) => setX(index, x)} />
      ))}
    </g>
  )
  const whole = { x: 0, y: 0, width: size.width, height: size.height }
  const status = draft
    ? marks.length > 0
      ? `${drawn.length} of ${marks.length} ${marks.length === 1 ? 'trade' : 'trades'} on this chart`
      : 'The scales are set'
    : 'Put each line on a label and type what the label says'

  return (
    <div ref={layer} className="hf-layer" role="dialog" aria-modal="true" aria-label="Set the chart’s scales by hand" data-overlay data-testid="hand-fit">
      <div className="hf-stage">
        <Stage label="The day’s chart, with the lines to set its scales" size={size} pictureKey={shot.id} fullWindow={false} testId="hand-stage">
          {draft ? (
            <Drawing shot={{ ...shot, chart: draft }} size={size} crop={whole} view="day" trades={drawn} label="The day’s trades on the chart" testId="hand-drawing">
              {lines}
            </Drawing>
          ) : (
            <svg className="tc tc-day" viewBox={`0 0 ${size.width} ${size.height}`} role="img" aria-label="The day’s chart">
              <image href={attachmentUrl(shot.attachmentId, 'full')} x={0} y={0} width={size.width} height={size.height} preserveAspectRatio="none" />
              {lines}
            </svg>
          )}
        </Stage>
      </div>
      <aside className="hf-panel">
        <h1 className="hf-title">{fit ? 'Adjust the chart’s scales' : 'Set the scales by hand'}</h1>
        <p className="hf-how">Drag each line onto a label of the chart and type what that label says. The arrow keys move the line in focus by a pixel, Shift by ten.</p>
        <fieldset className="hf-group">
          <legend>Prices</legend>
          {([0, 1] as const).map((index) => (
            <label key={index} className="hf-field">
              <span className="hf-badge">{index + 1}</span>
              <input
                className="hf-input num"
                inputMode="decimal"
                placeholder={index === 0 ? '7420.00' : '7380.00'}
                value={prices[index]}
                aria-label={`Price at line ${index + 1}`}
                aria-invalid={prices[index].trim() !== '' && readPrice(prices[index]) === null}
                data-testid="hand-price"
                onChange={(event) => {
                  const text = event.target.value
                  setPrices((was) => (index === 0 ? [text, was[1]] : [was[0], text]))
                }}
              />
            </label>
          ))}
        </fieldset>
        <fieldset className="hf-group">
          <legend>Times</legend>
          {([0, 1] as const).map((index) => (
            <label key={index} className="hf-field">
              <span className="hf-badge">{index === 0 ? 'A' : 'B'}</span>
              <input
                className="hf-input num"
                placeholder={index === 0 ? '8:30' : '10:00'}
                value={times[index]}
                aria-label={`Time at line ${index === 0 ? 'A' : 'B'}`}
                aria-invalid={times[index].trim() !== '' && parseClock(times[index]) === null}
                data-testid="hand-time"
                onChange={(event) => {
                  const text = event.target.value
                  setTimes((was) => (index === 0 ? [text, was[1]] : [was[0], text]))
                }}
              />
            </label>
          ))}
        </fieldset>
        <label className="hf-clock">
          <span>The chart’s clock</span>
          <select className="hf-select" value={clock} onChange={(event) => setClock(event.target.value)} data-testid="hand-clock">
            {clocks.map((each) => (
              <option key={each.key} value={each.key}>
                {each.label}
              </option>
            ))}
          </select>
        </label>
        <p className={`hf-status${draft ? ' is-set' : ''}`} role="status" data-testid="hand-status">
          {status}
        </p>
        <footer className="hf-foot">
          <button type="button" className="ghost-button" data-testid="hand-cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary-button" data-testid="hand-done" disabled={!draft} onClick={() => void done()}>
            Done
          </button>
        </footer>
      </aside>
    </div>
  )
}

const clampTo = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value))

/** One line he moves: dragged, or nudged with the arrow keys. In picture pixels. */
function Line({ axis, at, size, name, badge, onMove }: { axis: 'x' | 'y'; at: number; size: { width: number; height: number }; name: string; badge: string; onMove: (at: number) => void }) {
  const drag = useRef<{ id: number } | null>(null)
  const horizontal = axis === 'y'
  const pointAt = (event: ReactPointerEvent<SVGGElement>): number | null => {
    const svg = event.currentTarget.ownerSVGElement
    if (!svg) return null
    const box = svg.getBoundingClientRect()
    if (!(box.width > 0 && box.height > 0)) return null
    return horizontal ? ((event.clientY - box.top) / box.height) * size.height : ((event.clientX - box.left) / box.width) * size.width
  }
  const onKeyDown = (event: ReactKeyboardEvent<SVGGElement>): void => {
    const step = event.shiftKey ? 10 : 1
    const keys: Record<string, number> = horizontal ? { ArrowUp: -step, ArrowDown: step } : { ArrowLeft: -step, ArrowRight: step }
    const move = keys[event.key]
    if (move === undefined) return
    event.preventDefault()
    event.stopPropagation()
    onMove(at + move)
  }
  // Sized from the picture so the grips stay findable on a large screenshot.
  const unit = Math.max(size.width, size.height) / 900
  const hit = 7 * unit
  const grip = horizontal ? { x: 14 * unit, y: at } : { x: at, y: 14 * unit }
  return (
    <g
      className={`hf-line is-${horizontal ? 'price' : 'time'}`}
      tabIndex={0}
      role="slider"
      aria-label={name}
      aria-orientation={horizontal ? 'vertical' : 'horizontal'}
      aria-valuemin={0}
      aria-valuemax={horizontal ? size.height : size.width}
      aria-valuenow={Math.round(at * 10) / 10}
      aria-valuetext={`${horizontal ? 'row' : 'column'} ${Math.round(at)}`}
      data-testid="hand-line"
      data-axis={axis}
      data-at={at.toFixed(3)}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { id: event.pointerId }
      }}
      onPointerMove={(event) => {
        if (!drag.current || drag.current.id !== event.pointerId) return
        event.stopPropagation()
        const next = pointAt(event)
        if (next !== null) onMove(next)
      }}
      onPointerUp={() => {
        drag.current = null
      }}
      onPointerCancel={() => {
        drag.current = null
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {horizontal ? (
        <>
          <rect className="hf-hit" x={0} width={size.width} y={at - hit} height={hit * 2} />
          <line className="tc-halo" x1={0} x2={size.width} y1={at} y2={at} />
          <line className="hf-rule" x1={0} x2={size.width} y1={at} y2={at} />
        </>
      ) : (
        <>
          <rect className="hf-hit" y={0} height={size.height} x={at - hit} width={hit * 2} />
          <line className="tc-halo" y1={0} y2={size.height} x1={at} x2={at} />
          <line className="hf-rule" y1={0} y2={size.height} x1={at} x2={at} />
        </>
      )}
      <g transform={`translate(${grip.x} ${grip.y})`} className="hf-grip">
        <circle r={9 * unit} />
        <text dy="0.35em" style={{ fontSize: 11 * unit }}>
          {badge}
        </text>
      </g>
    </g>
  )
}
