/**
 * The shared pieces of the day rebuild on one sheet: money at its four sizes, the W / L / flat
 * mark, the side, the star, his words with marks, and two cards that put them together.
 *
 * This is a test page, not a view: TradesRoot shows it only while the window's address ends in
 * "#pieces" (the desktop tests set that; nothing in the app does). Every figure and word on it
 * is a sample written for the page, and the page itself neither reads nor changes the journal.
 *
 * While it shows, the desktop tests can also reach the journal's actions and selectors as
 * `window.__tnJournal` (the same functions the views call), to check what has no view yet: a
 * day's record through every door, the star, the name, the clock. It is taken away again when
 * the page closes.
 */
import { useEffect, useState } from 'react'
import { addDayPictures, addDayShots, applyBatch, dismissClockQuestion, flushJournalNow, restoreEntry, setLabel, switchClock, toggleStar, trashEntry, undoJournal, updateDay, updateEntry, whenSaved } from '../actions'
import { clockQuestion, dayRecordOf, dayTradesOf, tradeNumberOf } from '../select'
import { getTrades } from '../store'
import { Marked, type TextMark } from './Marked'
import { Money } from './Money'
import { ResultMark } from './ResultMark'
import { Side } from './Side'
import { Star } from './Star'

const WORDS = 'second trade i sold 3 at 6214.25 off the 5m fvg after the sweep of the overnight high, silver bullet window. felt nervous and moved my stop too early because the first one ran without me.'

function marksFor(text: string): TextMark[] {
  const at = (words: string, kind: TextMark['kind'], id: string | null): TextMark => {
    const start = text.indexOf(words)
    return { start, end: start + words.length, kind, id }
  }
  return [
    at('5m fvg', 'confluence', 'fvg'),
    at('sweep', 'confluence', 'sweep'),
    at('silver bullet', 'setup', 'silver-bullet'),
    at('felt nervous', 'state', 'anxious'),
    at('moved my stop too early', 'mistake', 'moved-stop'),
    at('because the first one ran without me', 'why', null)
  ]
}

/** What the desktop tests reach while the page shows. */
const HANDLE = {
  getTrades,
  updateDay,
  updateEntry,
  addDayShots,
  addDayPictures,
  applyBatch,
  toggleStar,
  setLabel,
  switchClock,
  dismissClockQuestion,
  trashEntry,
  restoreEntry,
  undoJournal,
  whenSaved,
  flushJournalNow,
  clockQuestion,
  dayRecordOf,
  dayTradesOf,
  tradeNumberOf
}
export type JournalTestHandle = typeof HANDLE

export default function Pieces() {
  useEffect(() => {
    const scope = window as unknown as { __tnJournal?: JournalTestHandle }
    scope.__tnJournal = HANDLE
    return () => {
      delete scope.__tnJournal
    }
  }, [])
  const [starred, setStarred] = useState(false)
  const [pressed, setPressed] = useState('')
  const marks = marksFor(WORDS)
  return (
    <div className="pieces" data-testid="pieces">
      <h2>Money</h2>
      <div className="pieces-row">
        <Money cents={421000} size="xl" testId="money-xl-gain" />
        <Money cents={-125050} size="xl" testId="money-xl-loss" />
        <Money cents={0} size="xl" testId="money-xl-zero" />
      </div>
      <div className="pieces-row">
        <Money cents={48000} size="lg" />
        <Money cents={-12550} size="lg" beforeFees testId="money-lg-fees" />
        <Money cents={0} size="lg" />
      </div>
      <div className="pieces-row">
        <Money cents={230000} size="md" />
        <Money cents={-15000} size="md" />
        <Money cents={6250} size="md" beforeFees />
        <Money cents={48000} size="sm" />
        <Money cents={-7525} size="sm" />
        <Money cents={0} size="sm" />
        <Money cents={500000} size="sm" plain testId="money-plain" />
        <Money cents={null} size="sm" testId="money-unknown" />
      </div>
      <div className="pieces-row">
        <span className="pieces-wash" style={{ background: 'var(--gain-wash-3)' }}>
          <Money cents={96000} size="md" testId="money-on-gain-wash" />
          <ResultMark outcome="win" size="sm" />
        </span>
        <span className="pieces-wash" style={{ background: 'var(--loss-wash-3)' }}>
          <Money cents={-31000} size="md" testId="money-on-loss-wash" />
          <ResultMark outcome="loss" size="sm" />
        </span>
      </div>

      <h2>How it went, which way, and the star</h2>
      <div className="pieces-row" style={{ alignItems: 'center' }}>
        <ResultMark outcome="win" size="lg" />
        <ResultMark outcome="loss" size="lg" />
        <ResultMark outcome="breakeven" size="lg" />
        <ResultMark outcome="win" testId="mark-win" />
        <ResultMark outcome="loss" testId="mark-loss" />
        <ResultMark outcome="breakeven" testId="mark-flat" />
        <ResultMark outcome={null} missed testId="mark-missed" />
        <ResultMark outcome="win" size="sm" />
        <ResultMark outcome="loss" size="sm" />
        <ResultMark outcome="breakeven" size="sm" />
        <ResultMark outcome={null} testId="mark-unknown" />
      </div>
      <div className="pieces-row" style={{ alignItems: 'center' }}>
        <Side direction="long" />
        <Side direction="short" />
        <Side direction="long" short />
        <Side direction="short" short />
        <Star on={starred} onToggle={() => setStarred(!starred)} testId="star" />
        <Star on onToggle={() => undefined} />
        <Star on />
      </div>

      <h2>His words, with marks</h2>
      <p className="pieces-words">
        <Marked text={WORDS} marks={marks} onMark={(mark) => setPressed(`${mark.kind}:${mark.id ?? ''}`)} testId="marked" />
      </p>
      <p className="pieces-facts" data-testid="marked-pressed">
        {pressed}
      </p>

      <h2>Together</h2>
      <div className="pieces-sheet result-edge" data-tone="gain" data-testid="card-gain">
        <div className="pieces-head">
          <span className="pieces-facts">2 · 9:41</span>
          <Side direction="short" />
          <span className="pieces-facts">3 MES · 6214.25 → 6211 · +3.25 pts</span>
          <Money cents={4875} size="md" />
          <ResultMark outcome="win" />
          <Star on onToggle={() => undefined} />
        </div>
        <p className="pieces-words">
          <Marked text={WORDS} marks={marks} />
        </p>
      </div>
      <div className="pieces-sheet result-edge" data-tone="loss" data-testid="card-loss">
        <div className="pieces-head">
          <span className="pieces-facts">3 · 9:52</span>
          <Side direction="long" />
          <span className="pieces-facts">3 MES · 6212 → 6209.5 · −2.5 pts</span>
          <Money cents={-3750} size="md" beforeFees />
          <ResultMark outcome="loss" />
          <Star on={false} onToggle={() => undefined} />
        </div>
      </div>
      <div className="pieces-sheet">
        <div className="pieces-head">
          <span className="pieces-facts">4 · 10:05</span>
          <Side direction="long" />
          <span className="pieces-facts">3 MES</span>
          <ResultMark outcome={null} missed />
        </div>
      </div>
    </div>
  )
}
