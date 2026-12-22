/** Files of orders made row by row, as Tradesyncer exports them: made-up accounts, prices and times. */
import { parseFile, type ParsedFile } from '@shared/trades/import'
import { HEADER } from './generated-days'

export const [A1, A2, A3, A4] = ['APEX-000000-01', 'APEX-000000-02', 'APEX-000000-03', 'APEX-000000-04'] as const

export type Side = 'long' | 'short'
export interface Row {
  account?: string
  symbol?: string
  leader?: string
}
let id = 0
const at = (clock: string): string => `2026-11-18 ${clock}`
const line = (cells: { side: Side; type: 'market' | 'limit' | 'stop'; price: number; status: string; qty: number; open: string; changed?: string; done: string; fill?: number } & Row): string => {
  const { side, type, price, status, qty, open, changed, done, fill, account = A1, symbol = 'MESZ6', leader = '' } = cells
  return [++id + 100_000, account.replace(/\D/g, ''), leader, symbol.slice(0, -2), symbol, side, type, price, type === 'stop' ? price : 0, status, 2, 'USD', qty, at(open), changed ? at(changed) : '', done ? at(done) : '', fill === undefined ? '' : at(done), fill ?? 0, fill === undefined ? 0 : qty, 0, '', 'x', 'Demo', account].join(',')
}
/** A market order that filled at once. */
export const market = (side: Side, qty: number, clock: string, price: number, more: Row = {}): string => line({ side, type: 'market', price, status: 'Filled', qty, open: clock, done: clock, fill: price, ...more })
/** A stop or a limit: placed, then filled at its price or taken back. */
export const resting = (type: 'stop' | 'limit', side: Side, qty: number, price: number, open: string, done: string, filled: boolean, more: Row & { changed?: string } = {}): string =>
  line({ side, type, price, status: filled ? 'Filled' : 'Canceled', qty, open, done, ...(filled ? { fill: price } : {}), ...more })

/** A file as he exports it: newest first by when each order was done with. `full` fills the page with orders that belong to nothing. */
export function text(rows: readonly string[], full = false): string {
  const extra = full ? Array.from({ length: 100 - rows.length }, (_, n) => resting('limit', 'long', 1, 5000, '22:00:00', `22:${String(1 + Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`, false)) : []
  const done = (row: string): string => row.split(',')[15]!
  const sorted = [...rows, ...extra].sort((a, b) => (done(a) < done(b) ? 1 : done(a) > done(b) ? -1 : 0))
  return [HEADER, ...sorted].join('\n')
}

/** The same, read. */
export function file(rows: readonly string[], full = false): ParsedFile {
  const parsed = parseFile(text(rows, full), { name: 'orders_history_1.csv', zone: 'America/Chicago' })
  if ('error' in parsed) throw new Error(parsed.error)
  return parsed
}
