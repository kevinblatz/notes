/**
 * The rate decision, read out of the Federal Reserve's own statement. The statement is the first
 * place the decision appears (2:00 PM New York), and its feed only says "Federal Reserve issues
 * FOMC statement": the sentence that carries the decision is found here and turned into a
 * headline. Nothing is guessed: when the sentence is not there in the form the Committee has
 * used for years, there is no headline.
 */
import { clean } from './news'

export interface FomcDecision {
  /** "Fed holds rates at 3.50%–3.75%" */
  title: string
  /** The statement's own sentence. */
  sentence: string
}

/** The feed's entry for a statement: "Federal Reserve issues FOMC statement". */
export const FOMC_STATEMENT_TITLE = /\bissues\s+FOMC\s+statement\b/i

const DECISION =
  /Committee decided to (maintain|keep|hold|lower|reduce|cut|raise|increase)\w* the target range for the federal funds rate\s+(?:by\s+([\d/\- ]+?)\s+percentage points?\s+)?(?:at|to)\s+([\d/-]+)\s+to\s+([\d/-]+)\s+percent/i

/** "5-1/4" is 5.25, "1/2" is 0.5, "5" is 5; anything else is not a number the statement writes. */
export function readFraction(text: string): number | null {
  const match = /^(?:(\d{1,2})(?:-(\d)\/(\d))?|(\d)\/(\d))$/.exec(text.trim())
  if (!match) return null
  const whole = match[1] !== undefined ? Number(match[1]) : 0
  const over = match[1] !== undefined ? match[2] : match[4]
  const under = match[1] !== undefined ? match[3] : match[5]
  if (over === undefined || under === undefined) return whole
  const part = Number(over) / Number(under)
  return Number.isFinite(part) && part < 1 ? whole + part : null
}

const percent = (value: number): string => `${value.toFixed(2)}%`

export function readFomcDecision(html: string): FomcDecision | null {
  // Every kind of dash and space the page may use becomes the plain one first.
  const text = clean(html.slice(0, 400_000), 200_000)
    .replace(/[‐-―−]/g, '-')
    .replace(/[  -  ]/g, ' ')
  const match = DECISION.exec(text)
  if (!match) return null
  const low = readFraction(match[3]!)
  const high = readFraction(match[4]!)
  if (low === null || high === null || high <= low || high - low > 1) return null
  const verb = match[1]!.toLowerCase()
  const range = `${percent(low)}–${percent(high)}`
  const by = match[2] ? readFraction(match[2].replace(/\s+/g, '')) : null
  const step = by !== null && by > 0 ? ` ${Math.round(by * 100)} bps` : ''
  const title =
    verb === 'maintain' || verb === 'keep' || verb === 'hold'
      ? `Fed holds rates at ${range}`
      : verb === 'raise' || verb === 'increase'
        ? `Fed raises rates${step} to ${range}`
        : `Fed cuts rates${step} to ${range}`
  // The statement's own sentence: from the full stop or colon before the match to the full stop after it.
  const before = text.slice(Math.max(0, match.index - 260), match.index)
  const cut = Math.max(before.lastIndexOf('. '), before.lastIndexOf(': '))
  // No stop within reach: the sentence is the page's first words, or its start is left out.
  const lead = cut >= 0 ? before.slice(cut + 2) : match.index <= 260 ? before : ''
  const stop = text.indexOf('.', match.index + match[0].length)
  const tail = stop < 0 || stop - match.index > 420 ? '.' : text.slice(match.index + match[0].length, stop + 1)
  const sentence = `${lead}${match[0]}${tail}`.trim()
  return { title, sentence: `${sentence[0]!.toUpperCase()}${sentence.slice(1)}` }
}
