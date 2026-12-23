/**
 * The day's trades (DAY.md 5.3.5): one card each, numbered in time order as `useDayTrades` gives
 * them. A card: its number, the time, the side with its arrow, size and market, In → Out, the
 * points, the money (coloured), the W / L / flat mark and the star. Under it, when he wrote about
 * the trade: the first lines of his words with the key ideas marked, and its confluences as small
 * chips; and small beside the money, its picture: its own, or the one in his notes nearest its entry
 * (q/notes/tradePicture.ts). "From your words" on a trade the day reader made. A missed trade says so and carries no
 * result, and so does a trade only said ("Said only": typed, or told to Q) until a file confirms
 * it; the first time a trade he typed shows so, one line says what that means, once in all
 * (said/SaidOnlyHelp.tsx). An old run of several trades is one card with what it has, and offers
 * to be split into its trades (5.3.7).
 *
 * The whole card is one button to the trade; the star is its own button beside it. Above the
 * list, when some trades have no words: "5 trades have no notes yet · Go through them". One he wrote
 * about in his notes has notes: with such a one among them, the way through them stands alone.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { marksOf } from '@shared/trades/dayreader'
import { tradeNumbers } from '@shared/trades/query'
import { isTypedSaidOnly } from '@shared/trades/math'
import type { DayKey, Entry } from '@shared/trades/types'
import { notesAroundTrade, useShared } from '../../q/notes/collect'
import { notedShot, useNotePicture } from '../../q/notes/tradePicture'
import { announce } from '../../state/actions'
import { openEntry, openWalk, toggleStar } from '../actions'
import { Figure } from '../calendar/Figure'
import { clock, clockRange, count, price, pts, shortTally, tradeTitle } from '../format'
import { coverShot } from '../log/facts'
import { useConfig, useQueryContext, useUnit } from '../select'
import { Chip } from '../ui/Chip'
import { Marked } from '../ui/Marked'
import { ResultMark, resultName } from '../ui/ResultMark'
import { ShotImage } from '../ui/ShotImage'
import { Side } from '../ui/Side'
import { Star } from '../ui/Star'
import { saidTitle } from '../said/model'
import { SaidOnlyHelp } from '../said/SaidOnlyHelp'
import { cardOf, runToSplit, splitLine, withoutWords, type TradeCard } from './model'
import { splitRun, undoSplit } from './writeUp'

/** The room of a card's picture (styles/trades-day.css, `.tcard-shot`). */
const CARD = { across: 58, down: 38 }

function Card({ entry, card, canSplit, onSplit }: { entry: Entry; card: TradeCard; canSplit: boolean; onSplit: () => void }) {
  const config = useConfig()
  const unit = useUnit()
  const marks = useMemo(() => (card.words.trim() === '' ? [] : marksOf(card.words, config)), [card.words, config])
  const when = card.startMin === null ? null : card.kind === 'run' && card.endMin !== null ? clockRange(card.startMin, card.endMin) : clock(card.startMin)
  const size = [card.contracts, card.instrument].filter((part) => part !== null).join(' ')
  const run = card.kind === 'run' ? [card.runCount, card.runTally ? shortTally(card.runTally) : null].filter(Boolean).join(' · ') : null
  // With the lens on R, a trade without one has its points as its result: they are not said twice.
  const pointsHere = card.points !== null && !card.missed && (unit === 'money' || card.r !== null || card.saidOnly)
  const mark = card.saidOnly ? 'said only' : resultName(card.outcome, card.missed)
  const noted = useNotePicture(card.id)
  const shot = coverShot(entry.data) ?? (noted ? notedShot(noted) : null)
  // Only a trade that counts goes by a number ("Trade 2"): the day's count and its tells count the same ones.
  const name = [card.number !== null ? `Trade ${card.number}` : null, tradeTitle(entry.data), mark].filter(Boolean).join(', ')
  return (
    <li className="tcard result-edge" data-tone={card.tone ?? undefined} data-testid="day-card" data-entry-id={card.id} data-number={card.number ?? undefined}>
      <button type="button" className="tcard-open" onClick={() => openEntry(card.id)} aria-label={`${name}. Open`} data-testid="day-card-open">
        <span className="tcard-n" aria-hidden="true">
          {card.number}
        </span>
        <span className="tcard-main">
          <span className="tcard-facts">
            {when ? (
              <span className="tcard-time" data-testid="day-card-time">
                {when}
              </span>
            ) : null}
            <Side direction={card.direction} />
            {card.kind === 'run' ? <span className="tcard-kind">Several trades</span> : null}
            {size !== '' ? <span data-testid="day-card-size">{size}</span> : null}
            {/* The size is one account's; the money beside it is all of them: say how many, so the sum reads. */}
            {card.accounts > 1 ? (
              <span className="tcard-accounts" data-testid="day-card-accounts" title={`on ${card.accounts} accounts`}>
                <span aria-hidden="true">× {card.accounts}</span>
                <span className="sr-only">on {card.accounts} accounts</span>
              </span>
            ) : null}
            {/* Prices and points go together: on a narrow list, every card puts them on a second line. */}
            {card.entryPrice !== null || pointsHere ? (
              <span className="tcard-move">
                {movePrices(card)}
                {pointsHere ? (
                  <span className="tcard-points" data-testid="day-card-points">
                    {pts(card.points!)}
                  </span>
                ) : null}
              </span>
            ) : null}
            {run ? <span data-testid="day-card-run">{run}</span> : null}
          </span>
          {card.words.trim() !== '' ? <Marked text={card.words.trim()} marks={trimmed(card.words, marks)} className="tcard-words" testId="day-card-words" /> : null}
          {card.confluences.length > 0 || card.fromWords || card.saidOnly ? (
            <span className="tcard-tags">
              {card.confluences.map((item) => (
                <Chip key={item.id} className="tcard-chip" testId="day-card-chip">
                  {item.label}
                </Chip>
              ))}
              {card.fromWords ? (
                <span className="tcard-from" data-testid="day-card-from-words">
                  From your words
                </span>
              ) : null}
              {card.saidOnly ? (
                <span className="tcard-from" data-testid="day-card-said-only" title={saidTitle(!!entry.data.said, entry.data.kind === 'run')}>
                  Said only
                </span>
              ) : null}
            </span>
          ) : null}
        </span>
        {shot ? (
          <span className="tcard-shot" aria-hidden="true" data-testid="day-card-shot" data-from={noted ? 'notes' : 'trade'}>
            <ShotImage shot={shot} box={CARD} />
          </span>
        ) : null}
        <span className="tcard-result">
          {card.missed || card.saidOnly ? null : <Figure cents={card.cents} r={card.r} points={card.points} unit={unit} testId="day-card-figure" />}
          <ResultMark outcome={card.outcome} missed={card.missed} testId="day-card-mark" />
        </span>
      </button>
      <Star on={card.starred} onToggle={() => void toggleStar(card.id)} className="tcard-star" testId="day-card-star" />
      {canSplit ? (
        <p className="tcard-split">
          <button type="button" className="link-button" onClick={onSplit} data-testid="day-split">
            Split this into its trades
          </button>
        </p>
      ) : null}
    </li>
  )
}

