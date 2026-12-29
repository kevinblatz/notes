/**
 * The News tab: the news first. A red-folder release the moment it is out, with the headline that
 * carries its result; the next release and how long until it, on a narrow window with the rest of
 * the day's and the nearest levels price has not taken; then the stories (see Stories.tsx):
 * the section he picks, the few that lead it, the recent ones, and the older ones behind a fold.
 *
 * Beside the news on a wide window, under it on a narrow one: today's calendar (Forex Factory),
 * the session levels and the lean for the contract he picks (MES or MNQ), and last the prices,
 * which are delayed and say so. The Chart button opens the chart with its levels and its read.
 *
 * Nothing here is asked for by this page: the main process keeps the sources fresh for as long
 * as the app runs (src/main/bias.ts), so the page is already filled when it is opened.
 */
import { ArrowDown, ArrowUp, ChartCandlestick, Minus, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { eventsOn, isSpoken, nextRed, redAhead, restOfDay } from '@shared/bias/calendar'
import { ctClockLabel, ctClockSeconds, ctParts, dayLabel, MINUTE_MS, spanLabel, weekdayLabel, whenLabel } from '@shared/bias/clock'
import { flatByToday, holidayLine, nextHoliday, phaseAt } from '@shared/bias/dates'
import { priceText, signed } from '@shared/bias/lean'
import { nearestUntaken } from '@shared/bias/levels'
import { MAP_SYMBOLS, type BiasSnapshot, type EconEvent, type Headline, type Lean, type Level, type MapSymbol, type Quote, type ReleaseFigure, type SourceStatus, type TileKey } from '@shared/bias/types'
import { Segmented } from '../components/ui'
import { motionReduced } from '../lib/flip'
import { announce } from '../state/actions'
import { LevelLadder, MapSheet } from './MapSheet'
import { Meta, Stories } from './Stories'
import { storeChoice, storedSymbol, useBias, useNow } from './useBias'
import '../styles/news.css'

// ---------------------------------------------------------------- the header

/** The running clock. On its own so that a tick redraws only this. */
function Clock() {
  const now = useNow(1000)
  const parts = ctParts(now)
  const holiday = holidayLine(now)
  return (
    <div className="bias-clock" data-testid="bias-clock">
      <span className="bias-date">{dayLabel(parts.day)}</span>
      <span className="bias-time num">{ctClockSeconds(now)}</span>
      <span className="bias-zone">Chicago</span>
      <span className="bias-phase">{phaseAt(now)}</span>
      {holiday !== '' ? (
        <span className="bias-phase is-holiday" data-testid="bias-holiday">
          {holiday}
        </span>
      ) : null}
    </div>
  )
}

/** "in 12 min" / "45s", counted down each second. */
function Countdown({ to }: { to: number }) {
  const now = useNow(1000)
  const left = to - now
  return <span className="num">{left > 0 ? `in ${spanLabel(left)}` : `${spanLabel(-left)} ago`}</span>
}

/** When anything last came in; once nothing has for a while, since when that is. */
function Updated({ snapshot, now }: { snapshot: BiasSnapshot; now: number }) {
  const { all } = snapshot.silence
  if (all !== null) {
    return (
      <span className="news-updated is-out" role="status" data-testid="news-updated">
        {all > 0 ? `No connection since ${whenLabel(all, now)}` : 'No connection'}
      </span>
    )
  }
  let at: number | null = null
  for (const source of snapshot.sources) if (source.at !== null && (at === null || source.at > at)) at = source.at
  return (
    <span className="news-updated" data-testid="news-updated">
      {at === null ? 'Loading' : `Updated ${whenLabel(at, now)}`}
    </span>
  )
}

/** Under a heading whose own source has gone quiet while the others go on. */
function Late({ what, at, now }: { what: string; at: number | null; now: number }) {
  // Nothing has ever come: the block itself says that.
  if (at === null || at === 0) return null
  return (
    <p className="news-late" data-testid="news-late">
      {what} since {whenLabel(at, now)}.
    </p>
  )
}

/** The next high-impact US release. */
function NextUp({ events, now }: { events: readonly EconEvent[]; now: number }) {
  const event = nextRed(events, now)
  if (!event) return null
  const today = ctParts(now).day
  const day = ctParts(event.at).day
  const soon = event.at - now <= 30 * MINUTE_MS
  return (
    <div className={`bias-next${soon ? ' is-soon' : ''}`} role="status" data-testid="bias-next">
      <span className="impact-dot is-high" aria-hidden="true" />
      <span className="bias-next-what">
        <strong>{event.title}</strong>
        <span>
          {day === today ? 'today' : weekdayLabel(day)} at {ctClockLabel(event.at)}
        </span>
      </span>
      <span className="bias-next-when">
        <Countdown to={event.at} />
      </span>
    </div>
  )
}

/** A level and how far it is from the last price. */
function Near({ level, last, digits, up }: { level: Level | null; last: number; digits: number; up: boolean }) {
  if (!level) return null
  const Way = up ? ArrowUp : ArrowDown
  return (
    <span className="near-level">
      <Way size={13} aria-label={up ? 'Above' : 'Below'} />
      <strong className="num">{priceText(level.price, digits)}</strong>
      <span>{level.label}</span>
      <span className="num level-away">{signed(level.price - last, digits)}</span>
    </span>
  )
}

/**
 * What a glance is for, over the news: the next release and, on a window too narrow for the cards
 * beside the news, what else is left of the day and the nearest level each way that price has not
 * taken. A press goes to the full card further down.
 */
function Glance({ snapshot, now, digits }: { snapshot: BiasSnapshot; now: number; digits: number }) {
  const rest = restOfDay(snapshot.events, now, nextRed(snapshot.events, now))
  const set = snapshot.levels
  const near = set ? nearestUntaken(set) : null
  const loaded = snapshot.events.length > 0
  return (
    <div className="news-glance" data-testid="news-glance">
      <NextUp events={snapshot.events} now={now} />
      {rest.length > 0 || (loaded && !snapshot.calendarToday) ? (
        <button type="button" className="near-row" onClick={() => jumpTo('news-today')} title="Go to today's releases" data-testid="glance-releases">
          {!snapshot.calendarToday ? (
            <span className="near-none">{NOT_IN_YET}</span>
          ) : (
            rest.slice(0, GLANCE_ROWS).map((events) => (
              <span key={events[0]!.at} className="near-release">
                <span className="num">{ctClockLabel(events[0]!.at)}</span>
                <span className={`impact-dot is-${events.some((event) => event.impact === 'high') ? 'high' : 'medium'}`} aria-hidden="true" />
                <span className="near-names">{events.map((event) => event.title).join(', ')}</span>
              </span>
            ))
          )}
          {rest.length > GLANCE_ROWS ? <span className="near-more">and {rest.length - GLANCE_ROWS} more today</span> : null}
        </button>
      ) : null}
      {set && near && (near.above || near.below) ? (
        <button type="button" className="near-row is-levels" onClick={() => jumpTo('news-levels')} title="Go to the session levels" data-testid="glance-levels">
          <Near level={near.above} last={set.last} digits={digits} up />
          <Near level={near.below} last={set.last} digits={digits} up={false} />
          <span className="near-from num">
            {snapshot.symbol} {priceText(set.last, digits)}, {whenLabel(set.lastAt, now)}
          </span>
        </button>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------- the release that is out

/** A headline's own words; a click opens the story in his browser. */
function StoryLink({ headline, className }: { headline: Headline; className?: string }) {
  if (headline.link === '') {
    return (
      <span className={className} title={headline.summary}>
        {headline.title}
      </span>
    )
  }
  return (
    <a
      className={className}
      href={headline.link}
      title={headline.summary}
      onClick={(event) => {
        event.preventDefault()
        void window.tn.openExternal(headline.link)
      }}
    >
      {headline.title}
    </a>
  )
}

/** The red-folder release that just came out, with the headline that carries its result. */
function Released({ out, now }: { out: NonNullable<BiasSnapshot['out']>; now: number }) {
  const { event, headline, figures } = out
  // Nothing comes out of a speech or a press conference: it is on, and the newest line of it is shown when there is one.
  const spoken = isSpoken(event)
  return (
    <section className="news-out" role="status" aria-label={`${spoken ? 'Speaking' : 'Just out'}: ${event.title}`} data-testid="news-out">
      <p className="news-out-what">
        <span className="impact-dot is-high" aria-hidden="true" />
        <strong>{spoken ? `Speaking since ${ctClockLabel(event.at)}` : 'Just out'}</strong>
        <span>{spoken ? event.title : `${event.title} · ${ctClockLabel(event.at)}`}</span>
        {spoken ? null : <span className="news-out-ago num">{spanLabel(now - event.at)} ago</span>}
      </p>
      {headline ? (
        <>
          <StoryLink headline={headline} className="news-out-title" />
          {headline.summary !== '' ? <p className="news-out-more">{headline.summary}</p> : null}
          <Meta headline={headline} now={now} />
        </>
      ) : figures.length === 0 && !spoken ? (
        <p className="news-out-wait">The result shows here the moment a source carries it.</p>
      ) : null}
      {figures.length > 0 ? <Figures figures={figures} /> : null}
    </section>
  )
}

/** The release's numbers as the wire gave them: what came out, what was expected, what came before. */
function Figures({ figures }: { figures: readonly ReleaseFigure[] }) {
  return (
    <table className="news-figures" data-testid="news-figures">
      <thead>
        <tr>
          <th scope="col">From {[...new Set(figures.map((figure) => figure.source))].join(' and ')}</th>
          <th scope="col">Actual</th>
          <th scope="col">Forecast</th>
          <th scope="col">Previous</th>
        </tr>
      </thead>
      <tbody>
        {figures.map((figure) => (
          <tr key={figure.name} data-testid="news-figure">
            <th scope="row">{figure.name}</th>
            <td className="num is-actual">{figure.actual}</td>
            <td className="num">{figure.forecast === '' ? '–' : figure.forecast}</td>
            <td className="num">
              {figure.previous === '' ? '–' : figure.previous}
              {figure.revised !== '' ? <span className="news-figures-revised"> rev. {figure.revised}</span> : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ---------------------------------------------------------------- the lean

const SIDE_WORDS: Record<Lean['side'], string> = {
  bullish: 'Bullish',
  bearish: 'Bearish',
  mixed: 'Mixed',
  none: 'No lean'
}

function Vote({ vote }: { vote: -1 | 0 | 1 }) {
  if (vote > 0) return <ArrowUp size={14} className="vote is-up" aria-label="Points up" />
  if (vote < 0) return <ArrowDown size={14} className="vote is-down" aria-label="Points down" />
  return <Minus size={14} className="vote" aria-label="Points neither way" />
}

function LeanCard({ lean, symbol }: { lean: Lean | null; symbol: MapSymbol }) {
  // With the market closed, or on old prices, the signs are listed as they stood and no side is called.
  const called = lean !== null && lean.side !== 'none'
  return (
    <section className="bias-card lean" id="news-lean" aria-label={`Lean for ${symbol}`} data-testid="bias-lean" data-side={lean?.side ?? 'none'}>
      <header className="bias-card-head">
        <h2>Lean · {symbol}</h2>
        {called ? (
          <span className="lean-count">
            {lean?.up} up · {lean?.down} down
          </span>
        ) : null}
      </header>
      {lean ? (
        <>
          <div className="lean-top">
            <strong className={`lean-side is-${lean.side}`} data-testid="lean-side">
              {called ? SIDE_WORDS[lean.side] : `${SIDE_WORDS.none}: ${lean.why}`}
            </strong>
            {/* The meter: the middle is neither way, the marker sits where the count lands. */}
            {called ? (
              <div className="lean-meter" role="img" aria-label={`Score ${signed(lean.score, 2)} on a scale from minus one to one`}>
                <span className="lean-meter-mid" />
                <span className={`lean-meter-mark is-${lean.side}`} style={{ left: `${50 + lean.score * 50}%` }} />
              </div>
            ) : null}
          </div>
          <ul className="lean-reasons">
            {lean.reasons.map((reason) => (
              <li key={reason.key} data-testid={`lean-reason-${reason.key}`}>
                <Vote vote={reason.vote} />
                <span>{reason.text}</span>
              </li>
            ))}
          </ul>
          {lean.cautions.length > 0 ? (
            <ul className="lean-cautions" data-testid="lean-cautions">
              {lean.cautions.map((text) => (
                <li key={text}>
                  <TriangleAlert size={13} aria-hidden="true" />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="bias-fine">A count of what the tape shows right now, by fixed rules. Not a forecast and not a signal.</p>
        </>
      ) : (
        <p className="bias-empty">The lean appears once {symbol} has a price and yesterday's close to measure from.</p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- the calendar

const IMPACT_WORDS: Record<EconEvent['impact'], string> = {
  high: 'High impact',
  medium: 'Medium impact',
  low: 'Low impact',
  holiday: 'Holiday'
}

function EventRow({ event, now }: { event: EconEvent; now: number }) {
  const past = event.at < now
  const revised = event.revised ? ` (rev. ${event.revised})` : ''
  const figures = [event.forecast !== '' ? `Forecast ${event.forecast}` : '', event.previous !== '' ? `Previous ${event.previous}${revised}` : ''].filter(Boolean).join(' · ')
  return (
    <li className={`event${past ? ' is-past' : ''}${event.country === 'USD' ? '' : ' is-other'}`} data-testid="bias-event" data-impact={event.impact}>
      <span className="event-time num">{event.impact === 'holiday' ? 'All day' : ctClockLabel(event.at)}</span>
      <span className={`impact-dot is-${event.impact}`} role="img" aria-label={IMPACT_WORDS[event.impact]} />
      <span className="event-what">
        <span className="event-title">
          {event.country !== 'USD' ? <span className="event-country">{event.country}</span> : null}
          {event.title}
        </span>
        {figures !== '' ? <span className="event-figures">{figures}</span> : null}
      </span>
      <span className={`event-when${past && event.actual ? ' is-actual' : ''}`}>{event.impact === 'holiday' ? '' : past ? event.actual || (isSpoken(event) ? '' : 'out') : event.at - now <= 6 * 60 * MINUTE_MS ? `in ${spanLabel(event.at - now)}` : ''}</span>
    </li>
  )
}

function TodayCard({ snapshot, now }: { snapshot: BiasSnapshot; now: number }) {
  const clock = ctParts(now)
  const today = useMemo(() => eventsOn(snapshot.events, clock.day), [snapshot.events, clock.day])
  const later = useMemo(() => redAhead(snapshot.events, clock.day), [snapshot.events, clock.day])
  const [showLow, setShowLow] = useState(false)
  const low = today.filter((event) => event.impact === 'low')
  const shown = showLow ? today : today.filter((event) => event.impact !== 'low')
  const { roll } = snapshot.dates
  // Today's own holiday is said beside the clock; here is the one to come.
  const holiday = nextHoliday(clock.day, true)
  const flatAt = flatByToday(now)
  const flatSoon = flatAt !== null && flatAt > now && flatAt - now <= 90 * MINUTE_MS
  const loaded = snapshot.sources.find((source) => source.key === 'calendar')?.at != null
  return (
    <section className="bias-card" id="news-today" aria-label="Today's releases" data-testid="bias-today">
      <header className="bias-card-head">
        <h2>Today · {dayLabel(clock.day)}</h2>
        {low.length > 0 ? (
          <button type="button" className="bias-link" onClick={() => setShowLow(!showLow)} data-testid="bias-low-toggle">
            {showLow ? 'Hide low impact' : `${low.length} low impact`}
          </button>
        ) : null}
      </header>
      <Late what="No answer from the calendar" at={snapshot.silence.calendar} now={now} />
      {shown.length > 0 ? (
        <ul className="events">
          {shown.map((event) => (
            <EventRow key={event.id} event={event} now={now} />
          ))}
        </ul>
      ) : (
        <p className="bias-empty">{!loaded ? 'The calendar has not loaded yet.' : !snapshot.calendarToday ? NOT_IN_YET : today.length > 0 ? 'Only low-impact releases today.' : 'Nothing on the calendar today.'}</p>
      )}
      {later.length > 0 ? (
        <div className="events-later" data-testid="bias-later">
          <h3>Later this week</h3>
          <ul>
            {later.map((event) => (
              <li key={event.id}>
                <span className="num">
                  {weekdayLabel(ctParts(event.at).day)} {ctClockLabel(event.at)}
                </span>
                <span>{event.title}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <ul className="bias-notes" data-testid="bias-notes">
        {flatSoon && flatAt !== null ? (
          <li className="is-warm">
            Prop accounts: flat by {ctClockLabel(flatAt)} (
            <Countdown to={flatAt} />
            ).
          </li>
        ) : null}
        {roll.active ? (
          <li className="is-warm">
            Roll week: volume has moved to the {roll.next} contract. The old one stops trading {dayLabel(roll.expiry)} at 8:30 AM.
          </li>
        ) : roll.daysTo <= 10 ? (
          <li>
            Contract roll {dayLabel(roll.day)} ({roll.daysTo === 1 ? 'tomorrow' : `in ${roll.daysTo} days`}): volume moves to {roll.next}.
          </li>
        ) : null}
        {holiday ? (
          <li className={holiday.daysTo <= 1 ? 'is-warm' : ''}>
            {holiday.name}, {holiday.daysTo === 1 ? 'tomorrow' : dayLabel(holiday.day)}. {holiday.note}
          </li>
        ) : null}
      </ul>
    </section>
  )
}

// ---------------------------------------------------------------- the prices

function quoteText(quote: Quote): { last: string; change: string } {
  const last = quote.key === 'us10y' ? `${priceText(quote.last, quote.digits)}%` : quote.key === 'oil' || quote.key === 'gold' ? `$${priceText(quote.last, quote.digits)}` : priceText(quote.last, quote.digits)
  if (quote.change === null || quote.changePct === null) return { last, change: '' }
  // A yield moves in basis points; everything else in its own points and percent.
  const change = quote.key === 'us10y' ? `${signed(quote.change * 100, 1)} bp` : `${signed(quote.change, quote.digits)} (${signed(quote.changePct, 2, '%')})`
  return { last, change }
}

function Spark({ quote }: { quote: Quote }) {
  const values = quote.spark
  if (values.length < 2) return <svg className="spark" aria-hidden="true" />
  let min = Math.min(...values)
  let max = Math.max(...values)
  const base = quote.previousClose
  if (base !== null) {
    min = Math.min(min, base)
    max = Math.max(max, base)
  }
  const tall = max - min || 1
  const y = (value: number): number => 26 - ((value - min) / tall) * 24
  const points = values.map((value, index) => `${((index / (values.length - 1)) * 100).toFixed(2)},${y(value).toFixed(2)}`).join(' ')
  return (
    <svg className="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      {base !== null ? <line className="spark-base" x1="0" x2="100" y1={y(base)} y2={y(base)} /> : null}
      <polyline className="spark-line" points={points} />
    </svg>
  )
}

const wayOf = (quote: Quote): 'up' | 'down' | 'flat' => (quote.change === null || quote.change === 0 ? 'flat' : quote.change > 0 ? 'up' : 'down')

/** How old a price is: the feed is delayed, and a closed market's last price is older still. */
function ageText(quote: Quote, now: number): string {
  const age = Math.max(0, Math.round((now - quote.at) / MINUTE_MS))
  return age < 2 ? 'just now' : age < 120 ? `${age} min ago` : whenLabel(quote.at, now)
}

/** Crude oil, the one he wants in front of him. */
function OilTile({ quote, now }: { quote: Quote; now: number }) {
  const text = quoteText(quote)
  return (
    <div className={`price-hero is-${wayOf(quote)}`} data-testid="tile-oil" title={quote.name}>
      <span className="price-hero-name">
        Crude oil <span>WTI futures</span>
      </span>
      <span className="price-hero-last num">{text.last}</span>
      <span className="tile-change num">
        <span className="tile-mark" aria-hidden="true" />
        {text.change === '' ? 'no close to compare' : text.change}
      </span>
      <Spark quote={quote} />
      <span className="price-hero-age">
        Price from {whenLabel(quote.at, now)}
        {now - quote.at < 120 * MINUTE_MS ? ` · ${ageText(quote, now)}` : ''}
      </span>
    </div>
  )
}

function Tile({ quote, picked, now }: { quote: Quote; picked: boolean; now: number }) {
  const text = quoteText(quote)
  return (
    <li className={`news-tile is-${wayOf(quote)}${picked ? ' is-picked' : ''}`} data-testid={`tile-${quote.key}`} title={`${quote.name}${quote.standIn ? ` (from ${quote.standIn})` : ''}`}>
      <span className="tile-name">{quote.label}</span>
      <span className="tile-last num">{text.last}</span>
      <span className="tile-change num">
        <span className="tile-mark" aria-hidden="true" />
        {text.change === '' ? 'no close to compare' : text.change}
      </span>
      <Spark quote={quote} />
      <span className="tile-age">{ageText(quote, now)}</span>
    </li>
  )
}

/** Beside the oil: the two index contracts, then what leans on them. */
const TILE_ORDER: readonly TileKey[] = ['MES', 'MNQ', 'vix', 'us10y', 'dollar', 'gold']

function Prices({ snapshot, now }: { snapshot: BiasSnapshot; now: number }) {
  const find = (key: TileKey): Quote | undefined => snapshot.quotes.find((quote) => quote.key === key)
  const oil = find('oil')
  const rest = TILE_ORDER.map(find).filter((quote): quote is Quote => quote !== undefined)
  const head = (
    <header className="bias-card-head">
      <h2>Prices</h2>
      <span className="bias-fine">Delayed 10 to 15 minutes</span>
    </header>
  )
  if (!oil && rest.length === 0) {
    return (
      <section className="prices-card" id="news-prices" aria-label="Prices" data-testid="bias-tiles">
        {head}
        <p className="bias-empty">Waiting for prices.</p>
      </section>
    )
  }
  return (
    <section className="prices-card" id="news-prices" aria-label="Prices" data-testid="bias-tiles">
      {head}
      <Late what="No new prices" at={snapshot.silence.prices} now={now} />
      <div className={`news-prices${oil ? '' : ' no-hero'}`}>
        {oil ? <OilTile quote={oil} now={now} /> : null}
        <ul className="tiles">
          {rest.map((quote) => (
            <Tile key={quote.key} quote={quote} picked={quote.key === snapshot.symbol} now={now} />
          ))}
        </ul>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- the sources

function Sources({ sources, now }: { sources: readonly SourceStatus[]; now: number }) {
  return (
    <footer className="bias-sources" data-testid="bias-sources">
      {sources.map((source) => (
        <span key={source.key} className={source.error ? 'is-failing' : ''} data-source={source.key} data-ok={source.error === null && source.at !== null}>
          <strong>{source.label}</strong>{' '}
          {source.error ? `${source.error}${source.at !== null ? ` (last answer ${whenLabel(source.at, now)})` : ''}` : source.at !== null ? whenLabel(source.at, now) : 'loading'}
        </span>
      ))}
      <span>Prices are delayed 10 to 15 minutes. Your TradingView chart is the real price.</span>
    </footer>
  )
}

// ---------------------------------------------------------------- the tab

export default function NewsRoot({ hidden }: { hidden: boolean }) {
  const [symbol, setSymbol] = useState<MapSymbol>(storedSymbol)
  const [map, setMap] = useState(false)
  // What was last shown stays held behind another tab; the page itself (its clocks) is taken down.
  const { snapshot, waiting } = useBias(symbol, !hidden)
  useEffect(() => storeChoice(symbol), [symbol])

  const pick = (next: MapSymbol): void => {
    if (next === symbol) return
    setSymbol(next)
    announce(`${next}.`)
  }

  return (
    <section className="news" hidden={hidden} aria-label="News" data-testid="news">
      {hidden ? null : <Page snapshot={snapshot} waiting={waiting} symbol={symbol} onSymbol={pick} map={map} onMap={setMap} />}
    </section>
  )
}

const NOT_IN_YET = "Today's calendar has not come in yet."
/** So many times of the day are listed over the news; the calendar has them all. */
const GLANCE_ROWS = 4

/** To one of the cards under the news, on a narrow window. */
function jumpTo(id: string): void {
  document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: motionReduced() ? 'auto' : 'smooth' })
}

function Page({ snapshot, waiting, symbol, onSymbol, map, onMap }: { snapshot: BiasSnapshot | null; waiting: boolean; symbol: MapSymbol; onSymbol: (next: MapSymbol) => void; map: boolean; onMap: (open: boolean) => void }) {
  // Ages and "in 12 min" are worked out again every quarter minute; the clock and the countdowns tick on their own.
  const now = useNow(15_000)
  const digits = snapshot?.quotes.find((quote) => quote.key === symbol)?.digits ?? 2
  return (
    <div className="bias" data-testid="bias" data-symbol={symbol} data-ready={snapshot !== null && !waiting}>
      <header className="bias-head">
        <Clock />
        <div className="bias-tools">
          {snapshot ? <Updated snapshot={snapshot} now={now} /> : null}
          <Segmented label="Contract" value={symbol} options={MAP_SYMBOLS.map((value) => ({ value, label: value }))} onChange={onSymbol} />
          <button type="button" className="small-button bias-map-button" onClick={() => onMap(true)} data-testid="bias-map">
            <ChartCandlestick size={15} />
            Chart
          </button>
        </div>
      </header>

      {snapshot ? (
        <>
          {snapshot.out ? <Released out={snapshot.out} now={now} /> : null}
          <Glance snapshot={snapshot} now={now} digits={digits} />
          <div className="bias-layout">
            <main className="bias-main">
              <Stories snapshot={snapshot} now={now} />
            </main>
            <aside className="bias-rail" aria-label="Calendar, levels and prices" data-testid="news-rail">
              <TodayCard snapshot={snapshot} now={now} />
              <section className="bias-card" id="news-levels" aria-label={`Session levels for ${symbol}`} data-testid="bias-levels">
                <header className="bias-card-head">
                  <h2>Session levels · {symbol}</h2>
                  <button type="button" className="bias-link" onClick={() => onMap(true)}>
                    Open the chart
                  </button>
                </header>
                <Late what="No new prices" at={snapshot.silence.prices} now={now} />
                <LevelLadder snapshot={snapshot} digits={digits} />
              </section>
              <LeanCard lean={snapshot.lean} symbol={symbol} />
              <Prices snapshot={snapshot} now={now} />
            </aside>
          </div>
          <Sources sources={snapshot.sources} now={now} />
        </>
      ) : (
        <p className="bias-empty bias-loading" data-testid="bias-loading">
          Loading…
        </p>
      )}

      {map ? <MapSheet snapshot={snapshot} symbol={symbol} onSymbol={onSymbol} onClose={() => onMap(false)} now={now} /> : null}
    </div>
  )
}
