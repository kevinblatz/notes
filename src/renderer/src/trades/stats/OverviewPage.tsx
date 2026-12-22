/**
 * Stats, Overview (spec 4.1): how am I doing. Six tiles, then equity with the strip under it, the
 * days, and the R of each trade. With dollars hidden (R), the tiles that are only dollars give
 * their place to the days (and the plan, while he tracks his rules), so nothing in dollars is drawn.
 *
 * Under 10 trades there are no tiles: what he made, how it went and when a win rate shows, in one
 * row. How many trades there are is said once, at the top right (StatsView); a figure that rests
 * on fewer says what it left out.
 */
import { useMemo, type ReactNode } from 'react'
import { headlineOf, summarize } from '@shared/trades/query'
import { computeOverview, dailySeries, equitySeries, rDistribution, tierOf, type Figure } from '@shared/trades/stats'
import { openEntry } from '../actions'
import { SummaryFigure } from '../calendar/Figure'
import { beforeFeesOf, count, day as dayLabel, money, r, rAverage, rShare, rToneOf, shortTally, toneOf, toneOfR, type Unit } from '../format'
import { useLensEntries, useQueryContext, useShowRules, useUnit } from '../select'
import { Signed } from '../ui/Money'
import { Tile } from '../ui/Tile'
import { DaysChart, EquityChart, RChart } from './Charts'
import { leftOutLines, madeForEach, meanCents, moneyRange, percent, rateRange, rateToGo, rRange, shown, streakText } from './figures'
import { openKey } from './open'

/** One of the two figures of "Average win, loss": its value, "early" when it is, or why not. */
function Half({ figure, label }: { figure: Figure; label: string }) {
  const text = shown(figure, (cents) => money(meanCents(cents)))
  if (text === null) return <span className="tile-half tile-few">{figure.n === 0 ? `No ${label} yet` : `${label}: too few (${figure.n})`}</span>
  return (
    <span className={`tile-half${figure.tier === 'early' ? ' is-muted' : ''}`}>
      <Signed tone={toneOf(figure.value!)}>{text}</Signed>
      {figure.tier === 'early' ? <span className="tile-early">early</span> : null}
    </span>
  )
}

