/**
 * What he puts on a trade to find it again (DAY.md 5.4), under the chart and the numbers:
 *
 *   Name           one line of his own, "Name this trade" (saved when he leaves it or presses Enter)
 *   Confluences    his list as chips he ticks on and off: the ones on first, then the rest of
 *                  his list, quieter, most used first (laid out when the page opens: a tick never
 *                  moves a chip); "+" finds any item by typing and adds a new one to his list
 *   Setup, State of mind, Mistakes
 *                  only what is on it, and "+". The ones with nothing on it share one quiet line.
 *                  With a setup, "Model example" for the trade that shows it best
 *
 * A tick is one click and one undo step. What the reader read from his words shows as ticked,
 * with a small dot, and is unticked like anything else: `setByHand` then remembers it as turned
 * down, so the next reading does not put it back (reader/apply.ts).
 */
import { Check, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { cleanLabel } from '@shared/trades/sanitize'
import type { Entry, EntryData } from '@shared/trades/types'
import { useSoon } from '../../lib/soon'
import { announce } from '../../state/actions'
import { setLabel, updateEntry } from '../actions'
import { FactEditor } from '../facts/FactEditor'
import type { FieldId } from '../facts/model'
import { allEntries, useConfig } from '../select'
import { getTrades } from '../store'
import { tickChip, tickChips, tickLabel, usageOf, type ChipList, type TickChip } from './tradeview'

/** How many of the chips that are not on a row shows; the rest wait behind "+". */
const QUIET: Record<ChipList, number> = { confluences: 8, setups: 0, states: 0, mistakes: 0 }

const ROWS: Record<ChipList, { title: string; field: FieldId; add: string }> = {
  confluences: { title: 'Confluences', field: 'confluences', add: 'Find or add a confluence' },
  setups: { title: 'Setup', field: 'setup', add: 'Find or add a setup' },
  states: { title: 'State of mind', field: 'states', add: 'Find or add a state of mind' },
  mistakes: { title: 'Mistakes', field: 'mistakes', add: 'Find or add a mistake' }
}

const FOLDED = ['setups', 'states', 'mistakes'] as const
const holds = (data: EntryData, list: (typeof FOLDED)[number]): boolean => (list === 'setups' ? data.setup !== null || data.review.model : data[list].length > 0)

export function Tags({ entry }: { entry: Entry }) {
  return (
    <section className="trade-tags" aria-label="Name and tags" data-testid="trade-tags">
      <NameLine entryId={entry.id} label={entry.data.label ?? ''} />
      <ChipRows key={entry.id} entry={entry} />
    </section>
  )
}

function ChipRows({ entry }: { entry: Entry }) {
  // What once had a chip stays a row until the page is left: unticking its last one moves nothing under the pointer.
  const [rows, setRows] = useState<readonly ChipList[]>([])
  const fresh = FOLDED.filter((list) => holds(entry.data, list) && !rows.includes(list))
  if (fresh.length > 0) setRows([...rows, ...fresh])
  const isRow = (list: ChipList): boolean => rows.includes(list)
  return (
    <div className="trade-chip-rows">
      <ChipRow entry={entry} list="confluences" />
      {/* The rows first, in one list with the rest: the one that gets its first chip moves up with the editor that gave it still open. */}
      {[...FOLDED.filter(isRow), ...FOLDED.filter((list) => !isRow(list))].map((list) => (
        <ChipRow key={list} entry={entry} list={list} none={!isRow(list)} />
      ))}
    </div>
  )
}

/** The trade's own name: one line, at most 80 characters, stored by `setLabel`. */
function NameLine({ entryId, label }: { entryId: string; label: string }) {
  const field = useRef<HTMLInputElement>(null)
  /** Typed, and he is not done with it; null once he is. */
  const typed = useRef<string | null>(null)
  const soon = useSoon(async () => (typed.current === null ? true : setLabel(entryId, typed.current, true)))
  // A name changed elsewhere (undo) shows, unless he is typing in it.
  useEffect(() => {
    const input = field.current
    if (input && document.activeElement !== input && input.value !== label) input.value = label
  }, [label])
  const save = (): void => {
    const input = field.current
    const changed = typed.current !== null
    void soon.now()
    typed.current = null
    if (!input) return
    const clean = cleanLabel(input.value)
    if (clean !== input.value) input.value = clean
    if (changed) announce(clean === '' ? 'Name removed.' : 'Name saved.')
  }
  return (
    <input
      ref={field}
      type="text"
      className="trade-name"
      defaultValue={label}
      placeholder="Name this trade"
      aria-label="Name of this trade"
      maxLength={80}
      spellCheck={false}
      autoComplete="off"
      data-testid="trade-name"
      onChange={(event) => {
        typed.current = event.target.value
        soon.touch()
      }}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          save()
        }
      }}
    />
  )
}

/** Where each chip stood when the page opened, and which were in sight: the ones on, then the first `quiet` others. */
interface Layout {
  byKey: ReadonlyMap<string, number>
  byId: ReadonlyMap<string, number>
  inSight: ReadonlySet<string>
}

