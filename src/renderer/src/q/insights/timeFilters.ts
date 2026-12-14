import { CT, ctMinutes } from '@shared/bias/clock'
import { clockText } from '@shared/trades/time'
import type { Basis, Journal, Observation } from './model'

type Window = {
  label: string
  accepts: (milliseconds: number) => boolean
  cues: string[]
  pairs: string[]
  basis?: Basis
  fees: boolean
  tagged: boolean
}
type Problem = { problem: string }

const minute = 60_000
const hour = String.raw`(?:noon|midnight|\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b`
const zone = String.raw`(?:\s*(?:chicago(?: time)?|central(?: time)?|c[ds]?t)\b)?`
const span = new RegExp(
  String.raw`\b(?:(?:between|from)\s+)?(${hour})${zone}\s*(and|to|until|through|[-–—])\s*(${hour})${zone}`,
  'i'
)
const bound = new RegExp(
  String.raw`\b(at or after|at or before|no later than|earlier than|later than|before|prior to|after|at|since|from|by|until|through)\s+(${hour})${zone}`,
  'i'
)
const explicit = /\d:\d{2}\b|\d\s*(?:am|pm|chicago|central|c[ds]?t)\b|\b(?:noon|midnight)\b/
const help = 'Use one Chicago entry time or range, such as “before 10 AM CT” or “between 8:30 AM and 10 AM CT”.'
const noFilter =
  'I couldn’t apply every filter. Ask for one market and side, saved tags and a Chicago entry time. I didn’t use broader results.'
const ignore =
  /\b(?:what if|if i (?:only|stopped)|replay|simulate|stop after|stopped after|drawdown limit|review my .* on \d{4}-|coach me|learn from|teach|explain|define|lesson|quiz|should i|about to|this chart|this setup|like this|similar (?:setup|chart|trade)|(?:review|show|find|open|pull up) (?:me )?(?:my |the )?(?:(?:mnq|mes|es|nq) )?(?:trade|long|short|entry) (?:on|at)|what should|will this|how (?:do|can) i (?:use|find|enter|learn)|where is|evaluate)\b/i
const duration =
  /\b(?:before|after|at|from|between)\s+\d+\s*(?:consecutive )?(?:m(?:in(?:ute)?s?)?|h(?:ours?)?|trades?|losses?|wins?|contracts?|days?)\b/i
const allowed = new Set(
  'a an the my our i me we us you please q hey tell give show get check list calculate pull up do did does had have has was are were is am what whats s how many much often all of that those which for on when with to and in at from by as had after following using if tagged marked logged log took taken placed entered trade trades trading entry entries fills opened open time minutes stats statistics results result performance perform performed profit profits loss losses profitable profitability net gross total average avg per over make made money dollars fees fee commissions commission pay paid won win wins rate rates winrate winning percentage percent flat breakeven r pnl p l count return returns report recap journal history setup setups confluence confluences tags tag during look like compared chicago ct central'.split(
    ' '
  )
)

function parsePoint(raw: string) {
  const value = raw.trim()
  if (value === 'noon') return 720
  if (value === 'midnight') return 0
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(value)
  if (!match) return
  const h = Number(match[1]),
    m = Number(match[2] ?? 0),
    period = match[3]
  if (m >= 60 || h >= 24 || (period && (h === 0 || h > 12))) return
  return (period ? (h % 12) + (period === 'pm' ? 12 : 0) : h) * 60 + m
}

// Time clauses are removed before label matching so "10 AM" cannot be
// mistaken for a chart timeframe. Unknown qualifiers fail closed.
function clockClause(question: string): { label: string; accepts: (ms: number) => boolean; rest: string } | Problem | undefined {
  const text = question
    .toLowerCase()
    .replace(/\b([ap])\.m\.?/g, '$1m')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text || ignore.test(text)) return
  if (/\b\d{4}-\d{2}-\d{2}\b/.test(text)) return explicit.test(text) ? { problem: noFilter } : undefined
  const range = span.exec(text)
  const single = bound.exec(text)
  const hit = range ?? single
  if (!hit) {
    if (
      explicit.test(text) &&
      /\b(?:win ?rate|stats|results|perform(?:ance)?|profit|pnl|trades?|fees|longs?|shorts?)\b/.test(text)
    )
      return { problem: help }
    return
  }
  // Keep duration and day-sequence questions on their usual handlers.
  if (!explicit.test(hit[0]) && (duration.test(text) || (range && !/^(?:between|from)\b/.test(hit[0])))) return
  if (!explicit.test(hit[0]) && /^(?:at|by|from)\s/.test(hit[0])) return
  if (/\b(?:[epm][ds]?t|gmt|utc|new york(?: time)?|eastern|pacific|mountain|local time)\b/i.test(text)) return { problem: help }
  const rest = text.slice(0, hit.index) + ' ' + text.slice(hit.index + hit[0].length)
  if (explicit.test(rest) || bound.test(rest) || /\b(?:exit|exited|closed|closing|before closing)\b/.test(rest))
    return { problem: help }
  if (range) {
    const left = range[1]!.trim(),
      right = range[3]!.trim()
    let a = parsePoint(left),
      b = parsePoint(right)
    if (a !== undefined && b !== undefined) {
      // "8:30 to 10 PM" and "11 AM to 1" use the shorter forward
      // interval. An explicit zero-padded 24-hour time keeps its meaning.
      if (/[ap]m$/.test(right) && /^(?:[1-9]|1[0-2])(?::\d\d)?$/.test(left)) {
        const back = (((b - a) % 720) + 720) % 720
        if (back > 0) a = (b - back + 1440) % 1440
      }
      if (/[ap]m$/.test(left) && /^(?:[1-9]|1[0-2])(?::\d\d)?$/.test(right)) {
        const forward = (((b - a) % 720) + 720) % 720
        if (forward > 0) b = (a + forward) % 1440
      }
    }
    if (a === undefined || b === undefined || a === b) return { problem: help }
    const start = a,
      finish = b
    const end = b + Number(range[2] === 'through')
    return {
      label: clockText(a) + (end === b ? ' to before ' : ' through ') + clockText(b) + ' CT' + (b < a ? ' overnight' : ''),
      accepts: (t) => (start < finish ? t >= start * minute && t < end * minute : t >= start * minute || t < end * minute),
      rest
    }
  }
  const point = parsePoint(single![2]!)
  if (point === undefined) return { problem: help }
  const time = clockText(point) + ' CT',
    cut = point * minute
  switch (single![1]) {
    case 'before':
    case 'prior to':
    case 'until':
    case 'earlier than':
      return { label: 'before ' + time, accepts: (t) => t < cut, rest }
    case 'by':
    case 'through':
    case 'at or before':
    case 'no later than':
      return { label: 'through ' + time, accepts: (t) => t < cut + minute, rest }
    case 'after':
    case 'later than':
      return { label: 'after ' + time, accepts: (t) => t > cut, rest }
    case 'at':
      return { label: 'at ' + time, accepts: (t) => t >= cut && t < cut + minute, rest }
    default:
      return { label: 'from ' + time, accepts: (t) => t >= cut, rest }
  }
}

