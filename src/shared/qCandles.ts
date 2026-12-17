/**
 * Causal, offline observations for Q. Indices always refer to bars included in the report.
 * A zone's origin can precede its confirmation.
 *
 * Nothing is rewritten once known. Every observation and every later change to it (first touch,
 * close through, end of tracking) is one entry in an append-only event log, stamped with the bar
 * whose close made it known. `asOf(report, bar)` replays that log up to a bar, so a reading at
 * 8:47 sees only what the bars up to 8:47 showed. `report.markers` is that replay at the last bar.
 */
import { readCsv } from './trades/import/csv'

export type CandleKind = 'fvg' | 'ifvg' | 'sweep' | 'bos' | 'mss' | 'ob' | 'rejection' | 'mitigation' | 'break'
type Direction = 'bullish' | 'bearish'
export interface CandleMarker {
  kind: CandleKind
  direction: Direction
  label: string
  detail: string
  start: number
  end: number
  confirmed: number
  low: number
  high: number
  status: 'active' | 'tested' | 'invalidated' | 'event'
}
export interface CandleBar {
  /** Milliseconds since epoch at the start of the bar. */
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number | null
  ema9: number | null
  ema21: number | null
  atr: number | null
  vwap: number | null
}
export type CandleChange = 'formed' | 'tested' | 'invalidated' | 'ended'
/** One change to one observation, in the order it became known. The log only grows. */
export interface CandleEvent {
  /** Position of the observation in report.markers, which keeps the order they formed. */
  marker: number
  change: CandleChange
  /** The bar whose close made the change known. */
  bar: number
  /** That close in ms: the bar's open plus the bar length the file has kept so far (see closes). */
  knownAt: number
  /** The observation exactly as it formed. Only on 'formed'. */
  item?: Readonly<CandleMarker>
  /** The last bar a zone was watched. Only on 'invalidated' and 'ended'. */
  end?: number
  /** The words this change adds to the observation's detail, e.g. " First overlap without a close through at bar 9." */
  note?: string
}
export interface CandleReport {
  bars: CandleBar[]
  /** The observations as of the last bar: asOf(report, bars.length - 1). */
  markers: CandleMarker[]
  /** Append-only: what was known, and when. Later bars only add to it. */
  events: CandleEvent[]
  summary: string
  context: string
  notices: string[]
  definitions: string[]
  timeZone: string
  excludedLast: boolean
}
export interface CandleOptions {
  excludeLast?: boolean
  timeZone?: string
}

const MAX_ROWS = 20_000
const MAX_CHARS = 5_000_000
const WATCH = 120
const chicago = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short'
})
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 10 })
const num = (n: number) => decimal.format(n)
const tag = (d: Direction) => (d === 'bullish' ? 'Bullish' : 'Bearish')
const other = (d: Direction): Direction => (d === 'bullish' ? 'bearish' : 'bullish')
const body = (b: CandleBar) => Math.abs(b.close - b.open)

function instant(s: string) {
  if (/^\d{9,10}$/.test(s)) return Number(s) * 1000
  if (/^\d{12,13}$/.test(s)) return Number(s)
  const m =
    /^(\d{4})-(\d{2})-(\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d{1,3})0*)?)?(Z|[+-](?:0\d|1[0-4]):?[0-5]\d)$/i.exec(
      s
    )
  if (!m) return NaN
  const [, year, month, day, hour, minute, second = '0', ms = '0', zone] = m
  const date = new Date(
    Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
      Number(ms.padEnd(3, '0'))
    )
  )
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() + 1 !== Number(month) || date.getUTCDate() !== Number(day))
    return NaN
  if (zone!.toUpperCase() === 'Z') return date.valueOf()
  const offset = Number(zone!.slice(1, 3)) * 60 + Number(zone!.slice(-2))
  if (offset > 14 * 60) return NaN
  return date.valueOf() - (zone![0] === '-' ? -1 : 1) * offset * 60_000
}

function numeric(cell: string, name: string, row: number): number {
  const text = cell.trim()
  const n = Number(text)
  if (
    text.length > 40 ||
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) ||
    !Number.isFinite(n) ||
    Math.abs(n) > 1e15 ||
    (name === 'volume' && n < 0)
  ) {
    throw new Error('Row ' + row + ' needs a valid ' + name + ' value' + (name === 'volume' ? ' of zero or more' : '') + '.')
  }
  return n
}

