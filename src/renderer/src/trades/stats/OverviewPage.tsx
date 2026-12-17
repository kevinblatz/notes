/**
 * Stats, Overview (spec 4.1): how am I doing. Six tiles, then equity with its underwater strip,
 * the days, and the R distribution. With dollars hidden (R), the tiles that are only dollars give
 * their place to the plan and the days, so nothing in dollars is drawn.
 */
import { useMemo, type ReactNode } from 'react'
import { headlineOf, summarize } from '@shared/trades/query'
import { computeOverview, dailySeries, equitySeries, rDistribution, type Figure } from '@shared/trades/stats'
import { openEntry } from '../actions'
import { count, day as dayLabel, money, r, type Unit } from '../format'
import { useLensEntries, useQueryContext, useUnit } from '../select'
import { Tile, TOO_FEW } from '../ui/Tile'
import { DaysChart, EquityChart, RChart } from './Charts'
import { leftOutLines, moneyRange, wholeDollars, percent, rateRange, ratio, rRange, shown, tally } from './figures'
import { openKey } from './open'
import { MIN_SAMPLE } from '@shared/sampleSize'

/** One of the two figures of "Average win, loss": its value, "early" when it is, or why not. */
function Half({ figure, write, label }: { figure: Figure; write: (value: number) => string | null; label: string }) {
  const text = shown(figure, write)
  if (text === null) return <span className="tile-half tile-few">{figure.n === 0 ? `No ${label} yet` : `${label}: too few (${figure.n})`}</span>
  return (
    <span className={`tile-half${figure.tier === 'early' ? ' is-muted' : ''}`}>
      {text}
      {figure.tier === 'early' ? <span className="tile-early">early</span> : null}
    </span>
  )
}

