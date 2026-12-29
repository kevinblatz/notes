/**
 * The side of a setup he let go, when he tells it by what the market did and never says "long" or "short": "7304 bounced to the tick and
 * i was still drawing lines", "asia high got run, shift down", "7333 entry, 7336.5 stop. never pulled the trigger". Where the stop sat
 * settles it. Without one, everything that speaks of a side has to say the same: where price went from the level, what gave way there, what
 * the level was. One word against it, and the side stays open.
 *
 * Read from words as reading/pass.ts has them: lower case, no apostrophes, `#p` a price, `#t` a time, `#n` any other number.
 */

type Side = 'long' | 'short'

const words = (list: string): RegExp => new RegExp(`(?<![^ ])(?:${list})(?![^ ])`)
/** What went that way, before a bare "up" or "down": never "woke up", "sat down", "im up 20". */
const GOING = '(?:straight|way|shift|shifted|mss|cisd|structure|displacement|displaced|went|goes|going|gone|ran|run|runs|moved|move|trended|trending|shot|pushed|ground|drifted|turned|took off|right|then|leg|candle|closed back|flew|blew|ripped|melted|price|pts|points|handles|ticks|#n)'
const UP = words(`(?<!(?:im|i|was|am|me|day|account) )${GOING}(?: (?:right|back|all the way|like|straight|another|a|clean))* up(?! (?:here|early|late|at #t|in my))|up (?:only|we go|it went|all day|from there|move|leg|shift|candle|like #n|over #n)|higher|ripped|rallied|squeezed|bounced|bounces|bouncing|bounce|pumped|mooned|launched|reclaimed|reclaim|climbed|to the moon|exploded higher`)
const DOWN = words(`(?<!(?:im|i|was|am|me|day|account) )${GOING}(?: (?:right|back|all the way|like|straight|another|a|clean))* down(?! (?:here|early|late|at #t|in my))|down (?:only|we go|it went|all day|from there|move|leg|shift|candle|like #n|over #n)|lower|dumped|dumps|dropped|flushed|flush|tanked|fell|rejected|rejects|rejection|collapsed|cratered|rolled over|puked|sold off|sell off|nuked|broke down|faded|and died|it died|price died|then died`)
const HELD = words('(?:#p|it|level|that|lows?|zone|gap|ob|block|price|box|line|times?)(?: (?:just|again|still|actually|perfectly|to the tick|like a wall|clean))* (?:held|holds|holding)|(?:hold|held) (?:again|perfectly|up|like a|to the tick|twice|(?:two|three|#n) times)')
const LOW = '(?:lows?|pdl|pwl|pml|onl|eql|lod|sellside|sell side|ssl)'
const HIGH = '(?:highs?|pdh|pwh|pmh|onh|eqh|hod|buyside|buy side|bsl)'
const GAVE = '(?:swept|sweeps|sweep|sweeping|ran|run|raided|raid|purged|purge|grabbed|cleared|took out|took|taken|wicked|stop hunt|hunted|got)'
const between = '(?: (?!(?:and|but|then|so|,|low|lows|high|highs) )[^ .!?,]+){0,3}?'
const LOW_GAVE = words(`${GAVE}${between} ${LOW}|${LOW}(?: (?:got|was|were|just|finally))* ${GAVE}|under the ${LOW}`)
const HIGH_GAVE = words(`${GAVE}${between} ${HIGH}|${HIGH}(?: (?:got|was|were|just|finally))* ${GAVE}|(?:above|over) the ${HIGH}`)
const BULL = words('bullish|bull (?:flag|ob|fvg|gap|breaker|div|trap(?!s))|support|demand|dip (?:to|into|at|under)|came (?:back )?down (?:in)?to|(?:dipped|dropped|fell|drop|pulled back|pullback|retraced) (?:back )?(?:down )?(?:in)?to(?: (?:my|the))? #p|(?:bounce|reclaim) (?:at|off|from|of)|#p(?: (?:flat|even|exactly|to the tick))? (?:was|is|as) the (?:exact |actual |whole )?(?:low|lod|bottom)|low of the (?:day|move|morning|session)')
const BEAR = words('bearish|bear (?:flag|ob|fvg|gap|breaker|div)|resistance|supply|(?:pop|rip|push|squeeze|rally|pullback up) (?:in)?to|came (?:back )?up (?:in)?to|(?:popped|ripped|rallied|squeezed|pushed)(?: (?:back|up))* (?:in)?to(?: (?:my|the))? #p|(?:rejection|fade|failure) (?:at|off|from|of)|#p(?: (?:flat|even|exactly|to the tick))? (?:was|is|as) the (?:exact |actual |whole )?(?:high|hod|top)|high of the (?:day|move|morning|session)')
/** Before a price: price went there. */
const THERE = new Set('to|hit|into|now|its|at|tagged|by|reached|printed|saw|over|under'.split('|'))
/** After a price: it is there now, or was in the end. */
const LATER = new Set('now|later|an|within|in|by|already|before|when|half|after'.split('|'))
const STOPS = new Set('stop|stops|sl|stoploss|risk'.split('|'))
const NOT_WENT = new Set('stop|stops|sl|low|high|lows|highs|from|limit|bid|offer|entry|tp|target|and|between|marked|vwap|open|poc'.split('|'))
const RANGE = /(?:^| )(?:in|inside|between|range|ranged|ranging|chop|chopped|chopping|stuck|pinned|sat|sitting|sideways)(?: [^ .!?]+){0,3}? #p (?:-|–|—|to|and|\/) #p(?: |$)/
/** So near the level that it is still the level. */
const NEAR = 200

