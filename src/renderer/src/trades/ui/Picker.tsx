/**
 * A picker: a popover list for choosing from one of his lists (setups, confluences, accounts,
 * states, mistakes) or from a fixed one (market, direction, timeframes).
 *
 *   The list leads with his most used (the first `lead`, by `used`), then the rest in the order given.
 *   Typing narrows it (type-ahead over names and hints); ↑ ↓ move, Enter takes, Esc closes.
 *   The keyboard stays in the search box, also after a click on a row: he can type on.
 *   single (default)   taking a row sets it and closes; taking the row already set clears it
 *   multi              rows toggle and the list stays open
 *   onAdd              a last row "Add “…”" when what he typed is in the list under no name
 *   onEditList         a row "Edit list…" (to Journal setup)
 *
 * The caller owns the anchor, `open` and the selection; nothing is stored here.
 */
import { Check, Plus, Settings2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { Popover } from '../../components/ui'

export interface PickerOption {
  id: string
  label: string
  /** A quiet second text: an account's firm, an alias. Searched too. */
  hint?: string
  /** How many entries use it: the most used lead the list. */
  used?: number
}

export interface PickerProps {
  anchor: HTMLElement | null
  open: boolean
  onClose: () => void
  /** What is being picked, for the popover's name and the search box: "Setup". */
  label: string
  options: readonly PickerOption[]
  selected: readonly string[]
  multi?: boolean
  onChange: (ids: string[]) => void
  onAdd?: (name: string) => void
  onEditList?: () => void
  /** How many most-used rows lead the list. */
  lead?: number
}

/** Most used first (the first `lead` of them), then everything else as given. */
export function orderOptions(options: readonly PickerOption[], lead: number): PickerOption[] {
  const most = options
    .filter((option) => (option.used ?? 0) > 0)
    .sort((a, b) => (b.used ?? 0) - (a.used ?? 0))
    .slice(0, lead)
  const leading = new Set(most.map((option) => option.id))
  return [...most, ...options.filter((option) => !leading.has(option.id))]
}

/** A press on a row leaves the keyboard where it is. */
const keepKeyboard = (event: ReactMouseEvent): void => event.preventDefault()

type Row = { kind: 'option'; option: PickerOption } | { kind: 'add'; name: string } | { kind: 'edit' }

export function Picker({ anchor, open, onClose, label, options, selected, multi = false, onChange, onAdd, onEditList, lead = 6 }: PickerProps) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
    }
  }, [open])

  const rows = useMemo((): Row[] => {
    const typed = query.trim()
    const needle = typed.toLowerCase()
    const ordered = orderOptions(options, lead)
    const matching = needle ? ordered.filter((option) => option.label.toLowerCase().includes(needle) || (option.hint ?? '').toLowerCase().includes(needle)) : ordered
    const out: Row[] = matching.map((option) => ({ kind: 'option', option }))
    if (onAdd && typed && !options.some((option) => option.label.toLowerCase() === needle)) out.push({ kind: 'add', name: typed })
    if (onEditList) out.push({ kind: 'edit' })
    return out
  }, [options, query, lead, onAdd, onEditList])

  const index = Math.min(active, Math.max(0, rows.length - 1))

  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const take = (row: Row | undefined): void => {
    if (!row) return
    if (row.kind === 'add') {
      onAdd?.(row.name)
      if (multi) setQuery('')
      else onClose()
    } else if (row.kind === 'edit') {
      onClose()
      onEditList?.()
    } else if (multi) {
      onChange(selected.includes(row.option.id) ? selected.filter((id) => id !== row.option.id) : [...selected, row.option.id])
    } else {
      onChange(selected.includes(row.option.id) ? [] : [row.option.id])
      onClose()
      anchor?.focus()
    }
  }

  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive(rows.length === 0 ? 0 : (index + 1) % rows.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive(rows.length === 0 ? 0 : (index - 1 + rows.length) % rows.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      take(rows[index])
    }
  }

  return (
    <Popover anchor={anchor} open={open} onClose={onClose} label={label} className="picker">
      <input
        className="picker-search"
        type="text"
        data-autofocus
        value={query}
        placeholder={label}
        aria-label={`${label}: type to narrow the list`}
        autoComplete="off"
        spellCheck={false}
        maxLength={80}
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
        }}
        onKeyDown={onKeyDown}
      />
      <div ref={list} className="picker-list" role="listbox" aria-label={label} aria-multiselectable={multi || undefined}>
        {rows.map((row, at) => {
          const isActive = at === index
          if (row.kind === 'option') {
            const chosen = selected.includes(row.option.id)
            return (
              <button
                key={row.option.id}
                type="button"
                role="option"
                aria-selected={chosen}
                tabIndex={-1}
                className={`picker-row${isActive ? ' is-active' : ''}`}
                data-active={isActive}
                onMouseDown={keepKeyboard}
                onMouseMove={() => setActive(at)}
                onClick={() => take(row)}
              >
                <span className="picker-check">{chosen ? <Check size={13} aria-hidden="true" /> : null}</span>
                <span className="picker-label">{row.option.label}</span>
                {row.option.hint ? <span className="picker-hint">{row.option.hint}</span> : null}
              </button>
            )
          }
          return (
            <button
              key={row.kind}
              type="button"
              tabIndex={-1}
              className={`picker-row is-action${isActive ? ' is-active' : ''}`}
              data-active={isActive}
              onMouseDown={keepKeyboard}
              onMouseMove={() => setActive(at)}
              onClick={() => take(row)}
            >
              <span className="picker-check">{row.kind === 'add' ? <Plus size={13} aria-hidden="true" /> : <Settings2 size={13} aria-hidden="true" />}</span>
              <span className="picker-label">{row.kind === 'add' ? `Add “${row.name}”` : 'Edit list…'}</span>
            </button>
          )
        })}
        {rows.length === 0 ? <div className="picker-none">Nothing by that name</div> : null}
      </div>
    </Popover>
  )
}