export function readBars(csv: string, exclude: boolean, reportSymbol?: (name: string) => void) {
  if (csv.length > MAX_CHARS) throw new Error('Use a smaller CSV, up to 5 million characters.')
  // Cap materialized fields before the shared CSV reader allocates each cell.
  let fields = 1
  for (let i = 0; i < csv.length; i++) {
    if (',\r\n'.includes(csv[i]!) && ++fields > 700_000) throw new Error('Reduce the CSV to the candle columns only.')
    if (csv[i] === '"' && (i === 0 || (i === 1 && csv[0] === '\ufeff') || ',\r\n'.includes(csv[i - 1]!))) {
      for (;;) {
        const end = csv.indexOf('"', i + 1)
        if (end < 0) throw new Error('The CSV ends in an unfinished quoted field.')
        if (csv[end + 1] === '"') {
          i = end + 1
          continue
        }
        if (end + 1 < csv.length && !',\r\n'.includes(csv[end + 1]!)) throw new Error('Unexpected text after a quoted CSV field.')
        i = end
        break
      }
    } else if (csv[i] === '"') throw new Error('Unexpected quote in the CSV.')
  }
  const { rows, unclosedQuote } = readCsv(csv)
  if (unclosedQuote || !rows.length) throw new Error('Provide CSV with time, open, high, low and close columns.')
  if (rows.length > MAX_ROWS + 1) throw new Error('Use at most 20,000 candle rows.')
  const header = rows[0]!.map((s) => s.trim().toLowerCase())
  function index(label: string, names: string[], required = true) {
    const columns = header.map((cell, i) => (names.includes(cell) ? i : -1)).filter((i) => i !== -1)
    if (columns.length > 1) throw new Error('Multiple ' + label + ' columns. Keep only one.')
    if (required && !columns.length) throw new Error('Missing ' + label + '. Use time,open,high,low,close and optional volume.')
    return columns[0] ?? -1
  }
  const timeCol = index('time', ['time', 'timestamp', 'datetime', 'date time', 'date'])
  const o = index('open', ['open']),
    h = index('high', ['high']),
    l = index('low', ['low']),
    c = index('close', ['close'])
  const v = index('volume', ['volume', 'vol', 'vol.'], false)
  const symbol = index('symbol', ['symbol', 'ticker', 'instrument'], false)
  const bars: CandleBar[] = []
  let market = ''
  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i]!
    if (cells.length !== header.length) throw new Error('Row ' + (i + 1) + ' has a different number of fields from the header.')
    if (symbol !== -1) {
      const next = cells[symbol]!.trim().toUpperCase()
      if (!next || (market && market !== next)) throw new Error('Use one instrument per file and fill every symbol cell.')
      market = next
    }
    const time = instant(cells[timeCol]!.trim())
    if (!Number.isFinite(time))
      throw new Error(
        'Row ' + (i + 1) + ' needs Unix seconds, milliseconds or ISO time with a zone, e.g. 2026-01-05T08:30:00-06:00.'
      )
    if (time <= (bars.at(-1)?.time ?? -Infinity))
      throw new Error('Row ' + (i + 1) + ' is duplicated or out of order. Use oldest first and one row per timestamp.')
    const open = numeric(cells[o]!, 'open', i + 1)
    const high = numeric(cells[h]!, 'high', i + 1)
    const low = numeric(cells[l]!, 'low', i + 1)
    const close = numeric(cells[c]!, 'close', i + 1)
    const volume = v === -1 ? null : numeric(cells[v]!, 'volume', i + 1)
    if (high < Math.max(open, close) || low > Math.min(open, close))
      throw new Error('The high and low must enclose open and close on row ' + (i + 1) + '.')
    bars.push({ time, open, high, low, close, volume, ema9: null, ema21: null, atr: null, vwap: null })
  }
  if (exclude) bars.pop()
  if (bars.length < 3) throw new Error('Include at least three completed candles after any final-bar exclusion.')
  reportSymbol?.(market)
  return bars
}

