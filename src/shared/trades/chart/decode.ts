/**
 * Decoding a scale as a whole. No single label is trusted: a candidate says what EVERY label of
 * the scale should read (a first value and a step), and is scored by how well each label's glyphs
 * match the text it predicts. One misread digit cannot win against a dozen labels that agree.
 */
import { CHARS, MAX_CUT, type Cell, type Label } from './labels'

// Local copies of what the inner loops read (an imported name is looked up afresh at every use).
const ALPHABET = CHARS
const CUTS = MAX_CUT

export interface Verdict {
  /** Sum over all glyphs of how well they match the predicted characters (labels of the wrong length give nothing). */
  sum: number
  /** Labels whose every glyph is a believable reading of the predicted text, and how many labels were predicted at all. */
  agree: number
  counted: number
  agrees: boolean[]
}

/** A glyph agrees with a character when it scores at least this, and no more than SLACK under the glyph's best reading. */
const FLOOR = 0.35
const SLACK = 0.2

/** What a cutting of a span other than at its weakest columns costs (about one doubtful glyph). */
const EXTRA_COST = 0.6

const cellFits = (cell: Cell, at: number): boolean => at >= 0 && cell.scores[at]! >= FLOOR && cell.scores[at]! >= cell.scores[cell.best]! - SLACK

/**
 * How well one label reads as `text`: the best way of sharing the text's characters among the
 * label's spans (a span holds one glyph, or several that touch). Null when no cutting gives the
 * text's length.
 */
export function matchText(label: Label, text: string): { sum: number; ok: boolean } | null {
  const { spans } = label
  const n = text.length
  if (spans.length > n || spans.length * CUTS < n) return null
  const at = new Int8Array(n)
  for (let j = 0; j < n; j++) at[j] = ALPHABET.indexOf(text[j]!)
  // sum[j], ok[j]: the best reading of the spans so far as the first j characters (NaN: none).
  let sum = new Float64Array(n + 1).fill(NaN)
  let ok = new Uint8Array(n + 1)
  let nextSum = new Float64Array(n + 1)
  let nextOk = new Uint8Array(n + 1)
  sum[0] = 0
  ok[0] = 1
  for (const span of spans) {
    nextSum.fill(NaN)
    for (let j = 0; j < n; j++) {
      if (Number.isNaN(sum[j]!)) continue
      for (let option = 0; option < CUTS + span.extra.length; option++) {
        const cells = option < CUTS ? span.cuts[option] : span.extra[option - CUTS]
        if (cells === null || cells === undefined) continue
        const k = cells.length
        if (j + k > n) continue
        // Another cutting costs a little: it adds a glyph, and every glyph adds to the sum.
        let total = sum[j]! - (option < CUTS ? 0 : EXTRA_COST)
        let fits = ok[j]!
        for (let c = 0; c < k; c++) {
          const ch = at[j + c]!
          total += Math.max(ch < 0 ? -1 : cells[c]!.scores[ch]!, -0.5)
          if (!cellFits(cells[c]!, ch)) fits = 0
        }
        if (Number.isNaN(nextSum[j + k]!) || total > nextSum[j + k]!) {
          nextSum[j + k] = total
          nextOk[j + k] = fits
        }
      }
    }
    ;[sum, nextSum] = [nextSum, sum]
    ;[ok, nextOk] = [nextOk, ok]
  }
  return Number.isNaN(sum[n]!) ? null : { sum: sum[n]!, ok: ok[n] === 1 }
}

/** Scores the labels against the texts a candidate predicts for them (null: nothing is predicted for that label, it is left out). */
export function judge(labels: readonly Label[], texts: ReadonlyArray<string | null>): Verdict {
  let sum = 0
  let agree = 0
  let counted = 0
  const agrees: boolean[] = []
  for (let i = 0; i < labels.length; i++) {
    const text = texts[i]
    if (text === null || text === undefined) {
      agrees.push(false)
      continue
    }
    counted++
    const match = matchText(labels[i]!, text)
    if (match !== null) sum += match.sum
    if (match?.ok) agree++
    agrees.push(match?.ok === true)
  }
  return { sum, agree, counted, agrees }
}

export interface Ranked<T> {
  best: T
  verdict: Verdict
  /** How far the winner is ahead of the best candidate that predicts something else, in glyph scores a label. 0.2 is one clearly different digit on every label. */
  margin: number
}

/**
 * The best of the candidates and its lead. `bonus` lets a prior speak (the fills must be in the
 * range shown): it is added to a candidate's sum before they are compared.
 */
export function rank<T>(labels: readonly Label[], candidates: readonly T[], textsOf: (candidate: T) => Array<string | null>, bonus: (candidate: T) => number): Ranked<T> | null {
  let best: { candidate: T; verdict: Verdict; total: number; key: string } | null = null
  let second = -Infinity
  for (const candidate of candidates) {
    const texts = textsOf(candidate)
    const verdict = judge(labels, texts)
    const total = verdict.sum + bonus(candidate)
    const key = texts.join('|')
    if (best === null || total > best.total) {
      if (best !== null && best.key !== key) second = Math.max(second, best.total)
      best = { candidate, verdict, total, key }
    } else if (key !== best.key) second = Math.max(second, total)
  }
  if (best === null) return null
  const margin = second === -Infinity ? 1 : (best.total - second) / Math.max(1, labels.length)
  return { best: best.candidate, verdict: best.verdict, margin: Math.min(1, margin) }
}
