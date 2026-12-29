/**
 * Why he let a setup go, and how far he says it went without him, in the words it is kept with. For one his notes tell
 * of that is read beside the window, with the rest of his day (q/notes/tellDay.ts); for one of his journal, here.
 */
import type { EntryData, Hundredths } from '../trades/types'
import { everydayWhy } from './everydayWhy'
import { signedIn } from './howFar'
import { passesIn, type PassWhy } from './pass'

export interface Reason {
  /** Null when he gives none. */
  why: Exclude<PassWhy, 'said'> | null
  /** Below zero where it went the other way; null when he does not say. */
  ran: Hundredths | null
}

/** "14 pts", "10 points no me", "went 22 without me": the last thing he says of one he let go, and never his stop, a target or what he was up. */
const FAR = /(?:^|[.,;!\n]\s*|\b(?:went|ran|run|moved|dropped|ripped|flew|popped|dumped|missed(?: out on)?|left|another|for)\s+(?:(?:like|about|another|almost|a|the|over)\s+)*)(\d{1,3}(?:\.\d+)?)\s*(?:pts?|points?|handles?)\b(?!\s*(?:stop|target|risk|sl|tp|away|from|off|of (?:risk|room|heat)|below|above|up|down|room|to\b))/gi
const known = new WeakMap<EntryData, Reason>()

export function reasonIn(data: EntryData): Reason {
  const had = known.get(data)
  if (had) return had
  const reads = passesIn(data.rawText, { instrument: data.instrument, day: true })
  const felt = new Set(data.states.map((state) => state.id))
  const everyday = everydayWhy(data.rawText)
  // (Hesitant in his lists is a doubt as well: "no conviction". And "platform froze" is no feeling of his.)
  const hesitant = !felt.has('hesitant') ? null : everyday.machine ? 'away' : everyday.doubted ? 'doubt' : 'froze'
  const why = felt.has('fearful') ? 'fear' : (hesitant ?? reads.find((pass) => pass.why !== 'said')?.why ?? everyday.why)
  // (He may leave the side to the form: which way it went goes by the trade's.)
  const read = reads.find((pass) => pass.after !== null)
  const last = [...data.rawText.matchAll(FAR)].at(-1)
  const signed = (at: { from: number; to: number }, points: number): number | null => signedIn(data.rawText, at, data.direction, points)
  const after = read ? (read.side === null && read.afterAt ? signed(read.afterAt, read.after!) : read.after) : last ? signed({ from: last.index, to: last.index + last[0].length }, Number(last[1])) : null
  const found = { why: why === 'said' ? null : why, ran: after === null ? null : Math.round(after * 100) }
  known.set(data, found)
  return found
}
