/**
 * The futures products an import knows: a contract symbol's root, and for the common CME Group
 * products the money one full point is worth and the size of a tick.
 *
 * Every value is from the product's contract specification as CME Group publishes it
 * (cmegroup.com, "Contract Specs": contract unit and minimum price fluctuation); the comment on
 * each row gives the two figures it was worked out from, so a row can be checked by hand:
 *   point value = contract unit × $1 of price;   tick value = point value × tick.
 * For the four markets the journal itself knows the point value is the journal's own (risk.ts),
 * and a test holds the two tables together.
 *
 * A root that is not here keeps its fills and gets no money unless the file states the P&L:
 * nothing is assumed about a product this table does not name.
 */
import { INSTRUMENTS, type InstrumentKey } from '../../risk'
import type { Cents } from '../types'
import type { Price4 } from './types'

export interface Product {
  root: string
  name: string
  /** What one full point of price is worth on one contract, in cents. */
  pointValueCents: Cents
  /**
   * The smallest price step, in Price4 units (1/10,000 of a point). Not a whole number for the
   * products that tick finer than Price4 can hold: see `isFine`.
   */
  tick4: number
}

const product = (root: string, name: string, pointValueDollars: number, tick: number): Product => ({ root, name, pointValueCents: Math.round(pointValueDollars * 100), tick4: Math.round(tick * 1e8) / 1e4 })

const LIST: Product[] = [
  // Equity index (CME, CBOT). Contract unit: dollars × the index.
  product('ES', 'E-mini S&P 500', 50, 0.25), // $50 × index; 0.25 = $12.50
  product('MES', 'Micro E-mini S&P 500', 5, 0.25), // $5 × index; 0.25 = $1.25
  product('NQ', 'E-mini Nasdaq-100', 20, 0.25), // $20 × index; 0.25 = $5.00
  product('MNQ', 'Micro E-mini Nasdaq-100', 2, 0.25), // $2 × index; 0.25 = $0.50
  product('YM', 'E-mini Dow ($5)', 5, 1), // $5 × index; 1.00 = $5.00
  product('MYM', 'Micro E-mini Dow', 0.5, 1), // $0.50 × index; 1.00 = $0.50
  product('RTY', 'E-mini Russell 2000', 50, 0.1), // $50 × index; 0.10 = $5.00
  product('M2K', 'Micro E-mini Russell 2000', 5, 0.1), // $5 × index; 0.10 = $0.50
  product('EMD', 'E-mini S&P MidCap 400', 100, 0.1), // $100 × index; 0.10 = $10.00
  product('NKD', 'Nikkei 225 (dollar)', 5, 5), // $5 × index; 5.00 = $25.00

  // Metals (COMEX, NYMEX). Contract unit: ounces or pounds, priced in dollars per unit.
  product('GC', 'Gold', 100, 0.1), // 100 troy oz; 0.10 = $10.00
  product('MGC', 'Micro Gold', 10, 0.1), // 10 troy oz; 0.10 = $1.00
  product('SI', 'Silver', 5000, 0.005), // 5,000 troy oz; 0.005 = $25.00
  product('SIL', 'Micro Silver', 1000, 0.005), // 1,000 troy oz; 0.005 = $5.00
  product('HG', 'Copper', 25000, 0.0005), // 25,000 lb; 0.0005 = $12.50
  product('MHG', 'Micro Copper', 2500, 0.0005), // 2,500 lb; 0.0005 = $1.25
  product('PL', 'Platinum', 50, 0.1), // 50 troy oz; 0.10 = $5.00

  // Energy (NYMEX). Contract unit: barrels, million Btu or gallons.
  product('CL', 'Crude Oil', 1000, 0.01), // 1,000 bbl; 0.01 = $10.00
  product('MCL', 'Micro WTI Crude Oil', 100, 0.01), // 100 bbl; 0.01 = $1.00
  product('QM', 'E-mini Crude Oil', 500, 0.025), // 500 bbl; 0.025 = $12.50
  product('NG', 'Henry Hub Natural Gas', 10000, 0.001), // 10,000 MMBtu; 0.001 = $10.00
  product('QG', 'E-mini Natural Gas', 2500, 0.005), // 2,500 MMBtu; 0.005 = $12.50
  product('MNG', 'Micro Henry Hub Natural Gas', 1000, 0.001), // 1,000 MMBtu; 0.001 = $1.00
  product('RB', 'RBOB Gasoline', 42000, 0.0001), // 42,000 gal; 0.0001 = $4.20
  product('HO', 'NY Harbor ULSD', 42000, 0.0001), // 42,000 gal; 0.0001 = $4.20

  // Currencies (CME). Contract unit: the foreign currency, priced in dollars per one of it.
  product('6B', 'British Pound', 62500, 0.0001), // 62,500 GBP; 0.0001 = $6.25
  product('M6E', 'Micro EUR/USD', 12500, 0.0001), // 12,500 EUR; 0.0001 = $1.25
  product('M6A', 'Micro AUD/USD', 10000, 0.0001), // 10,000 AUD; 0.0001 = $1.00
  // These tick finer than 1/10,000 of a point: an import leaves them out and says so (isFine).
  product('6E', 'Euro FX', 125000, 0.00005), // 125,000 EUR; 0.00005 = $6.25
  product('6A', 'Australian Dollar', 100000, 0.00005), // 100,000 AUD; 0.00005 = $5.00
  product('6C', 'Canadian Dollar', 100000, 0.00005), // 100,000 CAD; 0.00005 = $5.00
  product('6S', 'Swiss Franc', 125000, 0.00005), // 125,000 CHF; 0.00005 = $6.25
  product('6J', 'Japanese Yen', 12500000, 0.0000005) // 12,500,000 JPY; 0.0000005 = $6.25
]

