/**
 * The W / L / BE mark of a trade (DAY.md 2.4): a small pill beside its money. The letter says
 * it, the colour repeats it, so it never rests on colour alone.
 *
 *   outcome   'win' | 'loss' | 'breakeven' (math.ts `outcomeOf`); null or undefined: unknown, nothing is drawn
 *   missed    a trade he saw and did not take: the pill says "missed" and carries no result
 *   size      'sm' in a row or a calendar cell · 'md' (default) on a card · 'lg' beside a page's money
 *
 * Read out as "Win", "Loss", "Breakeven" or "Missed".
 */
import type { Outcome } from '@shared/trades/types'

const TEXT: Record<Outcome, string> = { win: 'W', loss: 'L', breakeven: 'BE' }
const NAMES: Record<Outcome, string> = { win: 'Win', loss: 'Loss', breakeven: 'Breakeven' }

/** What the mark is called when read out; null when there is nothing to say. */
export function resultName(outcome: Outcome | null | undefined, missed = false): string | null {
  if (missed) return 'Missed'
  return outcome ? NAMES[outcome] : null
}

export interface ResultMarkProps {
  outcome: Outcome | null | undefined
  missed?: boolean
  size?: 'sm' | 'md' | 'lg'
  className?: string
  testId?: string
}

export function ResultMark({ outcome, missed = false, size = 'md', className, testId }: ResultMarkProps) {
  const name = resultName(outcome, missed)
  if (name === null) return null
  const kind = missed ? 'missed' : outcome!
  return (
    <span className={`result-mark is-${kind} is-${size}${className ? ` ${className}` : ''}`} role="img" aria-label={name} data-result={kind} data-testid={testId}>
      {missed ? 'missed' : TEXT[outcome!]}
    </span>
  )
}
