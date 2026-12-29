/**
 * The star of a trade he wants to come back to (DAY.md 1.4, 5.7): a toggle button, quiet while
 * off (an outline in faint ink), filled while on.
 *
 *   on         whether it is starred (`data.starredAt != null`)
 *   onToggle   what a press does (actions.ts `toggleStar(id)`); without it the star is only shown:
 *              a filled star when on, nothing when off
 *   label      what it is called when off (default "Star this trade"); when on it reads "Starred"
 *   size       the star's size in px (default 16)
 *
 * Pressed with Space or Enter like any button; a card that opens on click is not opened by it.
 */
import { Star as StarIcon } from 'lucide-react'
import type { MouseEvent as ReactMouseEvent } from 'react'

export interface StarProps {
  on: boolean
  onToggle?: () => void
  label?: string
  size?: number
  className?: string
  testId?: string
}

export function Star({ on, onToggle, label = 'Star this trade', size = 16, className, testId }: StarProps) {
  const icon = <StarIcon size={size} strokeWidth={1.8} aria-hidden="true" />
  if (!onToggle) {
    if (!on) return null
    return (
      <span className={`star is-on is-shown${className ? ` ${className}` : ''}`} role="img" aria-label="Starred" data-testid={testId}>
        {icon}
      </span>
    )
  }
  const press = (event: ReactMouseEvent): void => {
    // Inside a card or a row that opens on click: the press is the star's alone.
    event.stopPropagation()
    onToggle()
  }
  return (
    <button type="button" className={`star${on ? ' is-on' : ''}${className ? ` ${className}` : ''}`} aria-pressed={on} aria-label={on ? 'Starred' : label} title={on ? 'Starred. Press to remove the star' : label} onClick={press} data-testid={testId}>
      {icon}
    </button>
  )
}
