/**
 * The bar at the top of a page (entry, day, study, compare), in the note editor's Back-bar
 * pattern: Back at the left, then whatever the page puts there, with `end` pushed to the right.
 *
 *   backLabel   where Back leads ("Log", "Calendar")
 *   position    "3 of 23" with ‹ › when the page is one of a list (← → do the same; the page wires the keys)
 *   children    the middle (a heading, a Saved state)
 *   end         the right side (★, ⋯)
 */
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButton } from '../../components/ui'
import { backPage } from '../actions'

export interface PageBarProps {
  backLabel: string
  onBack?: () => void
  position?: { index: number; total: number; onPrevious: (() => void) | null; onNext: (() => void) | null }
  children?: ReactNode
  end?: ReactNode
}

export function PageBar({ backLabel, onBack = backPage, position, children, end }: PageBarProps) {
  return (
    <header className="focus-bar page-bar">
      <button type="button" className="ghost-button" onClick={onBack} title={`Back to ${backLabel} (Esc)`} data-testid="page-back">
        <ArrowLeft size={16} />
        {backLabel}
      </button>
      {position ? (
        <span className="page-position">
          <IconButton label="Previous" hint="←" disabled={!position.onPrevious} onClick={() => position.onPrevious?.()}>
            <ChevronLeft size={16} />
          </IconButton>
          <span className="num" aria-live="polite">
            {position.index + 1} of {position.total}
          </span>
          <IconButton label="Next" hint="→" disabled={!position.onNext} onClick={() => position.onNext?.()}>
            <ChevronRight size={16} />
          </IconButton>
        </span>
      ) : null}
      <span className="page-bar-middle">{children}</span>
      {end ? <span className="page-bar-end">{end}</span> : null}
    </header>
  )
}
