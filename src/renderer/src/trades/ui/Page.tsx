/**
 * The frame of a page that opens over the strip (entry, day, study, compare): its bar on top,
 * its body scrolling underneath. The shell puts the page in place, moves the keyboard into it and
 * wires Esc to "back one level"; the page itself only fills this frame.
 *
 *   testId   the page's data-testid from the spec ('entry-page', 'day-page', 'study-player', 'compare')
 *   bar      a <PageBar />
 */
import type { ReactNode } from 'react'

export function Page({ testId, bar, children, className }: { testId: string; bar: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`page${className ? ` ${className}` : ''}`} data-testid={testId}>
      {bar}
      <div className="page-scroll">{children}</div>
    </div>
  )
}
