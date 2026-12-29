import { CT, LAST_YEAR, MINUTE_MS } from '@shared/bias/clock'
import { joinTwins } from '@shared/trades/twins'
import type { Entry } from '@shared/trades/types'
export interface Moment {
  id: string
  kind: 'idea' | 'entry' | 'exit' | 'pass' | 'note'
  /** The moment it is about: when he said it, or the video time a replay bookmark points at. */
  at: number
  /**
   * When he wrote it, by the app clock. Moments saved before this field existed (0.8.1) have none:
   * an older idea, entry, exit or pass was written at its `at`, an older note is unknown (writtenTime).
   */
  writtenAt?: number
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

/**
 * One of them as it was stored, read by itself: nothing when it is none, and a field that cannot be
 * read is only left out. Every field is there, in the same order, so that two can be compared and a
 * stored one loses what this one lost (@shared/qDays.ts).
 */
export function readMoment(value: unknown): Moment | undefined {
  const m = (typeof value === 'object' && value ? value : {}) as Record<string, unknown>
  const time = (t: unknown) => (known(t) && t >= 0 && t <= LAST_YEAR ? t : undefined)
  const words = (t: unknown) => (typeof t === 'string' ? t : undefined)
  const yes = (t: unknown) => (t === true ? true : undefined)
  const [id, text, at] = [words(m.id), words(m.text), time(m.at)]
  if (!id || text === undefined || at === undefined || typeof m.kind !== 'string' || !Object.hasOwn(names, m.kind)) return undefined
  return {
    id,
    kind: m.kind as Moment['kind'],
    at,
    // One that is there and no time proves nothing (writtenTime): it stays that way.
    writtenAt: m.writtenAt === undefined ? undefined : (time(m.writtenAt) ?? NaN),
    text,
    symbol: words(m.symbol),
    direction: m.direction === 'long' || m.direction === 'short' ? m.direction : undefined,
    entryId: words(m.entryId),
    group: words(m.group),
    manual: yes(m.manual),
    image: yes(m.image),
    imageAt: time(m.imageAt)
  }
}

/** How long Q may take to save words said at the chart and still call them written at that moment. */
export const LIVE_GRACE_MS = 5_000
/**
 * "live": written at the moment it marks (or before it). "hindsight": written later, like a
 * bookmark added while watching the replay. "unknown": an older note with no written time.
 */
export type Receipt = 'live' | 'hindsight' | 'unknown'
type Stamped = { at: number; writtenAt?: number; kind?: string }
const known = (t: unknown): t is number => typeof t === 'number' && Number.isFinite(t)
/** The kinds 0.8.1 only ever saved at the moment he said them (writtenTime). */
const SAVED_LIVE: ReadonlySet<string> = new Set<Moment['kind']>(['idea', 'entry', 'exit', 'pass'])
/**
 * When it was written. Moments saved before Q kept a written time (0.8.1) have none, and 0.8.1's
 * own code says when they were written:
 * - every idea, entry, exit and pass ("Looking at an MES long", "I'm in", "I'm out", "I'm passing")
 *   was saved by coach.ts through `logDecision(kind, body, appNow())`, so its `at` is when he wrote it;
 * - a note came from "Log a trade" (`logDecision('note', body, appNow(), entryId)`, live), from a
 *   typed or spoken "bookmark this" (the same path as an idea, live), or from a replay bookmark
 *   (tape/Player.tsx `writeMoment({ kind: 'note', at: draft.at })`), whose `at` is the video time
 *   he was watching, hours or days before he wrote it;
 * - neither kind stored a written time.
 * So an older idea, entry, exit or pass reads as live, written at its `at`, and keeps counting in
 * Behavior and Similar setups. An older note stays unknown: nothing tells a live one from a
 * backdated one. A written time that is there always decides, and one that is there but no time
 * (NaN) proves nothing.
 */
export function writtenTime(m: Stamped): number | undefined {
  if (m.writtenAt != null) return known(m.writtenAt) ? m.writtenAt : undefined
  return m.kind !== undefined && SAVED_LIVE.has(m.kind) && known(m.at) ? m.at : undefined
}
/**
 * One minute in milliseconds (bias/clock.ts), here for receiptOf's `span`: a time he types
 * ("passed on the 9:35 long") names the whole minute from 9:35:00, and `at` is its start.
 */
export { MINUTE_MS }
/**
 * `span` is how long the moment lasts: 0 for a bookmark, which keeps its millisecond, and
 * MINUTE_MS for a typed clock time, so words logged at 9:35:40 about "9:35" were written at it.
 */
export function receiptOf(m: Stamped, span = 0): Receipt {
  const written = writtenTime(m)
  if (written === undefined) return 'unknown'
  return written - m.at > span + LIVE_GRACE_MS ? 'hindsight' : 'live'
}
/** Proof that it was written before `t`, by writtenTime: an older pass or idea by its `at`, an older note never. */
export function writtenBefore(m: Stamped, t: number) {
  const written = writtenTime(m)
  return written !== undefined && written < t
}
const stamp = new Intl.DateTimeFormat('en-US', {
  timeZone: CT,
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short'
})
/** The plain line shown beside a bookmark, e.g. "Hindsight · written Dec 15, 4:12 PM CST". */
export function receiptText(m: Stamped) {
  const kind = receiptOf(m)
  if (kind === 'unknown') return 'Written time unknown'
  return kind === 'hindsight' ? 'Hindsight · written ' + stamp.format(writtenTime(m)!) : 'Written live'
}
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
    /^(?:(?:i(?:'m| am| just)? )?(?:pass(?:ing|ed)? on|skipped) (?:it|this|that|the|a|my|mes|mnq|es|nq)|(?:log|mark|save) (?:a |this )?pass\b)/i.test(words) ||
    // With or without his reason: "I'm passing, no shift yet". An eval he is passing is no setup.
    (/^(?:i(?:'m| am) passing|pass)(?=[.! ]*$|[.,;:!]\s|\s+(?:because|bc|cause|cuz|no|not|too)\b)/i.test(words) && !/\b(?:evals?|evaluations?|accounts?|combines?|challenges?|tests?)\b/i.test(words))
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
type Fill = { id: string; at: number; out: number | null; symbol: string; direction: 'long' | 'short' }
/** How far his word and the fill may be apart. */
const NEAR = 2 * MINUTE_MS
// Index once by entry time. Only one nearby *actual* execution may claim a
// bookmark. A later corrected import or deletion can remove the link.
export function reconcileMoments(rows: Moment[], entries: readonly Entry[]): Moment[] {
  const live = new Set<string>()
  const fills: Fill[] = []
  const trades = entries.filter((entry) => entry.deletedAt == null && !entry.data.draft && entry.data.kind === 'trade')
  for (const { id } of trades) live.add(id)
  // A trade his Eval and Funded calendars each hold is one execution: its Eval copy's.
  for (const { id, data: d } of joinTwins(trades, 'eval')) {
    if (!d.missed && d.imported && d.direction && d.instrument)
      fills.push({ id, at: d.imported.tIn, out: d.imported.tOut, symbol: d.instrument, direction: d.direction })
  }
  fills.sort((a, b) => a.at - b.at)
  const closed = fills.filter((f) => f.out !== null).sort((a, b) => a.out! - b.out!)
  /** The one fill that starts (or ends) in reach and that nothing in `said` speaks against. Of two, neither. */
  const only = (sorted: Fill[], time: 'at' | 'out', from: number, to: number, said: Moment[]): Fill | undefined => {
    let a = 0,
      b = sorted.length
    while (a < b) {
      const mid = (a + b) >> 1
      if (sorted[mid]![time]! < from) a = mid + 1
      else b = mid
    }
    let found: Fill | undefined
    for (let i = a; i < sorted.length && sorted[i]![time]! <= to; i++) {
      const f = sorted[i]!
      const fits = said.every(
        (m) =>
          (!m.symbol || m.symbol === f.symbol) &&
          (!m.direction || m.direction === f.direction) &&
          (m.kind !== 'idea' || m.at <= f.at) &&
          (m.kind !== 'exit' || (f.out !== null && Math.abs(m.at - f.out) <= NEAR))
      )
      if (!fits) continue
      if (found) return undefined
      found = f
    }
    return found
  }
  const groups = new Map<string, Moment[]>()
  for (const row of rows) {
    if (!row.group || row.kind === 'pass' || row.kind === 'note') continue
    const set = groups.get(row.group) ?? []
    set.push(row)
    groups.set(row.group, set)
  }
  for (const row of rows) if ((row.kind === 'pass' || row.manual) && row.group) groups.delete(row.group)
  const links = new Map<Moment, { fill: Fill; claim: string }>()
  // A trade is entered once and closed once: two that say so, and neither has it.
  const claims = new Map<string, number>()
  const link = (said: Moment[], fill: Fill, end: 'in' | 'out'): void => {
    const claim = end + ' ' + fill.id
    claims.set(claim, (claims.get(claim) ?? 0) + 1)
    for (const m of said) links.set(m, { fill, claim })
  }
  for (const set of groups.values()) {
    const ref = set.find((x) => x.kind === 'entry') ?? set.find((x) => x.kind === 'idea')
    const exits = set.filter((x) => x.kind === 'exit')
    // "I'm in" is known by its time. An idea comes up to 45 minutes before, so it has to name its market and side.
    const entered = (said: Moment[]): Fill | undefined =>
      !ref || (ref.kind === 'idea' && (!ref.symbol || !ref.direction))
        ? undefined
        : only(fills, 'at', ref.at - (ref.kind === 'entry' ? NEAR : 0), ref.at + (ref.kind === 'entry' ? NEAR : 45 * MINUTE_MS), said)
    const fill = entered(set)
    if (fill) {
      link(set, fill, 'in')
      if (exits.length) link([], fill, 'out')
      continue
    }
    if (exits.length !== 1) continue
    // His "I'm out" by itself, or put with an earlier "I'm in" he never closed: each then goes by its own time.
    const out = only(closed, 'out', exits[0]!.at - NEAR, exits[0]!.at + NEAR, exits)
    const said = set.filter((x) => x.kind !== 'exit')
    const own = said.length ? entered(said) : undefined
    if (!out || (said.length && (!own || own === out))) continue
    link(exits, out, 'out')
    if (own) link(said, own, 'in')
  }
  return rows.map((m) => {
    if (m.manual || (m.entryId && !m.auto)) return m.entryId && !live.has(m.entryId) ? { ...m, entryId: undefined } : m
    const found = links.get(m)
    // What he did not say, his file does: its market and side.
    return found && claims.get(found.claim) === 1
      ? { ...m, entryId: found.fill.id, auto: true, symbol: m.symbol ?? found.fill.symbol, direction: m.direction ?? found.fill.direction }
      : m.auto
        ? { ...m, auto: undefined, entryId: undefined }
        : m
  })
}
