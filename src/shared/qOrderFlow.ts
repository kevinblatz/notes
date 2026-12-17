import { readCsv } from './trades/import/csv'

export interface Level {
  price: number
  volume: number
  tpo: number
  buy: number
  sell: number
  buying: boolean
  selling: boolean
}
export interface ValueArea {
  poc: number
  low: number
  high: number
  share: number
}
export interface Flow {
  first: number
  last: number
  count: number
  volume: number
  symbol: string
  delta: number | null
  unknown: number
  levels: Level[]
  tick: number
  minutes: number
  v: ValueArea
  t: ValueArea
}
type Bucket = { volume: number; buy: number; sell: number; periods: Set<number> }

function parseTime(text: string): number {
  if (/^\d{10}$/.test(text)) return Number(text) * 1000
  if (/^\d{13}$/.test(text)) return Number(text)
  if (
    !/^\d{4}-\d{2}-\d{2}[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/i.test(
      text
    )
  )
    return NaN
  const day = text.slice(0, 10)
  // Date.parse would otherwise silently turn Feb 30 into a date in March.
  const midnight = Date.parse(day + 'T00:00:00Z')
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return NaN
  return Date.parse(text)
}

/** 70% contiguous auction area. POC ties prefer the center then the lower price.
 * At every step include the larger adjacent level, taking both on a tie. */
function area(rows: Level[], field: 'volume' | 'tpo'): ValueArea {
  const n = rows.length
  const center = (n - 1) / 2
  let total = 0,
    peak = 0
  for (let i = 0; i < n; i++) {
    const amount = rows[i]![field]
    total += amount
    if (amount > rows[peak]![field] || (amount === rows[peak]![field] && Math.abs(i - center) < Math.abs(peak - center))) peak = i
  }
  let lo = peak,
    hi = peak,
    covered = rows[peak]![field]
  while (covered * 10 < total * 7 && (lo > 0 || hi < n - 1)) {
    const down = rows[lo - 1]?.[field] ?? -1
    const up = rows[hi + 1]?.[field] ?? -1
    if (down >= up) {
      lo--
      covered += down
    }
    if (up >= down) {
      hi++
      covered += up
    }
  }
  return { poc: rows[peak]!.price, low: rows[lo]!.price, high: rows[hi]!.price, share: covered / total }
}

/**
 * Aggregate while reading. One CSV row per market print. A TPO counts observed
 * price × UTC bracket once, even when timestamps arrive out of order. Gaps
 * in the submitted tape are not interpolated and equal prints are not deduped.
 */
export class FlowBuilder {
  private pending = ''
  private columns: string[] = []
  private bins = new Map<number, Bucket>()
  private first = Infinity
  private last = -Infinity
  private total = 0
  private delta = 0
  private unknown = 0
  private count = 0
  private lo = Infinity
  private hi = -Infinity
  private symbol = ''
  private line = 0

  constructor(
    private tick: number,
    private minutes: number
  ) {
    if (!Number.isFinite(tick) || tick < 0.000001 || !Number.isInteger(tick * 1e6))
      throw new Error('Use a positive tick size with up to six decimals.')
    if (![5, 15, 30, 60].includes(minutes)) throw new Error('Select a valid TPO interval.')
  }

  push(chunk: string) {
    const rows = (this.pending + chunk).split(/\r\n|\n|\r/)
    this.pending = rows.pop() ?? ''
    if (this.pending.length > 4096) throw new Error('Each market print must fit on one short CSV line.')
    for (const row of rows) this.read(row)
  }

  private read(raw: string) {
    if (!raw.trim()) return
    if (raw.length > 4096) throw new Error('Each market print must fit on one short CSV line.')
    this.line++
    // The general importer keeps trailing text after a closing quote. On a
    // numeric tape that would silently turn a malformed field like "5"0 into 50.
    if (raw.includes('"') && !/^\ufeff?(?:"(?:[^"]|"")*"|[^",]*)(?:,(?:"(?:[^"]|"")*"|[^",]*))*$/.test(raw))
      throw new Error('Check quotes on print record ' + this.line + '.')
    const { rows, unclosedQuote } = readCsv(raw)
    const cells = rows[0]?.map((cell) => cell.trim()) ?? []
    if (unclosedQuote || rows.length !== 1) throw new Error('Check quotes on print record ' + this.line + '.')
    if (!this.columns.length) {
      const columns = cells.map((name) =>
        name
          .toLowerCase()
          .replace(/^timestamp$/, 'time')
          .replace(/^(qty|quantity|volume)$/, 'size')
          .replace(/^aggressor$/, 'side')
      )
      if (
        new Set(columns).size !== columns.length ||
        !['time', 'price', 'size'].every((name) => columns.includes(name)) ||
        !columns.every((name) => ['time', 'price', 'size', 'side', 'symbol'].includes(name))
      ) {
        throw new Error('Use time, price and size, with optional side and symbol. Broker order histories belong in Trades.')
      }
      this.columns = columns
      return
    }
    const get = (name: string) => cells[this.columns.indexOf(name)] ?? ''
    const fail = (why: string): never => {
      throw new Error('Record ' + this.line + ' · ' + why)
    }
    if (cells.length !== this.columns.length) fail('Header and row lengths differ.')
    const time = parseTime(get('time'))
    if (!Number.isFinite(time)) fail('Use ISO time with a timezone or Unix seconds or milliseconds.')
    const price = get('price')
    const size = get('size')
    if (!/^\d+(?:\.\d{1,6})?$/.test(price) || +price <= 0 || +price > 1e8)
      fail('Expected a positive price with up to six decimals.')
    const scaled = Math.round(+price * 1e6)
    const index = scaled / Math.round(this.tick * 1e6)
    if (!Number.isSafeInteger(index)) fail('Price is off tick. Check the tick size.')
    if (!/^\d+$/.test(size) || +size <= 0 || +size > 1e9 || this.total + +size > 1e14)
      fail('Use positive whole contract sizes within range.')
    if (this.columns.includes('symbol')) {
      const symbol = get('symbol').toUpperCase()
      if (!/^[A-Z0-9!._:/-]{1,24}$/.test(symbol) || (this.symbol && this.symbol !== symbol))
        fail('Use one instrument and contract per file.')
      this.symbol = symbol
    }
    const side = get('side').toLowerCase()
    const sign = ['buy', 'b', 'ask'].includes(side) ? 1 : ['sell', 's', 'bid'].includes(side) ? -1 : 0
    if (!sign && !['', 'u', 'unknown', 'na'].includes(side)) fail('Use buy or sell for aggressor side, or leave it blank.')
    this.first = Math.min(this.first, time)
    this.last = Math.max(this.last, time)
    this.lo = Math.min(this.lo, index)
    this.hi = Math.max(this.hi, index)
    if (this.hi - this.lo >= 20000) fail('Select a narrower range of prices, up to 20,000 tick levels.')
    const row: Bucket = this.bins.get(index) ?? { volume: 0, buy: 0, sell: 0, periods: new Set<number>() }
    row.volume += +size
    row.periods.add(Math.floor(time / (this.minutes * 60_000)))
    if (sign === 1) row.buy += +size
    else if (sign === -1) row.sell += +size
    else this.unknown++
    this.delta += sign * +size
    this.total += +size
    this.count++
    this.bins.set(index, row)
  }

  finish(): Flow {
    this.read(this.pending)
    this.pending = ''
    if (!this.count) throw new Error('No market prints found.')
    const levels: Level[] = []
    for (let i = this.lo; i <= this.hi; i++) {
      const here = this.bins.get(i)
      const buy = here?.buy ?? 0
      const sell = here?.sell ?? 0
      const lowerBid = this.bins.get(i - 1)?.sell ?? 0
      const higherAsk = this.bins.get(i + 1)?.buy ?? 0
      levels.push({
        price: Number((i * this.tick).toFixed(6)),
        volume: here?.volume ?? 0,
        tpo: here?.periods.size ?? 0,
        buy,
        sell,
        buying: !this.unknown && lowerBid > 0 && buy >= 3 * lowerBid,
        selling: !this.unknown && higherAsk > 0 && sell >= 3 * higherAsk
      })
    }
    return {
      count: this.count,
      volume: this.total,
      tick: this.tick,
      minutes: this.minutes,
      first: this.first,
      last: this.last,
      symbol: this.symbol,
      levels,
      delta: this.unknown ? null : this.delta,
      unknown: this.unknown,
      v: area(levels, 'volume'),
      t: area(levels, 'tpo')
    }
  }
}

