/**
 * A chip: one value on the fact sheet, in the filter row, in a picker's summary.
 *
 * Four states (spec 6.2), told apart by shape as well as tone:
 *   plain    set by hand
 *   words    read from his words: an accent dot before the text (`quote` is shown on hover: the words it came from)
 *   dim      a default or a worked-out value: dim italic
 *   unsure   an offer he has not taken: dashed outline
 *
 * `onClick` makes the chip a button (it opens its editor). `onRemove` adds a small ✕ after it
 * (Backspace or Delete on the chip does the same). `onPoint(true|false)` fires when the pointer
 * or the keyboard comes onto the chip and leaves it, so the paragraph can light the words behind it.
 */
import { X } from 'lucide-react'
import { forwardRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'

export type ChipState = 'plain' | 'words' | 'dim' | 'unsure'

export interface ChipProps {
  children: ReactNode
  state?: ChipState
  /** The words this was read from, for the tooltip of a 'words' chip. */
  quote?: string
  title?: string
  onClick?: () => void
  onRemove?: () => void
  /** What the ✕ says: "Remove Silver Bullet". */
  removeLabel?: string
  onPoint?: (on: boolean) => void
  lit?: boolean
  expanded?: boolean
  className?: string
  testId?: string
}

export const Chip = forwardRef<HTMLButtonElement, ChipProps>(function Chip(
  { children, state = 'plain', quote, title, onClick, onRemove, removeLabel = 'Remove', onPoint, lit, expanded, className, testId },
  ref
) {
  const classes = `chip is-${state}${lit ? ' is-lit' : ''}${onRemove ? ' has-remove' : ''}${className ? ` ${className}` : ''}`
  const tip = title ?? (state === 'words' && quote ? `From your words: “${quote}”` : undefined)
  const point = onPoint
    ? { onMouseEnter: () => onPoint(true), onMouseLeave: () => onPoint(false), onFocus: () => onPoint(true), onBlur: () => onPoint(false) }
    : {}
  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (onRemove && (event.key === 'Backspace' || event.key === 'Delete') && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault()
      onRemove()
    }
  }
  const text = (
    <>
      {state === 'words' ? <span className="chip-dot" aria-hidden="true" /> : null}
      <span className="chip-text">{children}</span>
    </>
  )
  return (
    <span className={classes} data-state={state} data-testid={testId} {...(onClick ? {} : point)}>
      {onClick ? (
        <button ref={ref} type="button" className="chip-main" title={tip} aria-expanded={expanded} onClick={onClick} onKeyDown={onKeyDown} {...point}>
          {text}
        </button>
      ) : (
        <span className="chip-main" title={tip}>
          {text}
        </span>
      )}
      {onRemove ? (
        <button type="button" className="chip-remove" aria-label={removeLabel} title={removeLabel} onClick={onRemove}>
          <X size={11} aria-hidden="true" />
        </button>
      ) : null}
    </span>
  )
})
