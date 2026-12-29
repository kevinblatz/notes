/**
 * Words that send a question to one of Q's answers, shared by the chat (coach.ts) and the lanes for
 * his notes (notes/ask.ts), so a question one answer keeps is never taken by another.
 *
 *   personalStats(q)   his own numbers: "my win rate", "my mistakes", "best setups", "what if"
 *   asksBrief(q)       the market brief: news, CPI, FOMC, the economic calendar, "the market today"
 */
import { calendarsNamed } from './namedCalendar'

// Explicit requests for lessons still win over personal metric names.
export function personalStats(text: string): boolean {
  return (
    !/\b(explain|teach|learn|lesson|define|quiz|what is a|what is the definition)\b/i.test(text) &&
    /\b((my|our) (?:\w+ ){0,4}(win ?rate|win(?:ning)? percentage|mistakes?|results?|stats|performance|profit|fees?)|(?:best|worst|top|profitable) (?:performing )?(?:setups?|models?)|win ?rate (?:on|for|this|last|today)|what if)\b/i.test(
      text
    )
  )
}

/** Words of his own trades and results: with one of them "on the calendar" is his calendar in Trades. */
const OWN = /\b(?:my|your|mine|trad(?:e|es|ed|ing)|win(?:s|ning|ners?)?|won|los(?:t|s|ses|ing|ers?)|ma(?:de|ke|king)|profit(?:s|able)?|p&?l|pnl|money|net|gross|results?|stats?|performance|doing|days? (?:up|down))\b/i

/**
 * The market brief. "Calendar" alone is his own, in Trades (Eval | Funded): only "on the calendar" in
 * a question with nothing of his in it is the economic one, which "economic", "news" and "macro" name
 * by themselves.
 */
export function asksBrief(text: string): boolean {
  if (/\b(news|briefing|cpi|fomc|macro|economic|what.s happening|market (?:today|doing)|upcoming|headlines|next release)\b/i.test(text)) return true
  return /\bon the calendar\b/i.test(text) && !OWN.test(text) && calendarsNamed(text).length === 0
}
