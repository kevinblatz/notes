/**
 * The trades he took that only his notes tell of, asked of by themselves. They are in no figure: with a journal that
 * has trades they stand beside its numbers (say.ts `notesTell`), and with an empty one they are all there is to answer
 * "how many longs did I take" and "when did I last take a short" from. Always said to be by his notes, and never money or a rate.
 */
import { capital, dayWords, lastOf, listed, onDay, say, tradeWords, type Of } from './say'
import { thingsOf } from './scope'
import { passOf, pick, type Wrote } from './trades'
import { FILTER_SLOTS, isSet, type Answer, type Ask } from './types'

/** Those that fit the question; what a note never says (`UNKNOWN`) leaves none out. */
export function takenByNotes(ask: Ask, of: Of): Wrote[] {
  const rows = new Map(of.wrote.map((row) => [passOf(row.note.entry, of.config.profile.timeZone, row.note), row]))
  const fit = pick([...rows.keys()], { ...ask, taken: null, order: null, nth: null, onward: null, outcome: null, size: null, sleep: null, ended: null, held: null }, of.usual).rows
  return lastOf(fit.map((idea) => rows.get(idea)!).filter(({ outcome }) => !ask.outcome || outcome === ask.outcome), ask.last)
}
/** What no note says of a trade. */
const UNKNOWN = ['order', 'nth', 'onward', 'size', 'sleep', 'ended', 'held'] as const
export const howMany = (rows: readonly Wrote[]): number => rows.reduce((sum, { count }) => sum + count, 0)
const RESULTS = [['win', 'won'], ['loss', 'lost'], ['breakeven', 'got out of even']] as const

/** "By your notes you lost today’s 9:20 short." */
export function wroteWords(row: Wrote, of: Of): string {
  const did = RESULTS.find(([outcome]) => outcome === row.outcome)?.[1]
  const name = row.count > 1 ? `${row.count} ${row.side ?? 'trade'}s ${onDay(row.day, of)}` : tradeWords(row, of)
  return say(did ? `By your notes you ${did === 'got out of even' ? `got out of ${name} even` : `${did} ${name}`}.` : `Your notes tell of ${name}, not how it went.`, `${row.count > 1 ? 'They aren’t' : 'It isn’t'} in your journal, so I don’t count ${row.count > 1 ? 'them' : 'it'}.`)
}
/** With no trade in his journal: what his notes say to a question of how many, how they went or the last one; null when it is none of these. */
export function byNotes(ask: Ask, of: Of): Answer | null {
  if (of.starts !== null || !of.wrote.length || !/^(?:count|record|recap)$/.test(ask.want) || ask.versus || ask.axis || ask.measure || ask.trade || ask.unit !== 'trade' || ask.days?.part || ask.doubts || UNKNOWN.some((slot) => isSet(ask[slot]))) return null
  const rows = takenByNotes(ask, of)
  if (ask.last === 1) {
    const row = rows[0]
    if (!row) return { text: 'None that your notes tell of, and there’s none in your journal yet.' }
    return { text: `${capital(dayWords(row.day, of))}, ${tradeWords(row, of, false)}, by your notes. It isn’t in your journal.`, entry: row.id }
  }
  const n = howMany(rows)
  if (ask.want === 'count' && /\bhow many\b/.test(ask.said)) {
    if (!n) return { text: 'None by your notes, and none in your journal yet.' }
    return n === 1 ? { text: `1 by your notes, ${tradeWords(rows[0]!, of)}. None in your journal yet.`, entry: rows[0]!.id } : { text: `${n} by your notes, none in your journal yet.` }
  }
  // "How did I do on Friday" is told by what they were (say.ts `outside`); "how are my shorts" by how they went.
  if (!n || ask.last !== null || !FILTER_SLOTS.some((slot) => slot !== 'days' && slot !== 'clock' && isSet(ask[slot]))) return null
  if (rows.length === 1) return { text: wroteWords(rows[0]!, of), entry: rows[0]!.id }
  const went = RESULTS.map(([outcome, did]) => [howMany(rows.filter((row) => row.outcome === outcome)), did] as const).filter(([some]) => some > 0)
  const rest = n - went.reduce((sum, [some]) => sum + some, 0)
  return { text: say(`By your notes you took ${thingsOf(n, { ...ask, outcome: null }, of.config)}${went.length ? `: ${listed(went.map(([some, did]) => `${some} ${did}`))}` : ''}.`, went.length > 0 && rest > 0 && `You didn’t say how ${rest === 1 ? 'the other one' : `the other ${rest}`} went.`, 'None in your journal yet, so no dollars.') }
}
