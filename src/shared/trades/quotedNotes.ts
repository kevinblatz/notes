/**
 * His notes around a trade, quoted in a text he sends: "Add context with Q" and "Review with Q"
 * start their drafts with them (q/notes/around.ts `draftLines`), under one first line, each entry
 * on a line of its own with the time he wrote it and where it falls against the trade:
 *
 *   Notes I wrote around this trade, Chicago time:
 *   9:20 AM CT, before entry: Drew the range from the overnight high to the London low.
 *   10:10 AM CT, after exit (written later, 2:14 PM CT): Cut it early.
 *   and 3 more entries on the trade's page.
 *
 * What they quote is what he wrote in his notes then, never what he says now about this trade: a
 * reader of his words reads none of it (reader/read.ts `readEntry`, Q's follow-up, Behavior), so a
 * line of his notes that says he passed on a short, names another time or another market, or says
 * he got stopped out on another trade makes, changes and counts no trade. Their words go to no cloud
 * model and are never kept in Q's chat (`chatText`).
 *
 * The quoted lines, wherever he typed words of his own among them:
 *   - the first line, also after words of his on its line ("My trade · Notes I wrote…");
 *   - every line in an entry's own form, its time on the Chicago clock, where it falls and a colon
 *     ("9:20 AM CT, before entry: …"), wherever it is: under the first line, after a line of his
 *     between them, or with the first line taken away;
 *   - an entry's line with its time taken out ("before entry: …"), right under the first line or
 *     another quoted line, with no empty line or line of his between: below an empty line, "At
 *     entry: I felt rushed" is his;
 *   - "and 3 more entries on the trade's page.", anywhere after the first line or an entry's line.
 * Every other line is his own and read as ever: before the block, after it, or between its lines.
 */

/** The first line of the block. */
export const NOTES_AROUND_HEADER = 'Notes I wrote around this trade, Chicago time:'

/** Where an entry can fall against the trade (q/notes/around.ts `Place`). */
export const QUOTED_PLACES = ['before entry', 'at entry', 'in the trade', 'after entry', 'after exit', 'before the setup', 'at the setup', 'after the setup'] as const

/** Where it falls, "(written later, …)" when its words were changed later, and the colon before his words. */
const PLACE = String.raw`(?:` + QUOTED_PLACES.join('|') + String.raw`)(?: \([^()]*\))?:(?:\s|$)`
/** An entry's line as a draft writes it: "9:20 AM CT, before entry: …", "Dec 16, 11:40 PM CT, before entry: …". */
const TIMED_LINE = new RegExp(String.raw`^(?:[A-Z][a-z]{2} \d{1,2}, )?\d{1,2}:\d{2} [AP]M CT, ` + PLACE, 'i')
/** An entry's line with its time taken out. */
const PLACED_LINE = new RegExp('^' + PLACE, 'i')
const MORE_LINE = /^and (\d+) more entr(?:y|ies) on the trade's page\.$/i
/** No line of a text without either of these can quote his notes: most texts are passed over at once. */
const MAY_QUOTE = /\d [AP]M CT, /i

export interface QuotedLine {
  /** Its line in the text, counted from 0. */
  line: number
  /** Where its quoted words are in the text: [from, to). The first line's: only the first line itself, not his words before or after it on its line. */
  from: number
  to: number
  kind: 'header' | 'entry' | 'more'
  /**
   * The block it is in, counted from 0: a first line and every quoted line after it, up to the next
   * first line. Quoted lines before any first line (it was taken away) are a block of their own.
   */
  block: number
}

/** The lines of a text that quote his notes, in order. None when the text has none. */
export function quotedNotes(text: string): QuotedLine[] {
  if (!text.includes(NOTES_AROUND_HEADER) && !MAY_QUOTE.test(text)) return []
  const found: QuotedLine[] = []
  let block = -1
  /** Whether the line above was quoted: an entry's line with its time taken out is quoted only right under one. */
  let above = false
  let at = 0
  for (const [line, words] of text.split('\n').entries()) {
    const lineAt = at
    at += words.length + 1
    const header = words.indexOf(NOTES_AROUND_HEADER)
    if (header >= 0) {
      block++
      found.push({ line, from: lineAt + header, to: lineAt + header + NOTES_AROUND_HEADER.length, kind: 'header', block })
      above = true
      continue
    }
    const trimmed = words.trim()
    const kind: QuotedLine['kind'] | null = TIMED_LINE.test(trimmed) ? 'entry' : block >= 0 && MORE_LINE.test(trimmed) ? 'more' : above && PLACED_LINE.test(trimmed) ? 'entry' : null
    above = kind !== null
    if (!kind) continue
    // A block whose first line was taken away.
    if (block < 0) block = 0
    const start = lineAt + (words.length - words.trimStart().length)
    found.push({ line, from: start, to: start + trimmed.length, kind, block })
  }
  return found
}

