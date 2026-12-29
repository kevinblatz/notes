/**
 * The mark: a small static candle that says how an entry went without a word and without
 * relying on colour alone. Body up for a win, body down for a loss, a dash for breakeven, a
 * small dotted square when there is no result yet (a solid outline beside tabular figures read
 * as the digit 0). A run of trades is drawn wider. Nothing here moves.
 *
 * Props: `mark` (math.ts `markOf`), `run` (wider), `label` (read out; without it the mark is
 * decoration beside a figure that already says the same).
 */
import type { Mark as MarkKind } from '@shared/trades/math'

const NAMES: Record<MarkKind, string> = { up: 'Win', down: 'Loss', flat: 'Breakeven', none: 'No result yet' }

export function markName(mark: MarkKind): string {
  return NAMES[mark]
}

export function Mark({ mark, run = false, label }: { mark: MarkKind; run?: boolean; label?: string }) {
  const width = run ? 14 : 8
  const middle = width / 2
  const body = run ? 10 : 6
  const left = (width - body) / 2
  return (
    <svg
      className={`mark is-${mark}${run ? ' is-run' : ''}`}
      width={width}
      height={16}
      viewBox={`0 0 ${width} 16`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-mark={mark}
    >
      {mark === 'up' ? (
        <>
          <line x1={middle} y1={1} x2={middle} y2={15} />
          <rect className="mark-body" x={left} y={3} width={body} height={8} rx={1} />
        </>
      ) : mark === 'down' ? (
        <>
          <line x1={middle} y1={1} x2={middle} y2={15} />
          <rect className="mark-body" x={left} y={5} width={body} height={8} rx={1} />
        </>
      ) : mark === 'flat' ? (
        <>
          <line x1={middle} y1={4} x2={middle} y2={12} />
          <line className="mark-dash" x1={left} y1={8} x2={left + body} y2={8} />
        </>
      ) : (
        <rect className="mark-outline" x={left + 0.5} y={5.5} width={body - 1} height={body - 1} strokeDasharray="0.01 1.9" />
      )}
    </svg>
  )
}