/** `level` is where the price he would have had stands in `line`, or null when he names none; `prices` holds every price by its token. */
export function sideByTurn(line: readonly string[], prices: ReadonlyMap<number, number>, level: number | null): Side | null {
  const price = level === null ? undefined : prices.get(level)
  if (level !== null && price !== undefined) {
    for (const [k, other] of prices) {
      if (k === level || other === price) continue
      const before = line.slice(Math.max(0, k - 4), k)
      const near = before.slice(before.findLastIndex((word) => word === '#p' || /^[.,;!?\n]$/.test(word)) + 1)
      if (near.some((word) => STOPS.has(word)) || (STOPS.has(line[k + 1] ?? '') && !near.some((word) => word === 'target' || word === 'tp'))) return other < price ? 'long' : 'short'
    }
  }
  const votes = new Set<Side>()
  if (level !== null && price !== undefined) {
    for (const [k, other] of prices) {
      if (k <= level || Math.abs(other - price) < NEAR || NOT_WENT.has(line[k - 1] ?? '') || NOT_WENT.has(line[k - 2] ?? '')) continue
      if (THERE.has(line[k - 1] ?? '') || LATER.has(line[k + 1] ?? '') || ['-', '>', '–', '—'].includes(line[k - 1] ?? '')) votes.add(other > price ? 'long' : 'short')
    }
  }
  const text = line.join(' ').replaceAll('\n', '.')
  // "Price sat in 7308-7319": where it was all day, no way it went.
  if (level !== null && RANGE.test(line.slice(Math.max(0, level - 6), level + 3).join(' '))) return null
  // From the level on it is what price did there; before it, how it came.
  const after = level === null ? text : line.slice(level).join(' ').replaceAll('\n', '.')
  const last = (find: RegExp, from: string): number => [...from.matchAll(new RegExp(find.source, 'g'))].at(-1)?.index ?? -1
  const up = last(UP, after)
  const down = last(DOWN, after)
  const high = new RegExp(`(?<![^ ])(?:${HIGH}|resistance)(?![^ ])`).test(text)
  // ("Judas up into the pdh then straight down": the last of them is where it went.)
  if (up >= 0 || down >= 0) votes.add(up > down ? 'long' : 'short')
  else if (HELD.test(after)) votes.add(high ? 'short' : 'long')
  if (LOW_GAVE.test(text) !== HIGH_GAVE.test(text)) votes.add(LOW_GAVE.test(text) ? 'long' : 'short')
  if (BULL.test(text)) votes.add('long')
  if (BEAR.test(text)) votes.add('short')
  return votes.size === 1 ? [...votes][0]! : null
}