export function indicators(bars: CandleBar[]) {
  let sum = 0
  let tr = 0
  let volume = 0
  let weighted = 0
  for (const [i, b] of bars.entries()) {
    const previous = bars[i - 1]
    sum += b.close
    const range = previous ? Math.max(b.high, previous.close) - Math.min(b.low, previous.close) : b.high - b.low
    if (i < 14) tr += range
    if (i >= 13) b.atr = i === 13 ? tr / 14 : (previous!.atr! * 13 + range) / 14
    for (const period of [9, 21] as const) {
      const key = period === 9 ? 'ema9' : 'ema21'
      if (i === period - 1) b[key] = sum / period
      if (i >= period) b[key] = previous![key]! + ((b.close - previous![key]!) * 2) / (period + 1)
    }
    if (b.volume !== null) {
      volume += b.volume
      weighted += ((b.high + b.low + b.close) / 3) * b.volume
      if (volume > 0) b.vwap = weighted / volume
    }
  }
}

type Pivot = { level: number; index: number; swept: boolean }
type Opening = { start: number; at: number; low: number; high: number; up: boolean; down: boolean }
/** A zone still being watched. Private working state: what was reported stays in the event log. */
type Watch = Pick<CandleMarker, 'kind' | 'direction' | 'label' | 'low' | 'high' | 'confirmed' | 'end'> & {
  id: number
  touched: boolean
}

/**
 * The stamp of what each bar reveals (ms): its open plus the bar length the file has kept so far,
 * the same spacing the tracking uses. After a hole in the clock the length stays the kept one, so a
 * 9:12 bar after a gap still closes at 9:13. Each stamp reads only its own bar and earlier ones.
 * Bar 0 has no spacing of its own: it is known with bar 1, and nothing is observed from it alone.
 * Use one bar length per file; a file that switches interval restarts tracking anyway, and the
 * only changes logged on the bar where the spacing changed (zones whose tracking ended) were
 * already plain when that bar opened. Whether a bar's own prices can be read yet is barAt's to say.
 */
export function closes(bars: readonly Pick<CandleBar, 'time'>[]): number[] {
  const out: number[] = []
  let kept = 0
  for (const [i, b] of bars.entries()) {
    const prev = bars[i - 1]
    if (!prev) {
      out.push(Infinity)
      continue
    }
    const step = b.time - prev.time
    out.push(b.time + (kept || step))
    kept = kept && kept !== step ? 0 : step
  }
  if (out.length > 1) out[0] = out[1]!
  return out
}

/**
 * The last bar known to have closed by `at` (ms), or -1. A bar spaced like the two before it closes
 * one spacing after it opens. Any other bar (the second of the file, or the first after a spacing
 * change) could be a bar after a hole or the first of a longer interval: in a 1m file that turns
 * 5m, the 10:05 bar closes at 10:10, not 10:06. Its length is unknown, so it counts as closed only
 * once the bar after it has opened. Nothing after `at` is read: a later bar counts only once it has
 * opened by `at`.
 */
export function barAt(bars: readonly Pick<CandleBar, 'time'>[], at: number) {
  const step = (i: number) => bars[i]!.time - bars[i - 1]!.time
  const closedBy = (i: number) => {
    const spaced = i >= 2 && step(i) === step(i - 1) ? bars[i]!.time + step(i) : Infinity
    return Math.min(spaced, bars[i + 1]?.time ?? Infinity)
  }
  let i = 0
  while (i + 1 < bars.length && closedBy(i + 1) <= at) i++
  return i === 0 ? -1 : i
}

/**
 * The observations as they stood at the close of `bar`, rebuilt from the log alone: a zone that
 * was touched or closed through later still reads active, and its end is that bar.
 */
export function asOf(report: Pick<CandleReport, 'events'> & Partial<Pick<CandleReport, 'bars'>>, bar: number): CandleMarker[] {
  if (report.bars) bar = Math.min(bar, report.bars.length - 1)
  const out: CandleMarker[] = []
  for (const e of report.events) {
    if (e.bar > bar) break
    if (e.change === 'formed') {
      out.push({ ...e.item! })
      continue
    }
    const m = out[e.marker]!
    m.detail += e.note ?? ''
    m.status = e.change === 'tested' ? 'tested' : e.change === 'invalidated' ? 'invalidated' : 'event'
    if (e.end !== undefined) m.end = e.end
  }
  for (const m of out) if (m.status === 'active' || m.status === 'tested') m.end = bar
  return out
}

