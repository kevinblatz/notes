/**
 * What kind of setup one is, named as he does: a sweep of the London low is one "London low sweep", never a
 * sweep, a session's low and "Session high / low" beside each other. The same trades counted under each kind.
 * The one place for it: Q's answers, what Q says by itself (keeps.ts) and "What you let go" all count by these.
 *
 *   kindsOf(rows, names)   the kinds there are, the one there most often first
 *   someOf(name, n)        "5 London low sweeps", "2 order blocks", "3 VWAP setups"; oneOf(name): "VWAP setup"
 */
import { tagName, type NamesOf } from './scope'
import type { Idea } from './trades'

export type Named = Pick<Idea, 'id' | 'side' | 'tags' | 'charts'>
export interface Kind<T extends Named = Named> {
  /** "sweep:pdl", "fvg", "fvg@5m": what is before the @ is the same thing on any chart. */
  id: string
  name: string
  /** How much it says of the setup. 0: too little to be told by itself ("HTF aligned"). */
  telling: 0 | 1 | 2 | 3 | 4
  rows: T[]
}

/** Levels a sweep is of, by the side of the market they lie on. */
const LOWS = /^(?:pdl|pwl|onl|lod|eql|ssl|session-hl:.*-low)$/
const HIGHS = /^(?:pdh|pwh|onh|hod|eqh|bsl|session-hl:.*-high)$/
/** Where he stood, not what he saw: every setup has them. */
const AROUND = new Set(['htf-aligned', 'premium-discount', 'dol', 'killzone', 'macro', 'displacement'])
/** Names of the built-in lists that are plain words: small inside a sentence. */
const PLAIN = new Set(['sweep', 'ob', 'breaker', 'displacement', 'eqh', 'eql', 'ssl', 'bsl', 'dol', 'session-hl', 'premium-discount', 'killzone', 'macro', 'continuation', 'reversal', 'orb'])
const CHARTS: Readonly<Record<string, string>> = { '1h': '1H', '4h': '4H', D: 'daily', W: 'weekly' }

function nameOf(id: string, names: NamesOf): string {
  const name = tagName(id, names)
  return PLAIN.has(id) && /^[A-Z][a-z]/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name
}
/** The levels a sweep of his is of: a long comes off a swept low and a short off a swept high; the others he names are where he looked it to go. */
function swept({ side, tags }: Named): string[] {
  const levels = tags.filter((id) => LOWS.test(id) || HIGHS.test(id))
  return side ? levels.filter((id) => (side === 'long' ? LOWS : HIGHS).test(id)) : levels.slice(0, 1)
}

type Thing = Pick<Kind, 'id' | 'name' | 'telling'> & { charts: readonly string[] }
/** Everything a setup is, each once. */
function thingsIn(row: Named, names: NamesOf): Thing[] {
  const { tags } = row
  const sweep = tags.includes('sweep')
  const levels = sweep ? swept(row) : []
  const things: Thing[] = levels.map((id) => ({ id: `sweep:${id}`, name: `${nameOf(id, names)} sweep`, telling: 4, charts: [] }))
  const fibs = tags.some((id) => /^ote\d/.test(id))
  const session = tags.some((id) => id.startsWith('session-hl:'))
  for (const id of tags) {
    const level = LOWS.test(id) || HIGHS.test(id) || id === 'session-hl'
    // The sweep has said its level; his OTE is one of the fibs, and "Session high / low" one of the sessions'.
    if ((id === 'sweep' && levels.length > 0) || (level && sweep) || (id === 'ote' && fibs) || (id === 'session-hl' && session)) continue
    things.push({ id, name: nameOf(id, names), telling: AROUND.has(id) ? 0 : level || id === 'sweep' ? 1 : 2, charts: [...(row.charts.get(id) ?? [])] })
  }
  return things
}

/** Each of every kind it has, once in each. A chart is in the name when at least half of them are on it ("5m FVG" 3 times, "other FVG" twice); else it is one kind ("FVG"). */
export function kindsOf<T extends Named>(rows: readonly T[], names: NamesOf): Array<Kind<T>> {
  const all = new Map<string, { thing: Thing; rows: T[]; charts: Map<string, T[]> }>()
  for (const row of rows)
    for (const thing of thingsIn(row, names)) {
      const group = all.get(thing.id) ?? { thing, rows: [], charts: new Map<string, T[]>() }
      all.set(thing.id, group)
      group.rows.push(row)
      for (const chart of thing.charts) group.charts.set(chart, [...(group.charts.get(chart) ?? []), row])
    }
  const kinds: Array<Kind<T>> = []
  for (const { thing, rows: of, charts } of all.values()) {
    const named = [...charts].filter(([, on]) => on.length === of.length || (on.length > 1 && on.length * 2 >= of.length))
    for (const [chart, on] of named) kinds.push({ id: `${thing.id}@${chart}`, name: `${CHARTS[chart] ?? chart} ${thing.name}`, telling: thing.telling && 3, rows: on })
    const rest = of.filter((row) => !named.some(([, on]) => on.includes(row)))
    if (rest.length) kinds.push({ id: named.length ? `${thing.id}@` : thing.id, name: (named.length ? 'other ' : '') + thing.name, telling: named.length ? 0 : thing.telling, rows: rest })
  }
  return kinds.sort((a, b) => b.rows.length - a.rows.length || b.telling - a.telling || (a.id < b.id ? -1 : 1))
}

/** Names that are the thing itself, so that two of them are "two sweeps"; of the others there are "two VWAP setups". */
const COUNTED = /(?:sweep|FVG|BPR|CISD|NWOG|NDOG|block|breaker|gap|continuation|reversal|breakout|swing|bullet|unicorn|soup|model)$/i
export const oneOf = (name: string): string => (COUNTED.test(name) ? name : `${name} setup`)
export const someOf = (name: string, n: number): string => `${n} ${oneOf(name)}${n === 1 ? '' : 's'}`
