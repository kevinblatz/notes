/**
 * The kept one-minute candles, a row for a trading day and a name of the feed (shared/candles).
 *
 * They live in the notes file, so the daily copy, the copy before an update and a backup all have
 * them. The table is made beside the others at every open and the file keeps its schema number: an
 * older version of the app opens the file as before and leaves this table alone.
 *
 * A row with no minutes says that the feed was asked and had nothing, and when: it is a note to the
 * keeper and never a day.
 */
import type { DatabaseSync } from 'node:sqlite'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { hoursOf, type Candle, type DayCandles } from '@shared/candles/day'
import { rootOfName } from '@shared/candles/contract'
import { packCandles, unpackCandles } from '@shared/candles/pack'

/** A day as a backup carries it. */
export interface PackedDay {
  day: string
  symbol: string
  minutes: number
  /** The packed candles (pack.ts), deflated. */
  bytes: Uint8Array
}

/** Larger than any real day, so that a damaged or a hostile row is not blown up in memory. */
const MOST_BYTES = 64 * 1024

export const CANDLE_TABLE = `CREATE TABLE IF NOT EXISTS day_candles (
  day TEXT NOT NULL,
  symbol TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  candles BLOB NOT NULL,
  kept_at INTEGER NOT NULL,
  PRIMARY KEY (day, symbol)
);`

export const pressed = (candles: readonly Candle[]): Uint8Array => deflateRawSync(packCandles(candles), { level: 9 })

/** The candles in a row; null when they do not read back whole. */
export function unpressed(bytes: Uint8Array): Candle[] | null {
  if (bytes.length === 0 || bytes.length > MOST_BYTES) return null
  try {
    return unpackCandles(inflateRawSync(bytes, { maxOutputLength: MOST_BYTES }))
  } catch {
    return null
  }
}

/** Candles that can be that day's: a trading day, a name the journal knows, and every minute inside its hours, in order. */
function belong(day: string, symbol: string, candles: readonly Candle[]): boolean {
  const hours = hoursOf(day)
  return hours !== null && rootOfName(symbol) !== null && candles.length > 0 && candles.every((candle, index) => candle.t >= hours.open && candle.t < hours.stop && candle.t > (candles[index - 1]?.t ?? 0))
}

export class CandleRows {
  constructor(private readonly db: DatabaseSync) {
    db.exec(CANDLE_TABLE)
  }

  /** What is kept of a day, each contract by itself. */
  of(day: string): DayCandles[] {
    const rows = this.db.prepare('SELECT symbol, candles FROM day_candles WHERE day = ? AND minutes > 0 ORDER BY symbol').all(day) as Array<{ symbol: string; candles: Uint8Array }>
    return rows.flatMap(({ symbol, candles: bytes }) => {
      const candles = unpressed(bytes)
      return candles && belong(day, symbol, candles) ? [{ day, symbol, candles }] : []
    })
  }

  /** The days from one on, with how many minutes are kept under each name and when that was asked. */
  held(from: string): Map<string, Map<string, { minutes: number; at: number }>> {
    const found = new Map<string, Map<string, { minutes: number; at: number }>>()
    for (const row of this.db.prepare('SELECT day, symbol, minutes, kept_at FROM day_candles WHERE day >= ?').all(from) as Array<{ day: string; symbol: string; minutes: number; kept_at: number }>) {
      const day = found.get(row.day) ?? new Map<string, { minutes: number; at: number }>()
      day.set(row.symbol, { minutes: row.minutes, at: row.kept_at })
      found.set(row.day, day)
    }
    return found
  }

  /** Keep a day. Of two copies of the same day the one with more minutes stays. True when something was written. */
  keep(day: string, symbol: string, candles: readonly Candle[], at: number): boolean {
    if (candles.length > 0 && !belong(day, symbol, candles)) return false
    return this.put({ day, symbol, minutes: candles.length, bytes: candles.length > 0 ? pressed(candles) : new Uint8Array(0) }, at)
  }

  private put({ day, symbol, minutes, bytes }: PackedDay, at: number): boolean {
    return (
      this.db
        .prepare(
          `INSERT INTO day_candles (day, symbol, minutes, candles, kept_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (day, symbol) DO UPDATE SET minutes = excluded.minutes, candles = excluded.candles, kept_at = excluded.kept_at
           WHERE excluded.minutes > day_candles.minutes OR (excluded.minutes = 0 AND day_candles.minutes = 0)`
        )
        .run(day, symbol, minutes, bytes, at).changes > 0
    )
  }

  /** Every kept day, for a backup. */
  all(): PackedDay[] {
    const rows = this.db.prepare('SELECT day, symbol, minutes, candles FROM day_candles WHERE minutes > 0 ORDER BY day, symbol').all() as Array<{ day: string; symbol: string; minutes: number; candles: Uint8Array }>
    return rows.map(({ candles, ...row }) => ({ ...row, bytes: candles }))
  }

  /** One kept day as it is stored. */
  packed(day: string, symbol: string): PackedDay | null {
    const row = this.db.prepare('SELECT day, symbol, minutes, candles FROM day_candles WHERE day = ? AND symbol = ? AND minutes > 0').get(day, symbol) as { day: string; symbol: string; minutes: number; candles: Uint8Array } | undefined
    if (!row) return null
    const { candles, ...rest } = row
    return { ...rest, bytes: candles }
  }

  /** Days out of a backup or another notes file, beside what is here. Each is read first: one that is not whole is left out. How many were new or fuller. */
  bringIn(days: readonly PackedDay[], at: number): number {
    const here = this.held('')
    let brought = 0
    for (const { day, symbol, minutes, bytes } of days) {
      if ((here.get(day)?.get(symbol)?.minutes ?? 0) >= minutes) continue
      const candles = unpressed(bytes)
      if (candles && belong(day, symbol, candles) && this.put({ day, symbol, minutes: candles.length, bytes }, at)) brought++
    }
    return brought
  }
}
