/**
 * A note's entries with when each was written: what Q reads to answer "what happened between
 * this time and that time". Each line, heading, code block, list or checklist item and picture
 * is an entry, in the note's order.
 *
 * Its time is the one kept with it (`writtenAt`). An entry written before times were kept has
 * none, except in a session log, whose lines and snapshot captions start with their own clock
 * ("10:32:14 — …", "10:32:14 · ES1! …"): that clock on the log's own date is its time. Nothing
 * else is guessed; an entry with no time says so (null). Words changed on a line well after it was
 * written carry when they were (`editedAt`), so they are never taken for what he wrote at its time.
 *
 * This reads one document handed to it. Which notes Q may read at all is the q switch's to say
 * (shared/qSwitch.ts): a reader of Q's must take its notes from there.
 */
import { EDITED_AT, IMAGE_NODE, isBlank, listNumber, storedTime, WRITTEN_AT } from './content'
import { drawingScaleAttr } from './drawing'
import { leadingClock, LOG_LINE } from './sessionLog'
import { zonedMoment } from './trades/time'
import type { RichDoc, RichNode } from './types'

export interface NoteEntry {
  /** The note's top-level block it is in: the block itself, or the list or quote it is an item of. */
  index: number
  kind: 'text' | 'picture'
  /** When it was written (ms UTC), or null when that is not known. */
  at: number | null
  /** Where `at` comes from: kept with the entry, the clock a log line starts with, or a snapshot's caption. */
  atSource: 'written' | 'log-stamp' | 'caption' | null
  /** When its words were changed, well after `at` (content.ts EDITED_AT); there only when they were. */
  editedAt?: number
  /**
   * Where its words end in its top-level block, in the characters a caret hint counts (text only,
   * a line break none): the note opened at this offset of `index` has the caret at the end of this
   * entry, a list's later item included.
   */
  end: number
  /** A text entry's words (a line break inside it is "\n"), with the number a list starts with when it is not 1 (content.ts `listNumber`). */
  text?: string
  attachmentId?: string
  caption?: string
  /** A picture he drew himself: he can go on drawing on it, so it may hold what is later than `at`. */
  drawn?: true
}

export interface EntryFallback {
  /** The session log's own date ("2026-12-17") when the note is one: its clocks are read on that date. */
  sessionLogDate?: string
  /** The zone those clocks were written in; the computer's own when left out. */
  zone?: string
}

const TEXT_BLOCKS = new Set(['paragraph', 'heading', 'codeBlock'])

/** Its characters as a caret hint counts them: text only, a line break none. */
function charsOf(node: RichNode): number {
  return node.type === 'text' ? (node.text?.length ?? 0) : (node.content ?? []).reduce((sum, child) => sum + charsOf(child), 0)
}

/** A text block's words, a line break as "\n". */
function textOf(node: RichNode): string {
  let text = ''
  for (const child of node.content ?? []) {
    if (child.type === 'text') text += child.text ?? ''
    else if (child.type === 'hardBreak') text += '\n'
    else text += textOf(child)
  }
  return text
}

export function entriesOf(doc: RichDoc, fallback: EntryFallback = {}): NoteEntry[] {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fallback.sessionLogDate ?? '')
  /** The moment of the clock `text` starts with, on the log's date. */
  const onLogDate = (text: string): number | null => {
    const clock = day ? leadingClock(text) : null
    if (!day || !clock) return null
    const [year, month, date] = [Number(day[1]), Number(day[2]), Number(day[3])]
    const ms = fallback.zone
      ? zonedMoment(year, month, date, clock.hours, clock.minutes, clock.seconds, fallback.zone)
      : new Date(year, month - 1, date, clock.hours, clock.minutes, clock.seconds).getTime()
    return storedTime(ms)
  }

  const entries: NoteEntry[] = []
  /** The characters of the top-level block read so far. */
  let chars = 0
  /** The number of the list whose first line comes next. */
  let number = ''
  const visit = (node: RichNode, index: number): void => {
    const written = storedTime(node.attrs?.[WRITTEN_AT])
    if (TEXT_BLOCKS.has(node.type)) {
      const text = textOf(node)
      chars += charsOf(node)
      const numbered = number + text
      number = ''
      if (isBlank(text)) return
      const stamped = written === null && LOG_LINE.test(text) ? onLogDate(text) : null
      const edited = written === null ? null : storedTime(node.attrs?.[EDITED_AT])
      entries.push({ index, kind: 'text', at: written ?? stamped, atSource: written !== null ? 'written' : stamped !== null ? 'log-stamp' : null, ...(edited === null ? {} : { editedAt: edited }), end: chars, text: numbered })
      return
    }
    if (node.type === IMAGE_NODE) {
      const caption = typeof node.attrs?.caption === 'string' ? node.attrs.caption : ''
      const captioned = written === null ? onLogDate(caption) : null
      entries.push({
        index,
        kind: 'picture',
        at: written ?? captioned,
        atSource: written !== null ? 'written' : captioned !== null ? 'caption' : null,
        end: chars,
        attachmentId: String(node.attrs?.attachmentId ?? ''),
        caption,
        ...(drawingScaleAttr(node.attrs?.drawing) === null ? {} : { drawn: true as const })
      })
      return
    }
    number = listNumber(node) || number
    for (const child of node.content ?? []) visit(child, index)
  }
  doc.content?.forEach((node, index) => {
    chars = 0
    number = ''
    visit(node, index)
  })
  return entries
}