function observe(bars: CandleBar[]) {
  const stamps = closes(bars)
  const events: CandleEvent[] = []
  let formed = 0
  let zones: Watch[] = []
  let segment = 0,
    cadence = 0,
    interruptions = 0,
    current = 0,
    knownAt = 0
  let upper: Pivot | undefined
  let lower: Pivot | undefined
  let trend: Direction | undefined
  let opening: Opening | undefined
  function change(z: Watch, kind: Exclude<CandleChange, 'formed'>, note: string, end?: number) {
    events.push({ marker: z.id, change: kind, bar: current, knownAt, note, ...(end === undefined ? {} : { end }) })
  }
  function mark(
    kind: CandleKind,
    direction: Direction,
    start: number,
    at: number,
    low: number,
    high: number,
    label: string,
    detail: string,
    zone = false
  ) {
    const id = formed++
    const item: CandleMarker = {
      kind,
      direction,
      label,
      detail,
      start,
      end: at,
      confirmed: at,
      low,
      high,
      status: zone ? 'active' : 'event'
    }
    events.push({ marker: id, change: 'formed', bar: at, knownAt, item: Object.freeze(item) })
    if (zone) zones.push({ id, kind, direction, label, low, high, confirmed: at, end: at, touched: false })
  }
  function archive(z: Watch) {
    const reason = z.touched ? 'a prior touch' : 'no touch'
    change(z, 'ended', ' Tracking ended with ' + reason + ' at bar ' + (z.end + 1) + '.', z.end)
  }
  function trackZones(b: CandleBar, i: number) {
    const previous = zones
    zones = []
    for (const z of previous) {
      if (i - z.confirmed > WATCH) {
        archive(z)
        continue
      }
      z.end = i
      const invalid = z.direction === 'bullish' ? b.close < z.low : b.close > z.high
      if (invalid) {
        change(z, 'invalidated', ' Closed through the far edge at bar ' + (i + 1) + '.', i)
        if (z.kind === 'fvg') {
          const dir = other(z.direction)
          mark(
            'ifvg',
            dir,
            i,
            i,
            z.low,
            z.high,
            tag(dir) + ' IFVG',
            'Close through the gap from bar ' +
              (z.confirmed + 1) +
              '. The highlighted area is now an inversion candidate. A retest is separate.',
            true
          )
        }
        continue
      }
      if (!z.touched && b.low <= z.high && b.high >= z.low) {
        z.touched = true
        change(z, 'tested', ' First overlap without a close through at bar ' + (i + 1) + '.')
        if (z.kind === 'fvg' || z.kind === 'ifvg')
          mark(
            'mitigation',
            z.direction,
            i,
            i,
            z.low,
            z.high,
            'Gap touch',
            'First return into the ' +
              z.label +
              ' confirmed at bar ' +
              (z.confirmed + 1) +
              '. A partial overlap counts. This does not prove a fill.'
          )
      }
      zones.push(z)
    }
  }
  function structure(p: Pivot, dir: Direction, i: number) {
    const bar = bars[i]!
    const up = dir === 'bullish'
    const crossed = up ? bar.close > p.level : bar.close < p.level
    if (!crossed) {
      if (!p.swept && (up ? bar.high > p.level && bar.close < p.level : bar.low < p.level && bar.close > p.level)) {
        mark(
          'sweep',
          other(dir),
          p.index,
          i,
          p.level,
          p.level,
          up ? 'High sweep' : 'Low sweep',
          'Price traded beyond the confirmed swing ' +
            (up ? 'high' : 'low') +
            ' at ' +
            num(p.level) +
            ' and closed inside on the same bar. Stop activity is unknown.'
        )
        p.swept = true
      }
      return false
    }
    const shifted = trend !== undefined && trend !== dir
    const strong =
      body(bar) > 0 &&
      body(bar) >= (bar.high - bar.low) * 0.6 &&
      body(bar) >= (body(bars[i - 1]!) + body(bars[i - 2]!) + body(bars[i - 3]!)) / 2
    const label = shifted ? (strong ? 'MSS' : 'CHoCH') : 'BOS'
    mark(
      shifted ? 'mss' : 'bos',
      dir,
      p.index,
      i,
      p.level,
      p.level,
      tag(dir) + ' ' + label,
      'Close ' +
        (up ? 'above' : 'below') +
        ' the pivot from bar ' +
        (p.index + 1) +
        ' at ' +
        num(p.level) +
        '. ' +
        (shifted ? 'Opposite to the last structure break. ' : trend ? 'Continuation. ' : 'First break in this segment. ') +
        (strong ? 'Meets the displacement test.' : 'No displacement under this rule.')
    )
    trend = dir
    if (strong) {
      for (let j = i - 1; j >= Math.max(p.index, i - 8); j--) {
        const candidate = bars[j]!
        if (up ? candidate.close < candidate.open : candidate.close > candidate.open) {
          mark(
            'ob',
            dir,
            j,
            i,
            candidate.low,
            candidate.high,
            tag(dir) + ' OB candidate',
            'Last opposite candle within eight bars from the pivot through the bar before a displacement break. Its full range is marked. This cannot identify resting orders.',
            true
          )
          break
        }
      }
    }
    return true
  }
  for (const [i, b] of bars.entries()) {
    const prev = bars[i - 1]
    current = i
    // Bar 0 never reports, so no stamp here ever reads a later bar.
    knownAt = stamps[i]!
    if (prev) {
      const step = b.time - prev.time
      if (cadence && cadence !== step) {
        interruptions++
        segment = i
        upper = lower = trend = opening = undefined
        for (const z of zones) archive(z)
        zones = []
        cadence = 0
      } else cadence = step
    }
    trackZones(b, i)
    // Establish a pivot only at the close of its second right neighbor.
    if (i >= segment + 4) {
      const candidate = bars[i - 2]!
      const neighbors = [bars[i - 4]!, bars[i - 3]!, prev!, b]
      if (neighbors.every((x) => x.high < candidate.high)) upper = { level: candidate.high, index: i - 2, swept: false }
      if (neighbors.every((x) => x.low > candidate.low)) lower = { level: candidate.low, index: i - 2, swept: false }
    }
    if (upper && structure(upper, 'bullish', i)) upper = undefined
    if (lower && structure(lower, 'bearish', i)) lower = undefined
    if (i >= segment + 2) {
      const a = bars[i - 2]!
      if (b.low > a.high)
        mark(
          'fvg',
          'bullish',
          i - 2,
          i,
          a.high,
          b.low,
          'Bullish FVG',
          'Third low above first high. The middle candle can trade inside this zone.',
          true
        )
      if (b.high < a.low)
        mark(
          'fvg',
          'bearish',
          i - 2,
          i,
          b.high,
          a.low,
          'Bearish FVG',
          'Third high below first low. The middle candle can trade inside this zone.',
          true
        )
      const hi = Math.max(a.high, prev!.high),
        lo = Math.min(a.low, prev!.low)
      const top = Math.max(b.open, b.close),
        bottom = Math.min(b.open, b.close),
        half = (b.high - b.low) / 2
      if (b.high > hi && b.close < hi && b.high - top >= half && half > 0)
        mark(
          'rejection',
          'bearish',
          i,
          i,
          top,
          b.high,
          'Upper rejection',
          'New three-bar high, close back below the previous two-bar high and upper wick at least half the candle range.',
          true
        )
      if (b.low < lo && b.close > lo && bottom - b.low >= half && half > 0)
        mark(
          'rejection',
          'bullish',
          i,
          i,
          b.low,
          bottom,
          'Lower rejection',
          'New three-bar low, close back above the previous two-bar low and lower wick at least half the candle range.',
          true
        )
    }
    if (b.time % 60_000 === 0) {
      const stamp = chicago.format(b.time)
      if (!/^(Sat|Sun)/.test(stamp) && stamp.endsWith('08:30:00')) {
        opening = { start: i, at: b.time, high: b.high, low: b.low, up: false, down: false }
      }
    }
    if (opening) {
      const age = b.time - opening.at
      if (age >= 390 * 60_000 || (cadence && 900_000 % cadence !== 0)) opening = undefined
      else if (age < 900_000) {
        opening.high = Math.max(b.high, opening.high)
        opening.low = Math.min(b.low, opening.low)
      } else {
        const up = b.close > opening.high
        if ((up && !opening.up) || (b.close < opening.low && !opening.down)) {
          const level = up ? opening.high : opening.low
          mark(
            'break',
            up ? 'bullish' : 'bearish',
            opening.start,
            i,
            level,
            level,
            up ? 'Opening high break' : 'Opening low break',
            'First close ' +
              (up ? 'above' : 'below') +
              ' the 08:30–08:45 Chicago range of ' +
              num(opening.low) +
              ' to ' +
              num(opening.high) +
              '.'
          )
          if (up) opening.up = true
          else opening.down = true
        }
      }
    }
  }
  return { events, interruptions }
}

