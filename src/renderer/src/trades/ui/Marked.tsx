/**
 * His words with the key ideas marked (DAY.md 5.3, 5.4). The text is drawn exactly as typed,
 * line breaks included: marking never changes, trims or reorders a character.
 *
 * Each kind of mark has its own quiet look, so they read apart without a legend:
 *   confluence   a soft blue wash (something on the chart: an FVG, a sweep)
 *   setup        a thin violet ring and a heavier weight (the name of the play)
 *   state        a dotted underline (how he felt)
 *   mistake      a wavy amber underline
 *   why          a thin plain underline under the clause that says why
 * None of them uses the gain or loss colour: a mark says what a word is, not how the trade went.
 * A wash, a ring and an underline are different properties, so marks that overlap all show.
 *
 *   text     his words
 *   marks    Array<{ start, end, kind, id }> (dayreader `marksOf`): offsets into `text`, end exclusive.
 *            Out-of-range, empty or unordered marks are safe: they are clamped, dropped and sorted.
 *   onMark   when given, a mark with an id is a button ("FVG · 14 trades …"): called with the mark
 *            and the button, to anchor a popover on.
 */
import type { ReactNode } from 'react'

export type MarkKind = 'confluence' | 'setup' | 'state' | 'mistake' | 'why'

export interface TextMark {
  start: number
  end: number
  kind: MarkKind
  /** The list item it names (a confluence, setup, state or mistake id); null for a mark that names none. */
  id: string | null
}

export interface MarkSegment {
  start: number
  end: number
  text: string
  /** Every kind of mark over this stretch, each once, in the fixed order below; empty for plain words. */
  kinds: MarkKind[]
  /** The mark a press on this stretch stands for: the first by that order that has an id. Null when none has. */
  mark: TextMark | null
}

/** Which mark speaks when several lie over the same words. */
export const MARK_ORDER: readonly MarkKind[] = ['setup', 'confluence', 'mistake', 'state', 'why']

const KIND_NAMES: Record<MarkKind, string> = { confluence: 'Confluence', setup: 'Setup', state: 'State of mind', mistake: 'Mistake', why: 'Why' }

export function markKindName(kind: MarkKind): string {
  return KIND_NAMES[kind]
}

/**
 * The text cut at every mark's edge. The segments, joined, are the text exactly; marks are
 * clamped to it, ones that cover nothing or are not numbers are dropped, and marks of a kind this
 * file does not know are ignored.
 */
export function markSegments(text: string, marks: readonly TextMark[]): MarkSegment[] {
  if (text === '') return []
  const usable: TextMark[] = []
  for (const mark of marks) {
    if (!mark || !MARK_ORDER.includes(mark.kind) || !Number.isFinite(mark.start) || !Number.isFinite(mark.end)) continue
    const start = Math.max(0, Math.min(text.length, Math.floor(mark.start)))
    const end = Math.max(0, Math.min(text.length, Math.floor(mark.end)))
    if (end > start) usable.push({ ...mark, start, end })
  }
  const rank = (mark: TextMark): number => MARK_ORDER.indexOf(mark.kind)
  usable.sort((a, b) => a.start - b.start || a.end - b.end || rank(a) - rank(b))
  const cuts = [...new Set([0, text.length, ...usable.flatMap((mark) => [mark.start, mark.end])])].sort((a, b) => a - b)
  const segments: MarkSegment[] = []
  for (let index = 0; index < cuts.length - 1; index++) {
    const start = cuts[index]!
    const end = cuts[index + 1]!
    const over = usable.filter((mark) => mark.start <= start && mark.end >= end).sort((a, b) => rank(a) - rank(b))
    segments.push({ start, end, text: text.slice(start, end), kinds: MARK_ORDER.filter((kind) => over.some((mark) => mark.kind === kind)), mark: over.find((mark) => mark.id !== null) ?? null })
  }
  return segments
}

export interface MarkedProps {
  text: string
  marks: readonly TextMark[]
  onMark?: (mark: TextMark, anchor: HTMLElement) => void
  className?: string
  testId?: string
}

export function Marked({ text, marks, onMark, className, testId }: MarkedProps) {
  const parts: ReactNode[] = markSegments(text, marks).map((segment) => {
    if (segment.kinds.length === 0) return segment.text
    const classes = `marked-mark ${segment.kinds.map((kind) => `is-${kind}`).join(' ')}`
    const title = segment.kinds.map(markKindName).join(', ')
    const mark = segment.mark
    if (onMark && mark) {
      return (
        <button key={segment.start} type="button" className={`${classes} is-button`} title={title} data-mark={mark.kind} data-mark-id={mark.id ?? undefined} onClick={(event) => onMark(mark, event.currentTarget)}>
          {segment.text}
        </button>
      )
    }
    return (
      <span key={segment.start} className={classes} title={title} data-mark={segment.kinds[0]}>
        {segment.text}
      </span>
    )
  })
  return (
    <span className={`marked${className ? ` ${className}` : ''}`} data-testid={testId}>
      {parts}
    </span>
  )
}
