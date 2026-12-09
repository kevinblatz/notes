/**
 * The session map's chart, drawn the way he marks his own: thin lines across the whole chart for
 * the previous day's high and low and the Asia and London highs and lows, each with its name
 * under the line and its price as a tag on the scale. Candles are hollow when they close up and
 * solid when they close down. Times are Chicago time.
 *
 * It takes five-minute bars and widens them until a candle is at least four pixels, so the whole
 * stretch from the previous day session to now fits the sheet. Colors come from the theme.
 * Nothing animates: it redraws when the data, the size or the theme changes, and under the pointer.
 */
import { useEffect, useMemo, useRef } from 'react'
import { clockLabel, ctParts, MINUTE_MS, weekdayLabel } from '@shared/bias/clock'
import { priceText } from '@shared/bias/lean'
import { widen } from '@shared/bias/levels'
import type { Bar, LevelSet } from '@shared/bias/types'

const SCALE_W = 66
const AXIS_H = 22
const TOP = 16
const PAD_BARS = 4
const MIN_STEP = 4
const WIDTHS_MIN = [5, 15, 30, 60] as const
const TICK_HOURS = [1, 2, 3, 4, 6, 12] as const

interface Model {
  bars: Bar[]
  minutes: number
  min: number
  max: number
}

function modelOf(candles: readonly Bar[], levels: LevelSet | null, plotWidth: number): Model | null {
  if (candles.length === 0) return null
  let bars: Bar[] = [...candles]
  let minutes: number = WIDTHS_MIN[0]
  for (const width of WIDTHS_MIN) {
    minutes = width
    bars = width === 5 ? [...candles] : widen(candles, width)
    if (plotWidth / (bars.length + PAD_BARS) >= MIN_STEP) break
  }
  let min = Infinity
  let max = -Infinity
  for (const bar of bars) {
    if (bar.l < min) min = bar.l
    if (bar.h > max) max = bar.h
  }
  for (const level of levels?.levels ?? []) {
    if (level.price < min) min = level.price
    if (level.price > max) max = level.price
  }
  const room = Math.max((max - min) * 0.07, Math.abs(max) * 0.0004, 0.01)
  return { bars, minutes, min: min - room, max: max + room }
}

/** The index of the bar a moment falls in (the last bar that opened at or before it). */
function indexAt(bars: readonly Bar[], t: number): number {
  let low = 0
  let high = bars.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (bars[middle]!.t <= t) low = middle
    else high = middle - 1
  }
  return low
}

