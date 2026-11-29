/**
 * The right end of the entry page's Back bar (spec 6.3): whether it is saved, ★ model example,
 * Move to Trash, and "⋯" (One trade | Several, Didn't take it, Log time…, Move to Trash).
 * Every change goes through `updateEntry` with the reader's `setByHand`, as one undo step.
 */
import { MoreHorizontal, Star, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { setByHand, type HandValues } from '@shared/trades/reader/apply'
import type { Entry, EntryData } from '@shared/trades/types'
import { IconButton, MenuList, Popover } from '../../components/ui'
import { trashEntry, updateEntry } from '../actions'
import { setKindByHand } from '../box/reading'
import { getTrades, useTrades } from '../store'
import { ClockField } from '../ui/fields'
import { tryAgain } from './attempts'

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
  void updateEntry(entryId, recipe, { undoLabel: label })
}

export function EntryBarEnd({ entry }: { entry: Entry }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [timeOpen, setTimeOpen] = useState(false)
  const more = useRef<HTMLButtonElement>(null)
  const data = entry.data
  const model = data.review.model

  return (
    <>
      <SavedState entryId={entry.id} />
      <IconButton
        label={model ? 'Model example of its setup' : 'Mark as a model example'}
        active={model}
        className={`entry-model${model ? ' is-on' : ''}`}
        data-testid="entry-model"
        onClick={() => change(entry.id, (current) => ({ ...current, review: { ...current.review, model: !current.review.model } }), model ? 'Not a model example' : 'Model example')}
      >
        <Star size={15} fill={model ? 'currentColor' : 'none'} />
      </IconButton>
      <IconButton label="Move to Trash" data-testid="entry-trash" onClick={() => void trashEntry(entry.id)}>
        <Trash2 size={15} />
      </IconButton>
      <IconButton ref={more} label="More" aria-haspopup="menu" aria-expanded={menuOpen} data-testid="entry-menu" onClick={() => setMenuOpen((open) => !open)}>
        <MoreHorizontal size={16} />
      </IconButton>
      <Popover anchor={more.current} open={menuOpen} onClose={() => setMenuOpen(false)} role="menu" label="Entry" align="end">
        <MenuList
          onDone={() => setMenuOpen(false)}
          entries={[
            { label: 'One trade', checked: data.kind === 'trade', onSelect: () => change(entry.id, (current) => setKindByHand(current, 'trade', getTrades().config), 'Log as one trade') },
            { label: 'Several', checked: data.kind === 'run', onSelect: () => change(entry.id, (current) => setKindByHand(current, 'run', getTrades().config), 'Log as several') },
            { kind: 'separator' },
            { label: 'Didn’t take it', checked: data.missed, onSelect: () => change(entry.id, (current) => setByHand(current, 'missed', !current.missed, getTrades().config), current(data.missed)) },
            { label: 'Log time…', onSelect: () => setTimeOpen(true) },
            { kind: 'separator' },
            { label: 'Move to Trash', danger: true, icon: <Trash2 size={14} />, onSelect: () => void trashEntry(entry.id) }
          ]}
        />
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
