/**
 * Today's session log: one ordinary note per day (`dayOfWriting`) that quick notes and chart
 * snapshots are added to. It is found again through the note's free-form `extra` field
 * (extra.sessionLog = "2026-11-25"); everything else about it is a normal note.
 */
import { IMAGE_NODE, WRITTEN_AT } from './content'
import { keptUnder, kindsOf } from './pictureWords'
import { addDays, computerZone, dayRollMinutes, DEFAULT_TIME_ZONE, isDayKey, journalClock, tradingDayAt, weekdayOf } from './trades/time'
import type { RichDoc, RichNode } from './types'

/** The key in Note.extra that marks a session log, holding its day. */
export const SESSION_LOG_FIELD = 'sessionLog'
/** A quick note is one line. Far more than anyone dictates into one: a paste is not cut without a word. */
export const MAX_QUICK_NOTE_LENGTH = 200_000

const pad = (n: number): string => String(n).padStart(2, '0')

/** The local calendar day of a moment: "2026-11-25". */
export function localDateKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const isWeekend = (day: string): boolean => weekdayOf(day) === 0 || weekdayOf(day) === 6

/**
 * The day of the calendar that something written at this moment belongs to: the date it was written
 * on, in the evening too (after the close he writes about the day behind him). Saturday and Sunday
 * have no square there, so what he writes then goes where a trade of that moment goes: Friday, and
 * Monday once Sunday's evening session is open.
 */
export function dayOfWriting(ms: number): string {
  const date = localDateKey(ms)
  const zone = isWeekend(date) ? computerZone() : null
  return zone ? tradingDayAt(ms, zone) : date
}

/**
 * Every moment that belongs to a day (`dayOfWriting`), as [from, to): midnight to midnight, Monday
 * from Sunday's evening open, Friday until it. Null for a Saturday or a Sunday, which have none.
 */
export function writingSpan(day: string): { from: number; to: number } | null {
  if (!isDayKey(day) || isWeekend(day)) return null
  const local = (date: string, minutes: number): number => {
    const [year, month, of] = date.split('-').map(Number) as [number, number, number]
    return new Date(year, month - 1, of, Math.floor(minutes / 60), minutes % 60).getTime()
  }
  const open = dayRollMinutes(computerZone() ?? DEFAULT_TIME_ZONE)
  const weekday = weekdayOf(day)
  return { from: weekday === 1 ? local(addDays(day, -1), open) : local(day, 0), to: weekday === 5 ? local(addDays(day, 2), open) : local(addDays(day, 1), 0) }
}

/**
 * A session log's own date as such a day. A log kept before that rule can be dated a Saturday or a
 * Sunday: it goes where the note was made, the Friday before, or Monday once Sunday's evening
 * session was open.
 */
export function dayOfLog(date: string, createdAt: number, zone: string = computerZone() ?? DEFAULT_TIME_ZONE): string {
  if (!isWeekend(date)) return date
  if (journalClock(createdAt, zone).date === date) return tradingDayAt(createdAt, zone)
  return addDays(date, weekdayOf(date) === 6 ? -1 : -2)
}

/** "Session log · Wed 25 Nov" (the date in the given locale's own short form). */
export function sessionLogTitle(ms: number, locale?: string): string {
  let date: string
  try {
    date = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(ms)
  } catch {
    date = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(ms)
  }
  return `Session log · ${date}`
}

/** Local time of day, 24-hour, to the second: "10:32:14". */
export function clockTime(ms: number): string {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** What was typed, as one tidy line: runs of whitespace (line breaks included) become one space. */
export function cleanQuickNote(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_QUICK_NOTE_LENGTH)
}

/** "10:32:14 — text" */
export function quickNoteLine(ms: number, text: string): string {
  return `${clockTime(ms)} — ${cleanQuickNote(text)}`
}

/** A line that starts with its own clock, as a quick note does: "10:32:14 — text". Organize leaves these lines as they are. */
export const LOG_LINE = /^\d{1,2}:\d{2}(?::\d{2})?\s*[—–-]\s*/

/**
 * The clock a text starts with, as the session log writes it: a quick note ("10:32:14 — text")
 * or a snapshot's caption ("10:32:14 · ES1! 6,123.25"). Null when it starts with none.
 */
export function leadingClock(text: string): { hours: number; minutes: number; seconds: number } | null {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?!\d)/.exec(text)
  if (!match) return null
  const [hours, minutes, seconds] = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)]
  return hours < 24 && minutes < 60 && seconds < 60 ? { hours, minutes, seconds } : null
}

/** Whether a text starts with the clock of `at`, its own time: a time beside it would say it again. A clock whose own time is not known is taken at its word. */
export function startsWithOwnClock(text: string, at: number | null): boolean {
  const clock = leadingClock(text)
  if (!clock || at === null) return clock !== null
  const written = new Date(at)
  return written.getHours() === clock.hours && written.getMinutes() === clock.minutes
}

export interface ChartTitle {
  symbol: string
  price: string
}

/**
 * Invisible characters a window title can carry: Chrome wraps the title in direction marks
 * under a right-to-left Windows language (Arabic, Hebrew, Persian, Urdu), and Edge writes
 * "Microsoft\u200bEdge" with a zero-width space.
 */
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu

