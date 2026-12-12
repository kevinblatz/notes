import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import {
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type IPrimitivePaneView,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
  type SeriesMarker
} from 'lightweight-charts'
import { LocateFixed, Maximize2, ZoomIn, ZoomOut } from 'lucide-react'
import {
  ct,
  calendarSpan,
  dateLabel,
  dayMs,
  hour,
  frameLabel,
  price,
  structure,
  type DisplayBar,
  type Gap,
  type Level
} from './timeline'

export type Point = { time: number; price: number }
export type Drawing = { kind: 'ray' | 'level'; from: Point } | { kind: 'box' | 'segment'; from: Point; to: Point }
export type Layers = { gaps: boolean; events: boolean; levels: boolean; vwap: boolean; volume: boolean }
export type Tool = 'move' | 'ray' | 'box' | 'segment' | 'level' | 'target' | 'stop' | 'trigger'
export type CrossSync = Record<string, ((point?: Point) => void) | undefined>
type Overlay = { drawings: Drawing[]; gaps: Gap[]; levels: Level[]; anchor?: Point; tool: Tool }
type Props = {
  series: DisplayBar[]
  ms: number
  other: boolean
  sync: RefObject<CrossSync>
  layers: Layers
  drawings: Drawing[]
  levels: Level[]
  pins: { time: number; text: string; up: boolean; color?: string }[]
  tool: Tool
  anchor?: Point
  onPick: (point: Point) => void
  tick: number
  symbol: string
  blind: boolean
  source: number
  focus?: { first: number; last: number }
}
const down = '#d44950',
  up = '#008370'
const stamp = (ms: number) => Math.floor(ms / 1000) as UTCTimestamp
function nearest(bars: DisplayBar[], time: number) {
  let l = 0,
    r = bars.length
  while (l < r) {
    const mid = (l + r) >>> 1
    if (bars[mid]!.time > time) r = mid
    else l = mid + 1
  }
  return bars[l - 1]
}

