/**
 * Words that send a question to one of Q's answers, shared by the chat (coach.ts) and the lanes for
 * his notes (notes/ask.ts), so a question one answer keeps is never taken by another.
 *
 *   personalStats(q)   his own numbers: "my win rate", "my mistakes", "best setups", "what if"
 *   asksBrief(q)       the market brief: news, CPI, FOMC, the calendar, "the market today"
 */

// Explicit requests for lessons still win over personal metric names.
export function personalStats(text: string): boolean {
  return (
    !/\b(explain|teach|learn|lesson|define|quiz|what is a|what is the definition)\b/i.test(text) &&
    /\b((my|our) (?:\w+ ){0,4}(win ?rate|win(?:ning)? percentage|mistakes?|results?|stats|performance|profit|fees?)|(?:best|worst|top|profitable) (?:performing )?(?:setups?|models?)|win ?rate (?:on|for|this|last|today)|what if)\b/i.test(
      text
    )
  )
}

export function asksBrief(text: string): boolean {
  return /\b(news|briefing|cpi|fomc|macro|economic|calendar|what.s happening|market today|upcoming|headlines|next release)\b/i.test(text)
}
