import { findLesson } from '../learn/catalog'
import { timelineAsked } from '../notes/ask'

export interface SpokenIntent {
  kind: 'log' | 'ask' | 'followup' | 'confirm' | 'empty'
  body: string
}

// Only convert a clock phrase after a time cue. Leave bare numbers, prices,
// sizes, decimals and signs alone. The journal reader recognizes "2:05pm".
const units = 'zero one two three four five six seven eight nine'.split(' ')
const teens = 'ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const hours = [...units, ...teens.slice(0, 3)]
const tens = ['twenty', 'thirty', 'forty', 'fifty']
const clock = new RegExp(
  String.raw`\b(at|around|entered|entry(?: time)?(?: was)?|exit(?: time)?(?: was)?)\s+(${hours.slice(1).join('|')}|1[0-2]|[1-9])\s+(?:(oh|zero|${tens.join('|')})(?:[ -](${units.slice(1).join('|')}))?|(${teens.join('|')}))\b(?![ -](?:dollars?|cents?|points?|ticks?|contracts?|hundred|thousand|minutes?|percent)\b)`,
  'gi'
)

function normalize(text: string): string {
  return (
    text
      // No guessing from "mess", "in queue", "yes", or a generic "micros".
      .replace(/\b(?:m|em)[. -]+(?:n|en)[. -]+(?:q|cue|queue)\b/gi, 'MNQ')
      .replace(/\b(?:m|em)[. -]+e[. -]+(?:s|ess)\b/gi, 'MES')
      .replace(/\b(?:n|en)[. -]+(?:q|cue|queue)\b/gi, 'NQ')
      .replace(/\be[. -]+(?:s|ess)\b/gi, 'ES')
      .replace(/\bmicro[ -]+(?:e[ -]?mini[ -]+)?(?:NQ|nasdaq(?:[ -]100)?)\b/gi, 'MNQ')
      .replace(/\bmicro[ -]+(?:e[ -]?mini[ -]+)?(?:ES|s\s*(?:and|&)\s*p(?:[ -]500)?)\b/gi, 'MES')
      .replace(/\be[ -]?mini[ -]+nasdaq(?:[ -]100)?\b/gi, 'NQ')
      .replace(/\be[ -]?mini[ -]+s\s*(?:and|&)\s*p(?:[ -]500)?\b/gi, 'ES')
      .replace(
        /\b(?:i[. -]+f[. -]+v[. -]+g|f[. -]+v[. -]+g|m[. -]+s[. -]+s|b[. -]+o[. -]+s|s[. -]+m[. -]+t|c[. -]+i[. -]+s[. -]+d|i[. -]+c[. -]+t)\b/gi,
        (code) => code.replace(/[. -]/g, '').toUpperCase()
      )
      .replace(clock, (original, cue, hour, ten, one, teen) => {
        const h = Number(hour) || hours.indexOf(hour.toLowerCase())
        const base = tens.indexOf(ten?.toLowerCase())
        if (ten && base < 0 && !one) return original
        const min = teen
          ? 10 + teens.indexOf(teen.toLowerCase())
          : (base < 0 ? 0 : (base + 2) * 10) + (one ? units.indexOf(one.toLowerCase()) : 0)
        return `${cue} ${h}:${String(min).padStart(2, '0')}`
      })
      .replace(/\b(\d{1,2}:[0-5]\d)\s*([ap])\.?\s*m\b/gi, '$1$2m')
  )
}

const noise =
  /^(?:\W|\[(?:blank[_ ]audio|music|silence|inaudible|applause|noise)\]|\((?:music|silence|inaudible)\)|(?:thank you|thanks)(?: for watching)?\b|um+\b|uh+\b|you\b)+$/i
const wake = /^(?:(?:hey|okay|ok|hi)\b[\s,.:!]+)?(?:(?:heyq|q|cue|queue)\b[\s,.:!]*)?(?:please\b[\s,.:!]*)?/i
const command =
  /^(?:log(?:\s+(?:this|that|my|a|the|of(?=\s+trade\b)))?(?:\s+trade)?|(?:record|journal|save)\s+(?:this|that|my|a|the)(?:\s+trade)?)\b(?:[\s,:;!]|\.(?!\d)|[-–—](?=\s+[a-z]))*/i
const question =
  /\?|^(?:look at|read|mark up|scan|capture|explain|describe|analy[sz]e|review|show|teach|tell|compare|check|help|what|why|how|where|when|which|who|can|could|would|should|did|do|does|have|has|is|am|are|was i|will)\b|\b(?:should i|can you|could you|would you|what if|what do you|what was|what is|what are|how do i|how does|how was|how did|why did|where was|does this|is this|did i|was that|was this|was i|tell me)\b/i
const nonTrade =
  /\b(?:cancel|never mind|nevermind|ignore|delete|forget|undo|don['’]?t|do not|did not|didn['’]?t|haven['’]?t|won['’]?t|have not|can['’]?t|not yet|never (?:took|entered|log)|no trade|not (?:a|going|taking|entering|trading|to|long|short|now)|no need|unless|in case|if i|might|maybe|perhaps|would|could|should|almost|planning|plan to|looking to|thinking (?:of|about)|about to|going to|gonna|want to|i['’]?ll|i will|tomorrow|hypothetical|considering|watching for|waiting for)\b/i