// A native pane primitive keeps drawings tied to time and price while the
// user pans, scales either axis or changes resolution. It never handles input.
function sessionLabel(b: DisplayBar, hidden: boolean) {
  if (!hidden) return dateLabel(b.from + 7 * hour)
  return b.ago ? 'D−' + b.ago : 'Replay'
}
function installInk(chart: IChartApi, candles: ISeriesApi<'Candlestick'>, props: RefObject<Props>) {
  let refresh = () => {}
  let ink: Overlay = { drawings: [], levels: [], gaps: [], tool: 'move' }
  let bars: DisplayBar[] = []
  let breaks: { time: number; name: string; active: boolean }[] = []
  let masked = true
  let hover: Point | undefined
  const brush: IPrimitivePaneView = {
    renderer: () => ({
      draw(target) {
        target.useMediaCoordinateSpace(({ context: g, mediaSize: { width, height } }) => {
          const x = (t: number) => {
            const b = nearest(bars, t)
            return b ? chart.timeScale().timeToCoordinate(stamp(b.time)) : null
          }
          const y = (p: number) => candles.priceToCoordinate(p)
          g.save()
          g.font = '500 11px system-ui'
          g.lineWidth = 1
          const box = (start: number, low: number, end: number, high: number, color: string, label = '') => {
            const a = x(start),
              b = x(end),
              c = y(low),
              d = y(high)
            if (a === null || b === null || c === null || d === null) return
            const z = label ? width : b
            g.strokeStyle = color + '94'
            g.fillStyle = color + '19'
            g.fillRect(a, c, z - a, d - c)
            g.strokeRect(a, c, z - a, d - c)
            if (label && Math.abs(c - d) > 14) {
              g.fillStyle = color
              g.fillText(label, Math.max(4, a + 6), Math.min(c, d) + 12)
            }
          }
          for (const gap of ink.gaps) box(gap.start, gap.low, gap.end, gap.high, gap.up ? up : down, 'FVG')
          function line(a: number, b: number, c: number, d: number, color: string, dash: number[] = []) {
            g.beginPath()
            g.setLineDash(dash)
            g.strokeStyle = color
            g.moveTo(a, b)
            g.lineTo(c, d)
            g.stroke()
            g.setLineDash([])
          }
          const offset = chart.timeScale().options().barSpacing / 2
          let edge = width
          for (let i = breaks.length - 1; i >= 0; i--) {
            const boundary = breaks[i]!
            const at = chart.timeScale().timeToCoordinate(stamp(boundary.time))
            if (at === null || at > width + offset) continue
            if (at < -offset) continue
            const left = Math.max(0, at - offset)
            const label = boundary.name
            const w = g.measureText(label).width + 12
            if (left + w > edge + 1) continue
            line(left, 0, left, height, boundary.active ? '#40968d' : '#a7bbc4', [4, 4])
            g.fillStyle = boundary.active ? '#def4ee' : '#edf2f6'
            g.fillRect(left + 1, 0, w, 19)
            g.fillStyle = boundary.active ? '#006653' : '#496370'
            g.fillText(label, left + 7, 13)
            edge = left - 4
            if (!left) break
          }
          const labels: { y: number; text: string; color: string }[] = []
          for (const level of ink.levels) {
            const h = y(level.price)
            if (h === null || h < 0 || h > height) continue
            line(0, h, width, h, level.color + 'a8', [4, 4])
            const found = labels.find((item) => Math.abs(h - item.y) < 15)
            if (!found) labels.push({ y: h, text: level.name + ' ' + price(level.price), color: level.color })
            else if (Math.abs(h - found.y) < 0.6) found.text = level.name + ' · ' + found.text
          }
          for (const { y: yy, text, color } of labels) {
            const h = Math.max(8, Math.min(height - 8, yy))
            const w = g.measureText(text).width + 8
            g.fillStyle = '#ffffffe8'
            g.fillRect(width - w - 3, h - 8, w, 16)
            g.fillStyle = color
            g.fillText(text, width - w + 1, h + 4)
          }
          const drawings = [...ink.drawings]
          if (ink.anchor && hover && (ink.tool === 'box' || ink.tool === 'segment'))
            drawings.push({ kind: ink.tool, from: ink.anchor, to: hover })
          for (const shape of drawings) {
            const a = x(shape.from.time),
              c = y(shape.from.price)
            if (a === null || c === null) continue
            if (shape.kind === 'box') box(shape.from.time, shape.from.price, shape.to.time, shape.to.price, '#435dbc')
            else if (shape.kind === 'segment') {
              const b = x(shape.to.time),
                d = y(shape.to.price)
              if (b !== null && d !== null) line(a, c, b, d, '#394cb8')
            } else {
              line(shape.kind === 'level' ? 0 : a, c, width, c, '#394cb8')
              g.fillStyle = '#394cb8'
              g.fillText(price(shape.from.price), Math.max(6, a + 2), c - 5)
            }
          }
          if (ink.anchor) {
            const a = x(ink.anchor.time),
              c = y(ink.anchor.price)
            if (a !== null && c !== null) {
              g.beginPath()
              g.arc(a, c, 3, 0, 2 * Math.PI)
              g.fillStyle = '#394cb8'
              g.fill()
            }
          }
          g.restore()
        })
      }
    })
  }
  const views = [brush]
  candles.attachPrimitive({
    attached(p) {
      refresh = p.requestUpdate
    },
    paneViews: () => views
  })
  return {
    set(next: Overlay, data: DisplayBar[]) {
      if (data !== bars || masked !== props.current.blind) {
        masked = props.current.blind
        breaks = []
        for (let i = 0; i < data.length; i++) {
          const b = data[i]!,
            previous = data[i - 1]
          if (!previous || b.ago !== previous.ago) {
            const label = masked ? sessionLabel(b, true) : sessionLabel(b, false) + (props.current.ms < dayMs ? ' session' : '')
            breaks.push({ time: b.time, name: label, active: b.session })
          } else if (b.cashOpen && props.current.ms <= 30 * 60000) {
            breaks.push({ time: b.time, name: '08:30 open', active: b.session })
          } else if (b.from > previous.through) breaks.push({ time: b.time, name: 'Gap', active: false })
        }
        bars = data
      }
      ink = next
      refresh()
    },
    point(p?: Point) {
      hover = p
      if (ink.anchor) refresh()
    }
  }
}

