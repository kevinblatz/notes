/**
 * A result in the lens's unit, drawn as the shell's <Money> draws money: dollars through
 * <Money> itself; with the lens on R (no dollar figure anywhere) the R in the same figure, signed
 * and coloured by its sign. Nothing is drawn for a value that is not known.
 *
 *   cents   the money under the lens (null: none known)
 *   r       the R (null: none)
 *   unit    the lens's unit
 */
import { r as rText, toneOf, type Unit } from '../format'
import { Money, type MoneySize } from '../ui/Money'

export interface FigureProps {
  cents: number | null
  r: number | null
  unit: Unit
  size?: MoneySize
  beforeFees?: boolean
  className?: string
  testId?: string
}

export function Figure({ cents, r, unit, size = 'md', beforeFees, className, testId }: FigureProps) {
  if (unit === 'money') return <Money cents={cents} size={size} beforeFees={beforeFees} className={className} testId={testId} />
  if (r === null) return null
  const tone = toneOf(r)
  return (
    <span className={`money is-${size} is-${tone}${className ? ` ${className}` : ''}`} data-tone={tone} data-testid={testId}>
      <span className="money-figure">{rText(r)}</span>
    </span>
  )
}

/** The same figure as text, for a name that is read out: "+$1,880", "+2.6R"; null when there is none. */
export function figureText(cents: number | null, r: number | null, unit: Unit, money: (cents: number) => string | null): string | null {
  if (unit === 'money') return cents === null ? null : money(cents)
  return r === null ? null : rText(r)
}