function hourLabel(minutes: number): string {
  const hour = Math.floor(minutes / 60)
  return `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'AM' : 'PM'}`
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function draw(canvas: HTMLCanvasElement, candles: readonly Bar[], levels: LevelSet | null, digits: number, pointer: { x: number; y: number } | null): void {
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  if (width < 40 || height < 40) return
  const ratio = Math.max(1, window.devicePixelRatio || 1)
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)

  const css = getComputedStyle(canvas)
  const tone = (name: string): string => css.getPropertyValue(name).trim() || '#888'
  const ink = tone('--ink')
  const soft = tone('--ink-soft')
  const faint = tone('--ink-faint')
  const hair = tone('--line')
  const ground = tone('--ground')
  const accent = tone('--accent')
  const accentInk = tone('--accent-ink')
  const family = css.getPropertyValue('--font-sans').trim() || 'sans-serif'
  const font = (size: number, weight = 500): string => `${weight} ${size}px ${family}`

  const plotW = width - SCALE_W
  const plotH = height - AXIS_H - TOP
  const model = modelOf(candles, levels, plotW)
  ctx.textBaseline = 'middle'
  if (!model) {
    ctx.fillStyle = faint
    ctx.font = font(12.5)
    ctx.textAlign = 'center'
    ctx.fillText('Waiting for prices', width / 2, height / 2)
    return
  }
  const { bars, min, max } = model
  const step = plotW / (bars.length + PAD_BARS)
  const xOf = (index: number): number => (index + 0.5) * step
  const yOf = (price: number): number => TOP + ((max - price) / (max - min)) * plotH
  const crisp = (value: number): number => Math.round(value) + 0.5

  // The stretches the levels were measured over, as faint bands with their names.
  ctx.font = font(10)
  ctx.textAlign = 'left'
  for (const span of levels?.spans ?? []) {
    if (span.to < bars[0]!.t) continue
    const from = Math.max(0, indexAt(bars, span.from)) * step
    const to = (indexAt(bars, span.to) + 1) * step
    ctx.fillStyle = hair
    ctx.fillRect(from, TOP, Math.max(1, to - from), plotH)
    ctx.fillStyle = faint
    if (to - from > 34) ctx.fillText(span.key === 'previousDay' ? 'Prev day' : span.label, from + 4, TOP + 8)
  }

  // The time axis: round hours, and the start of each trading day (5:00 PM) as a dotted line.
  const hours = (bars.length * model.minutes) / 60
  let every: number = TICK_HOURS[TICK_HOURS.length - 1]!
  for (const choice of TICK_HOURS) {
    if (plotW / (hours / choice) >= 58) {
      every = choice
      break
    }
  }
  ctx.textAlign = 'center'
  let lastTick = -Infinity
  for (let index = 0; index < bars.length; index++) {
    const parts = ctParts(bars[index]!.t)
    const before = index > 0 ? ctParts(bars[index - 1]!.t) : null
    const hour = Math.floor(parts.minutes / 60)
    const newHour = !before || Math.floor(before.minutes / 60) !== hour || before.day !== parts.day
    if (!newHour) continue
    const x = crisp(index * step)
    if (hour === 17 && before) {
      ctx.save()
      ctx.strokeStyle = faint
      ctx.globalAlpha = 0.55
      ctx.setLineDash([2, 3])
      ctx.beginPath()
      ctx.moveTo(x, TOP)
      ctx.lineTo(x, TOP + plotH)
      ctx.stroke()
      ctx.restore()
    }
    if (hour % every !== 0 || x - lastTick < 44 || x < 16 || x > plotW - 14) continue
    lastTick = x
    ctx.fillStyle = faint
    ctx.font = font(10.5)
    ctx.fillText(hour === 0 ? weekdayLabel(parts.day) : hourLabel(parts.minutes), x, TOP + plotH + 11)
  }

  // The frame: the scale's edge and the axis line.
  ctx.strokeStyle = hair
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(crisp(plotW), TOP - 6)
  ctx.lineTo(crisp(plotW), TOP + plotH)
  ctx.moveTo(0, crisp(TOP + plotH))
  ctx.lineTo(width, crisp(TOP + plotH))
  ctx.stroke()

  // Candles: hollow up, solid down.
  const body = Math.max(1, Math.floor(step * 0.68))
  ctx.strokeStyle = ink
  for (let index = 0; index < bars.length; index++) {
    const bar = bars[index]!
    const x = crisp(xOf(index) - 0.5)
    const top = yOf(Math.max(bar.o, bar.c))
    const bottom = yOf(Math.min(bar.o, bar.c))
    ctx.beginPath()
    ctx.moveTo(x, yOf(bar.h))
    ctx.lineTo(x, yOf(bar.l))
    ctx.stroke()
    const left = Math.round(x - body / 2)
    const tall = Math.max(1, Math.round(bottom - top))
    if (bar.c >= bar.o && body >= 3) {
      ctx.fillStyle = ground
      ctx.fillRect(left, Math.round(top), body, tall)
      ctx.strokeRect(left + 0.5, Math.round(top) + 0.5, body - 1, Math.max(1, tall - 1))
    } else {
      ctx.fillStyle = ink
      ctx.fillRect(left, Math.round(top), body, tall)
    }
  }

  // The levels: a thin line across the whole chart, the name under it, the price on the scale.
  const marks = [...(levels?.levels ?? [])].sort((a, b) => b.price - a.price)
  const slots = [0, -1, 1, -2, 2]
  let run = 0
  let lastY = -Infinity
  const tags: Array<{ y: number; text: string; fill: string; color: string }> = []
  for (const level of marks) {
    const y = crisp(yOf(level.price))
    ctx.save()
    ctx.strokeStyle = soft
    ctx.globalAlpha = level.takenAt === null ? 0.9 : 0.5
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(plotW, y)
    ctx.stroke()
    ctx.restore()
    if (level.takenAt !== null && level.takenAt >= bars[0]!.t) {
      // Where it was taken: a small ring on the line.
      ctx.beginPath()
      ctx.arc(xOf(indexAt(bars, level.takenAt)), y, 3, 0, Math.PI * 2)
      ctx.fillStyle = ground
      ctx.fill()
      ctx.strokeStyle = soft
      ctx.stroke()
    }
    // Names that would sit on top of each other step sideways from the middle.
    run = y - lastY < 19 ? run + 1 : 0
    lastY = y
    ctx.font = font(11)
    ctx.textAlign = 'center'
    const name = level.state === 'forming' ? `${level.label} (forming)` : level.label
    const half = ctx.measureText(name).width / 2 + 6
    const x = Math.min(plotW - half, Math.max(half, plotW / 2 + (slots[run % slots.length] ?? 0) * 96))
    ctx.fillStyle = ground
    ctx.globalAlpha = 0.85
    ctx.fillRect(x - half + 2, y + 3, half * 2 - 4, 13)
    ctx.globalAlpha = 1
    ctx.fillStyle = soft
    ctx.fillText(name, x, y + 10)
    tags.push({
      y,
      text: priceText(level.price, digits),
      fill: ink,
      color: ground
    })
  }

  // The last price: a dotted line from the last candle to the scale.
  const final = bars[bars.length - 1]!
  const lastLine = crisp(yOf(final.c))
  ctx.save()
  ctx.strokeStyle = accent
  ctx.setLineDash([1, 3])
  ctx.beginPath()
  ctx.moveTo(xOf(bars.length - 1), lastLine)
  ctx.lineTo(plotW, lastLine)
  ctx.stroke()
  ctx.restore()
  tags.push({ y: lastLine, text: priceText(final.c, digits), fill: accent, color: accentInk })

  // Price tags, pushed apart where they would overlap; the last price is the one in the accent color.
  ctx.font = font(10.5, 600)
  ctx.textAlign = 'center'
  tags.sort((a, b) => a.y - b.y)
  const places = tags.map((tag) => tag.y)
  for (let index = 1; index < places.length; index++) places[index] = Math.max(places[index]!, places[index - 1]! + 15)
  // A stack that ran off the bottom is slid back up.
  for (let index = places.length - 1; index >= 0; index--) {
    const limit = index === places.length - 1 ? TOP + plotH - 8 : places[index + 1]! - 15
    places[index] = Math.min(places[index]!, limit)
  }
  tags.forEach((tag, index) => {
    const y = places[index]!
    ctx.fillStyle = tag.fill
    roundRect(ctx, plotW + 3, y - 7.5, SCALE_W - 6, 15, 3)
    ctx.fill()
    ctx.fillStyle = tag.color
    ctx.fillText(tag.text, plotW + SCALE_W / 2, y + 0.5)
  })

  // Under the pointer: a crosshair and that candle's time and prices.
  if (pointer && pointer.x >= 0 && pointer.x < plotW && pointer.y >= TOP && pointer.y <= TOP + plotH) {
    const index = Math.min(bars.length - 1, Math.max(0, Math.floor(pointer.x / step)))
    const bar = bars[index]!
    const x = crisp(xOf(index) - 0.5)
    const y = crisp(pointer.y)
    ctx.save()
    ctx.strokeStyle = faint
    ctx.setLineDash([3, 3])
    ctx.beginPath()
    ctx.moveTo(x, TOP)
    ctx.lineTo(x, TOP + plotH)
    ctx.moveTo(0, y)
    ctx.lineTo(plotW, y)
    ctx.stroke()
    ctx.restore()
    const price = max - ((pointer.y - TOP) / plotH) * (max - min)
    ctx.fillStyle = soft
    roundRect(ctx, plotW + 3, y - 7.5, SCALE_W - 6, 15, 3)
    ctx.fill()
    ctx.fillStyle = ground
    ctx.fillText(priceText(price, digits), plotW + SCALE_W / 2, y + 0.5)
    const parts = ctParts(bar.t)
    const words = `${weekdayLabel(parts.day)} ${clockLabel(parts.minutes)}   O ${priceText(bar.o, digits)}   H ${priceText(bar.h, digits)}   L ${priceText(bar.l, digits)}   C ${priceText(bar.c, digits)}`
    ctx.font = font(10.5)
    ctx.textAlign = 'left'
    const wide = ctx.measureText(words).width
    ctx.fillStyle = ground
    ctx.globalAlpha = 0.9
    ctx.fillRect(0, 0, Math.min(plotW, wide + 12), TOP - 2)
    ctx.globalAlpha = 1
    ctx.fillStyle = soft
    ctx.fillText(words, 5, (TOP - 2) / 2 + 0.5)
  }
}