const SEP = String.raw`\s?[-–—]\s`
/** Text up to the next separator: a profile name. */
const NOT_SEP = String.raw`(?:(?!${SEP}).)`
/**
 * What a browser puts after the page title in its window title. Chrome on Windows writes
 * "<page> - Google Chrome" in every channel and profile (the profile name is only in the
 * title read out by screen readers), translated as "– Google Chrome", "- Chrome" (Korean),
 * "- I-Google Chrome" (Zulu) or "– „Google Chrome“" (Lithuanian). Edge writes
 * "<page> - Personal - Microsoft Edge", or "<page> and 2 more pages - Personal - Microsoft Edge"
 * with several tabs selected.
 */
const BROWSER_SUFFIX = new RegExp(
  '(?:' +
    [
      String.raw`${SEP}„?(?:I-)?(?:Google\s)?Chrome(?:\s(?:Beta|Dev|Canary))?“?`,
      String.raw`${SEP}Chromium`,
      String.raw`(?:\sand\s\d+\smore\spages?)?${SEP}(?:${NOT_SEP}{1,80}${SEP})?Microsoft\s?Edge(?:\s(?:Beta|Dev|Canary))?`,
      String.raw`${SEP}(?:Brave|Opera|Vivaldi|(?:Mozilla\s)?Firefox(?:\sPrivate\sBrowsing)?)`
    ].join('|') +
    String.raw`)(?:${SEP}.*)?$`,
  'u'
)

/** The page's own title in a browser's window title: "ES1! … Unnamed - Google Chrome" -> "ES1! … Unnamed". */
export function pageTitle(windowTitle: string): string {
  return windowTitle.replace(INVISIBLE, '').replace(BROWSER_SUFFIX, '').trim()
}

/**
 * Read the symbol and last price from a TradingView chart title, as Chrome shows it in the
 * window title: "ES1! 6,123.25 ▲ +0.35% Unnamed - Google Chrome" -> ES1!, 6,123.25.
 * Null for any title that does not look like one: nothing is ever guessed.
 */
export function parseTradingViewTitle(title: string): ChartTitle | null {
  const text = pageTitle(title)
  const match = /^(?:\(\d+\)\s*)?([A-Z0-9][A-Z0-9._!:/&-]{0,39})\s+(\d{1,3}(?:[,\u00A0\u202F ]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)\s+(?:[▲▼△▽]\s*)?[+\-−]?\d[\d.,]*\s?%/u.exec(text)
  if (!match) return null
  return { symbol: match[1]!, price: match[2]!.replace(/[\u00A0\u202F]/g, ' ') }
}

/** A window worth capturing as "the chart": TradingView's own window, or a TradingView chart tab. */
export function isTradingViewWindow(name: string): boolean {
  return /tradingview/i.test(name) || parseTradingViewTitle(name) !== null
}

/** "10:32:14 · ES1! 6,123.25", or just the time when the title says nothing certain. */
export function snapshotCaption(ms: number, windowTitle: string | null): string {
  const chart = windowTitle ? parseTradingViewTitle(windowTitle) : null
  return chart ? `${clockTime(ms)} · ${chart.symbol} ${chart.price}` : clockTime(ms)
}

/** A line for the log; `at` is when it was written (the hotkey press), kept as the entry's written time. */
export function logParagraph(text: string, at?: number): RichNode {
  if (!text) return { type: 'paragraph' }
  return { type: 'paragraph', ...(at === undefined ? {} : { attrs: { [WRITTEN_AT]: at } }), content: [{ type: 'text', text }] }
}

/** A picture for the log; `at` is when it was taken, kept as the entry's written time. */
export function logImage(attrs: { attachmentId: string; caption: string; width: number | null; height: number | null }, at?: number): RichNode {
  return {
    type: IMAGE_NODE,
    attrs: { attachmentId: attrs.attachmentId, width: 100, caption: attrs.caption, naturalWidth: attrs.width, naturalHeight: attrs.height, ...(at === undefined ? {} : { [WRITTEN_AT]: at }) }
  }
}

function isEmptyParagraph(node: RichNode | undefined): boolean {
  if (!node || node.type !== 'paragraph') return false
  return (node.content ?? []).every((child) => child.type === 'text' && !(child.text ?? '').trim())
}

const isTextBlock = (node: RichNode | undefined): boolean => !!node && ['paragraph', 'heading'].includes(node.type)

/**
 * Where new log entries go: after the last block that holds anything, and after the empty line kept
 * under his last picture, where its words go. Empty paragraphs at the very end (a line someone
 * started) stay after the new entries.
 */
export function logInsertIndex(doc: RichDoc): number {
  const blocks = doc.content ?? []
  let index = blocks.length
  while (index > 0 && isEmptyParagraph(blocks[index - 1])) index--
  return Math.max(index, keptUnder(kindsOf(doc)))
}

/** The log without a picture that went into it by mistake. */
export function withoutLogImage(doc: RichDoc, attachmentId: string): RichDoc {
  const content = (doc.content ?? []).filter((block) => block.type !== IMAGE_NODE || block.attrs?.attachmentId !== attachmentId)
  return { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] }
}

/**
 * Add entries to a session log that is not open in the editor. Trailing empty paragraphs are
 * dropped first; a picture at the very end is followed by an empty line to write on, as a
 * pasted screenshot is.
 */
export function appendLogBlocks(doc: RichDoc, blocks: RichNode[]): RichDoc {
  const kept = (doc.content ?? []).slice(0, logInsertIndex(doc))
  const content = [...kept, ...blocks]
  if (!isTextBlock(content[content.length - 1])) content.push({ type: 'paragraph' })
  return { type: 'doc', content }
}
