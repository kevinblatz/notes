/**
 * A day's tape: its entries as a row of marks, in the order given (the order he took them).
 * Past `max` marks it ends in "+3". Read out as one sentence ("3 entries: win, loss, win").
 */
import type { Mark as MarkKind } from '@shared/trades/math'
import { Mark, markName } from './Mark'

export interface TapeMark {
  /** Stable key: the entry's id. */
  id: string
  mark: MarkKind
  run?: boolean
}

export function Tape({ marks, max = 12 }: { marks: readonly TapeMark[]; max?: number }) {
  if (marks.length === 0) return null
  const shown = marks.slice(0, max)
  const more = marks.length - shown.length
  const label = `${marks.length} ${marks.length === 1 ? 'entry' : 'entries'}: ${marks.map((item) => markName(item.mark).toLowerCase()).join(', ')}`
  return (
    <span className="tape" role="img" aria-label={label}>
      {shown.map((item) => (
        <Mark key={item.id} mark={item.mark} run={item.run} />
      ))}
      {more > 0 ? <span className="tape-more">+{more}</span> : null}
    </span>
  )
}
