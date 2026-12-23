/**
 * A statistics tile: what the figure is, the figure, how sure it is, and what it left out.
 *
 *   tier 'few'    counts only: the value is not drawn and the tile says "too few trades to say"
 *   tier 'early'  the value muted and marked "early", with its range
 *   tier 'ok'     the value with its range
 *   no tier       a fact (a total, a count): always shown as it is
 *
 * `basis` is the "n" line ("13W 7L 2BE", "from 22 trades"); `leftOut` the entries it could not
 * count, each already worded (stats.ts `leftOutText`). `onOpen` makes the tile a button that
 * opens its entries in the Log.
 */
import type { ReactNode } from 'react'
import type { Tier } from '@shared/trades/stats'

export interface TileProps {
  title: string
  /** The figure, already formatted; null when there is none. */
  value: ReactNode | null
  tier?: Tier
  /** "between 41% and 77%": drawn for 'early' and 'ok'. */
  range?: string | null
  basis?: string | null
  leftOut?: readonly string[]
  onOpen?: () => void
  testId?: string
}

export const TOO_FEW = 'Too few trades to say'

export function Tile({ title, value, tier, range, basis, leftOut = [], onOpen, testId }: TileProps) {
  const few = tier === 'few'
  const body = (
    <>
      <span className="tile-title">{title}</span>
      <span className={`tile-value num${tier === 'early' ? ' is-muted' : ''}`}>
        {few || value === null ? <span className="tile-few">{few ? TOO_FEW : 'Nothing to count yet'}</span> : value}
        {tier === 'early' && value !== null ? <span className="tile-early">early</span> : null}
      </span>
      {!few && range ? <span className="tile-line">{range}</span> : null}
      {basis ? <span className="tile-line">{basis}</span> : null}
      {leftOut.map((line) => (
        <span key={line} className="tile-line is-left-out">
          {line}
        </span>
      ))}
    </>
  )
  return onOpen ? (
    <button type="button" className="tile is-button" onClick={onOpen} data-testid={testId} data-tier={tier}>
      {body}
    </button>
  ) : (
    <div className="tile" data-testid={testId} data-tier={tier}>
      {body}
    </div>
  )
}
