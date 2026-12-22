/**
 * The chart: the page behind the Chart button. He picks MES or MNQ and sees that contract's
 * previous-day, Asia and London highs and lows on a chart and as a list, with which of them price
 * has already taken, and under them the breakdown: what the bars say in sentences (what was swept
 * and how far, the nearest highs and lows nothing has traded through, the week, the opening
 * prices, the day's range, the other index at the same levels; see `@shared/bias/read`). One
 * quiet button copies the same lines as a TradingView indicator (no app can draw on his chart;
 * the indicator, added once, marks it every day), another the breakdown as text for a note.
 *
 * The prices here are delayed. The chart in TradingView is the real one.
 */
import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { whenLabel } from '@shared/bias/clock'
import { priceText, signed } from '@shared/bias/lean'
import { MAP_SYMBOLS, type BiasSnapshot, type ChartRead, type IndicatorName, type Level, type MapSymbol } from '@shared/bias/types'
import { Segmented } from '../components/ui'
import { announce } from '../state/actions'
import { WideSheet } from '../trades/ui/WideSheet'
import { asOf, MapChart } from './MapChart'

export function levelStatus(level: Level, now: number): string {
  if (level.state === 'forming') return 'Forming'
  return level.takenAt === null ? 'Holding' : `Taken ${whenLabel(level.takenAt, now)}`
}

/** The levels from the highest down, with the last price in its place among them. */
export function LevelLadder({ snapshot, digits }: { snapshot: BiasSnapshot; digits: number }) {
  const set = snapshot.levels
  if (!set || set.levels.length === 0) return <p className="bias-empty">No levels yet. They appear once prices arrive.</p>
  const rows = [...set.levels].sort((a, b) => b.price - a.price)
  const at = rows.findIndex((level) => level.price < set.last)
  const lastRow = (
    <tr key="last" className="is-last" data-testid="level-last">
      <th scope="row">Last</th>
      <td className="num">{priceText(set.last, digits)}</td>
      <td className="num" />
      <td>{whenLabel(set.lastAt, snapshot.now)}</td>
    </tr>
  )
  const out = rows.map((level) => (
    <tr key={level.key} data-testid={`level-${level.key}`} data-taken={level.takenAt !== null} data-state={level.state}>
      <th scope="row">{level.label}</th>
      <td className="num">{priceText(level.price, digits)}</td>
      <td className="num level-away">{signed(level.price - set.last, digits)}</td>
      <td>
        <span className={`level-status${level.takenAt !== null ? ' is-taken' : level.state === 'forming' ? ' is-forming' : ''}`}>{levelStatus(level, snapshot.now)}</span>
      </td>
    </tr>
  ))
  out.splice(at === -1 ? out.length : at, 0, lastRow)
  return (
    <table className="level-ladder" data-testid="level-ladder">
      <thead>
        <tr>
          <th scope="col">Level</th>
          <th scope="col" className="num">
            Price
          </th>
          <th scope="col" className="num">
            From last
          </th>
          <th scope="col">Status</th>
        </tr>
      </thead>
      <tbody>{out}</tbody>
    </table>
  )
}

/** The breakdown: each part of the read as a short list, a label and its number on the left and the sentence beside it. */
export function Breakdown({ read, now, onCopy, copied }: { read: ChartRead; now: number; onCopy: () => void; copied: boolean }) {
  return (
    <section className="read" data-testid="chart-read" aria-label={`Breakdown for ${read.symbol}`}>
      <header className="read-head">
        <h2>Breakdown</h2>
        <span className="read-asof">Measured from the bars, as of {whenLabel(read.asOf, now)}. Not a forecast.</span>
        <button type="button" className="small-button map-copy" onClick={onCopy} title="The breakdown as plain text, to paste into a note." data-testid="copy-read">
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'Copied' : 'Copy as text'}
        </button>
      </header>
      {read.groups.map((group) => (
        <section key={group.key} className="read-group" data-testid={`read-${group.key}`}>
          <h3>{group.title}</h3>
          <dl>
            {group.items.map((item) => (
              <div key={item.key} className="read-item" data-tone={item.tone} data-testid={`read-${group.key}-${item.key}`}>
                <dt>
                  <span className="read-label">{item.label}</span>
                  {item.value === '' ? null : <span className="read-value">{item.value}</span>}
                  {item.state === '' ? null : <span className="read-state">{item.state}</span>}
                </dt>
                <dd>{item.text}</dd>
              </div>
            ))}
          </dl>
          {group.note === '' ? null : <p className="read-note">{group.note}</p>}
        </section>
      ))}
    </section>
  )
}

