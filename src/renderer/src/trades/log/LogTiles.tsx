/**
 * A tile of the pictures layout: his chart book. The entry's cover picture (the entry picture
 * when there is one, else the first), one line of facts, and the result. An entry without a
 * picture gets a quiet tile holding its first words, so the page keeps its rhythm.
 */
import { memo, useMemo } from 'react'
import type { QueryContext } from '@shared/trades/query'
import type { Entry } from '@shared/trades/types'
import { r as rText, result, type Unit } from '../format'
import { AccountDots } from '../ui/AccountDots'
import { Mark, markName } from '../ui/Mark'
import { Num } from '../ui/Num'
import { ShotImage } from '../ui/ShotImage'
import { coverShot, rowFacts, rowSaid, tileLine } from './facts'
import { stopId } from './LogTable'

export interface TileProps {
  entry: Entry
  group: string | null
  ctx: QueryContext
  unit: Unit
  selected: boolean
  /** No day heading above: the line of facts starts with the day. */
  withDate: boolean
}

export const Tile = memo(function Tile({ entry, group, ctx, unit, selected, withDate }: TileProps) {
  const facts = useMemo(() => rowFacts(entry, ctx), [entry, ctx])
  const cover = coverShot(entry.data)
  const shots = entry.data.shots.length
  const figure = facts.missed ? null : result(facts.net, facts.r, unit)
  // The R beside the money, when both are known and both may show.
  const alsoR = unit === 'money' && facts.net.known && facts.r !== null && !facts.missed ? rText(facts.r) : null
  const line = tileLine(facts, withDate) || (withDate ? facts.date : '')
  return (
    <div
      role="option"
      id={stopId(entry.id, group)}
      className={`log-tile${selected ? ' is-selected' : ''}${cover ? '' : ' is-words'}`}
      aria-selected={selected}
      aria-label={rowSaid(facts, figure, markName(facts.mark))}
      data-testid="log-tile"
      data-stop
      data-id={entry.id}
      data-group={group ?? ''}
    >
      <div className="log-tile-cover">
        {cover ? <ShotImage shot={cover} /> : <p className="log-tile-words">{facts.words}</p>}
        {shots > 1 ? <span className="log-tile-more">{shots} pictures</span> : null}
      </div>
      <div className="log-tile-text">
        <span className="log-tile-line" title={line}>
          {line || (cover ? (facts.words || 'Picture only') : '')}
        </span>
        <span className="log-tile-result">
          <Mark mark={facts.mark} run={facts.run} />
          {facts.missed ? <span className="log-tile-quiet">Not taken</span> : <Num strong>{figure}</Num>}
          {alsoR ? <span className="log-tile-quiet log-figure">{alsoR}</span> : null}
          {facts.plan ? (
            <span className="log-tile-quiet" title={facts.planSaid}>
              plan {facts.plan}
            </span>
          ) : null}
          <span className="log-tile-dots" title={facts.accountsSaid}>
            <AccountDots dots={facts.dots} max={4} />
          </span>
        </span>
      </div>
    </div>
  )
})
