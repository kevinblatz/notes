/**
 * The Bias view: everything he checks before and during the session on one page that keeps
 * itself up to date. The economic calendar for today (Forex Factory), the index futures with oil,
 * VIX, the 10-year yield, the dollar and gold, the headlines most likely to matter, the session
 * levels of the contract he picks (MES or MNQ), and a lean worked out from those numbers by rules
 * shown beside it. The Map button opens the session map.
 *
 * This is the one view that goes online, and only while it is showing: the sources are asked by
 * the main process (src/main/bias.ts), never by this page. With Live off nothing is fetched and
 * what was last fetched stays on screen. Prices are delayed and say how old they are.
 */
import { ArrowDown, ArrowUp, Map as MapIcon, Minus, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { eventsOn, justOut, nextRed, redAhead } from '@shared/bias/calendar'
import { ctClockLabel, ctClockSeconds, ctMoment, ctParts, dayLabel, MINUTE_MS, spanLabel, weekdayLabel } from '@shared/bias/clock'
import { LUCID_FLAT_MIN, sessionPhase } from '@shared/bias/dates'
import { priceText, signed } from '@shared/bias/lean'
import { MAP_SYMBOLS, type BiasSnapshot, type EconEvent, type Headline, type Lean, type MapSymbol, type Quote, type SourceStatus } from '@shared/bias/types'
import { Segmented, Switch } from '../../components/ui'
import { announce } from '../../state/actions'
import { LevelLadder, MapSheet } from './MapSheet'
import { storeChoice, storedLive, storedSymbol, useBias, useNow } from './useBias'
import '../../styles/trades-bias.css'

// ---------------------------------------------------------------- the header

/** The running clock. On its own so that a tick redraws only this. */
function Clock() {
  const now = useNow(1000)
  const parts = ctParts(now)
  return (
    <div className="bias-clock" data-testid="bias-clock">
      <span className="bias-date">{dayLabel(parts.day)}</span>
      <span className="bias-time num">{ctClockSeconds(now)}</span>
      <span className="bias-zone">Chicago</span>
      <span className="bias-phase">{sessionPhase(parts.weekday, parts.minutes)}</span>
    </div>
  )
}

/** "in 12 min" / "45s", counted down each second near the time and each half minute far from it. */
function Countdown({ to }: { to: number }) {
  const now = useNow(1000)
  const left = to - now
  return <span className="num">{left > 0 ? `in ${spanLabel(left)}` : `${spanLabel(-left)} ago`}</span>
}

/** The next high-impact US release, or the one that just came out. */
function NextUp({ events, now }: { events: readonly EconEvent[]; now: number }) {
  const out = justOut(events, now, 10 * MINUTE_MS)
  const next = nextRed(events, now)
  if (!out && !next) return null
  const event = out ?? next!
  const today = ctParts(now).day
  const day = ctParts(event.at).day
  const soon = !out && event.at - now <= 30 * MINUTE_MS
  return (
    <div className={`bias-next${out ? ' is-out' : soon ? ' is-soon' : ''}`} role="status" data-testid="bias-next">
      <span className="impact-dot is-high" aria-hidden="true" />
      <span className="bias-next-what">
        <strong>{event.title}</strong>
        <span>
          {out ? 'came out' : day === today ? 'today' : weekdayLabel(day)} {out ? '' : `at ${ctClockLabel(event.at)}`}
        </span>
      </span>
      <span className="bias-next-when">
        <Countdown to={event.at} />
      </span>
    </div>
  )
}

// ---------------------------------------------------------------- the lean

const SIDE_WORDS: Record<Lean['side'], string> = {
  bullish: 'Bullish',
  bearish: 'Bearish',
  mixed: 'Mixed'
}

function Vote({ vote }: { vote: -1 | 0 | 1 }) {
  if (vote > 0) return <ArrowUp size={14} className="vote is-up" aria-label="Points up" />
  if (vote < 0) return <ArrowDown size={14} className="vote is-down" aria-label="Points down" />
  return <Minus size={14} className="vote" aria-label="Points neither way" />
}

function LeanCard({ lean, symbol }: { lean: Lean | null; symbol: MapSymbol }) {
  return (
    <section className="bias-card lean" aria-label={`Lean for ${symbol}`} data-testid="bias-lean" data-side={lean?.side ?? 'none'}>
      <header className="bias-card-head">
        <h2>Lean · {symbol}</h2>
        {lean ? (
          <span className="lean-count">
            {lean.up} up · {lean.down} down
          </span>
        ) : null}
      </header>
      {lean ? (
        <>
          <div className="lean-top">
            <strong className={`lean-side is-${lean.side}`} data-testid="lean-side">
              {SIDE_WORDS[lean.side]}
            </strong>
            {/* The meter: the middle is neither way, the marker sits where the count lands. */}
            <div className="lean-meter" role="img" aria-label={`Score ${signed(lean.score, 2)} on a scale from minus one to one`}>
              <span className="lean-meter-mid" />
              <span className={`lean-meter-mark is-${lean.side}`} style={{ left: `${50 + lean.score * 50}%` }} />
            </div>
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
  const figures = [event.forecast !== '' ? `Forecast ${event.forecast}` : '', event.previous !== '' ? `Previous ${event.previous}` : ''].filter(Boolean).join(' · ')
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
      <span className="event-when">{event.impact === 'holiday' ? '' : past ? 'out' : event.at - now <= 6 * 60 * MINUTE_MS ? `in ${spanLabel(event.at - now)}` : ''}</span>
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
  const { roll, holiday } = snapshot.dates
  const flatAt = ctMoment(clock.day, LUCID_FLAT_MIN)
  const flatSoon = clock.weekday >= 1 && clock.weekday <= 5 && flatAt > now && flatAt - now <= 90 * MINUTE_MS
  const loaded = snapshot.sources.find((source) => source.key === 'calendar')?.at != null
  return (
    <section className="bias-card" aria-label="Today's releases" data-testid="bias-today">
      <header className="bias-card-head">
        <h2>Today · {dayLabel(clock.day)}</h2>
        {low.length > 0 ? (
          <button type="button" className="bias-link" onClick={() => setShowLow(!showLow)} data-testid="bias-low-toggle">
            {showLow ? 'Hide low impact' : `${low.length} low impact`}
          </button>
        ) : null}
      </header>
      {shown.length > 0 ? (
        <ul className="events">
          {shown.map((event) => (
            <EventRow key={event.id} event={event} now={now} />
          ))}
        </ul>
      ) : (
        <p className="bias-empty">{!loaded ? 'The calendar has not loaded yet.' : today.length > 0 ? 'Only low-impact releases today.' : 'Nothing on the calendar today.'}</p>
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
        {flatSoon ? (
          <li className="is-warm">
            Lucid accounts: flat by {ctClockLabel(flatAt)} (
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
            {holiday.name}, {holiday.daysTo === 0 ? 'today' : holiday.daysTo === 1 ? 'tomorrow' : dayLabel(holiday.day)}. {holiday.note}
          </li>
        ) : null}
      </ul>
    </section>
  )
}

// ---------------------------------------------------------------- the tiles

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

function Tile({ quote, picked, now }: { quote: Quote; picked: boolean; now: number }) {
  const text = quoteText(quote)
  const way = quote.change === null || quote.change === 0 ? 'flat' : quote.change > 0 ? 'up' : 'down'
  const age = Math.max(0, Math.round((now - quote.at) / MINUTE_MS))
  return (
    <li className={`tile is-${way}${picked ? ' is-picked' : ''}`} data-testid={`tile-${quote.key}`} title={`${quote.name}${quote.standIn ? ` (from ${quote.standIn})` : ''}`}>
      <span className="tile-name">{quote.label}</span>
      <span className="tile-last num">{text.last}</span>
      <span className="tile-change num">
        <span className="tile-mark" aria-hidden="true" />
        {text.change === '' ? 'no close to compare' : text.change}
      </span>
      <Spark quote={quote} />
      <span className="tile-age">{age < 2 ? 'just now' : age < 120 ? `${age} min ago` : ctClockLabel(quote.at)}</span>
    </li>
  )
}

function Tiles({ snapshot, now }: { snapshot: BiasSnapshot; now: number }) {
  return (
    <section className="bias-card" aria-label="Markets" data-testid="bias-tiles">
      <header className="bias-card-head">
        <h2>Markets</h2>
        <span className="bias-fine">Since yesterday's close · delayed</span>
      </header>
      {snapshot.quotes.length > 0 ? (
        <ul className="tiles">
          {snapshot.quotes.map((quote) => (
            <Tile key={quote.key} quote={quote} picked={quote.key === snapshot.symbol} now={now} />
          ))}
        </ul>
      ) : (
        <p className="bias-empty">Waiting for prices.</p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- the headlines

function ago(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / MINUTE_MS))
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`
  return `${Math.floor(minutes / 1440)}d`
}

function Headlines({ headlines, now }: { headlines: readonly Headline[]; now: number }) {
  return (
    <section className="bias-card" aria-label="Headlines" data-testid="bias-headlines">
      <header className="bias-card-head">
        <h2>Headlines</h2>
        <span className="bias-fine">Most likely to matter first</span>
      </header>
      {headlines.length > 0 ? (
        <ul className="headlines">
          {headlines.map((item) => (
            <li key={item.id} className={`headline is-${item.tier}`} data-testid="bias-headline" data-tier={item.tier}>
              <span className="headline-mark" aria-hidden="true" />
              <span className="headline-body">
                {item.link !== '' ? (
                  <a
                    href={item.link}
                    title={item.summary}
                    onClick={(event) => {
                      event.preventDefault()
                      void window.tn.openExternal(item.link)
                    }}
                  >
                    {item.title}
                  </a>
                ) : (
                  <span title={item.summary}>{item.title}</span>
                )}
                <span className="headline-meta">
                  <span className="num">{ago(item.at, now)}</span>
                  <span>{item.source}</span>
                  {item.tags.map((tag) => (
                    <span key={tag} className="headline-tag">
                      {tag}
                    </span>
                  ))}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="bias-empty">No headlines yet.</p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- the sources

function Sources({ sources, live }: { sources: readonly SourceStatus[]; live: boolean }) {
  return (
    <footer className="bias-sources" data-testid="bias-sources">
      {sources.map((source) => (
        <span key={source.key} className={source.error ? 'is-failing' : ''} data-source={source.key} data-ok={source.error === null && source.at !== null}>
          <strong>{source.label}</strong>{' '}
          {source.error ? `${source.error}${source.at !== null ? ` (last answer ${ctClockLabel(source.at)})` : ''}` : source.at !== null ? ctClockLabel(source.at) : live ? 'loading' : 'not fetched'}
        </span>
      ))}
      <span>Prices are delayed 10 to 30 minutes. Your TradingView chart is the real price.</span>
    </footer>
  )
}

// ---------------------------------------------------------------- the view

export default function BiasView() {
  const [symbol, setSymbol] = useState<MapSymbol>(storedSymbol)
  const [live, setLive] = useState(storedLive)
  const [map, setMap] = useState(false)
  const { snapshot, waiting } = useBias(symbol, live)
  // Ages and "in 12 min" are worked out again every quarter minute; the clock and the countdowns tick on their own.
  const now = useNow(15_000)
  useEffect(() => storeChoice(symbol, live), [symbol, live])

  const pick = (next: MapSymbol): void => {
    if (next === symbol) return
    setSymbol(next)
    announce(`${next}.`)
  }
  const digits = snapshot?.quotes.find((quote) => quote.key === symbol)?.digits ?? 2

  return (
    <div className="bias" data-testid="bias" data-symbol={symbol} data-live={live} data-ready={snapshot !== null && !waiting}>
      <header className="bias-head">
        <Clock />
        <div className="bias-tools">
          <Segmented label="Contract" value={symbol} options={MAP_SYMBOLS.map((value) => ({ value, label: value }))} onChange={pick} />
          <button type="button" className="small-button bias-map-button" onClick={() => setMap(true)} data-testid="bias-map">
            <MapIcon size={15} />
            Map
          </button>
          <label className="bias-live">
            <span>Live</span>
            <Switch
              checked={live}
              label="Live updates"
              onChange={(next) => {
                setLive(next)
                announce(next ? 'Live updates on.' : 'Live updates off. Nothing is fetched.')
              }}
            />
          </label>
        </div>
      </header>

      {!live ? (
        <p className="bias-off" data-testid="bias-off">
          Live is off: nothing is fetched. This is what was last fetched.
        </p>
      ) : null}

      {snapshot ? (
        <>
          <NextUp events={snapshot.events} now={now} />
          <div className="bias-grid">
            <div className="bias-col">
              <LeanCard lean={snapshot.lean} symbol={symbol} />
              <section className="bias-card" aria-label={`Session levels for ${symbol}`} data-testid="bias-levels">
                <header className="bias-card-head">
                  <h2>Session levels · {symbol}</h2>
                  <button type="button" className="bias-link" onClick={() => setMap(true)}>
                    Open the map
                  </button>
                </header>
                <LevelLadder snapshot={snapshot} digits={digits} />
              </section>
              <TodayCard snapshot={snapshot} now={now} />
            </div>
            <div className="bias-col">
              <Tiles snapshot={snapshot} now={now} />
              <Headlines headlines={snapshot.headlines} now={now} />
            </div>
          </div>
          <Sources sources={snapshot.sources} live={live} />
        </>
      ) : (
        <p className="bias-empty bias-loading" data-testid="bias-loading">
          Loading the calendar, headlines and prices…
        </p>
      )}

      {map ? <MapSheet snapshot={snapshot} symbol={symbol} onSymbol={pick} onClose={() => setMap(false)} now={now} /> : null}
    </div>
  )
}
