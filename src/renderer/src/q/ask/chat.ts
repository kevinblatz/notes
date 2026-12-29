/**
 * One question of the chat, from his words to what Q says (coach.ts): the question before it, his journal as
 * it is now, the reader (read.ts) and the table of answers (answer.ts). Nothing leaves this PC, and no model
 * is asked.
 */
import { sessionsOf } from '@shared/timeWindow'
import { appNow } from '../../state/store'
import { getTrades } from '../../trades/store'
import { toldDone, toldReady } from '../notes/told'
import type { Line } from '../saved'
import { answerTo } from './answer'
import { tellsRule } from './kept'
import { ofNow } from './now'
import type { Of } from './of'
import { readAsk } from './read'
import type { Answer, Ask, AskWorld, Filters } from './types'
import { GREETING } from './words'

/** A question still belongs to the one before it for this long. */
const FOLLOWS_MS = 10 * 60_000
/** How far back a run of follow-ups is read: "how was today", "just the shorts", "and before 9". */
const RUN = 6
/** What he told Q, or asked it to keep: no question to follow. */
const TOLD = /^(?:Trade note|Voice note|Follow-up|Remember|Decision|Trade review)$/

/** The question the new one may follow, read as it was then: each with the one before it. */
function questionBefore(lines: readonly Line[], now: number, world: Omit<AskWorld, 'now' | 'previous' | 'it'>): { ask: Ask | null; text?: string; it: string | null } {
  // The trade of Q's last answer, or the one he has just told it.
  const said = lines.findLast((line) => line.who === 'Q')
  const it = said?.entry && now - (said.at ?? now) <= FOLLOWS_MS ? said.entry : null
  // One that quoted his notes was about the trade they are around: no question of his journal follows it.
  const his = lines.filter((line) => line.who === 'You' && !GREETING.test(line.text) && !tellsRule(line.text) && !TOLD.test(line.source ?? '') && !/^My notes around this trade · \d/m.test(line.text)).slice(-RUN)
  let ask: Ask | null = null
  let last: Line | undefined
  for (const line of his) {
    const at = line.at ?? now
    const follows = last !== undefined && at - (last.at ?? at) <= FOLLOWS_MS
    ask = readAsk(line.text, { ...world, now: at, previous: follows ? ask : null })
    last = line
  }
  return { ask: last && now - (last.at ?? now) <= FOLLOWS_MS && !ask?.lost ? ask : null, text: last?.text, it }
}

export interface Reply {
  ask: Ask
  answer: Answer
}

/** `lines`: those of this chat before the question, oldest first. */
export async function askQ(asked: string, lines: readonly Line[]): Promise<Reply> {
  const { config } = getTrades()
  const now = appNow()
  // Without the word lists a slip of his is a word Q names as missed, never one it guesses.
  const speller = await import('../../lib/spelling').then(({ loadSpelling }) => loadSpelling({ urgent: true })).catch(() => null)
  const world = { config, speller, sessions: sessionsOf(config.windows, config.profile.timeZone, now) }
  const before = questionBefore(lines, now, world)
  const ask = readAsk(asked, { ...world, now, previous: before.ask, it: before.it })
  // What his notes tell of his trading is a part of what he asks about. Right after the app opened, with a year of them, they are
  // still being read: only an answer that looked at it waits for that, and is worked out again. He is never without one for it.
  const ready = toldDone()
  let looked = false
  const watched = (of: Of): Of => {
    const { passed, wrote } = of
    const look = <T>(what: T): PropertyDescriptor => ({ enumerable: true, get: () => ((looked = true), what) })
    return Object.defineProperties(of, { passed: look(passed), wrote: look(wrote) })
  }
  const reply = async (): Promise<Answer> => {
    let both: Of | undefined
    // "What did I trade that day" after "what was my best day": the day that answer named.
    const from = (named: Partial<Filters> | null) => ({ book }: Ask): Of => {
      // One calendar by itself, when he names it; with nothing in it yet, what he has is in the other.
      const own = book && ofNow(book, asked, before.text)
      return watched({ ...(own && own.taken.length ? own : (both ??= ofNow(null, asked, before.text))), it: before.it, named })
    }
    const named = before.ask && ask.back ? ((await answerTo(before.ask, from(null))).names ?? null) : null
    return answerTo(ask, from(named))
  }
  const answer = await reply()
  if (ready || !looked) return { ask, answer }
  await toldReady(true).catch((error: unknown) => void import('../../lib/problems').then(({ reportProblem }) => reportProblem('what his notes tell', error)))
  return { ask, answer: await reply() }
}
