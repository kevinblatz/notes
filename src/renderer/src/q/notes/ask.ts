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
 * rate, P&L, fees, results, performance), questions about trades like this one with Similar
 * setups, and "should I take it" with Q's check of the setup.
 */
import { readMarket } from '@shared/marketRead'

const TIMELINE =
  /\b(?:what happened|what (?:did|have) i (?:write|wrote|written|note|noted|say|said|see|saw|seen|mark|marked|screenshot|screenshotted|snap|snapped|capture|captured|chart|charted|log|logged|do)|what was (?:going on|happening)|give me|show me|pull up|my notes|my charts|my pictures|my screenshots|everything|timeline)\b/i
const STATS = /\b(?:what did i trade|how did i do|win ?rate|p ?n ?l|p&l|fees?|commissions?|results?|perform(?:ance|ed)?|profit(?:s|able)?|how much|how many trades)\b/i
const NEWS = /\b(?:news|briefing|cpi|fomc|macro|economic|calendar|headlines|next release)\b/i
const RECALL =
  /\b(?:(?:have|had) i (?:ever )?(?:seen|noticed|noted|written|marked|spotted|had)|did i (?:ever |last )?(?:see|notice|note|write|mark|spot)|(?:the )?last time|other times?|seen (?:this|that|it|one|these|something|anything) before|pull up|bring up|dig up|my (?:notes|reads|market reads)|find (?:me )?(?:my )?(?:notes|reads)|reads? like (?:this|that)|notes? (?:about|on|with|where|like|mentioning)|what happened (?:after|next|then)|times? (?:i|when i) (?:saw|wrote|noted|marked))\b/i
const TRADES = /\b(?:trades?|traded|trading|taken|took|entr(?:y|ies)|fills?|positions?)\b/i
const LESSON = /\b(?:teach|explain|define|lesson|quiz|what is an?|what are)\b/i
/** A read he tells Q: what he saw, noted or wrote, with a market feature in it. */
const TOLD = /\b(?:saw|seen|see|seeing|noticed|spotted|notes?|reads?|wrote|written)\b/i
const CHECKING = /\b(?:should i|about to|going to enter|thinking of|is this valid|looks? good|confirm|evaluate|trade plan|ready to)\b/i

export function timelineAsked(question: string): boolean {
  return TIMELINE.test(question) && !STATS.test(question) && !NEWS.test(question)
}

export function readsAsked(question: string): boolean {
  if (TRADES.test(question) || STATS.test(question) || LESSON.test(question)) return false
  return RECALL.test(question) || (TOLD.test(question) && !CHECKING.test(question) && readMarket(question) !== null)
}
