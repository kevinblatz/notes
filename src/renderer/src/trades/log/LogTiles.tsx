/**
 * A tile of the pictures layout: his chart book. The trade's cover picture (the entry picture
 * when there is one, else the first) with its star on the corner, his name for it or one line
 * of facts, and what it made with its W / L mark. A trade without a picture gets a quiet tile
 * holding its first words, so the page keeps its rhythm.
 */
import { memo, useMemo } from 'react'
import type { QueryContext } from '@shared/trades/query'
import type { Entry } from '@shared/trades/types'
import { notedShot, useNotePicture } from '../../q/notes/tradePicture'
import { r as rText, result, type Unit } from '../format'
import { markName } from '../ui/Mark'
import { Money } from '../ui/Money'
import { Num } from '../ui/Num'
import { ResultMark } from '../ui/ResultMark'
import { Star } from '../ui/Star'
import { ShotImage } from '../ui/ShotImage'
import { EntryChart, useDrawnOn } from '../chart/TradeChart'
import { coverShot, rowFacts, rowSaid, tileLine } from './facts'
import { stopId } from './LogTable'

export interface TileProps {
  entry: Entry
  group: string | null
  ctx: QueryContext
  unit: Unit
  selected: boolean
  /** Not under a day heading: the tile says its own day. */
  showDay: boolean
  /** How wide it is, in whole steps: no tile is drawn again for each pixel the window grows. */
  width: number
}

export const Tile = memo(function Tile({ entry, group, ctx, unit, selected, showDay, width }: TileProps) {
  const facts = useMemo(() => rowFacts(entry, ctx), [entry, ctx])
  const cover = coverShot(entry.data)
  const shots = entry.data.shots.length
  const aside = facts.missed || facts.saidOnly
  const figure = aside ? null : result(facts.net, facts.r, unit, facts.points)
  // The R beside the money, when both are known and both may show.
  const alsoR = unit === 'money' && facts.net.known && facts.r !== null && !aside ? rText(facts.r) : null
  // The idea leads; with a picture and no facts, the first words stand in for them.
  const line = facts.name || tileLine(facts, false) || (cover ? facts.words || 'Picture only' : '')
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
      data-tone={facts.tone ?? undefined}
    >
      <div className="log-tile-cover">
        {cover ? <ShotImage shot={cover} box={{ across: width, down: (width * 10) / 16, cover: true }} /> : <DrawnCover entryId={entry.id} words={facts.words} width={width} />}
        <Star on={facts.starred} size={15} className="log-tile-star" />
        {shots > 1 ? <span className="log-tile-more">{shots} pictures</span> : null}
      </div>
      <div className="log-tile-text">
        <span className="log-tile-line" title={line}>
          {line}
        </span>
        <span className="log-tile-result">
          {facts.missed ? <span className="log-tile-quiet">Not taken</span> : facts.saidOnly ? <span className="log-tile-quiet" data-testid="log-tile-said-only">Said only</span> : unit === 'money' && facts.net.known ? <Money cents={facts.net.cents} size="sm" /> : <Num strong>{figure}</Num>}
          <ResultMark outcome={facts.outcome} size="sm" />
          {alsoR ? <span className="log-tile-quiet log-figure">{alsoR}</span> : null}
          {/* Under a day heading the heading says the day; otherwise each tile says its own. */}
          {showDay ? <span className="log-tile-quiet log-tile-day">{facts.date}</span> : null}
        </span>
      </div>
    </div>
  )
})

/** A trade with no picture of its own, as its page has it: on its day's chart of his, the picture in his notes, on the kept candles; else its first words. */
function DrawnCover({ entryId, words, width }: { entryId: string; words: string; width: number }) {
  const drawn = useDrawnOn(entryId)
  const noted = useNotePicture(entryId)
  // A note does not say how large its picture is: of a chart twice as wide as high, the tile cuts a tenth off each side.
  if (noted && drawn !== 'his') return <ShotImage shot={notedShot(noted)} box={{ across: width * 1.25, down: (width * 10) / 16 }} />
  return drawn ? <EntryChart entryId={entryId} view="trade" bare className="log-tile-drawn" testId="log-tile-chart" /> : <p className="log-tile-words">{words}</p>
}
