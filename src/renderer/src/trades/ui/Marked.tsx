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
import { markKindName, markSegments, type TextMark } from './marks'

export { MARK_ORDER, markKindName, markSegments, type MarkKind, type MarkSegment, type TextMark } from './marks'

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