export function timeFilters(question: string, j: Journal): Window | Problem | undefined {
  const result = clockClause(question)
  if (!result || 'problem' in result) return result
  const { rest, accepts, label } = result
  const periods = /\b(?:today|(?:this|last) (?:week|month)|weekly|monthly|all time)\b/g
  if (
    (rest.match(periods)?.length ?? 0) > 1 ||
    /\b(?:no|not|never|without|except|excluding|versus|vs|or|compare|before|held|past|after (?:a |my )?(?:win|loss|winning|losing|wins|losses)|winning trades?|losing trades?|how long|flat trades?|just wins?|only losses)\b/.test(
      rest.replace(/before fees/g, '')
    )
  )
    return { problem: noFilter }
  if (/\b(?:held|holding|duration|first|last|after|for|over|under) \d+ ?(?:min(?:ute)?s?|m|hours?|h)\b/.test(rest))
    return { problem: noFilter }
  const net = /\b(?:net|after fees)\b/.test(rest)
  const gross = /\b(?:gross|before fees)\b/.test(rest)
  const inR = /\br\b/.test(rest)
  const fees = !net && !gross && /\b(?:fees?|commissions?)\b/.test(rest)
  if (Number(net) + Number(gross) + Number(inR) + Number(fees) > 1)
    return { problem: 'Choose a single measure for this window. I track net, before-fee totals, R and fees separately.' }
  if (j.unit === 'r' && (net || gross || fees))
    return { problem: 'The journal is set to R. Switch to money in Trades to see dollar figures.' }
  const words = rest
    .replace(periods, ' ')
    .replace(/before fees/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  const cues: string[] = [],
    pairs: string[] = []
  let timeframe = ''
  for (let i = 0; i < words.length; i++) {
    let found = false
    for (let n = Math.min(9, words.length - i); n > 0; n--) {
      const name = j.lists.get(words.slice(i, i + n).join(' '))
      if (!name) continue
      if (timeframe && j.indicators.has(name)) pairs.push(timeframe + ' ' + name)
      timeframe = /^\d+[mh]$/.test(name) ? name : ''
      if (!cues.includes(name)) cues.push(name)
      i += n - 1
      found = true
      break
    }
    if (!found) {
      if (!allowed.has(words[i]!)) return { problem: noFilter }
      timeframe = ''
    }
  }
  const markets = cues.filter((s) => ['MNQ', 'NQ', 'MES', 'ES'].includes(s))
  const sides = cues.filter((s) => s === 'long' || s === 'short')
  if (markets.length > 1 || sides.length > 1) return { problem: noFilter }
  return {
    label,
    accepts,
    cues,
    pairs,
    tagged: cues.length > markets.length + sides.length,
    basis: inR ? 'r' : gross ? 'gross' : net || fees ? 'net' : undefined,
    fees
  }
}

/** Imported fills retain sub-minute precision for strict after. A manually
 * recorded minute has no known seconds. It cannot prove a later fill. */
export function inTimeFilter(j: Journal, row: Observation, filter: Window) {
  if (row.start === null || !Number.isFinite(row.start)) return false
  const mins = j.zone === CT && row.minute !== null ? row.minute : ctMinutes(row.start)
  return (
    filter.accepts(mins * minute + (row.fromFile ? row.start % minute : 0)) &&
    filter.cues.every((c) => row.cues.includes(c)) &&
    filter.pairs.every((pair) => row.framed.includes(pair))
  )
}