/** True for a moment after `flag` is raised, then false again: the "Copied" on a button. */
function useBriefly(): [boolean, () => void] {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!on) return
    const timer = window.setTimeout(() => setOn(false), 2400)
    return () => window.clearTimeout(timer)
  }, [on])
  return [on, () => setOn(true)]
}

export function MapSheet({ snapshot, symbol, onSymbol, onClose, now }: { snapshot: BiasSnapshot | null; symbol: MapSymbol; onSymbol: (next: MapSymbol) => void; onClose: () => void; now: number }) {
  const [copied, setCopied] = useBriefly()
  const [keyCopied, setKeyCopied] = useBriefly()
  const [readCopied, setReadCopied] = useBriefly()
  const quote = snapshot?.quotes.find((item) => item.key === symbol) ?? null
  const digits = quote?.digits ?? 2
  const set = snapshot?.levels ?? null
  const names = set ? set.levels.map((level) => `${level.label} ${priceText(level.price, digits)}`).join(', ') : ''

  const copy = (which: IndicatorName): void => {
    void window.tn.copyIndicator(which).then(
      () => {
        if (which === 'key-levels') setKeyCopied()
        else setCopied()
        announce('Indicator code copied. Paste it into Pine Editor in TradingView.')
      },
      () => announce('The code could not be copied.')
    )
  }
  const copyRead = (): void => {
    void window.tn.copyRead(symbol).then(
      (done) => {
        if (done) setReadCopied()
        announce(done ? 'Breakdown copied. Paste it into a note.' : 'There is nothing to copy yet.')
      },
      () => announce('The breakdown could not be copied.')
    )
  }
  // The read is for the contract the snapshot was made for: after a switch the old one is not shown under the new name.
  const read = snapshot && snapshot.symbol === symbol ? snapshot.read : null

  return (
    <WideSheet title="Chart" onClose={onClose} testId="map-sheet" tab="news" back>
      <div className="map-sheet">
        <div className="map-bar">
          <Segmented label="Contract" value={symbol} options={MAP_SYMBOLS.map((value) => ({ value, label: value }))} onChange={onSymbol} />
          <span className="map-asof" data-testid="map-asof">
            {set ? `${quote?.standIn ? `From ${quote.standIn}, ` : ''}${asOf(set.lastAt, now)}` : 'Waiting for prices'}
          </span>
          <span className="map-copies" role="group" aria-label="TradingView indicators, copy the code">
            <span className="map-copies-label">TradingView indicators</span>
            <button
              type="button"
              className="small-button map-copy"
              onClick={() => copy('session-map')}
              title="Session Map: the same six lines as here, as a TradingView indicator. Paste it into Pine Editor once and your chart is marked every day."
              data-testid="copy-indicator"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied' : 'Today’s levels'}
            </button>
            <button
              type="button"
              className="small-button map-copy"
              onClick={() => copy('key-levels')}
              title="Key Levels: a second indicator for the week's draws. Earlier days' Asia, London and New York highs and lows that price has not taken, with their dates; last week's high and low; the two-week and monthly ones when near; the opening gaps of the week and the day."
              data-testid="copy-key-levels"
            >
              {keyCopied ? <Check size={14} /> : <Copy size={14} />}
              {keyCopied ? 'Copied' : 'Key levels'}
            </button>
          </span>
        </div>
        <div className="map-frame">
          <MapChart candles={snapshot?.candles ?? []} levels={set} digits={digits} label={names === '' ? `${symbol} chart: no prices yet` : `${symbol} chart with its session levels: ${names}`} />
        </div>
        {snapshot ? <LevelLadder snapshot={snapshot} digits={digits} /> : null}
        {read ? <Breakdown read={read} now={now} onCopy={copyRead} copied={readCopied} /> : null}
        <p className="map-note">
          Chicago time. Previous day 8:30 AM to 4:00 PM, Asia 7:00 to 11:00 PM, London 1:00 to 4:00 AM. Prices here are delayed: your TradingView chart is the real one.
        </p>
      </div>
    </WideSheet>
  )
}