function attach(element: HTMLDivElement, props: RefObject<Props>, select: (bar: DisplayBar | undefined) => void) {
  const label = (time: Time) => {
    const ms = Number(time) * 1000
    const b = nearest(props.current.series, ms)
    if (props.current.ms === dayMs && b) return sessionLabel(b, props.current.blind)
    return ct(ms, props.current.ms < 60_000)
  }
  const chart = createChart(element, {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: '#ffffff' },
      textColor: '#63747a',
      attributionLogo: true,
      fontSize: 11,
      fontFamily: 'system-ui'
    },
    grid: { vertLines: { color: '#edf1f3' }, horzLines: { color: '#eff3f4' } },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: '#92a1a8', labelBackgroundColor: '#314b50' },
      horzLine: { color: '#92a1a8', labelBackgroundColor: '#314b50' }
    },
    localization: {
      locale: 'en-US',
      timeFormatter: (time: Time) => {
        const b = nearest(props.current.series, Number(time) * 1000)
        return b
          ? (props.current.blind ? sessionLabel(b, true) : dateLabel(b.from)) +
              ' · ' +
              ct(b.from, props.current.ms < 60000) +
              ' CT'
          : label(time)
      }
    },
    timeScale: {
      lockVisibleTimeRangeOnResize: true,
      timeVisible: true,
      secondsVisible: true,
      borderColor: '#e1e8e8',
      tickMarkFormatter: label,
      rightOffset: 5,
      barSpacing: 8,
      minBarSpacing: 0.3
    },
    rightPriceScale: { borderColor: '#e1e8e8', scaleMargins: { top: 0.13, bottom: 0.2 } }
  })
  const candles = chart.addSeries(CandlestickSeries, {
    borderVisible: false,
    upColor: up,
    downColor: down,
    wickDownColor: down,
    wickUpColor: up,
    priceLineStyle: LineStyle.Dotted
  })
  const volume = chart.addSeries(HistogramSeries, {
    priceScaleId: 'volume',
    lastValueVisible: false,
    priceLineVisible: false,
    priceFormat: { type: 'volume' }
  })
  volume.priceScale().applyOptions({ scaleMargins: { top: 0.85, bottom: 0.01 } })
  const vwap = chart.addSeries(LineSeries, {
    color: '#a16d15',
    lineWidth: 2,
    lastValueVisible: false,
    priceLineVisible: false,
    crosshairMarkerVisible: false
  })
  const markers = createSeriesMarkers(candles, [])
  const ink = installInk(chart, candles, props)
  let interacting = false
  const sibling = props.current.other ? 'main' : 'higher'
  const key = props.current.other ? 'higher' : 'main'
  const bus = props.current.sync.current
  function point(event: MouseEventParams) {
    if (!event.point) return
    const p = candles.coordinateToPrice(event.point.y)
    const { series, tick } = props.current
    const time = event.time === undefined ? series.at((event.logical ?? 0) < 0 ? 0 : -1)?.time : Number(event.time) * 1000
    if (p === null || !Number.isFinite(p) || time === undefined) return
    const rounded = tick > 0 ? Math.round(p / tick) * tick : p
    return { time: nearest(series, time)?.from ?? time, price: Number(rounded.toFixed(8)) }
  }
  chart.subscribeClick((event) => {
    const picked = point(event)
    if (picked) props.current.onPick(picked)
  })
  chart.subscribeCrosshairMove((event) => {
    if (interacting) return
    const picked = point(event)
    ink.point(picked)
    select(picked ? nearest(props.current.series, picked.time) : undefined)
    bus[sibling]?.(picked)
  })
  bus[key] = (picked) => {
    interacting = true
    try {
      const b = picked ? nearest(props.current.series, picked.time) : undefined
      // On mount, during a timeframe switch or when panned beyond the series,
      // the other pane can have data but no visible price scale yet. A synthetic
      // crosshair requires both a first visible price and a mapped time point.
      if (
        b &&
        picked &&
        candles.priceToCoordinate(picked.price) !== null &&
        chart.timeScale().timeToCoordinate(stamp(b.time)) !== null
      ) {
        select(b)
        chart.setCrosshairPosition(picked.price, stamp(b.time), candles)
      } else {
        select(undefined)
        chart.clearCrosshairPosition()
      }
    } finally {
      interacting = false
    }
  }
  let first = true
  let last: DisplayBar | undefined
  const home = () => {
    const count = Math.max(
      12,
      Math.min(props.current.series.length, Math.max(32, element.clientWidth / (props.current.other ? 7 : 11)))
    )
    const right = props.current.series.length + Math.ceil(count * 0.09)
    chart.priceScale('right').applyOptions({ autoScale: true })
    chart.timeScale().setVisibleLogicalRange({ from: right - count - 1, to: right })
  }
  return {
    update(series: DisplayBar[], layers: Layers, tick: number) {
      const different = !last || last.time !== series.at(-1)?.time || last.close !== series.at(-1)?.close
      const format = Math.max(
        2,
        Math.max(
          ...series.slice(-100).map((b) =>
            Math.max(
              ...[b.open, b.close, b.high, b.low, tick].map((p) => {
                const fraction = p.toFixed(8).replace(/0+$/, '').split('.')[1]
                return fraction?.length ?? 0
              })
            )
          )
        )
      )
      const move = chart.timeScale().scrollPosition()
      candles.applyOptions({ priceFormat: { type: 'price', minMove: 10 ** -format, precision: format } })
      candles.setData(series.map((b) => ({ time: stamp(b.time), open: b.open, high: b.high, low: b.low, close: b.close })))
      volume.setData(
        layers.volume
          ? series
              .filter((b) => b.volume !== null)
              .map((b) => ({ time: stamp(b.time), value: b.volume!, color: b.close >= b.open ? '#8bd5c4' : '#f2adb0' }))
          : []
      )
      vwap.setData(layers.vwap ? series.filter((b) => b.vwap !== null).map((b) => ({ time: stamp(b.time), value: b.vwap! })) : [])
      if (first) home()
      else if (different && move >= -1) chart.timeScale().scrollToPosition(Math.max(3, move), false)
      first = false
      last = series.at(-1)
      select(undefined)
    },
    decorate(overlay: Overlay, visible: DisplayBar[], points: SeriesMarker<Time>[]) {
      markers.setMarkers(points)
      ink.set(overlay, visible)
    },
    home,
    zoom(factor: number) {
      const scale = chart.timeScale()
      const range = scale.getVisibleLogicalRange()
      if (!range) return
      const width = Math.min(Math.max(12, props.current.series.length + 5), Math.max(5, (range.to - range.from) * factor))
      const end = Math.min(range.to, props.current.series.length + width * 0.09)
      scale.setVisibleLogicalRange({ from: end - width, to: end })
    },
    session() {
      const first = props.current.series.findIndex((bar) => bar.session)
      const length = props.current.series.length
      const count = Math.max(10, length - first)
      chart.priceScale('right').applyOptions({ autoScale: true })
      chart.timeScale().setVisibleLogicalRange({ from: length - count - 1, to: length + Math.max(1, count * 0.07) })
    },
    range({ first, last }: { first: number; last: number }) {
      const series = props.current.series
      const start = nearest(series, first) ?? series[0]!
      const finish = nearest(series, last)
      if (!finish) return
      const end = series.indexOf(finish)
      const count = Math.max(7, end - series.indexOf(start) + 1)
      chart.priceScale('right').applyOptions({ autoScale: true })
      chart.timeScale().setVisibleLogicalRange({ from: end - count, to: end + 1 + count * 0.06 })
    },
    all() {
      chart.priceScale('right').applyOptions({ autoScale: true })
      chart.timeScale().fitContent()
    },
    close() {
      delete bus[key]
      chart.remove()
    }
  }
}