/** Whether a text quotes his notes around a trade. */
export const quotesNotes = (text: string): boolean => quotedNotes(text).length > 0

/** Each quoted line's words blanked, every other character and every line break kept. */
function blanked(text: string, quoted: readonly QuotedLine[]): string {
  let out = ''
  let at = 0
  for (const { from, to } of quoted) {
    out += text.slice(at, from) + ' '.repeat(to - from)
    at = to
  }
  return out + text.slice(at)
}

/**
 * The text with its quoted notes blanked, each of their characters a space and every line break
 * kept: a reader of his words reads only his own, at the same places in the text.
 */
export function blankQuotedNotes(text: string): string {
  const quoted = quotedNotes(text)
  return quoted.length ? blanked(text, quoted) : text
}

/** His own words: the text without the lines that quote his notes, nor the lines they leave empty. */
export function withoutQuotedNotes(text: string): string {
  const quoted = quotedNotes(text)
  if (!quoted.length) return text
  return blanked(text, quoted)
    .split('\n')
    .filter((line) => line.trim())
    .join('\n')
    .trim()
}

/** How many entries each block quotes, in order: a line for each, and the ones "and 3 more" stands for. */
function countsOf(text: string, quoted: readonly QuotedLine[]): number[] {
  const counts: number[] = []
  for (const { kind, block, from, to } of quoted) {
    counts[block] ??= 0
    if (kind === 'entry') counts[block]!++
    else if (kind === 'more') counts[block]! += Number(MORE_LINE.exec(text.slice(from, to).trim())?.[1] ?? 0)
  }
  return counts
}

/** How many entries each block of a text quotes, in order: a line for each, and the ones "and 3 more" stands for. */
export const quotedCounts = (text: string): number[] => countsOf(text, quotedNotes(text))

/**
 * What Q's chat keeps of a model's answer to a message that quoted his notes: an answer can repeat
 * their words, so it is shown where it came (q/memory.ts `Line.shown`) and never kept, nor sent to a
 * model again.
 */
export const NOTES_ANSWER = 'An answer that read your notes around a trade. Q keeps no copy of it: their words stay in your notes.'

/** "My notes around this trade · 3 entries, kept in my notes": what a chat keeps for a block of them. */
export const keptLine = (count: number): string => `My notes around this trade · ${count} ${count === 1 ? 'entry' : 'entries'}, kept in my notes`

/**
 * The text as Q's chat keeps it (q/memory.ts): his own words, and in place of each block of his
 * notes one line, where the block begins, that says how many entries it quoted. The words of his
 * notes stay in his notes, so a note he switches off leaves nothing of itself in Q's memory.
 */
export function chatText(text: string): string {
  const quoted = quotedNotes(text)
  if (quoted.length === 0) return text
  const counts = countsOf(text, quoted)
  const byLine = new Map<number, QuotedLine>(quoted.map((item) => [item.line, item]))
  const said = new Set<number>()
  const lines: string[] = []
  let at = 0
  for (const [index, words] of text.split('\n').entries()) {
    const start = at
    at += words.length + 1
    const item = byLine.get(index)
    if (!item) {
      // An empty line between two quoted lines goes with them.
      if (!words.trim() && byLine.has(index - 1) && byLine.has(index + 1)) continue
      lines.push(words)
      continue
    }
    // Where a block begins, the one line that stands for it.
    const kept = said.has(item.block) ? '' : keptLine(counts[item.block] ?? 0)
    said.add(item.block)
    if (item.kind !== 'header') {
      if (kept) lines.push(kept)
      continue
    }
    // His own words on the first line's line stay: before it on that line, and after it.
    const before = words.slice(0, item.from - start).trim()
    const after = words.slice(item.to - start).trim()
    lines.push([before, kept].filter(Boolean).join(' '))
    if (after) lines.push(after)
  }
  return lines.join('\n')
}
