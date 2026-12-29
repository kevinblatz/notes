/**
 * What a view says when it has nothing to show: one calm line, and at most one thing to do.
 * Never a warning, never a prompt to do more ("Nothing matches." with "Clear filters").
 */
import type { ReactNode } from 'react'

export function EmptyState({ children, action, testId }: { children: ReactNode; action?: { label: string; run: () => void }; testId?: string }) {
  return (
    <div className="trades-empty" data-testid={testId}>
      <p>{children}</p>
      {action ? (
        <button type="button" className="link-button" onClick={action.run}>
          {action.label}
        </button>
      ) : null}
    </div>
  )
}