const definitions = [
  'Read bar timestamps as opens. Confirmation occurs only after the flagged bar closes. Zone status is as of the last included close. Each change is logged with the bar that revealed it, so an earlier moment can be replayed without later bars.',
  'FVG uses strict separation of first and third wicks. First later overlap marks a test. A close through the far edge takes precedence and turns an FVG into an IFVG candidate.',
  'A swing beats both neighbors on each side and becomes available two bars later. Track the latest high and low. The first wick through and close back inside marks a sweep.',
  'BOS means a first or continuation close through a swing. An opposite break is a CHoCH, labeled MSS when it also shows displacement.',
  'Displacement requires a body at least 60% of the bar range and 1.5× the mean of three preceding bodies. A candidate order block uses the last opposite candle back to the pivot, capped at eight bars.',
  'Rejection requires a new three-bar extreme, a close back through the prior two-bar extreme and a wick at least half the range.',
  'Zones are tracked for 120 later bars or until a spacing change. Invalidated means a close beyond the far edge. Archived zones become historical events.',
  'Opening breaks use 08:30–08:45 Chicago on weekdays, on uninterrupted bars dividing 15 minutes, once each side before 15:00. This clock filter ignores market holidays.',
  'EMA 9/21 starts from a simple average. ATR 14 starts from mean true range and uses Wilder smoothing. VWAP approximates typical price (H+L+C)/3 weighted by bar volume from the first included bar. Indicators span the file.'
]