export function OverviewPage({ width }: { width: number }) {
  const entries = useLensEntries()
  const ctx = useQueryContext()
  const unit: Unit = useUnit()
  const showRules = useShowRules()
  const overview = useMemo(() => computeOverview(entries, ctx), [entries, ctx])
  const summary = useMemo(() => summarize(entries, ctx), [entries, ctx])
  const days = useMemo(() => dailySeries(entries, ctx), [entries, ctx])
  const equity = useMemo(() => equitySeries(entries, ctx, unit), [entries, ctx, unit])
  const dist = useMemo(() => rDistribution(entries, ctx), [entries, ctx])
  const names = useMemo(() => new Map(entries.map((entry) => [entry.id, headlineOf(entry, ctx)])), [entries, ctx])

  const { net, winRate, averageR, averageTrade, profitFactor, averageWin, averageLoss, drawdown, plan } = overview
  const tally = shortTally(overview)
  const wentLine = [tally, streakText(overview.streak)].filter(Boolean).join(' · ')
  const share = rShare(summary)

  const tiles: ReactNode[] = []
  if (unit === 'money') {
    const fees = beforeFeesOf(overview)
    const flags = [overview.partial ? 'some accounts have no result yet' : null, fees === 'some' ? 'some before fees' : fees ? 'before fees' : null].filter((line): line is string => line !== null)
    tiles.push(<Tile key="net" testId="tile-net" title="Net" value={net.n > 0 && net.value !== null ? <Signed tone={toneOf(net.value)}>{money(net.value)}</Signed> : null} leftOut={leftOutLines(net.leftOut, flags)} />)
  } else {
    tiles.push(<Tile key="net" testId="tile-net" title="Total R" value={summary.rTrades > 0 ? <Signed tone={rToneOf(summary)}>{r(summary.r)}</Signed> : null} basis={share} />)
  }
  tiles.push(
    // Until the rate shows, how it went is said in counts.
    <Tile
      key="win"
      testId="tile-win-rate"
      title="Win rate"
      value={winRate.tier === 'few' ? tally || null : percent(winRate.value!)}
      range={rateRange(winRate)}
      basis={winRate.tier === 'few' ? [streakText(overview.streak), rateToGo(winRate)].filter(Boolean).join(' · ') : wentLine}
      leftOut={leftOutLines(winRate.leftOut)}
    />,
    <Tile
      key="r"
      testId="tile-average-r"
      title="Average R"
      value={averageR.value === null || averageR.tier === 'few' ? null : <Signed tone={toneOfR(averageR.value)}>{rAverage(averageR.value)}</Signed>}
      tier={averageR.tier}
      range={rRange(averageR)}
      leftOut={leftOutLines(averageR.leftOut)}
    />
  )
  if (unit === 'money') {
    const winRangeText = moneyRange(averageWin, unit)
    tiles.push(
      <Tile
        key="avg-trade"
        testId="tile-average-trade"
        title="Average per trade"
        value={averageTrade.value === null || averageTrade.tier === 'few' ? null : <Signed tone={toneOf(averageTrade.value)}>{money(meanCents(averageTrade.value))}</Signed>}
        tier={averageTrade.tier}
        range={madeForEach(profitFactor)}
        basis={moneyRange(averageTrade, unit)}
        leftOut={leftOutLines(averageTrade.leftOut)}
      />,
      <Tile
        key="avg"
        testId="tile-average-win-loss"
        title="Average win, loss"
        value={
          <span className="tile-pair">
            <Half figure={averageWin} label="wins" />
            {/* The slash goes with the loss, so a narrow tile breaks between the two figures, never inside one. */}
            <span className="tile-pair-second">
              <span className="tile-sep" aria-hidden="true">
                /
              </span>
              <Half figure={averageLoss} label="losses" />
            </span>
          </span>
        }
        range={winRangeText ? `win ${winRangeText}` : null}
      />,
      <Tile
        key="dd"
        testId="tile-drawdown"
        title="Largest drawdown"
        value={drawdown.value === null ? null : <Signed tone={toneOf(drawdown.value)}>{money(drawdown.value)}</Signed>}
        basis={drawdown.value === null ? null : drawdown.value === 0 ? 'never below a high' : fallSpan(drawdown, ctx.today)}
      />
    )
  } else {
    if (showRules) {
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
        />
      )
    }
    // A day is up or down by its money, in $ and in R alike, as the calendar tints it.
    const known = days.filter((point) => point.moneyEntries > 0)
    const up = known.filter((point) => point.net > 0).length
    const down = known.filter((point) => point.net < 0).length
    tiles.push(<Tile key="days" testId="tile-days" title="Days" value={count(known.length, 'day', 'days')} basis={known.length > 0 ? `${up} up, ${down} down${known.length - up - down > 0 ? `, ${known.length - up - down} flat` : ''}` : null} />)
  }

  return (
    <div className="stats-overview">
      {tierOf(overview.trades) === 'few' ? (
        <div className="stats-start" data-testid="stats-start">
          <p className="stats-start-line">
            <SummaryFigure summary={summary} unit={unit} size="xl" fees testId="stats-start-figure" />
            <span className="stats-start-tally" data-testid="stats-start-tally">
              {[unit === 'r' ? share : null, wentLine].filter(Boolean).join(' · ')}
            </span>
          </p>
          <p className="stats-start-when">{rateToGo(winRate)}.</p>
        </div>
      ) : (
        <div className="stats-tiles" data-testid="stats-tiles">
          {tiles}
        </div>
      )}
      <EquityChart series={equity} width={width} share={unit === 'r' ? share : null} />
      <DaysChart days={days} unit={unit} width={width} onOpen={(day) => openKey('day', day)} />
      <RChart dist={dist} width={width} nameOf={(id) => names.get(id) ?? ''} onOpen={openEntry} share={share} />
    </div>
  )
}

/** When a fall was: "Oct 30 to Nov 3", "inside Nov 18" when it fell and hit its lowest on one day. */
function fallSpan({ from, to }: { from: string | null; to: string | null }, today: string): string {
  if (to === null) return ''
  return from === to ? `inside ${dayLabel(to, today)}` : `${from ? dayLabel(from, today) : 'the start'} to ${dayLabel(to, today)}`
}
