/**
 * Which questions are about his notes, read from their words, so the chat can tell before anything
 * loads.
 *
 *   timelineAsked(q)   "what happened between 9:30 and 10:15", "what did I write yesterday",
 *                      "give me my notes from this morning"; with a time window, it is a timeline
 *   readsAsked(q)      "have I seen this before?", "when did I last see a triple top?", "pull up my
 *                      notes about a 4H close above the 0.79", "what happened last time the 4H
 *                      closed above OTE?", "find reads like this", and a read he tells Q ("I saw a
 *                      triple top on the 15m and a 4H FVG below")
 *
 * Questions about results stay with the journal's stats ("what did I trade", "how did I do", win
 * rate, P&L, fees, results, performance, stats, mistakes), the news with the market brief ("what
 * happened in the market today", CPI), his recordings with the replay library, a rule replayed on
 * his days ("what if", "if I stopped after 2 losses", "simulate") with its scenarios, his habits
 * with Lab's behaviour panel ("when was the last time I got stopped out?", "did I note my mood?")
 * unless he names something in the market, questions about trades like this one with Similar
 * setups, and "should I take it" with Q's check of the setup. The stats, the brief and the replayed
 * rules are told by the same tests the chat uses (lanes.ts, insights/model.ts).
 */
import { readMarket } from '@shared/marketRead'
import { isBehaviorQuestion } from '../behavior/questions'
import { replayQuestion } from '../insights/model'
import { asksBrief, personalStats } from '../lanes'

const TIMELINE =
  /\b(?:what happened|what (?:did|have) i (?:write|wrote|written|note|noted|say|said|see|saw|seen|mark|marked|screenshot|screenshotted|snap|snapped|capture|captured|chart|charted|log|logged|do)|what was (?:going on|happening)|give me|show me|pull up|my notes|my charts|my pictures|my screenshots|everything|timeline)\b/i
const STATS = /\b(?:what did i trade|how did i do|win ?rate|p ?n ?l|p&l|fees?|commissions?|results?|perform(?:ance|ed)?|profit(?:s|able)?|how much|how many trades|stats|statistics|mistakes?)\b/i
/** His recordings, which the replay library has. */
const REPLAY = /\b(?:replays?|recordings?|recorded|videos?|footage|clips?)\b/i
/** A question another of Q's answers keeps, told by the test that answer uses. */
const elsewhere = (question: string): boolean => personalStats(question) || asksBrief(question) || replayQuestion.test(question) || REPLAY.test(question)
/** Asks for his notes by itself. */
const RECALL =
  /\b(?:(?:have|had) i (?:ever )?(?:seen|noticed|noted|written|marked|spotted)|(?:seen|see|saw|spotted|noticed) (?:this|that|it|one|these|something|anything)(?: like (?:this|that|it))? before|my (?:notes|reads|market reads)|find (?:me )?(?:my )?(?:notes|reads)|reads? like (?:this|that)|notes? (?:about|on|with|where|like|mentioning)|times? (?:i|when i) (?:saw|wrote|noted|marked))\b/i
/** Asks for his notes only with a market feature in it, or with his notes named: "pull up the last time the 4H closed above OTE". */
const LOOSE_RECALL = /\b(?:did i (?:ever |last )?(?:see|notice|note|write|mark|spot)|(?:the )?last time|other times?|pull up|bring up|dig up|what happened (?:after|next|then))\b/i
const NOTES = /\b(?:notes?|reads?|wrote|written)\b/i
/** A trade, or what happened to one: "when was the last time I got stopped out at the London low?" is about his trades. */
const TRADES = /\b(?:trades?|traded|trading|taken|took|entr(?:y|ies)|fills?|positions?|stopped (?:me )?out|hit my stop)\b/i
const LESSON = /\b(?:teach|explain|define|lesson|quiz|what is an?|what are)\b/i
/** A read he tells Q: what he saw, noted or wrote, with a market feature in it. */
const TOLD = /\b(?:saw|seen|see|seeing|noticed|spotted|notes?|reads?|wrote|written)\b/i
const CHECKING = /\b(?:should i|about to|going to enter|thinking of|is this valid|looks? good|confirm|evaluate|trade plan|ready to)\b/i

export function timelineAsked(question: string): boolean {
  return TIMELINE.test(question) && !STATS.test(question) && !elsewhere(question)
}

export function readsAsked(question: string): boolean {
  if ([TRADES, STATS, LESSON].some((words) => words.test(question)) || elsewhere(question)) return false
  const names = readMarket(question) !== null
  // His habits go to the behaviour panel; a question that names something in the market ("have I
  // seen price pass through the 0.79 before?", "find my read about the triple top") is about his reads.
  if (!names && isBehaviorQuestion(question)) return false
  if (RECALL.test(question)) return true
  if (LOOSE_RECALL.test(question)) return names || NOTES.test(question)
  return TOLD.test(question) && !CHECKING.test(question) && names
}