function layoutOf(chips: readonly TickChip[], quiet: number): Layout {
  const byKey = new Map<string, number>()
  const byId = new Map<string, number>()
  const on = chips.filter((chip) => chip.on)
  const first = [...on, ...chips.filter((chip) => !chip.on)]
  first.forEach((chip, index) => {
    byKey.set(chip.key, index)
    if (!byId.has(chip.id)) byId.set(chip.id, index)
  })
  const inSight = new Set([...on, ...first.slice(on.length, on.length + quiet)].map((chip) => chip.id))
  return { byKey, byId, inSight }
}

/** The chips in sight now, with what has been on `since`, each where it stood when the page opened (a chip new since then at the end). */
function placed(chips: readonly TickChip[], layout: Layout, since: ReadonlySet<string>): TickChip[] {
  const rank = (chip: TickChip): number => layout.byKey.get(chip.key) ?? layout.byId.get(chip.id) ?? Number.MAX_SAFE_INTEGER
  return chips
    .map((chip, index) => ({ chip, index }))
    .filter(({ chip }) => chip.on || layout.inSight.has(chip.id) || since.has(chip.id))
    .sort((a, b) => rank(a.chip) - rank(b.chip) || a.index - b.index)
    .map(({ chip }) => chip)
}

/** One list of his. `none`: nothing of it is on the trade, so it is its name and "+", beside the others like it. */
function ChipRow({ entry, list, none = false }: { entry: Entry; list: ChipList; none?: boolean }) {
  const config = useConfig()
  const row = ROWS[list]
  const [picker, setPicker] = useState<HTMLElement | null>(null)
  // Counted when the page opens: a tick must not reshuffle the row under the pointer.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const counts = useMemo(() => usageOf(allEntries(), list), [list, entry.id])
  const chips = tickChips(entry.data, config, list, counts)
  // Laid out once when the page opens (or the trade changes): ticking never moves a chip.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => layoutOf(chips, QUIET[list]), [list, entry.id])
  // What came on since then stays in sight too: unticked by a slip, it is ticked again where it is.
  const [since, setSince] = useState<ReadonlySet<string>>(new Set())
  const fresh = chips.filter((chip) => chip.on && !since.has(chip.id))
  if (fresh.length > 0) setSince(new Set([...since, ...fresh.map((chip) => chip.id)]))
  const shown = placed(chips, layout, since)
  const hidden = chips.length - shown.length
  const model = entry.data.review.model

  const tick = (chip: TickChip): void => {
    void updateEntry(entry.id, (current) => tickChip(current, list, chip, getTrades().config), { undoLabel: tickLabel(chip), hold: true })
  }

  const chipButton = (chip: TickChip): React.ReactNode => (
    <button
      key={chip.key}
      type="button"
      className={`tick${chip.on ? ' is-on' : ''}${chip.fromWords ? ' is-words' : ''}`}
      aria-pressed={chip.on}
      title={chip.fromWords ? 'From your words' : undefined}
      data-testid="tick"
      data-id={chip.id}
      data-on={chip.on || undefined}
      onClick={() => tick(chip)}
    >
      {chip.on ? chip.fromWords ? <span className="tick-dot" aria-hidden="true" /> : <Check size={12} strokeWidth={2.4} aria-hidden="true" /> : null}
      {chip.text}
    </button>
  )

  return (
    <div className={`trade-chip-row${none ? ' is-none' : ''}`} data-list={list} data-testid={`trade-chips-${list}`}>
      <h2 className="trade-chip-title" id={`trade-chips-${list}-${entry.id}`}>
        {row.title}
      </h2>
      <div className="trade-chips" role="group" aria-labelledby={`trade-chips-${list}-${entry.id}`}>
        {shown.slice(0, -1).map(chipButton)}
        {/* The last chip and "+" stay together: "+" never sits alone on a line. */}
        <span className="trade-chips-end">
          {shown.slice(-1).map(chipButton)}
          <button
            type="button"
            className="tick-add"
            aria-label={row.add}
            aria-haspopup="dialog"
            aria-expanded={picker !== null}
            title={hidden > 0 ? `${row.add} (${hidden} more in your list)` : row.add}
            data-testid={`trade-chips-add-${list}`}
            onClick={(event) => setPicker(event.currentTarget)}
          >
            <Plus size={13} aria-hidden="true" />
          </button>
        </span>
        {list === 'setups' && (entry.data.setup !== null || model) ? (
          <button
            type="button"
            className={`tick is-model${model ? ' is-on' : ''}`}
            aria-pressed={model}
            title="The trade that shows this setup best: Study brings it up first"
            data-testid="entry-model"
            onClick={() => void updateEntry(entry.id, (current) => ({ ...current, review: { ...current.review, model: !current.review.model } }), { undoLabel: model ? 'Not a model example' : 'Model example', hold: true })}
          >
            {model ? <Check size={12} strokeWidth={2.4} aria-hidden="true" /> : null}
            Model example
          </button>
        ) : null}
      </div>
      {picker ? <FactEditor entryId={entry.id} field={row.field} anchor={picker} onClose={() => setPicker(null)} /> : null}
    </div>
  )
}
