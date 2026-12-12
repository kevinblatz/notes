import { useState } from 'react'
import { z } from 'zod'
import { outcomeOf, pointsOf, realizedR } from '@shared/trades/math'
import { momentsOf } from '@shared/trades/import/entry'
import { useTrades } from '../../trades/store'
import { attemptSchema, summarize, type Attempt, type Evaluation } from './grade'
import { ct, price, type Timeline } from './timeline'

const storage = 'tn.q.replay.attempts.1'
// Revealing without scoring must not turn a familiar session into a
// first blind attempt the next time the chart opens.
const seenKey = 'tn.q.replay.seen.1'
function seen() {
  return z
    .array(z.string())
    .max(5000)
    .parse(JSON.parse(localStorage.getItem(seenKey) ?? '[]'))
}
export function markSeen(symbol: string, day: string) {
  const key = symbol + '@' + day
  const rows = seen()
  if (!rows.includes(key)) localStorage.setItem(seenKey, JSON.stringify([key, ...rows].slice(0, 5000)))
}
export function knownDays(symbol: string) {
  const dates = readAttempts()
    .rows.filter((a) => a.symbol === symbol)
    .map((a) => a.day)
  try {
    return [
      ...new Set([
        ...dates,
        ...seen()
          .filter((s) => s.startsWith(symbol + '@'))
          .map((s) => s.slice(symbol.length + 1))
      ])
    ]
  } catch {
    return dates
  }
}
const list = z.array(attemptSchema).max(500)
export function readAttempts() {
  try {
    return { rows: list.parse(JSON.parse(localStorage.getItem(storage) ?? '[]')), error: false }
  } catch {
    return { rows: [], error: true }
  }
}
export function saveAttempt(a: Attempt) {
  const old = readAttempts()
  if (old.error) throw new Error('Could not open the practice history. This score has not been saved.')
  if (old.rows.some((r) => r.id === a.id)) return old.rows
  const next = list.parse([a, ...old.rows].slice(0, 500))
  localStorage.setItem(storage, JSON.stringify(next))
  return next
}
const signed = (n: number) => (n > 0 ? '+' : '') + n.toFixed(2)
const exitName = { open: 'Unresolved', stop: 'Stop first', draw: 'Target first', gap: 'Data gap', ambiguous: 'Both touched' }
export function LiveScore({ score, t, done }: { score: Evaluation; t: Timeline; done: boolean }) {
  const { trade, firstHit } = score
  const target = firstHit === null ? (done ? (score.discontinuous ? 'Unclear' : 'Unreached') : 'Pending') : 'Reached'
  return (
    <>
      <div className="qm-metrics">
        <div>
          <small>Destination</small>
          <b>{target}</b>
        </div>
        {trade && (
          <>
            <div>
              <small>Entry test</small>
              <b>{trade.exit === 'open' && !done ? 'In progress' : exitName[trade.exit]}</b>
            </div>
            <div>
              <small>Modeled R</small>
              <b>{trade.r === null ? '—' : signed(trade.r) + 'R'}</b>
            </div>
            <div>
              <small>Waited for close</small>
              <b>{trade.followed === null ? 'No rule' : trade.followed ? 'Yes' : 'No'}</b>
            </div>
          </>
        )}
      </div>
      {firstHit !== null && <p>First target touch in the {ct(t.bars[firstHit]!.time, t.step < 60000)} CT bar.</p>}
      {trade && (
        <>
          <p>
            Known travel from entry · {price(+trade.adverse.toFixed(8))} against and {price(+trade.favorable.toFixed(8))} in
            favor. {trade.exit !== 'open' && 'These are lower bounds because the exit candle can move after the touch.'}
          </p>
          {trade.exit === 'ambiguous' && (
            <p className="qm-warning">
              This candle hit both levels. Its open did not settle the order, so the result is unscored.
            </p>
          )}
          {trade.exit === 'gap' && (
            <p className="qm-warning">Missing candles while the test was active. Exit order is unknown.</p>
          )}
          {trade.exit === 'stop' && firstHit !== null && firstHit > trade.last && (
            <p className="qm-question">
              Your destination printed after the stop. What evidence would have justified waiting for a later entry?
            </p>
          )}
          {trade.followed === false && (
            <p className="qm-question">The confirmation close had not happened at entry. What made you act early?</p>
          )}
        </>
      )}
      {score.discontinuous && <small>Gaps after the call exclude this round from the first-attempt totals.</small>}
    </>
  )
}

