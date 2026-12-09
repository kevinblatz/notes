/**
 * The session map: the pop-up behind the Map button. What he wants from it is the lines on his
 * own TradingView chart, and no app can draw there, so the sheet leads with the way that does
 * reach it: the same map as a TradingView indicator, copied in one click and added once, after
 * which his chart is marked every day and follows whatever symbol it shows. The steps stay open
 * until he has copied the code once. Under that, he picks MES or MNQ and sees that contract's
 * previous-day, Asia and London highs and lows on a chart and as a list, with which of them
 * price has already taken.
 *
 * The prices here are delayed. The chart in TradingView is the real one.
 */
import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ctClockLabel } from '@shared/bias/clock'
import { priceText, signed } from '@shared/bias/lean'
import { MAP_SYMBOLS, type BiasSnapshot, type Level, type MapSymbol } from '@shared/bias/types'
import { Segmented } from '../../components/ui'
import { announce } from '../../state/actions'
import { WideSheet } from '../ui/WideSheet'
import { asOf, MapChart } from './MapChart'

export function levelStatus(level: Level): string {
  if (level.state === 'forming') return 'Forming'
  return level.takenAt === null ? 'Holding' : `Taken ${ctClockLabel(level.takenAt)}`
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
      <td>{ctClockLabel(set.lastAt)}</td>
    </tr>
  )
  const out = rows.map((level) => (
    <tr key={level.key} data-testid={`level-${level.key}`} data-taken={level.takenAt !== null} data-state={level.state}>
      <th scope="row">{level.label}</th>
      <td className="num">{priceText(level.price, digits)}</td>
      <td className="num level-away">{signed(level.price - set.last, digits)}</td>
      <td>
        <span className={`level-status${level.takenAt !== null ? ' is-taken' : level.state === 'forming' ? ' is-forming' : ''}`}>{levelStatus(level)}</span>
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

const COPIED_KEY = 'tn.bias.indicatorCopied'

/** Whether he has copied the indicator's code before: the steps then start folded away. */
function copiedBefore(): boolean {
  try {
    return localStorage.getItem(COPIED_KEY) === '1'
  } catch {
    return false
  }
}

export function MapSheet({ snapshot, symbol, onSymbol, onClose, now }: { snapshot: BiasSnapshot | null; symbol: MapSymbol; onSymbol: (next: MapSymbol) => void; onClose: () => void; now: number }) {
  const [copied, setCopied] = useState(false)
  const [stepsOpen] = useState(() => !copiedBefore())
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2400)
    return () => window.clearTimeout(timer)
  }, [copied])
  const quote = snapshot?.quotes.find((item) => item.key === symbol) ?? null
  const digits = quote?.digits ?? 2
  const set = snapshot?.levels ?? null
  const names = set ? set.levels.map((level) => `${level.label} ${priceText(level.price, digits)}`).join(', ') : ''

  const copy = (): void => {
    void window.tn.copyIndicator().then(
      () => {
        setCopied(true)
        announce('Indicator code copied.')
        try {
          localStorage.setItem(COPIED_KEY, '1')
        } catch {
          // The steps simply stay open next time.
        }
      },
      () => announce('The code could not be copied.')
    )
  }

  return (
    <WideSheet title="Session map" onClose={onClose} testId="map-sheet">
      <div className="map-sheet">
        <section className="map-indicator" aria-label="TradingView indicator" data-testid="map-indicator">
          <div className="map-indicator-lead">
            <div>
              <h2>Put these lines on your TradingView chart</h2>
              <p>Add the indicator once and your chart is marked every day. It follows the chart: switch MES to MNQ and it redraws.</p>
            </div>
            <button type="button" className="primary-button" onClick={copy} data-testid="copy-indicator">
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? 'Copied' : 'Copy indicator code'}
            </button>
          </div>
          <details open={stepsOpen} data-testid="indicator-steps">
            <summary>How to add it (one time, about a minute)</summary>
            <ol>
              <li>Copy the code.</li>
              <li>In TradingView open Pine Editor, replace what is there with the code, and choose Add to chart.</li>
              <li>Save it as Session Map. The chart has to show the overnight session (ETH), or Asia and London have no bars.</li>
            </ol>
            <p>To hide or show the lines, click the eye beside Session Map on the chart. TradingView lets no other app draw on a chart, so the lines come from this indicator and not from a button here.</p>
          </details>
        </section>
        <div className="map-bar">
          <Segmented label="Contract" value={symbol} options={MAP_SYMBOLS.map((value) => ({ value, label: value }))} onChange={onSymbol} />
          <span className="map-asof" data-testid="map-asof">
            {set ? `${quote?.standIn ? `From ${quote.standIn}, ` : ''}${asOf(set.lastAt, now)}` : 'Waiting for prices'}
          </span>
        </div>
        <div className="map-frame">
          <MapChart candles={snapshot?.candles ?? []} levels={set} digits={digits} label={names === '' ? `Session map for ${symbol}: no prices yet` : `Session map for ${symbol}: ${names}`} />
        </div>
        {snapshot ? <LevelLadder snapshot={snapshot} digits={digits} /> : null}
        <p className="map-note">
          Chicago time. Previous day is the day session (8:30 AM to 4:00 PM), Asia is 7:00 to 11:00 PM, London is 1:00 to 4:00 AM. Prices here are delayed: your TradingView chart is the real one.
        </p>
      </div>
    </WideSheet>
  )
}