export const PRODUCTS: ReadonlyMap<string, Product> = new Map(LIST.map((item) => [item.root, item]))

/** Month codes of futures contracts, January to December. */
const MONTH_CODES = 'FGHJKMNQUVXZ'
/** A root (letters and digits, at least one letter), a month code, one or two digits of the year: MESZ6, NQH27, M2KZ6, 6EZ6. */
const CONTRACT = new RegExp(`^([A-Z0-9]{1,6})([${MONTH_CODES}])(\\d{1,2})$`)

/**
 * The root of a contract symbol: what stands before the month code and the year ("MESZ6" is
 * MES). A symbol that is not shaped like a contract is its own root, in capitals, so a file that
 * names the product alone ("MES") reads the same.
 */
export function contractRoot(contract: string): string {
  const symbol = contract.trim().toUpperCase()
  const match = CONTRACT.exec(symbol)
  return match && /[A-Z]/.test(match[1]!) ? match[1]! : symbol
}

/** The product of a root, or null for one this table does not name. */
export function productOf(root: string): Product | null {
  return PRODUCTS.get(root) ?? null
}

const JOURNAL_MARKETS: Record<string, InstrumentKey> = { MES: 'MES', ES: 'ES', MNQ: 'MNQ', NQ: 'NQ' }

/** The journal's own market for a root: MES, ES, MNQ or NQ; null for anything else. */
export function instrumentOf(root: string): InstrumentKey | null {
  return Object.hasOwn(JOURNAL_MARKETS, root) ? JOURNAL_MARKETS[root]! : null
}

/** The family a market belongs to, as the journal's `market` dimension and "my usual stop" count it. */
export function familyOf(instrument: InstrumentKey | null): 'sp' | 'nq' | null {
  return instrument === 'ES' || instrument === 'MES' ? 'sp' : instrument === 'NQ' || instrument === 'MNQ' ? 'nq' : null
}

/** Cents per point of a root; null when the product is not known. */
export function pointValueCents(root: string): Cents | null {
  const instrument = instrumentOf(root)
  return instrument ? INSTRUMENTS[instrument].pointValueCents : productOf(root)?.pointValueCents ?? null
}

/** A product whose tick is finer than 1/10,000 of a point: its prices cannot be held exactly, so an import leaves it out. */
export function isFine(root: string): boolean {
  const known = productOf(root)
  return known !== null && !Number.isInteger(known.tick4)
}

/** The tick of a root in Price4 units, when it is known and a whole number of them. */
export function tick4Of(root: string): Price4 | null {
  const known = productOf(root)
  return known !== null && Number.isInteger(known.tick4) ? known.tick4 : null
}

/**
 * Whether the journal's own prices (hundredths of a point) hold this root's prices without loss:
 * its tick is a whole number of hundredths. Silver at 31.245 or the pound at 1.2345 are not, and
 * an entry made from such a trade gets its money and times but no prices: a rounded price there
 * would read as "no move" and as a wrong R.
 */
export function ticksInHundredths(root: string): boolean | null {
  const tick = tick4Of(root)
  return tick === null ? (productOf(root) ? false : null) : tick % 100 === 0
}