export function PreviousTrade({ entryId, attempt }: { entryId: string; attempt?: Attempt }) {
  const data = useTrades((s) => s.entries[entryId]?.data)
  const zone = useTrades((s) => s.config.profile.timeZone)
  if (!data) return <p>The original trade is unavailable.</p>
  const original = momentsOf(data, zone)
  const result = outcomeOf(data),
    points = pointsOf(data),
    r = realizedR(data)
  const priceDiff =
    attempt?.trade && data.entryPrice !== null && data.direction === (attempt.up ? 'long' : 'short')
      ? (attempt.trade.entry - data.entryPrice / 100) * (attempt.up ? 1 : -1)
      : null
  const delay = attempt?.trade && original ? (attempt.trade.time - original.tIn) / 60000 : null
  return (
    <section className="qm-card">
      <h3>
        Original trade · {data.instrument} {data.direction} {data.day}
      </h3>
      <div className="qm-metrics">
        <div>
          <small>Recorded entry</small>
          <b>{data.entryPrice !== null ? price(data.entryPrice / 100) : '—'}</b>
        </div>
        <div>
          <small>Recorded outcome</small>
          <b>{result ?? '—'}</b>
        </div>
        <div>
          <small>Points</small>
          <b>{points === null ? '—' : signed(points / 100)}</b>
        </div>
        <div>
          <small>Recorded R</small>
          <b>{r === null ? '—' : signed(r / 100) + 'R'}</b>
        </div>
      </div>
      {original && (
        <p>
          Recorded entry {ct(original.tIn, true)} CT{original.tOut !== null ? ' · Exit ' + ct(original.tOut, true) + ' CT' : ''}.
        </p>
      )}
      {attempt?.trade && (
        <p>
          Your replay entry was {price(attempt.trade.entry)}
          {delay === null
            ? ''
            : ' at ' +
              ct(attempt.trade.time, true) +
              ' CT, ' +
              Math.abs(delay).toFixed(1) +
              ' min ' +
              (delay >= 0 ? 'after' : 'before') +
              ' the original entry'}
          .
          {priceDiff !== null &&
            ' ' +
              (priceDiff === 0
                ? 'Same entry price.'
                : price(Math.abs(priceDiff)) + ' points ' + (priceDiff > 0 ? 'worse' : 'better') + ' on entry price.')}
        </p>
      )}
      <small>Practice uses candle closes. Live fills, scaling, contract adjustments, fees and liquidity can differ.</small>
      {data.rawText && (
        <details>
          <summary>Original notes</summary>
          <p>{data.rawText}</p>
        </details>
      )}
    </section>
  )
}

export function Archive({
  rows,
  onRetry,
  sessions,
  symbol
}: {
  rows: Attempt[]
  onRetry: (a: Attempt) => void
  sessions: string[]
  symbol: string
}) {
  const [show, set] = useState(6)
  if (!rows.length) return null
  const stats = summarize(rows)
  return (
    <section className="qm-card">
      <h3>First blind attempts · {symbol}</h3>
      <div className="qm-metrics">
        <div>
          <small>Target reached</small>
          <b>
            {stats.hit} / {stats.calls}
          </b>
        </div>
        <div>
          <small>Target before stop</small>
          <b>
            {stats.won} / {stats.resolved}
          </b>
        </div>
        <div>
          <small>Stopped then right</small>
          <b>
            {stats.early} / {stats.resolved}
          </b>
        </div>
        <div>
          <small>Followed trigger</small>
          <b>
            {stats.followed} / {stats.rules}
          </b>
        </div>
      </div>
      <small>
        First saved blind call per session, excluding journal replays and data gaps. Entry scores require a resolved exit.
        Practice records stay separate from trading results.
      </small>
      <details>
        <summary>Saved attempts · {rows.length}</summary>
        {rows.slice(0, show).map((r) => (
          <div className="qm-attempt" key={r.id}>
            <div className="qm-row">
              <b>
                {r.day} · {r.up ? 'Up' : 'Down'} to {price(r.target)}
              </b>
              <span className="qm-grow" />
              {sessions.includes(r.day) && <button onClick={() => onRetry(r)}>Retry</button>}
            </div>
            <small>
              {r.entryId ? 'Journal' : r.blind ? 'Blind' : 'Practice'} · {ct(r.call)} CT ·{' '}
              {r.hit ? 'Reached' : r.gap ? 'Gap' : 'Unreached'} · {r.trade ? exitName[r.trade.exit] : 'No entry'} · {r.confidence}
              /5 confidence
            </small>
            {r.thesis && <p>{r.thesis}</p>}
            {r.trade && (
              <p>
                Entry {price(r.trade.entry)} · Stop {price(r.trade.stop)}
                {r.trade.r === null ? '' : ' · ' + signed(r.trade.r) + 'R'}
                {r.trade.reason ? ' · ' + r.trade.reason : ''}
              </p>
            )}
          </div>
        ))}
        {rows.length > show && <button onClick={() => set(show + 10)}>Show more</button>}
        <small>Latest 500 recorded drills across all symbols on this device.</small>
      </details>
    </section>
  )
}
