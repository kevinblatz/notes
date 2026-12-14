import { FlowBuilder, type Flow } from '@shared/qOrderFlow'
import { parseCsv } from '@shared/trades/import/csv'

type Print = { at: number; line: string }
export type Tape = { header: string; tick: number; rows: Print[]; symbol: string }
export function parseTape(text: string, tick: number, symbol: string): Tape {
  if (text.length > 25_000_000) throw new Error('Use a market print CSV up to 25 MB.')
  const validator = new FlowBuilder(tick, 30)
  validator.push(text)
  const parsed = validator.finish()
  if (parsed.symbol && parsed.symbol.toUpperCase() !== symbol.trim().toUpperCase())
    throw new Error('The tape and candle symbols differ. Use matching instruments.')
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim())
  const header = lines.shift()!
  const column = parseCsv(header)[0]!.findIndex((v) => /^(time|timestamp)$/i.test(v.trim()))
  const rows = lines
    .map((line) => {
      // The shared reader above has already checked quoting, clock, prices,
      // quantities and aggressor names. Keep each original print exactly once.
      const cell = (line.includes('"') ? parseCsv(line)[0]! : line.split(','))[column]!.trim()
      const at = /^\d+$/.test(cell) ? Number(cell) * (cell.length === 10 ? 1000 : 1) : Date.parse(cell)
      return { at, line }
    })
    .sort((a, b) => a.at - b.at)
  return { header, tick, rows, symbol: parsed.symbol }
}

function lowerBound(rows: Print[], at: number) {
  let l = 0,
    r = rows.length
  while (l < r) {
    const m = (l + r) >>> 1
    if (rows[m]!.at < at) l = m + 1
    else r = m
  }
  return l
}
/** A half-open interval is essential: a print exactly at the next candle
 * open is still hidden. Rewinding discards all the accumulated bins. */
export function profileReader(tape: Tape) {
  let from = NaN,
    start = 0,
    end = 0
  let builder: FlowBuilder
  return (begin: number, until: number): Flow | undefined => {
    const next = lowerBound(tape.rows, until)
    if (begin !== from || next < end) {
      from = begin
      start = end = lowerBound(tape.rows, begin)
      builder = new FlowBuilder(tape.tick, 30)
      builder.push(tape.header + '\n')
    }
    if (next <= start) return
    for (; end < next; end++) builder.push(tape.rows[end]!.line + '\n')
    return builder.finish()
  }
}
