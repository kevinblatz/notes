/**
 * Is a setup he let go, told now, one he told before? He comes back to the same one all day ("missed a long at 8:41" ... "that long i
 * missed ran 60"), and some days he misses two that look alike. Asked in one place, of the setups in his words (reading/story.ts) and
 * of those the day has already (trades/dayreader/read.ts), so the two can never count apart.
 *
 * Two only when his words say so; not sure is one, for a setup counted twice is a day he never had.
 */
import type { Direction, Hundredths } from '../trades/types'

/** How he brings it up: one more, one not told before ("missed a long"), the one he speaks of ("that long i missed"), or neither ("missed the long"). */
export type ToldAs = 'another' | 'new' | 'plain' | 'known'
export interface SetupTold {
  side: Direction | null
  price: Hundredths | null
  /** The time he names for it. */
  minute: number | null
  /** That time only stands in front of his words ("8:52 AM, the short i skipped: ..."): when he wrote them as likely as when it was. */
  heading?: boolean
  /** The level or the chart that tells it from another (`namesOf`), never one from his reason. */
  names: readonly string[]
  told: ToldAs
  /** When the words were written, where that is known. Counts only between two that name no time. */
  written?: number | null
}

/** Named times this far apart are two. */
const APART = 15
/** Written this far apart and both told as new: he was not still on the first. */
const HOURS_ON = 90

/**
 * What of the market tells one setup from another: its level ("level:asia-low") or its block and chart ("fvg@5m"). A sweep, an fvg on no
 * chart he names, a place in the range: every other setup has one.
 */
export function namesOf(keys: readonly string[]): string[] {
  const names = keys.flatMap((key) => {
    const own = key.replace(/^sweep:/, '').replace(/:(?:above|below)$/, '')
    return /^level:/.test(own) || /^(?:eqh|eql|bsl|ssl)(?:@|$)/.test(own) || (/^(?:fvg|ifvg|ob|breaker|mitigation|void|bpr)[^@]*@/.test(own)) ? [own] : []
  })
  return [...new Set(names)]
}
const isLevel = (name: string): boolean => !name.includes('@')

const nearPrice = (a: Hundredths, b: Hundredths): boolean => Math.abs(a - b) <= (a >= 1_000_000 ? 400 : 100)

/** `before` was told first. */
export function sameSetup(before: SetupTold, now: SetupTold): boolean {
  if (before.side !== null && now.side !== null && before.side !== now.side) return false
  if (before.price !== null && now.price !== null && !nearPrice(before.price, now.price)) return false
  const samePrice = before.price !== null && now.price !== null
  const gap = before.minute !== null && now.minute !== null ? Math.abs(before.minute - now.minute) : null
  // The time in front of "the long i missed" is when he sat down to write of it.
  const loose = (now.told === 'known' && !!now.heading) || (before.told === 'known' && !!before.heading)
  if (gap !== null && gap > APART && !loose) return false
  if (now.told === 'another') return gap === 0 || (samePrice && gap === null && shares(before, now))
  if (samePrice || now.told === 'known') return true
  if (shares(before, now)) return true
  const [a, b] = [before.names, now.names]
  if (a.length > 0 && b.length > 0) {
    // Each told as new and each with a name of its own; or two names of one kind, which cannot both be it.
    if (now.told === 'new' && before.told !== 'known') return false
    if ([isLevel, (name: string) => !isLevel(name)].some((kind) => a.some(kind) && b.some(kind))) return false
  }
  if (gap === null && before.minute === null && now.minute === null && now.told === 'new' && before.told !== 'known' && before.written != null && now.written != null && Math.abs(before.written - now.written) >= HOURS_ON) return false
  return true
}
const shares = (a: SetupTold, b: SetupTold): boolean => a.names.some((name) => b.names.includes(name))

/** Which of those told before it is: the one that shares most with it, then the last told. -1: none of them. */
export function whichSetup(before: readonly SetupTold[], now: SetupTold): number {
  let best = -1
  let most = -1
  before.forEach((one, index) => {
    if (!sameSetup(one, now)) return
    const near = one.minute !== null && now.minute !== null && Math.abs(one.minute - now.minute) <= APART
    const score = (one.price !== null && now.price !== null ? 8 : 0) + (near ? 4 : 0) + (shares(one, now) ? 2 : 0) + (one.side !== null && one.side === now.side ? 1 : 0)
    if (score >= most) {
      best = index
      most = score
    }
  })
  return best
}

/** He points at his words and says that they tell of one more ("Count as a missed trade"): it is one the day has only when they are plainly the same. */
const JUST_THEN = 5
export function plainlyOne(before: SetupTold, now: SetupTold): boolean {
  if (before.side !== null && now.side !== null && before.side !== now.side) return false
  if (before.minute !== null && now.minute !== null) return Math.abs(before.minute - now.minute) <= JUST_THEN
  if (before.price !== null && now.price !== null) return nearPrice(before.price, now.price)
  return shares(before, now)
}