const reported =
  /^(?:i(?:['’]ve| have)?\s+)(?:just |already )?(?:took|entered|went|bought|sold|shorted|longed|opened|closed|got in|got into|got filled|traded)\b/i
const side = /\b(?:long|short|shorted|longed|bought|sold)\b/i
const detail =
  /\b(?:(?:my|the|planned) (?:stop|risk|target|entry|exit|setup|thesis)|(?:stop|target|entry|exit) (?:was|at|below|above|loss|price)|stopped out|risked|contracts?|ticks?|breakout|sweep|swept|retest|fvg|ifvg|fair value gap|mss|order block|invalidation|invalidated|fomo)\b|(?:\$\s*\d|\d\s*r\b)/i
const answer =
  /^(?:(?:actually|correction)[,: ]+)?(?:(?:i was|i felt|it was) )?(?:(?:long|short|calm|frustrated|nervous|anxious|afraid|excited|confident|scared|rushed|impatient|hesitant)\b[.! ]*|[+$.-]?[\d,.]+[.! ]*|(?:just )?(?:above|below|under|over|behind) .*(?:high|low|swing|candle|\d)[.! ]*)$/i
// Whisper can flatten 9:42 to 942 or 10:05 to 10.05. Either may be a price.
const uncertain =
  /\b(?:at|around|entered)\s+(?:[01]?\d|2[0-3])\.?[0-5]\d\b(?![.,]\d)|\b(?:m and q|i mean|not sure|scratch that|or short|or long|two trades|multiple trades)\b/i

/** A transcript never supplies a fill. Route only clear requests to the note
 * writer. An open follow-up is context for an answer, not blanket consent. */
export function parseSpeech(raw: string, followup: boolean): SpokenIntent {
  let heard = raw.trim()
  // A second recording may repeat the prompt or wake word.
  for (let i = 0; i < 3; i++) heard = heard.replace(wake, '').trim()
  if (!heard || noise.test(heard)) return { kind: 'empty', body: '' }
  const prefix = command.exec(heard)
  let words = heard.slice(prefix?.[0].length ?? 0).trim()
  if (prefix) {
    for (let i = 0; i < 2; i++) words = words.replace(wake, '').replace(command, '').trim()
  }
  const body = normalize(words)
  const ask: SpokenIntent = { kind: 'ask', body: prefix ? normalize(heard) : body }
  if (prefix && !body) return { kind: 'log', body: '' }
  if (
    question.test(body) ||
    nonTrade.test(body) ||
    /^(?:log (?:in|out|on|off|into)|save (?:this|my) (?:file|note))\b/i.test(heard)
  )
    return ask
  if (noise.test(body)) return { kind: 'empty', body: '' }
  const markets = new Set(body.toUpperCase().match(/\b(?:MES|MNQ|ES|NQ)\b/g))
  const market = markets.size > 0
  const hasSide = side.test(body)
  const tradeReport =
    reported.test(body) && (market || /\b(?:a trade|a (?:long|short) (?:trade|position)|a position)\b/i.test(body))
  const conflict = markets.size > 1 || (/\b(?:long|longed|bought)\b/i.test(body) && /\b(?:short|shorted|sold)\b/i.test(body))
  const evidence = market || detail.test(body) || /^(?:long|short)[.! ]*$/i.test(body)
  if (conflict || uncertain.test(body)) {
    return prefix || tradeReport || evidence ? { kind: 'confirm', body } : ask
  }
  if (prefix)
    return {
      kind: evidence || tradeReport || (hasSide && /\b(?:trade|position|setup)\b/i.test(body)) ? 'log' : 'confirm',
      body
    }
  if (tradeReport) return { kind: 'log', body }
  // A side + market can describe a completely new position. Do not
  // silently attach it to an earlier trade with a pending question.
  if (market && hasSide) return { kind: 'confirm', body }
  if (followup && (evidence || answer.test(body))) return { kind: 'followup', body }
  if (reported.test(body) && /\b(?:a long|a short)[.! ]*$/i.test(body)) return { kind: 'confirm', body }
  return ask
}

const named = /^(?:(?:hey|okay|ok|hi)\b[\s,.:!]+)?(?:heyq|q|cue|queue)\b/i
const trading =
  /\b(?:m?es|m?nq|trad(?:e[sd]?|ing)|long|short|chart|candles?|price|market|levels?|setups?|entry|entries|stops?|stopped|targets?|risk|contracts?|fees?|p&l|payouts?|drawdown|win ?rate|won|winn(?:ers?|ing)|los(?:t|e|ses|ers?|ing)|profit(?:s|able)?|results?|stats|rules?|journal|notes?|news|cpi|fomc|should i (?:take|enter|buy|sell))\b|\bhow (?:was|is|did|am|has|have) (?:i|my|today|yesterday|this|last)\b/i
/** Of what was heard when Q was opened, what was said to Q: its name, or a question about his trading. */
export function saidToQ(raw: string): boolean {
  return named.test(raw.trim()) || timelineAsked(raw) || (question.test(raw) && (trading.test(raw) || !!findLesson(raw)))
}

// Offer a reversible edit. No correction is applied or saved by the parser.
export function speechCorrections(text: string) {
  const fixes: { label: string; text: string }[] = []
  const ticker = /\bm and q\b/i
  if (ticker.test(text)) fixes.push({ label: 'Use MNQ', text: text.replace(ticker, 'MNQ') })
  const possibleTime =
    /\b(at|around|entered)\s+([01]?\d|2[0-3])\.?([0-5]\d)\b(?![.,]\d|\s+(?:dollars?|points?|ticks?|contracts?))/i
  const match = possibleTime.exec(text)
  if (match) {
    const clock = match[2] + ':' + match[3]
    fixes.push({ label: 'Use ' + clock, text: text.replace(possibleTime, match[1] + ' ' + clock) })
  }
  return fixes
}
