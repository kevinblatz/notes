/**
 * Which market a trade told in words was in. The first of these that says so:
 *
 *   named     in the trade's own words: "short mes 6931", "2 mnq"
 *   heading   for the day, in a sentence that tells no trade: "all shorts on mes", "only traded mnq today"
 *   price     the family its price fits, with the contract he usually trades there (`DayContext.usual`)
 *   stands in the day's only market, else the last one traded (`DayContext.instrument`): a default, dim, which
 *             the file of the day puts right
 *
 * The first three are his words. A price that fits none of his markets, and a market that is none of them
 * ("gold"), leave it empty: a market is never made up for a trade that was in another one.
 */
import type { InstrumentKey } from '../../risk'
import { besideOnly, otherScale } from '../../reading/beside'
import * as LX from '../reader/lexicon'
import type { Hundredths } from '../types'
import type { Clause, Tok } from './scan'
import type { DayContext, WordTrade } from './types'
import { set } from './words'

export type Family = 'ES' | 'NQ'

const INFO = LX.DEFAULT_INSTRUMENTS
const KEY = new Map(INFO.map((info) => [info.key.toLowerCase(), info.key as InstrumentKey]))
/** "ran nasdaq": the family, and no contract of it. */
const FAMILY_WORD = new Map<string, Family>(INFO.flatMap((info) => info.aliases.split('|').filter((alias) => !KEY.has(alias) && /^[a-z]+$/.test(alias) && !info.micro).map((alias) => [alias, info.family as Family] as const)))
const OTHER = set(LX.OTHER_MARKETS)

export const familyOfKey = (key: string | null): Family | null => (INFO.find((info) => info.key === key)?.family as Family | undefined) ?? null
/** The family a price fits, by the scale of each. */
export const familyOfPrice = (price: Hundredths): Family | null => (INFO.find((info) => price >= info.band[0] * 100 && price <= info.band[1] * 100)?.family as Family | undefined) ?? null

/** The contract he trades of a family: the one he usually does; else the day's, or the twin of what he traded last (a micro for a micro). */
export function contractOf(family: Family, context: Pick<DayContext, 'instrument' | 'usual'>): InstrumentKey | null {
  const usual = context.usual?.[family]
  if (usual) return usual
  if (familyOfKey(context.instrument) === family) return context.instrument
  const last = INFO.find((info) => info.key === context.instrument)
  return last ? (INFO.find((info) => info.family === family && info.micro === last.micro)!.key as InstrumentKey) : null
}

/** What stands beside a market he trades, before it or after it. */
const BEFORE = set('contracts|contract|cons|con|lots|lot|micros|micro|minis|mini|on|in|trading|traded|trade|scalped|scalping|scalp|short|long|shorts|longs|shorted|longed|bought|sold|took|ran|only|just|all|of|with')
const AFTER = set('short|long|shorts|longs|shorted|longed|at|trade|trades|scalp|scalps|contracts|contract|cons|con|lots|lot|only|again')
/** What the market itself did: "the nq looked strong", "mes was heavy". */
const DID = set('made|makes|was|is|looked|looks|looking|kept|ran|went|led|lagged|lagging|ripped|dumped|pumped|swept|broke|had|has|did|didnt|came|held|lead|leading|just|rejected|tapped|dropped|rallied|chart|charts|bias')

export interface Named {
  tok: number
  key: InstrumentKey | null
  family: Family | null
}

/** The words around token `i` of its sentence, eight before it and four after. */
const wordsOf = (toks: readonly Tok[], i: number): string[] => toks.slice(Math.max(0, i - 8), i + 5).map((tok) => (tok.sentence !== toks[i]!.sentence ? '' : tok.kind === 'word' ? tok.w : tok.raw))