export function MapChart({ candles, levels, digits, label }: { candles: readonly Bar[]; levels: LevelSet | null; digits: number; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const frame = useRef(0)
  const latest = useRef({ candles, levels, digits })
  latest.current = { candles, levels, digits }

  const paint = useMemo(
    () => (): void => {
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(() => {
        if (canvas.current) draw(canvas.current, latest.current.candles, latest.current.levels, latest.current.digits, pointer.current)
      })
    },
    []
  )

  useEffect(paint, [paint, candles, levels, digits])

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const sized = new ResizeObserver(paint)
    sized.observe(element)
    // The theme is an attribute of the page: the chart takes its colors again when it changes.
    const themed = new MutationObserver(paint)
    themed.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme']
    })
    return () => {
      sized.disconnect()
      themed.disconnect()
      cancelAnimationFrame(frame.current)
    }
  }, [paint])

  return (
    <canvas
      ref={canvas}
      className="map-chart"
      role="img"
      aria-label={label}
      data-testid="map-chart"
      data-bars={candles.length}
      onPointerMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        pointer.current = {
          x: event.clientX - box.left,
          y: event.clientY - box.top
        }
        paint()
      }}
      onPointerLeave={() => {
        pointer.current = null
        paint()
      }}
    />
  )
}

/** How old a price is, for the line under the chart: "as of 9:31 AM, 11 min ago". */
export function asOf(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / MINUTE_MS))
  const parts = ctParts(at)
  const age = minutes < 1 ? 'just now' : minutes < 90 ? `${minutes} min ago` : minutes < 48 * 60 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} days ago`
  return `as of ${clockLabel(parts.minutes)}, ${age}`
}
