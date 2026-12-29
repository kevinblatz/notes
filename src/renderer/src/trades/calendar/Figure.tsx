/**
 * A result in the lens's unit, drawn as the shell's <Money> draws money: dollars through
 * <Money> itself; with the lens on R (no dollar figure anywhere) the R in the same figure, signed
 * and coloured by its sign. Nothing is drawn for a value that is not known.
 *
 *   cents   the money under the lens (null: none known)
 *   r       the R (null: none)
 *   points  what one trade made in points: with the lens on R, a trade without an R says those
 *   unit    the lens's unit
 *   plain   an R that is not the whole result: in ink, whatever its sign
 *
 * <SummaryFigure> is what a list of trades made (a day, a week, a month, a heading): the one
 * place that decides what of a `summarize` result is shown and in which colour, so no two views
 * can differ. An R added up over only a part of the trades, or one that says the opposite of the
 * money, is not how the day went and takes no colour (`rToneOf`).
 */
import type { Summary } from '@shared/trades/query'
import { beforeFeesOf, moneyParts, pts, r as rText, rToneOf, toneOf, toneOfR, wholeMoney, type Tone, type Unit } from '../format'
import { Money, type MoneySize } from '../ui/Money'

interface Drawn {
  unit: Unit
  size?: MoneySize
  className?: string
  testId?: string
}

export interface FigureProps extends Drawn {
  cents: number | null
  r: number | null
  points?: number | null
  beforeFees?: boolean | 'some'
}

export function Figure({ cents, r, points = null, unit, size = 'md', beforeFees, className, testId }: FigureProps) {
  if (unit === 'money') return <Money cents={cents} size={size} beforeFees={beforeFees} className={className} testId={testId} />
  if (r !== null) return <RFigure text={rText(r)} tone={toneOfR(r)} size={size} className={className} testId={testId} />
  return points === null ? null : <RFigure text={pts(points)} tone={toneOf(points)} size={size} className={className} testId={testId} />
}

function RFigure({ text, tone, size, className, testId }: { text: string; tone: Tone; size: MoneySize; className?: string; testId?: string }) {
  return (
    <span className={`money is-${size} is-${tone}${className ? ` ${className}` : ''}`} data-tone={tone} data-testid={testId}>
      <span className="money-figure">{text}</span>
    </span>
  )
}

export interface SummaryFigureProps extends Drawn {
  summary: Summary
  /** Says "before fees" beside the money when it is (off in the days and weeks of a month, whose own figure says it once). */
  fees?: boolean
  /** Where the room runs out the whole month shows whole dollars together (CSS decides, from its width): see `wholeMoney`. */
  narrow?: boolean
}

export function SummaryFigure({ summary, unit, size = 'md', fees = false, narrow = false, className, testId }: SummaryFigureProps) {
  if (unit === 'r') return summary.rTrades === 0 ? null : <RFigure text={rText(summary.r)} tone={rToneOf(summary)} size={size} className={className} testId={testId} />
  if (summary.netEntries === 0) return null
  if (narrow && summary.net % 100 !== 0) return <NarrowMoney cents={summary.net} size={size} className={className} testId={testId} />
  return <Money cents={summary.net} size={size} beforeFees={fees && beforeFeesOf(summary)} className={className} testId={testId} />
}

/**
 * <Money>'s drawing with the whole dollars beside it: the exact figure is the text (what is read
 * and copied); a narrow month's CSS hides it and shows `data-whole` instead (trades-day.css).
 */
function NarrowMoney({ cents, size, className, testId }: { cents: number; size: MoneySize; className?: string; testId?: string }) {
  const { sign, whole, fraction } = moneyParts(cents)
  const tone = toneOf(cents)
  return (
    <span className={`money is-${size} is-${tone}${className ? ` ${className}` : ''}`} data-tone={tone} data-testid={testId}>
      <span className="money-figure" data-whole={wholeMoney(cents)}>
        <span className="money-exact">
          {sign}
          {whole}
          <span className="money-cents">{fraction}</span>
        </span>
      </span>
    </span>
  )
}
