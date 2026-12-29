/**
 * The bar of the trade page (DAY.md 5.4), in the note editor's Back-bar pattern:
 *
 *   ← back            to where he came from (the day, the list)
 *   Trade 3 of 11     its number among its day's trades that count, with ‹ › through all of the
 *                     day's entries (Alt+← and Alt+→ do the same); an entry no figure counts says
 *                     what it is instead ("Said only", "Not taken", "Note": entry/model.ts `placeInDay`)
 *   Eval | Funded     which calendar it is in (DAY.md 5.1), quietly
 *   Saved             said once, quietly; "Not saved · Try again" when a write failed
 *   ☆                 the star of a trade to come back to (S)
 *   Trash, ⋯          One trade | Several, Didn't take it, Log time…, Go through the day,
 *                     Move to Funded (or Eval), Move to Trash. A trade from a file was one trade,
 *                     was taken and has its time: its menu starts at Go through the day
 *
 * Going through the day (import/WalkPage.tsx) uses the same bar with its own middle:
 * "Going through the day · 3 of 5". Every change goes through `updateEntry` as one undo step.
 */
import { ArrowLeft, ChevronLeft, ChevronRight, MoreHorizontal, Trash2 } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { BOOK_NAME, bookOf, inBoth, otherBook } from '@shared/trades/book'
import { setByHand, type HandValues } from '@shared/trades/reader/apply'
import type { Entry, EntryData } from '@shared/trades/types'
import { IconButton, MenuList, Popover, type MenuEntry } from '../../components/ui'
import { backPage, moveEntry, openWalk, toggleStar, trashEntry, updateEntry } from '../actions'
import { BookTag } from '../BookSwitch'
import { setKindByHand, tookIt } from '../box/reading'
import { dayTradesOf } from '../select'
import { entryById, getTrades, useTrades } from '../store'
import { ClockField } from '../ui/fields'
import { Star } from '../ui/Star'
import { tryAgain } from './attempts'

export interface TradeBarProps {
  backLabel: string
  onBack?: () => void
  /** "Trade" or "Going through the day ·": said before "3 of 11". */
  noun: string
  /** `label`: said in place of the noun and "3 of 11", for an entry that is no trade of the count ("Said only"). */
  position: { index: number; total: number; label?: string; onPrevious: (() => void) | null; onNext: (() => void) | null } | null
  /** What ‹ › step through, for their names: "trade". */
  stepName?: string
  end?: ReactNode
}

export function TradeBar({ backLabel, onBack = backPage, noun, position, stepName = 'trade', end }: TradeBarProps) {
  return (
    <header className={`focus-bar page-bar trade-bar${noun.length > 8 ? ' is-long' : ''}`}>
      <button type="button" className="ghost-button" onClick={onBack} title={`Back to ${backLabel} (Esc)`} data-testid="page-back">
        <ArrowLeft size={16} />
        {backLabel}
      </button>
      {position ? (
        <span className="page-position">
          <IconButton label={`Previous ${stepName}`} hint="Alt+←" disabled={!position.onPrevious} data-testid="trade-previous" onClick={() => position.onPrevious?.()}>
            <ChevronLeft size={16} />
          </IconButton>
          <span className="trade-position" aria-live="polite" data-testid="trade-position">
            {position.label ? (
              <span className="trade-position-noun">{position.label}</span>
            ) : (
              <>
                <span className="trade-position-noun">{noun} </span>
                <span className="num">
                  {position.index + 1} of {position.total}
                </span>
              </>
            )}
          </span>
          <IconButton label={`Next ${stepName}`} hint="Alt+→" disabled={!position.onNext} data-testid="trade-next" onClick={() => position.onNext?.()}>
            <ChevronRight size={16} />
          </IconButton>
        </span>
      ) : null}
      <span className="page-bar-middle" />
      {end ? <span className="page-bar-end">{end}</span> : null}
    </header>
  )
}

