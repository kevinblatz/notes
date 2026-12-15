import type { Entry } from '@shared/trades/types'
export interface Moment {
  id: string
  kind: 'idea' | 'entry' | 'exit' | 'pass' | 'note'
  at: number
  text: string
  symbol?: string
  entryId?: string
  image?: boolean
  imageAt?: number
  direction?: 'long' | 'short'
  group?: string
  manual?: boolean
  auto?: boolean
}
export const names: Record<Moment['kind'], string> = { idea: 'Idea', entry: 'Entry', exit: 'Exit', pass: 'Pass', note: 'Note' }
export const cleanSpeech = (s: string) =>
  s
    .trim()
    .replace(/^(?:(?:hey|okay|ok)[, .]+)?(?:heyq|q|cue|queue)\b[,. !:]*/i, '')
    .trim()
export function readDecision(text: string): Moment['kind'] | undefined {
  const words = cleanSpeech(text).replace(/’/g, "'")
  if (
    !words ||
    /\?|^(?:what|can|should|would|do|how|when|where|why)\b|\b(?:do not|don't|cancel|never mind|should i|if i|what if|did i|would i|can you|do you|have i|does this|is this)\b/i.test(
      words
    )
  )
    return
  if (
    /^(?:i(?:'m| am) (?:all )?out|i closed (?:it|the trade|my position)|i just exited|mark (?:my )?exit|exited (?:the trade|my position)|flat now)(?=$|[.,!:]|\s+(?:of (?:the trade|my position|mes|es|mnq|nq)|at\b|because|on (?:mes|es|mnq|nq)))/i.test(
      words
    )
  )
    return 'exit'
  if (
    /^(?:i(?:'m| am) in|just got in|mark (?:my )?entry|i just entered)(?=$|[.,!:]|\s+(?:at|now|long|short|mes|mnq|nq|es|on (?:mes|es|mnq|nq))\b)/i.test(
      words
    )
  )
    return 'entry'
  if (
    /^(?:(?:i(?:'m| am| just)? )?(?:pass(?:ing|ed)? on|skipped) (?:this|that|the|a|my|mes|mnq|es|nq)|(?:log|mark|save) (?:a |this )?pass\b|i(?:'m| am) passing[.! ]*$|pass[.! ]*$)/i.test(
      words
    )
  )
    return 'pass'
  if (
    /^(?:my (?:thesis|bias|trade idea|plan) (?:is|for)|(?:save |log |mark )?(?:trade idea|thesis|idea)(?:[,:.]|\s+(?:for|long|short|mes|mnq|es|nq))|(?:i(?:'m| am) )?(?:looking at|considering|watching for|planning|about to enter|thinking (?:about|of))\b(?=[^?]*(?:\blong\b|\bshort\b|\bentry\b|\bsetup\b|\btrade\b)))/i.test(
      words
    )
  )
    return 'idea'
  if (/^(?:bookmark(?: this)?|mark this moment|add (?:a )?bookmark)\b/i.test(words)) return 'note'
}
export function observed(text: string) {
  const symbols = [...new Set(text.toUpperCase().match(/\b(?:MNQ|NQ|MES|ES|MCL|CL|MGC|GC|YM|MYM|M2K|RTY)\b/g))]
  const up = /\b(long|bullish|buy)\b/i.test(text)
  const down = /\b(short|bearish|sell)\b/i.test(text)
  const direction: Moment['direction'] = up === down ? undefined : up ? 'long' : 'short'
  return { symbol: symbols.length === 1 ? symbols[0] : undefined, direction }
}
export function buildDecision(kind: Moment['kind'], text: string, at: number, prior: Moment[], id: string): Moment {
  const base = { kind, id, text, at, ...observed(text) }
  if (kind === 'idea') return { ...base, group: id }
  const recent = prior.filter((x) => x.at <= at && x.at >= at - 4 * 3600000 && x.group && x.kind !== 'note')
  const closed = new Set(recent.filter((x) => x.kind === 'exit' || x.kind === 'pass').map((x) => x.group))
  const open = recent.filter(
    (x) =>
      !closed.has(x.group) &&
      (!base.symbol || !x.symbol || x.symbol === base.symbol) &&
      (!base.direction || !x.direction || x.direction === base.direction)
  )
  const eligible = open.filter((x) => {
    if (kind === 'entry' || kind === 'pass')
      return x.kind === 'idea' && x.at >= at - 45 * 60000 && !recent.some((y) => y.kind === 'entry' && y.group === x.group)
    return x.kind === 'entry'
  })
  // Do not let "I'm in" pick one of several live ideas.
  if (eligible.length !== 1) return { ...base, group: id }
  const from = eligible[0]!
  return { ...base, group: from.group, symbol: base.symbol ?? from.symbol, direction: base.direction ?? from.direction }
}
/**
 * The Moments linked on purpose to one trade, linked to another instead: a said-only entry linked
 * by hand to the trade his file brought (trades/said/SaidOnly.tsx). Q's own note of "Log a trade"
 * and a link he made by hand move; an automatic link follows the fills by itself and stays as it
 * is. Each moved one is then a link by hand, so no automatic link takes it away.
 */
export function movedMoments(rows: readonly Moment[], fromId: string, toId: string): Moment[] {
  if (fromId === toId) return []
  return rows.filter((m) => m.entryId === fromId && !m.auto).map((m) => ({ ...m, entryId: toId, manual: true }))
}
type Fill = { id: string; at: number; out: number | null; symbol: string; direction: string }
// Index once by entry time. Only one nearby *actual* execution may claim a
// bookmark. A later corrected import or deletion can remove the link.
export function reconcileMoments(rows: Moment[], entries: readonly Entry[]): Moment[] {
  const live = new Set<string>()
  const fills: Fill[] = []
  for (const entry of entries) {
    const d = entry.data
    if (entry.deletedAt != null || d.draft || d.kind !== 'trade') continue
    live.add(entry.id)
    if (!d.missed && d.imported && d.direction && d.instrument)
      fills.push({ id: entry.id, at: d.imported.tIn, out: d.imported.tOut, symbol: d.instrument, direction: d.direction })
  }
  fills.sort((a, b) => a.at - b.at)
  const groups = new Map<string, Moment[]>()
  for (const row of rows) {
    if (!row.group || row.kind === 'pass' || row.kind === 'note') continue
    const set = groups.get(row.group) ?? []
    set.push(row)
    groups.set(row.group, set)
  }
  for (const row of rows) if ((row.kind === 'pass' || row.manual) && row.group) groups.delete(row.group)
  const links = new Map<string, string>()
  const claims = new Map<string, number>()
  for (const [group, set] of groups) {
    const ref = set.find((x) => x.kind === 'entry') ?? set.find((x) => x.kind === 'idea') ?? set[0]!
    if (!ref.symbol || !ref.direction || ref.kind === 'exit') continue
    const start = ref.at - (ref.kind === 'entry' ? 120000 : 0)
    const end = ref.at + (ref.kind === 'entry' ? 120000 : 45 * 60000)
    let a = 0,
      b = fills.length
    while (a < b) {
      const mid = (a + b) >> 1
      if (fills[mid]!.at < start) a = mid + 1
      else b = mid
    }
    const fits = []
    for (let i = a; i < fills.length && fills[i]!.at <= end; i++) {
      const f = fills[i]!
      if (
        f.symbol === ref.symbol &&
        f.direction === ref.direction &&
        set.every(
          (m) =>
            (m.kind !== 'idea' || m.at <= f.at) && (m.kind !== 'exit' || (f.out !== null && Math.abs(m.at - f.out) <= 120000))
        )
      )
        fits.push(f)
    }
    if (fits.length === 1) {
      const key = fits[0]!.id
      links.set(group, key)
      claims.set(key, (claims.get(key) ?? 0) + 1)
    }
  }
  return rows.map((m) => {
    if (m.manual || (m.entryId && !m.auto)) return m.entryId && !live.has(m.entryId) ? { ...m, entryId: undefined } : m
    const link = m.group ? links.get(m.group) : undefined
    return link && claims.get(link) === 1
      ? { ...m, entryId: link, auto: true }
      : m.auto
        ? { ...m, auto: undefined, entryId: undefined }
        : m
  })
}
