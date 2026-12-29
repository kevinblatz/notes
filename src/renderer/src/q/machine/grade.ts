import { z } from 'zod'
import type { Timeline } from './timeline'

export type Bias = { index: number; target: number; thesis: string; confidence: number; trigger?: number }
export type Position = { index: number; stop: number; reason: string }
export type Exit = 'stop' | 'draw' | 'ambiguous' | 'gap' | 'open'
export type Execution = {
  entry: number
  risk: number
  reward: number
  adverse: number
  favorable: number
  exit: Exit
  last: number
  followed: boolean | null
  r: number | null
}
export type Evaluation = {
  firstHit: number | null
  discontinuous: boolean
  triggerHit: number | null
  up: boolean
  trade?: Execution
}

export function positionProblem(t: Timeline, bias: Bias, p: Position) {
  if (p.index < bias.index || !t.bars[p.index]) return 'The entry must follow your call.'
  const entry = t.bars[p.index]!.close
  const up = bias.target > t.bars[bias.index]!.close
  if (!Number.isFinite(p.stop) || (up ? p.stop >= entry : p.stop <= entry))
    return 'Mark a stop ' + (up ? 'below' : 'above') + ' the current close.'
  if (up ? entry >= bias.target : entry <= bias.target) return 'Price is already past your target.'
  if (evaluate(t, bias, undefined, p.index).firstHit !== null) return 'Your objective printed before this entry.'
  return ''
}

export function evaluationProblem(t: Timeline, bias: Bias) {
  if (!t.bars[bias.index] || !Number.isFinite(bias.target) || bias.target === t.bars[bias.index]!.close)
    return 'Mark a destination above or below this close.'
  if (bias.trigger !== undefined) {
    const current = t.bars[bias.index]!.close
    if (
      !Number.isFinite(bias.trigger) ||
      bias.trigger <= Math.min(current, bias.target) ||
      bias.trigger >= Math.max(current, bias.target)
    )
      return 'For a confirmation close, mark a level between price and your destination.'
  }
  return ''
}

// Decisions happen after the indicated candle closes. Its earlier high or low
// cannot count toward the decision. An observed print after a gap can prove
// a destination was reached, but cannot establish which level hit first.
export function evaluate(t: Timeline, bias: Bias, position: Position | undefined, cursor: number): Evaluation {
  if (evaluationProblem(t, bias) || cursor < bias.index || cursor >= t.bars.length) throw new Error('Invalid replay bounds.')
  const up = bias.target > t.bars[bias.index]!.close
  const direction = up ? 1 : -1
  const result: Evaluation = { firstHit: null, triggerHit: null, discontinuous: false, up }
  if (position && position.index <= cursor) {
    const problem = positionProblem(t, bias, position)
    if (problem) throw new Error(problem)
    const entry = t.bars[position.index]!.close
    result.trade = {
      entry,
      risk: Math.abs(entry - position.stop),
      reward: Math.abs(entry - bias.target),
      adverse: 0,
      favorable: 0,
      exit: 'open',
      last: position.index,
      followed: bias.trigger === undefined ? null : false,
      r: null
    }
  }
  for (let i = bias.index + 1; i <= cursor; i++) {
    const b = t.bars[i]!
    const missing = t.bars[i - 1]!.time + t.step !== b.time
    if (missing) result.discontinuous = true
    const best = up ? b.high : b.low
    const worst = up ? b.low : b.high
    const reached = (best - bias.target) * direction >= 0
    if (reached && result.firstHit === null) result.firstHit = i
    if (bias.trigger !== undefined && result.triggerHit === null && (b.close - bias.trigger) * direction > 0)
      result.triggerHit = i
    const trade = result.trade
    if (!trade || !position || trade.exit !== 'open') continue
    if (i <= position.index) {
      if (result.triggerHit !== null) trade.followed = true
      continue
    }
    trade.last = i
    if (missing) {
      trade.exit = 'gap'
      continue
    }
    const stopped = (worst - position.stop) * direction <= 0
    const through = (b.open - position.stop) * direction <= 0
    const beyond = (b.open - bias.target) * direction >= 0
    trade.exit = through
      ? 'stop'
      : beyond
        ? 'draw'
        : reached && stopped
          ? 'ambiguous'
          : stopped
            ? 'stop'
            : reached
              ? 'draw'
              : 'open'
    // Count only known excursions before exit. The final wick may have
    // formed after the stop/target. Include the open and the touched level.
    const worstKnown = trade.exit === 'open' ? worst : trade.exit === 'stop' && !through ? position.stop : b.open
    const bestKnown = trade.exit === 'open' ? best : trade.exit === 'draw' && !beyond ? bias.target : b.open
    trade.adverse = Math.max(trade.adverse, (trade.entry - worstKnown) * direction)
    trade.favorable = Math.max(trade.favorable, (bestKnown - trade.entry) * direction)
    if (trade.exit === 'draw') trade.r = trade.reward / trade.risk
    if (trade.exit === 'stop') trade.r = through ? ((b.open - trade.entry) * direction) / trade.risk : -1
  }
  return result
}

export const attemptSchema = z.object({
  id: z.string(),
  at: z.number(),
  symbol: z.string(),
  day: z.string(),
  entryId: z.string().optional(),
  blind: z.boolean(),
  start: z.number(),
  call: z.number(),
  target: z.number(),
  up: z.boolean(),
  confidence: z.number(),
  thesis: z.string(),
  hit: z.boolean(),
  gap: z.boolean(),
  trigger: z.number().optional(),
  trade: z
    .object({
      entry: z.number(),
      stop: z.number(),
      time: z.number(),
      reason: z.string(),
      adverse: z.number(),
      favorable: z.number(),
      followed: z.boolean().nullable(),
      exit: z.enum(['stop', 'draw', 'ambiguous', 'gap', 'open']),
      r: z.number().nullable()
    })
    .optional()
})
export type Attempt = z.infer<typeof attemptSchema>

export function summarize(attempts: Attempt[]) {
  const ordered = [...attempts].sort((a, b) => a.at - b.at)
  const seen = new Set<string>()
  const first = ordered.filter((a) => {
    const key = a.symbol + '@' + a.day
    if (seen.has(key)) return false
    seen.add(key)
    return a.blind && !a.gap && !a.entryId
  })
  const resolved = first.filter((a) => a.trade?.exit === 'stop' || a.trade?.exit === 'draw')
  const rules = first.filter((a) => a.trade?.followed != null)
  return {
    calls: first.length,
    hit: first.filter((a) => a.hit).length,
    resolved: resolved.length,
    won: resolved.filter((a) => a.trade!.exit === 'draw').length,
    early: resolved.filter((a) => a.hit && a.trade!.exit === 'stop').length,
    rules: rules.length,
    followed: rules.filter((a) => a.trade!.followed).length
  }
}
