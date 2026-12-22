/**
 * The Starred shelf (DAY.md 5.7): every trade he starred, each on its own tile, newest star
 * first. "If I take 5 trades and ONE of them is so beautiful or so ugly that I want to study it
 * every day, I want those trades listed separately": this is that list.
 *
 * A tile leads with the trade's picture; a trade without one sets its numbers large instead
 * (what it made, in to out). Under it: his name for the trade (or the trade in one line), the
 * day, the W / L mark and the money. A click or Enter opens the trade; the star on the corner
 * takes it off the shelf (one Undo brings it back).
 */
import { useMemo } from 'react'
import { inNoFigure, isSaidOnly, outcomeOf } from '@shared/trades/math'
import { netOf, tradeR, type QueryContext } from '@shared/trades/query'
import type { Entry } from '@shared/trades/types'
import { openEntry, toggleStar } from '../actions'
import { day as dayText, price, pts, r as rText, toneOf, toneOfR, tradeTitle, type Unit } from '../format'
import { useBookEntries, useQueryContext, useUnit } from '../select'
import { Money, Signed } from '../ui/Money'
import { Num } from '../ui/Num'
import { ResultMark, resultName } from '../ui/ResultMark'
import { ShotImage } from '../ui/ShotImage'
import { Star } from '../ui/Star'
import { shelfCover, shelfPoints, starredOf } from './model'

/** The widest a tile gets: just before a second one fits beside it (trades-study.css). */
const COVER = { across: 454, down: 284, cover: true }

/** After a star is taken off, the keyboard goes to the tile now in its place (the one before it when it was the last). */
function focusTile(index: number): void {
  requestAnimationFrame(() => {
    const tiles = Array.from(document.querySelectorAll<HTMLElement>('[data-shelf-open]'))
    ;(tiles[Math.min(index, tiles.length - 1)] ?? document.querySelector<HTMLElement>('.study-door:not([disabled])'))?.focus({ preventScroll: true })
  })
}

function ShelfTile({ entry, index, ctx, unit }: { entry: Entry; index: number; ctx: QueryContext; unit: Unit }) {
  const data = entry.data
  const cover = shelfCover(data)
  const net = netOf(entry, ctx)
  const outcome = inNoFigure(data) || data.kind !== 'trade' ? null : outcomeOf(data, ctx)
  const r = inNoFigure(data) ? null : tradeR(entry, ctx)
  const saidOnly = isSaidOnly(data)
  const title = tradeTitle(data)
  const date = dayText(data.day, ctx.today)
  // None for a trade only said; a setup he did not take keeps its points (model.ts `shelfPoints`).
  const points = shelfPoints(data)
  // With dollars hidden the figure is R, or its points when it has none; an unknown result draws nothing (never a zero).
  const inPoints = unit === 'r' && r === null && points !== null && !data.missed
  const signed = r !== null ? <Signed tone={toneOfR(r)}>{rText(r)}</Signed> : inPoints ? <Signed tone={toneOf(points)}>{pts(points)}</Signed> : null
  const figure = (size: 'lg' | 'sm') => (unit === 'money' && net.known ? <Money cents={net.cents} size={size} /> : signed ? <Num strong>{signed}</Num> : null)
  // The tile's edge wears how it went, like a row's; a trade with no result yet has none.
  const tone = outcome === 'win' ? 'gain' : outcome === 'loss' ? 'loss' : outcome === 'breakeven' ? 'flat' : undefined
  const said = [title, date, saidOnly ? 'said only' : resultName(outcome, data.missed), unit === 'money' && net.known ? null : r !== null ? rText(r) : inPoints ? pts(points) : null].filter(Boolean).join(', ')
  return (
    <li className="shelf-tile" data-testid="shelf-tile" data-id={entry.id}>
      <button type="button" className="shelf-open" data-shelf-open data-tone={tone} aria-label={`Open ${said}`} onClick={() => openEntry(entry.id)} data-testid="shelf-open">
        <span className={`shelf-cover${cover ? '' : ' is-numbers'}`}>
          {cover ? (
            <ShotImage shot={cover} box={COVER} />
          ) : (
            <span className="shelf-numbers" data-testid="shelf-numbers">
              <span className="shelf-figure">{figure('lg') ?? <span className="shelf-quiet">{data.missed ? 'Not taken' : saidOnly ? 'Said only' : 'No result yet'}</span>}</span>
              {data.entryPrice !== null && data.exitPrice !== null ? (
                <span className="shelf-prices">
                  {price(data.entryPrice)} <span aria-hidden="true">→</span>
                  <span className="sr-only">to</span> {price(data.exitPrice)}
                  {points !== null && !inPoints ? <span className="shelf-quiet"> · {pts(points)}</span> : null}
                </span>
              ) : null}
            </span>
          )}
        </span>
        <span className="shelf-text">
          <span className="shelf-title" title={title}>
            {title}
          </span>
          <span className="shelf-line">
            <span className="shelf-date">{date}</span>
            <ResultMark outcome={outcome} missed={data.missed} size="sm" />
            {/* On a tile of numbers the money is already the largest thing. */}
            {cover ? <span className="shelf-money">{figure('sm')}</span> : null}
          </span>
        </span>
      </button>
      <Star
        on
        size={16}
        className="shelf-star"
        testId="shelf-star"
        onToggle={() => {
          void toggleStar(entry.id)
          focusTile(index)
        }}
      />
    </li>
  )
}

export function Shelf() {
  // The starred trades of the calendar showing.
  const entries = useBookEntries()
  const ctx = useQueryContext()
  const unit = useUnit()
  const zone = ctx.config.profile.timeZone
  const starred = useMemo(() => starredOf(entries, zone), [entries, zone])
  return (
    <section className="shelf" aria-labelledby="shelf-heading" data-testid="shelf">
      <h2 id="shelf-heading" className="shelf-heading">
        Starred
      </h2>
      {starred.length === 0 ? (
        <p className="shelf-empty" data-testid="shelf-empty">
          Star a trade you want to come back to. It waits here.
        </p>
      ) : (
        <ul className="shelf-tiles">
          {starred.map((entry, index) => (
            <ShelfTile key={entry.id} entry={entry} index={index} ctx={ctx} unit={unit} />
          ))}
        </ul>
      )}
    </section>
  )
}