/** Saved, Saving…, or Not saved with Try again: said once, quietly, never in red. */
export function SavedState({ entryId }: { entryId: string }) {
  const saving = useTrades((s) => s.saving[entryId] === true)
  const failed = useTrades((s) => s.failed[entryId] === true)
  const state = failed ? 'failed' : saving ? 'saving' : 'saved'
  return (
    <span className={`entry-saved is-${state}`} data-testid="entry-saved" data-state={state} role="status">
      {failed ? (
        <>
          <span>Not saved</span>
          <button type="button" className="link-button" data-testid="entry-retry" onClick={() => void tryAgain(entryId)}>
            Try again
          </button>
        </>
      ) : saving ? (
        'Saving…'
      ) : (
        'Saved'
      )}
    </span>
  )
}

const change = (entryId: string, recipe: (data: EntryData) => EntryData, label: string): void => {
  void updateEntry(entryId, recipe, { undoLabel: label, hold: true })
}

/** The day's trades (in its own calendar) that have no words yet, in time order, starting from this one when it is one of them. */
function withoutWords(entry: Entry): string[] {
  const ids = dayTradesOf(entry.data.day, getTrades(), bookOf(entry.data))
    .filter((other) => other.data.rawText.trim() === '')
    .map((other) => other.id)
  const at = ids.indexOf(entry.id)
  return at > 0 ? [...ids.slice(at), ...ids.slice(0, at)] : ids
}

/** The trade itself, not as this calendar sees it: whether other accounts took it in the other calendar. */
function standsInBoth(id: string): boolean {
  const whole = entryById(id)
  return whole !== null && inBoth(whole.data)
}

