/**
 * One labelled row of a sheet of facts: the label in sentence case at the left, its values
 * (chips, figures, a line of text) wrapping at the right. A row with nothing in it is not drawn:
 * pass `empty` and it renders nothing, so callers never write the check themselves.
 */
import type { ReactNode } from 'react'

export function SectionRow({ label, children, empty = false, end, testId }: { label: string; children?: ReactNode; empty?: boolean; end?: ReactNode; testId?: string }) {
  if (empty) return null
  return (
    <div className="section-row" data-testid={testId}>
      <span className="section-label">{label}</span>
      <span className="section-values">{children}</span>
      {end ? <span className="section-end">{end}</span> : null}
    </div>
  )
}