/** In → Out, or nothing without an entry price. */
function movePrices(card: TradeCard): ReactNode {
  if (card.entryPrice === null) return null
  return (
    <span className="tcard-prices" data-testid="day-card-prices">
      {price(card.entryPrice)}
      {card.exitPrice !== null ? (
        <>
          <span className="tcard-arrow" aria-label="to">
            {' → '}
          </span>
          {price(card.exitPrice)}
        </>
      ) : null}
    </span>
  )
}

/** The marks moved to the words without the spaces around them (the card shows them trimmed). */
function trimmed(text: string, marks: ReturnType<typeof marksOf>): ReturnType<typeof marksOf> {
  const lead = text.length - text.trimStart().length
  return lead === 0 ? marks : marks.map((mark) => ({ ...mark, start: mark.start - lead, end: mark.end - lead }))
}

interface SplitAnswer {
  text: string
  undo: boolean
}

export function TradeCards({ day, trades, record }: { day: DayKey; trades: readonly Entry[]; record: Entry | null }) {
  const ctx = useQueryContext()
  const cards = useMemo(() => {
    const numbers = tradeNumbers(trades)
    return trades.map((entry) => cardOf(entry, numbers.get(entry.id) ?? null, ctx, record))
  }, [trades, ctx, record])
  const missing = useMemo(() => withoutWords(trades), [trades])
  const config = useConfig()
  const notes = useShared()
  const noted = useMemo(
    () => trades.some((entry) => missing.includes(entry.id) && notesAroundTrade(entry.data, config).length > 0),
    // `notes` stands for what he wrote.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trades, missing, config, notes]
  )
  // A trade he typed, said only until its file comes in: where he first meets one, it is said once what that means.
  const typedSaid = useMemo(() => trades.some((entry) => isTypedSaidOnly(entry.data)), [trades])
  const splittable = runToSplit(trades)?.id ?? null
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<SplitAnswer | null>(null)

  const split = async (runId: string): Promise<void> => {
    if (busy) return
    setBusy(true)
    const result = await splitRun(day, runId).catch(() => ({ kind: 'failed' as const }))
    setBusy(false)
    const next: SplitAnswer =
      result.kind === 'split'
        ? { text: splitLine(result.counts), undo: true }
        : result.kind === 'no-trades'
          ? { text: 'Its words do not tell each trade with its prices, so it stays as it is.', undo: false }
          : { text: 'That could not be saved. Nothing was changed.', undo: false }
    setAnswer(next)
    announce(next.text)
  }

  if (trades.length === 0 && !answer) return null
  return (
    <section className="dp-trades" aria-label="Trades" data-testid="day-trades">
      <div className="dp-section-head">
        <h2 className="dp-h">Trades</h2>
        {missing.length > 0 ? (
          <p className="dp-nudge" data-testid="day-nudge">
            {noted ? null : <span>{missing.length === trades.length && trades.length > 1 ? 'No trade has notes yet' : `${count(missing.length, 'trade has', 'trades have')} no notes yet`}</span>}
            <button type="button" className="link-button" onClick={() => openWalk(missing)} data-testid="day-go-through">
              Go through them
            </button>
          </p>
        ) : null}
      </div>
      {typedSaid ? <SaidOnlyHelp /> : null}
      {answer ? (
        <p className="dp-answer" role="status" data-testid="day-split-answer">
          <span>{answer.text}</span>
          {answer.undo ? (
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setAnswer(null)
                void undoSplit()
              }}
              data-testid="day-split-undo"
            >
              Undo
            </button>
          ) : null}
        </p>
      ) : null}
      <ol className="dp-cards">
        {cards.map((card, index) => (
          <Card key={card.id} entry={trades[index]!} card={card} canSplit={card.id === splittable && !busy} onSplit={() => void split(card.id)} />
        ))}
      </ol>
    </section>
  )
}
