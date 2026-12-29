/**
 * What the price feed calls a futures contract, for the four markets the journal knows.
 *
 * A dated contract ("MESZ26.CME") is the one contract and nothing else. The continuous name
 * ("MES=F") is whichever contract was in front, and the feed changes it over on its own day, so
 * around that week it can be another contract than the one he traded, 65 points and more away. The
 * name a day was kept under is therefore kept with it, and whether it is the right one is told by
 * his own fills (fits.ts), never by its name.
 */
import { rollNote } from '../bias/dates'
import type { InstrumentKey } from '../risk'
import { contractRoot, instrumentOf } from '../trades/import/products'

/** The months the index futures expire in, with their letters. */
const QUARTERS = [
  { month: 3, code: 'H' },
  { month: 6, code: 'M' },
  { month: 9, code: 'U' },
  { month: 12, code: 'Z' }
] as const

const two = (value: number): string => String(value % 100).padStart(2, '0')

/** The continuous name of a market: "MES=F". */
export const continuousName = (root: InstrumentKey): string => `${root}=F`

/**
 * A contract as a platform's file names it, under the feed's name: "MESZ6" traded on a day of 2026
 * is "MESZ26.CME". The file may give the year's last digit only; a contract that was traded that
 * day had not expired yet, so it is the first such year from then on. Null for a market the journal
 * does not know, and for a name that carries no month ("MES").
 */
export function datedName(contract: string, day: string): string | null {
  const symbol = contract.trim().toUpperCase()
  const root = contractRoot(symbol)
  if (instrumentOf(root) === null || root === symbol) return null
  const [, code, digits] = /([A-Z])(\d{1,2})$/.exec(symbol) ?? []
  const year = Number(day.slice(0, 4))
  if (!code || !digits || !Number.isInteger(year)) return null
  const full = digits.length === 2 ? digits : two(year + ((Number(digits) - (year % 10) + 10) % 10))
  return `${root}${code}${full}.CME`
}

/** The contract in front on a day, by the calendar: the next one from the Monday before the third Friday on. */
export function frontName(root: InstrumentKey, day: string): string {
  const roll = rollNote(day)
  const year = Number(roll.expiry.slice(0, 4))
  const index = QUARTERS.findIndex((item) => item.month === Number(roll.expiry.slice(5, 7)))
  const at = index + (roll.active ? 1 : 0)
  return `${root}${QUARTERS[at % 4]!.code}${two(year + Math.floor(at / 4))}.CME`
}

/** The market behind one of the feed's names; null for a name that is not one of these. */
export function rootOfName(name: string): InstrumentKey | null {
  if (name.endsWith('=F')) return instrumentOf(name.slice(0, -2))
  if (!name.endsWith('.CME')) return null
  const symbol = name.slice(0, -4)
  const root = contractRoot(symbol)
  return root === symbol ? null : instrumentOf(root)
}