/** Every market named as one he traded in [t0, t1): "short mes 6931", "on mnq", "5mnq". Not "the nq looked strong". */
export function marketsNamed(toks: readonly Tok[], t0: number, t1: number): Named[] {
  const out: Named[] = []
  for (let i = t0; i < t1; i++) {
    const tok = toks[i]!
    if (tok.kind === 'num' && KEY.has(tok.suffix)) {
      out.push({ tok: i, key: KEY.get(tok.suffix)!, family: null })
      continue
    }
    if (tok.kind !== 'word') continue
    const key = KEY.get(tok.w)
    const family = FAMILY_WORD.get(tok.w)
    const other = OTHER.has(tok.w)
    if (!key && !family && !other) continue
    const before = toks[i - 1]?.sentence === tok.sentence ? toks[i - 1]! : null
    const after = toks[i + 1]?.sentence === tok.sentence ? toks[i + 1]! : null
    if (after && after.kind === 'word' && DID.has(after.w)) continue
    // "Smt with nq", "with nq leading": named, and not traded.
    if ((key || family) && besideOnly(wordsOf(toks, i), Math.min(i, 8))) continue
    const beside = (!!before && (before.kind === 'num' || (before.kind === 'word' && BEFORE.has(before.w)))) || (!!after && (after.kind === 'num' || after.kind === 'time' || (after.kind === 'word' && AFTER.has(after.w))))
    if (beside) out.push({ tok: i, key: key ?? null, family: key ? null : family ?? null })
  }
  return out
}

/** The contracts he names that day, one of a family: "short 2 nq" says which one the other Nasdaq prices are of. */
export function namedThatDay(toks: readonly Tok[], clauses: readonly Clause[], usual: DayContext['usual']): DayContext['usual'] {
  const keys = new Set(clauses.flatMap((clause) => marketsNamed(toks, clause.t0, clause.t1)).map((named) => named.key))
  const out: DayContext['usual'] = { ...usual }
  for (const family of ['ES', 'NQ'] as const) {
    const of = [...keys].filter((key) => familyOfKey(key) === family)
    if (of.length === 1) out[family] = of[0]!
  }
  return out
}

/** The market of a trade: `clauses` are its own, `heading` what he says of the whole day. */
export function marketOf(toks: readonly Tok[], clauses: readonly Clause[], prices: ReadonlyArray<Hundredths | null>, heading: Named | null, context: DayContext): WordTrade['market'] {
  const said = (key: InstrumentKey | null): WordTrade['market'] => (key === null ? null : { key, from: 'words' })
  const keyOf = (named: Named): InstrumentKey | null => named.key ?? (named.family ? contractOf(named.family, context) : null)
  // Its In or Out; else a level of its own words ("9 in 9 out between 6951 and 6957").
  const price = prices.find((value) => value !== null) ?? clauses.flatMap((clause) => clause.prices)[0]?.value ?? null
  const priced = price === null ? null : familyOfPrice(price)
  const named = clauses.flatMap((clause) => marketsNamed(toks, clause.t0, clause.t1))
  // Gold, or another market that is none of his: nothing stands in for it.
  if (named.some((one) => one.key === null && one.family === null)) return null
  // "Did this on nq, long 7304": his prices are of the other one, so the name is a slip.
  const values = [...prices, ...clauses.flatMap((clause) => clause.prices.map((one) => one.value))].flatMap((value) => (value === null ? [] : [value / 100]))
  const keys = [...new Set(named.map(keyOf))].filter((key) => key === null || !otherScale(familyOfKey(key) ?? '', values))
  if (keys.length === 1) return said(keys[0]!)
  // Two named in one trade: the one its price fits, or neither.
  if (keys.length > 1) {
    const fits = keys.filter((key) => priced !== null && familyOfKey(key) === priced)
    return fits.length === 1 ? said(fits[0]!) : null
  }
  if (heading) {
    const key = keyOf(heading)
    if (key !== null && (priced === null || priced === familyOfKey(key))) return said(key)
  }
  if (priced !== null) return said(contractOf(priced, context))
  if (clauses.some((clause) => priceOfNone(toks, clause))) return null
  return context.instrument === null ? null : { key: context.instrument, from: 'default' }
}

const LEADS = set('short|long|shorted|longed|bought|sold|entered|in|at|from|out')
/** "Took a short 2310.50": a number told as a price that is on the scale of none of his markets. */
function priceOfNone(toks: readonly Tok[], clause: Clause): boolean {
  for (let i = clause.t0 + 1; i < clause.t1; i++) {
    const tok = toks[i]!
    if (tok.kind !== 'num' || tok.suffix || tok.mark || tok.whole || tok.value < 100 || familyOfPrice(Math.round(tok.value * 100)) !== null) continue
    const before = toks[i - 1]!
    if (before.kind === 'word' && LEADS.has(before.w)) return true
  }
  return false
}
