/**
 * Money: a result in dollars, the largest thing on a day and on a trade (DAY.md 5). Signed,
 * in tabular figures, coloured by its sign (gain and loss from the tokens, zero in ink). When
 * there are cents they are set smaller, so the dollars read first.
 *
 *   cents        the figure; null or undefined draws nothing (an unknown result is never a zero)
 *   size         'xl' a day's or a month's money · 'lg' a trade's page · 'md' a card, a heading · 'sm' a row
 *   beforeFees   adds the quiet words "before fees" after it
 *   plain        in ink whatever the sign (a figure that is not a result of his)
 *
 * The text is exactly format.ts `money(cents)`. With the lens on R, do not draw this at all.
 */
import { moneyParts, toneOf } from '../format'

export type MoneySize = 'xl' | 'lg' | 'md' | 'sm'

export interface MoneyProps {
  cents: number | null | undefined
  size?: MoneySize
  beforeFees?: boolean
  plain?: boolean
  className?: string
  testId?: string
}

export function Money({ cents, size = 'md', beforeFees = false, plain = false, className, testId }: MoneyProps) {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return null
  const { sign, whole, fraction } = moneyParts(cents)
  const tone = plain ? 'flat' : toneOf(cents)
  return (
    <span className={`money is-${size} is-${tone}${className ? ` ${className}` : ''}`} data-tone={tone} data-testid={testId}>
      <span className="money-figure">
        {sign}
        {whole}
        {fraction ? <span className="money-cents">{fraction}</span> : null}
      </span>
      {beforeFees ? <span className="money-note"> before fees</span> : null}
    </span>
  )
}