export function analyzeCandles(csv: string, options: CandleOptions = {}): CandleReport {
  const excludedLast = options.excludeLast ?? false
  const bars = readBars(csv, excludedLast)
  let clock: Intl.DateTimeFormat
  try {
    clock = new Intl.DateTimeFormat('en-US', {
      timeZone: options.timeZone ?? 'America/Chicago',
      timeZoneName: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    })
  } catch {
    throw new Error('Use a valid time zone such as America/Chicago.')
  }
  const timeZone = clock.resolvedOptions().timeZone
  indicators(bars)
  const { events, interruptions } = observe(bars)
  const markers = asOf({ events }, bars.length - 1)
  const last = bars.at(-1)!
  const notices = [
    'Historical file only. ' +
      (excludedLast ? 'The final row was excluded.' : 'The final row is treated as closed. Exclude it if still forming.'),
    'Bar opens shown in ' + timeZone + '. Price and volume cannot verify order flow, fills or trader intent.'
  ]
  if (interruptions)
    notices.push(
      'Bar spacing changed ' +
        interruptions +
        ' time' +
        (interruptions === 1 ? '' : 's') +
        '. Pattern tracking restarts after changes. Indicators continue.'
    )
  if (last.vwap === null) notices.push('VWAP unavailable because the file has no positive volume.')
  if (bars.length < 21) notices.push('Short window. Each indicator waits for its full initialization period.')
  const active = markers.filter((m) => m.status === 'active').length
  const summary =
    bars.length.toLocaleString('en-US') +
    ' historical bars · Last close ' +
    num(last.close) +
    ' · ' +
    markers.length +
    ' observations · ' +
    active +
    ' untested zones'
  const observations = markers
    .slice(-10)
    .map(
      (m) =>
        clock.format(bars[m.confirmed]!.time) +
        ' · ' +
        m.label +
        ' · ' +
        num(m.low) +
        (m.high === m.low ? '' : '–' + num(m.high)) +
        ' · ' +
        m.status
    )
  const context = [
    summary,
    'Offline OHLC export. Bar opens from ' + clock.format(bars[0]!.time) + ' through ' + clock.format(last.time) + '.',
    ...notices,
    [
      ['EMA 9', last.ema9],
      ['EMA 21', last.ema21],
      ['ATR 14', last.atr],
      ['Approximate file VWAP', last.vwap]
    ]
      .map(([k, v]) => k + ' ' + (typeof v === 'number' ? num(v) : 'unavailable'))
      .join(' · '),
    'Most recent observations, stamped by confirmation bar open. Directions describe patterns only. Status is at the end of this file. No tick or book data.',
    ...observations
  ].join('\n')
  return { bars, markers, events, summary, context, notices, definitions: [...definitions], timeZone, excludedLast }
}