export function flowSummary(f: Flow, selected?: number): string {
  const row = selected === undefined ? undefined : f.levels[selected]
  const focused = row
    ? [
        'Selected price ' +
          row.price +
          ' · ' +
          row.volume +
          ' contracts in ' +
          row.tpo +
          ' distinct brackets.' +
          (f.delta === null
            ? ''
            : ' Aggressive buys ' + row.buy + ', sells ' + row.sell + ', delta ' + (row.buy - row.sell) + '.')
      ]
    : []
  const zone = (name: string, a: ValueArea) =>
    name + ' POC ' + a.poc + ', VAL ' + a.low + ', VAH ' + a.high + ' (' + (100 * a.share).toFixed(1) + '% covered)'
  const imbalance = (key: 'buying' | 'selling') => {
    const levels = f.levels.filter((row) => row[key])
    if (!levels.length) return 'no ' + key + ' imbalances'
    return (
      key +
      ' imbalance at ' +
      levels.length +
      (levels.length === 1 ? ' level (' : ' levels (') +
      levels
        .slice(0, 10)
        .map((row) => row.price)
        .join(', ') +
      (levels.length > 10 ? '…' : '') +
      ')'
    )
  }
  return [
    (f.symbol === 'DEMO' ? 'Synthetic practice tape' : 'User-supplied market prints') +
      ' · ' +
      (f.symbol || 'instrument unspecified') +
      ' · tick ' +
      f.tick,
    new Date(f.first).toISOString() +
      ' through ' +
      new Date(f.last).toISOString() +
      ' · ' +
      f.count +
      ' prints · ' +
      f.volume +
      ' contracts.',
    zone('Volume', f.v) + '. ' + zone(f.minutes + ' min TPO', f.t) + '.',
    f.delta === null
      ? 'Missing aggressor side on ' + f.unknown + ' prints. No delta or imbalance inference.'
      : 'Aggressor delta ' +
        f.delta +
        '. Whole-window diagonal 3:1 imbalances, both sides printed · ' +
        imbalance('buying') +
        ' · ' +
        imbalance('selling') +
        '.',
    ...focused,
    'UTC-aligned brackets. File coverage unverified. No intrabar sequence, resting liquidity or execution data in this summary.'
  ].join('\n')
}