export function OverviewPage({ width }: { width: number }) {
  const entries = useLensEntries()
  const ctx = useQueryContext()
  const unit: Unit = useUnit()
  const overview = useMemo(() => computeOverview(entries, ctx), [entries, ctx])
  const summary = useMemo(() => summarize(entries, ctx), [entries, ctx])
  const days = useMemo(() => dailySeries(entries, ctx), [entries, ctx])
  const equity = useMemo(() => equitySeries(entries, ctx, unit), [entries, ctx, unit])
  const dist = useMemo(() => rDistribution(entries, ctx), [entries, ctx])
  const names = useMemo(() => new Map(entries.map((entry) => [entry.id, headlineOf(entry, ctx)])), [entries, ctx])

  const { net, winRate, averageR, profitFactor, averageWin, averageLoss, drawdown, plan } = overview
  const noLosses = profitFactor.leftOut.some((item) => item.reason === 'no-losing-entries')

  const tiles: ReactNode[] = []
  if (unit === 'money') {
    const flags = [overview.partial ? 'some accounts have no result yet' : null, overview.beforeFees ? 'some worked out before fees' : null].filter((line): line is string => line !== null)
    tiles.push(
      <Tile
        key="net"
        testId="tile-net"
        title="Net"
        value={net.n > 0 && net.value !== null ? money(net.value) : null}
        basis={`from ${count(net.n, 'trade', 'trades')}`}
        leftOut={leftOutLines(net.leftOut, flags)}
      />
    )
  } else {
    tiles.push(
      <Tile key="net" testId="tile-net" title="Total R" value={summary.rTrades > 0 ? r(summary.r) : null} basis={`from ${count(summary.rTrades, 'trade with R', 'trades with R')}`} leftOut={leftOutLines(averageR.leftOut)} />
    )
  }
  tiles.push(
    <Tile
      key="win"
      testId="tile-win-rate"
      title="Win rate"
      value={shown(winRate, percent)}
      tier={winRate.tier}
      range={rateRange(winRate)}
      basis={winRate.n + overview.breakevens > 0 ? tally(overview.wins, overview.losses, overview.breakevens) : null}
      leftOut={leftOutLines(winRate.leftOut)}
    />,
    <Tile
      key="r"
      testId="tile-average-r"
      title="Average R"
      value={shown(averageR, r)}
      tier={averageR.tier}
      range={rRange(averageR)}
      basis={`from ${count(averageR.n, 'trade', 'trades')}`}
      leftOut={leftOutLines(averageR.leftOut)}
    />,
    <Tile
      key="pf"
      testId="tile-profit-factor"
      title="Profit factor"
      value={noLosses && profitFactor.tier !== 'few' ? <span className="tile-few">No losing trades yet</span> : shown(profitFactor, ratio)}
      tier={profitFactor.tier}
      basis={`from ${count(profitFactor.n, 'trade', 'trades')}`}
      leftOut={leftOutLines(profitFactor.leftOut.filter((item) => item.reason !== 'no-losing-entries'))}
    />
  )
  if (unit === 'money') {
    const winRangeText = moneyRange(averageWin, unit)
    tiles.push(
      <Tile
        key="avg"
        testId="tile-average-win-loss"
        title="Average win, loss"
        value={
          <span className="tile-pair">
            <Half figure={averageWin} write={(value) => money(wholeDollars(value))} label="wins" />
            {/* The slash goes with the loss, so a narrow tile breaks between the two figures, never inside one. */}
            <span className="tile-pair-second">
              <span className="tile-sep" aria-hidden="true">
                /
              </span>
              <Half figure={averageLoss} write={(value) => money(wholeDollars(value))} label="losses" />
            </span>
          </span>
        }
        range={winRangeText ? `win ${winRangeText}` : null}
        // Too few on both sides: each half already says its count.
        basis={averageWin.tier === 'few' && averageLoss.tier === 'few' ? null : `from ${count(averageWin.n, 'win', 'wins')} and ${count(averageLoss.n, 'loss', 'losses')}`}
      />,
      <Tile
        key="dd"
        testId="tile-drawdown"
        title="Largest drawdown"
        value={drawdown.value === null ? null : money(drawdown.value)}
        // The days it rests on, said as "from 27 days" like every other tile: "Oct 30 to Nov 3 · 27 days" read as how long the fall lasted.
        basis={drawdown.value === null ? null : drawdown.value === 0 ? `never below a high · from ${count(drawdown.n, 'day', 'days')}` : `${drawdown.from ? dayLabel(drawdown.from, ctx.today) : 'the start'} to ${drawdown.to ? dayLabel(drawdown.to, ctx.today) : ''} · from ${count(drawdown.n, 'day', 'days')}`}
        leftOut={leftOutLines(drawdown.leftOut)}
      />
    )
  } else {
    const withR = days.filter((point) => point.rTrades > 0)
    const up = withR.filter((point) => point.r > 0).length
    const down = withR.filter((point) => point.r < 0).length
    tiles.push(
      <Tile
        key="plan"
        testId="tile-plan"
        title="Plan"
        value={shown(plan, percent)}
        tier={plan.tier}
        range={rateRange(plan)}
        basis={plan.n > 0 ? `${plan.followed} of ${count(plan.n, 'trade', 'trades')} followed every answered rule` : null}
        leftOut={leftOutLines(plan.leftOut)}
      />,
      <Tile key="days" testId="tile-days" title="Days" value={count(withR.length, 'day', 'days')} basis={withR.length > 0 ? `${up} up, ${down} down${withR.length - up - down > 0 ? `, ${withR.length - up - down} flat` : ''}` : null} />
    )
  }

  return (
    <div className="stats-overview">
      <div className="stats-tiles" data-testid="stats-tiles">
        {tiles}
      </div>
      <p className="stats-tiers">
        A rate (win rate, plan) shows from {MIN_SAMPLE} trades, with its range; under that, its counts only. Any other figure under 10
        trades shows counts only: {TOO_FEW.toLowerCase()}. From 10 to 29 it is early, with its range.
      </p>
      <EquityChart series={equity} width={width} />
      <DaysChart days={days} unit={unit} width={width} onOpen={(day) => openKey('day', day)} />
      <RChart dist={dist} width={width} nameOf={(id) => names.get(id) ?? ''} onOpen={openEntry} />
    </div>
  )
}
