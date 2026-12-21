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
 * he got stopped out on another trade makes, changes and counts no trade. The quoted lines are the
 * first line and every line under it that keeps an entry's place ("before entry: …", with or
 * without its time), up to the first line that does not: words of his own typed after the block,
 * or before it, are read as ever. Take the first line away and every line is his own.
 */

/** The first line of the block. */
export const NOTES_AROUND_HEADER = 'Notes I wrote around this trade, Chicago time:'

/** Where an entry can fall against the trade (q/notes/around.ts `Place`). */
export const QUOTED_PLACES = ['before entry', 'at entry', 'in the trade', 'after entry', 'after exit', 'before the setup', 'at the setup', 'after the setup'] as const

const ENTRY_LINE = new RegExp(
  String.raw`^(?:(?:[A-Z][a-z]{2} \d{1,2}, )?\d{1,2}:\d{2} [AP]M CT, )?(?:` + QUOTED_PLACES.join('|') + String.raw`)(?: \([^()]*\))?:(?:\s|$)`,
  'i'
)
const MORE_LINE = /^and (\d+) more entr(?:y|ies) on the trade's page\.$/i

export interface QuotedLine {
  /** Its line in the text, counted from 0. */
  line: number
  /** Where its quoted words are in the text: [from, to). The first line's own words after it are not. */
  from: number
  to: number
  kind: 'header' | 'entry' | 'more'
  /** The block it is in, counted from 0: a block is a first line and the lines under it. */
  block: number
}

/** The lines of a text that quote his notes, in order. None when the text has no block. */
export function quotedNotes(text: string): QuotedLine[] {
  if (!text.includes(NOTES_AROUND_HEADER)) return []
  const found: QuotedLine[] = []
  let block = -1
  let quoting = false
  let at = 0
  for (const [line, words] of text.split('\n').entries()) {
    const start = at + (words.length - words.trimStart().length)
    at += words.length + 1
    const trimmed = words.trim()
    if (trimmed.startsWith(NOTES_AROUND_HEADER)) {
      block++
      quoting = true
      found.push({ line, from: start, to: start + NOTES_AROUND_HEADER.length, kind: 'header', block })
      continue
    }
    if (!quoting || !trimmed) continue
    const kind = ENTRY_LINE.test(trimmed) ? 'entry' : MORE_LINE.test(trimmed) ? 'more' : null
    if (kind) found.push({ line, from: start, to: start + trimmed.length, kind, block })
    else quoting = false
  }
  return found
}

/** Whether a text quotes his notes around a trade. */
export const quotesNotes = (text: string): boolean => text.includes(NOTES_AROUND_HEADER) && quotedNotes(text).length > 0

/**
 * The text with its quoted notes blanked, each of their characters a space and every line break
 * kept: a reader of his words reads only his own, at the same places in the text.
 */
export function blankQuotedNotes(text: string): string {
  if (!text.includes(NOTES_AROUND_HEADER)) return text
  let out = ''
  let at = 0
  for (const { from, to } of quotedNotes(text)) {
    out += text.slice(at, from) + ' '.repeat(to - from)
    at = to
  }
  return out + text.slice(at)
}

/** His own words: the text without the lines that quote his notes, nor the lines they leave empty. */
export function withoutQuotedNotes(text: string): string {
  if (!text.includes(NOTES_AROUND_HEADER)) return text
  return blankQuotedNotes(text)
    .split('\n')
    .filter((line) => line.trim())
    .join('\n')
    .trim()
}

/** How many entries each block of a text quotes, in order: a line for each, and the ones "and 3 more" stands for. */
export function quotedCounts(text: string): number[] {
  const counts: number[] = []
  for (const { kind, block, from, to } of quotedNotes(text)) {
    counts[block] ??= 0
    if (kind === 'entry') counts[block]!++
    else if (kind === 'more') counts[block]! += Number(MORE_LINE.exec(text.slice(from, to).trim())?.[1] ?? 0)
  }
  return counts
}

/** "My notes around this trade · 3 entries, kept in my notes": what a chat keeps for a block of them. */
export const keptLine = (count: number): string => `My notes around this trade · ${count} ${count === 1 ? 'entry' : 'entries'}, kept in my notes`

/**
 * The text as Q's chat keeps it (q/memory.ts): his own words, and in place of each block of his
 * notes one line that says how many entries it quoted. The words of his notes stay in his notes,
 * so a note he switches off leaves nothing of itself in Q's memory.
 */
export function chatText(text: string): string {
  const quoted = quotedNotes(text)
  if (quoted.length === 0) return text
  const counts = quotedCounts(text)
  const byLine = new Map<number, QuotedLine>(quoted.map((item) => [item.line, item]))
  const lines: string[] = []
  let at = 0
  for (const [index, words] of text.split('\n').entries()) {
    const start = at
    at += words.length + 1
    const item = byLine.get(index)
    if (!item) {
      // An empty line inside a block goes with it.
      if (!words.trim() && lines.length > 0 && byLine.has(index - 1) && byLine.has(index + 1)) continue
      lines.push(words)
      continue
    }
    if (item.kind !== 'header') continue
    lines.push(keptLine(counts[item.block] ?? 0))
    // His own words after the first line, on that same line, stay.
    const rest = words.slice(item.to - start).trim()
    if (rest) lines.push(rest)
  }
  return lines.join('\n')
}
