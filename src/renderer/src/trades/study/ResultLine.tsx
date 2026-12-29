/**
 * How one entry went, on one line, drawn as everywhere else: the W / L / BE pill, the figure in
 * the lens's unit in the colour of its sign (net in dollars, or R when dollars are hidden), R
 * beside the money, and "plan 3 of 3" in ordinary ink (while he tracks his rules). Used by the
 * player after the reveal and by both sides of compare.
 */
import { useMemo } from 'react'
import type { Entry } from '@shared/trades/types'
import { useQueryContext, useShowRules, useUnit } from '../select'
import { Mark } from '../ui/Mark'
import { Signed } from '../ui/Money'
import { Num } from '../ui/Num'
import { ResultMark } from '../ui/ResultMark'
import { howItWent } from './model'

export function ResultLine({ entry, testId }: { entry: Entry; testId?: string }) {
  const ctx = useQueryContext()
  const unit = useUnit()
  const showRules = useShowRules()
  const went = useMemo(() => howItWent(entry.data, ctx.config, ctx.scope, unit), [entry.data, ctx.config, ctx.scope, unit])
  const parts = [went.figure ? <Num strong>
      <Signed tone={went.tone}>{went.figure}</Signed>
    </Num> : <span className="study-result-words">{went.words}</span>]
  if (went.r) parts.push(<Num>{went.r}</Num>)
  if (went.plan && showRules) parts.push(<span className="study-result-plan">{went.plan}</span>)
  return (
    <p className="study-result" data-testid={testId}>
      {went.outcome !== null ? <ResultMark outcome={went.outcome} /> : <Mark mark={went.mark} run={entry.data.kind === 'run'} label={went.words} />}
      {parts.map((part, index) => (
        <span key={index} className="study-result-part">
          {index > 0 ? (
            <span className="study-dot" aria-hidden="true">
              ·
            </span>
          ) : null}
          {part}
        </span>
      ))}
    </p>
  )
}