export const Chart = memo(function Chart(props: Props) {
  const { ms, series, other, layers, drawings, levels, pins, tool, anchor, tick, symbol } = props
  const live = useRef(props)
  const host = useRef<HTMLDivElement>(null)
  const [hover, select] = useState<DisplayBar>()
  const instance = useRef<ReturnType<typeof attach> | undefined>(undefined)
  useLayoutEffect(() => {
    live.current = props
  })
  useLayoutEffect(() => {
    instance.current = attach(host.current!, live, select)
    return () => {
      instance.current?.close()
      instance.current = undefined
    }
  }, [ms, props.blind])
  const studies = useMemo(
    () => (layers.gaps || layers.events ? structure(series, ms) : { events: [], gaps: [] }),
    [series, ms, layers.gaps, layers.events]
  )
  useEffect(() => {
    instance.current?.update(series, layers, tick)
  }, [series, ms, layers, tick, props.blind])
  useEffect(() => {
    const markers: SeriesMarker<Time>[] = layers.events
      ? studies.events.map((e) => ({
          time: stamp(e.time),
          position: e.up ? 'belowBar' : 'aboveBar',
          shape: e.up ? 'arrowUp' : 'arrowDown',
          color: e.up ? up : down,
          text: e.label,
          size: 0.5
        }))
      : []
    for (const pin of pins) {
      const bar = nearest(series, pin.time)
      if (bar)
        markers.push({
          time: stamp(bar.time),
          position: pin.up ? 'belowBar' : 'aboveBar',
          shape: 'circle',
          color: pin.color ?? '#143c71',
          text: pin.text,
          size: 0.7
        })
    }
    markers.sort((a, b) => Number(a.time) - Number(b.time))
    instance.current?.decorate({ drawings, levels, gaps: layers.gaps ? studies.gaps : [], tool, anchor }, series, markers)
  }, [series, studies, ms, layers, drawings, levels, pins, tool, anchor, props.blind])
  useEffect(() => {
    if (props.focus) instance.current?.range(props.focus)
  }, [props.focus])
  const b = hover ?? series.at(-1)!
  return (
    <section
      className={'qm-chart' + (other ? ' qm-small' : '')}
      aria-label={(other ? 'Context' : 'Replay') + ' chart ' + frameLabel(ms)}
    >
      <div className="qm-quote">
        <b>{symbol}</b>
        <b className="qm-badge">{frameLabel(ms)}</b>
        <span className="qm-calendar">
          {props.blind ? (b.ago ? 'D−' + b.ago : 'Replay') : calendarSpan(b.from, b.through)} · {ct(b.from, ms < 60000)}–
          {ct(b.through, ms < 60000)} CT
        </span>
        {ms !== props.source && (
          <span className={'qm-parts' + (b.partial ? ' qm-partial' : '')}>
            {b.count} × {frameLabel(props.source)}
            {b.partial ? ' · partial' : ''}
          </span>
        )}
        <span className="qm-grow" />
        <div className="qm-view">
          <button title="Focus this session" aria-label="Focus this session" onClick={() => instance.current?.session()}>
            Session
          </button>
          <button title="Zoom out" aria-label="Zoom out" onClick={() => instance.current?.zoom(1.6)}>
            <ZoomOut size={14} />
          </button>
          <button title="Zoom in" aria-label="Zoom in" onClick={() => instance.current?.zoom(0.65)}>
            <ZoomIn size={14} />
          </button>
          <button aria-label="Fit all revealed bars" title="Fit all revealed bars" onClick={() => instance.current?.all()}>
            <Maximize2 size={14} />
          </button>
          <button aria-label="Return to current price" title="Return to current price" onClick={() => instance.current?.home()}>
            <LocateFixed size={15} />
          </button>
        </div>
      </div>
      <div className="qm-prices" style={{ color: b.close >= b.open ? up : down }}>
        <span>O {price(b.open)}</span>
        <span>H {price(b.high)}</span>
        <span>L {price(b.low)}</span>
        <span>C {price(b.close)}</span>
        {layers.volume && b.volume !== null && <span>Vol {price(b.volume)}</span>}
        {layers.vwap && b.vwap !== null && <span>VWAP {price(Number(b.vwap.toFixed(tick >= 0.01 ? 2 : 6)))}</span>}
      </div>
      <div className="qm-canvas" ref={host} />
    </section>
  )
})