export function EntryBarEnd({ entry, walking = false }: { entry: Entry; walking?: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [timeOpen, setTimeOpen] = useState(false)
  const more = useRef<HTMLButtonElement>(null)
  const data = entry.data
  // Read when the menu opens: the day's other trades are no business of the bar until then.
  const toWalk = menuOpen && !walking ? withoutWords(entry) : []
  const kinds: MenuEntry[] = [
    { label: 'One trade', checked: data.kind === 'trade', onSelect: () => change(entry.id, (current) => setKindByHand(current, 'trade', getTrades().config), 'Log as one trade') },
    { label: 'Several', checked: data.kind === 'run', onSelect: () => change(entry.id, (current) => setKindByHand(current, 'run', getTrades().config), 'Log as several') }
  ]
  // Turned off, it is "I took it": his words are never read as a setup he did not take again (box/reading.ts tookIt).
  const notTaken: MenuEntry = { label: 'Didn’t take it', checked: data.missed, onSelect: () => change(entry.id, (current) => (current.missed ? tookIt(current, getTrades().config) : setByHand(current, 'missed', true, getTrades().config)), current(data.missed)) }
  // What the file settles is not his to change by a slip (reader/apply.ts refuses it too). An entry an older version let
  // go wrong still has the item that puts it right.
  const file = !!data.imported
  const his: MenuEntry[] = [
    ...(!file || data.kind === 'run' ? kinds : []),
    ...(!file ? [{ kind: 'separator' } as MenuEntry] : []),
    ...(!file || data.missed ? [notTaken] : []),
    ...(!file ? [{ label: 'Log time…', onSelect: () => setTimeOpen(true) } as MenuEntry] : [])
  ]
  const entries: MenuEntry[] = [
    ...his,
    ...(toWalk.length > 0 ? [{ label: toWalk.length === 1 ? 'Write on the trade without notes' : `Go through the ${toWalk.length} trades without notes`, onSelect: () => openWalk(toWalk, 0) } as MenuEntry] : []),
    ...(his.length > 0 || toWalk.length > 0 ? [{ kind: 'separator' } as MenuEntry] : []),
    // Into the other calendar (DAY.md 5.1): one quiet item, one undo step. A trade with accounts in both is there already.
    ...(walking || !menuOpen || standsInBoth(entry.id) ? [] : [{ label: `Move to ${BOOK_NAME[otherBook(bookOf(data))]}`, onSelect: () => void moveEntry(entry.id) } as MenuEntry]),
    { label: 'Move to Trash', danger: true, icon: <Trash2 size={14} />, onSelect: () => void trashEntry(entry.id) }
  ]

  return (
    <>
      <BookTag book={bookOf(data)} testId="entry-book" />
      <SavedState entryId={entry.id} />
      <Star on={data.starredAt != null} onToggle={() => void toggleStar(entry.id)} testId="entry-star" />
      <IconButton label="Move to Trash" data-testid="entry-trash" onClick={() => void trashEntry(entry.id)}>
        <Trash2 size={15} />
      </IconButton>
      <IconButton ref={more} label="More" aria-haspopup="menu" aria-expanded={menuOpen} data-testid="entry-menu" onClick={() => setMenuOpen((open) => !open)}>
        <MoreHorizontal size={16} />
      </IconButton>
      <Popover anchor={more.current} open={menuOpen} onClose={() => setMenuOpen(false)} role="menu" label="Trade" align="end">
        <MenuList onDone={() => setMenuOpen(false)} entries={entries} />
      </Popover>
      <Popover anchor={more.current} open={timeOpen} onClose={() => setTimeOpen(false)} label="When it happened" align="end" className="entry-time-pop">
        <LogTime entry={entry} onDone={() => {
          setTimeOpen(false)
          more.current?.focus()
        }} />
      </Popover>
    </>
  )
}

const current = (missed: boolean): string => (missed ? 'Taken after all' : 'Didn’t take it')

/** "Log time…": the day and the time it happened, for an entry logged late. */
function LogTime({ entry, onDone }: { entry: Entry; onDone: () => void }) {
  const data = entry.data
  const run = data.kind === 'run'
  const set = <F extends 'day' | 'entryMin' | 'window'>(field: F, value: HandValues[F]): void =>
    change(entry.id, (now) => setByHand(now, field, value, getTrades().config), 'Log time')
  // A run's window is stored once both ends are known; one end alone waits here.
  const [from, setFrom] = useState(data.windowStartMin)
  const [to, setTo] = useState(data.windowEndMin)
  const windowOf = (start: number | null, end: number | null): void => {
    setFrom(start)
    setTo(end)
    if (start !== null && end !== null) set('window', { startMin: start, endMin: end })
    else if (start === null && end === null) set('window', null)
  }
  return (
    <form
      className="entry-time"
      data-testid="entry-time"
      onSubmit={(event) => {
        event.preventDefault()
        onDone()
      }}
    >
      <p className="entry-time-title">When it happened</p>
      <label className="entry-time-row">
        <span>Day</span>
        <input
          type="date"
          className="entry-time-day"
          data-autofocus
          defaultValue={data.day}
          aria-label="Day"
          data-testid="entry-time-day"
          onChange={(event) => {
            const value = event.target.value
            if (/^\d{4}-\d{2}-\d{2}$/.test(value)) set('day', value)
          }}
        />
      </label>
      {run ? (
        <>
          <span className="entry-time-row">
            <span>From</span>
            <ClockField label="From" value={from} placeholder="8:45" testId="entry-time-from" onCommit={(start) => windowOf(start, to)} />
          </span>
          <span className="entry-time-row">
            <span>To</span>
            <ClockField label="To" value={to} placeholder="9:30" testId="entry-time-to" onCommit={(end) => windowOf(from, end)} />
          </span>
        </>
      ) : (
        <span className="entry-time-row">
          <span>In at</span>
          <ClockField label="Time in" value={data.entryMin} placeholder="9:42" testId="entry-time-in" onCommit={(minutes) => set('entryMin', minutes)} />
        </span>
      )}
      <div className="entry-time-end">
        <button type="submit" className="primary-button" data-testid="entry-time-done">
          Done
        </button>
      </div>
    </form>
  )
}
