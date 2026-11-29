/**
 * The small pieces every section of Journal setup is made of: a text box that saves itself, a
 * folded list for what is archived, the "are you sure" of a reset, a size stepper, the colour dot.
 */
import { ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { ACCOUNT_COLORS, ACCOUNT_KINDS, type AccountColor, type AccountKind } from '@shared/trades/types'
import { MenuList, Popover } from '../../components/ui'
import { WholeField } from '../ui/fields'
import { aliasText, COLOR_NAMES, KIND_NAMES, splitAliases } from './model'

/** How long a pause in typing is before the words are saved (leaving the box saves at once). */
const PAUSE_MS = 700

export interface SetupTextProps {
  value: string
  /** Called with the text as typed (the caller cleans it); not called while it equals what was last committed. */
  onCommit: (text: string) => void
  label: string
  placeholder?: string
  maxLength?: number
  /** An empty box gives the value back instead of committing (a name cannot be nothing). */
  required?: boolean
  /** What the box shows once he leaves it ("fvg ,  gap" becomes "fvg, gap"). */
  tidy?: (text: string) => string
  className?: string
  testId?: string
  autoFocus?: boolean
  onEnter?: () => void
  /** After leaving the box (its words committed), with what it holds. */
  onLeave?: (text: string) => void
  title?: string
  id?: string
}

/**
 * A text box that saves as he types (after a short pause, on leaving it, on Enter, and when the
 * sheet closes). It is uncontrolled: typing never re-renders the list around it, and Ctrl+Z
 * inside it is the box's own undo. A value changed from outside shows once he is not typing here.
 */
export function SetupText({ value, onCommit, label, placeholder, maxLength = 80, required, tidy, className, testId, autoFocus, onEnter, onLeave, title, id }: SetupTextProps) {
  const input = useRef<HTMLInputElement>(null)
  const committed = useRef(value)
  const latest = useRef({ onCommit, required, value })
  latest.current = { onCommit, required, value }
  const timer = useRef<number | null>(null)

  const commit = (element: HTMLInputElement | null): void => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    if (!element) return
    const text = element.value
    if (latest.current.required && text.trim() === '') return
    if (text === committed.current) return
    committed.current = text
    latest.current.onCommit(text)
  }

  useEffect(() => {
    committed.current = value
    const element = input.current
    if (element && document.activeElement !== element && element.value !== value) element.value = value
  }, [value])

  useEffect(() => {
    const element = input.current
    if (autoFocus) {
      element?.focus({ preventScroll: false })
      element?.select()
    }
    // Closing the sheet mid-word still keeps the word.
    return () => commit(element)
  }, [])

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || event.key !== 'Enter') return
    event.preventDefault()
    commit(event.currentTarget)
    onEnter?.()
  }

  return (
    <input
      ref={input}
      id={id}
      type="text"
      className={`setup-input${className ? ` ${className}` : ''}`}
      defaultValue={value}
      aria-label={label}
      title={title}
      placeholder={placeholder}
      maxLength={maxLength}
      autoComplete="off"
      spellCheck={false}
      data-testid={testId}
      onInput={(event) => {
        const element = event.currentTarget
        if (timer.current !== null) window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => commit(element), PAUSE_MS)
      }}
      onBlur={(event) => {
        const element = event.currentTarget
        if (latest.current.required && element.value.trim() === '') element.value = latest.current.value
        commit(element)
        if (tidy) element.value = tidy(element.value)
        onLeave?.(element.value)
      }}
      onKeyDown={onKeyDown}
    />
  )
}

export interface AliasFieldProps {
  aliases: readonly string[]
  /** The item's own name (it always counts, so it is never kept as another word). */
  name: string
  /** Who the words are for, in the field's accessible name ("Also written as, for FVG"). */
  forName: string
  testId: string
  onCommit: (aliases: string[]) => void
  /** The quiet link shown while there are none. */
  more?: string
  placeholder?: string
}

/**
 * "Also written as": the other words the reader knows an item by. With some, they show as a dim
 * line of words that saves itself; with none, only a small "+ other spellings" link, so a list
 * of empty ones does not read as a form to fill in. The link opens the box with the caret in
 * it; leaving it empty folds it back to the link.
 */
export function AliasField({ aliases, name, forName, testId, onCommit, more = '+ other spellings', placeholder = 'Also written as' }: AliasFieldProps) {
  const [open, setOpen] = useState(false)
  if (aliases.length === 0 && !open) {
    return (
      <button type="button" className="link-button setup-aliases-open" aria-label={`Other spellings for ${forName}`} data-testid={`${testId}-open`} onClick={() => setOpen(true)}>
        {more}
      </button>
    )
  }
  return (
    <SetupText
      className="setup-aliases"
      value={aliasText(aliases)}
      label={`Also written as, for ${forName}`}
      title="Also written as"
      placeholder={placeholder}
      maxLength={2000}
      autoFocus={open && aliases.length === 0}
      tidy={(text) => aliasText(splitAliases(text, name))}
      testId={testId}
      onCommit={(text) => onCommit(splitAliases(text, name))}
      onLeave={(text) => setOpen(text.trim() !== '')}
    />
  )
}

/** A section's heading and its one or two lines of what it is for. */
export function SectionHead({ title, children, id }: { title: string; children?: ReactNode; id: string }) {
  return (
    <header className="setup-head">
      <h2 id={id}>{title}</h2>
      {children ? <p className="setup-help">{children}</p> : null}
    </header>
  )
}

/** What is archived: folded away at the bottom, opened with one click. */
export function Fold({ label, count, children, testId }: { label: string; count: number; children: ReactNode; testId?: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  if (count === 0) return null
  return (
    <div className={`setup-fold${open ? ' is-open' : ''}`} data-testid={testId}>
      <button type="button" className="setup-fold-button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <ChevronRight size={14} aria-hidden="true" className="setup-fold-chevron" />
        <span>{label}</span>
        <span className="num setup-fold-count">{count}</span>
      </button>
      {open ? (
        <div id={id} className="setup-fold-body">
          {children}
        </div>
      ) : null}
    </div>
  )
}

/** "Reset to the starting …": asks first, in a line, with what it does and does not do. */
export function ResetLine({ label, question, onReset, disabled, testId }: { label: string; question: string; onReset: () => void; disabled?: boolean; testId?: string }) {
  const [asking, setAsking] = useState(false)
  const yes = useRef<HTMLButtonElement>(null)
  const ask = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (asking) yes.current?.focus()
  }, [asking])
  if (!asking) {
    return (
      <div className="setup-reset" data-testid={testId}>
        <button ref={ask} type="button" className="ghost-button setup-quiet-button" disabled={disabled} onClick={() => setAsking(true)}>
          {label}
        </button>
      </div>
    )
  }
  const done = (): void => {
    setAsking(false)
    window.setTimeout(() => ask.current?.focus(), 0)
  }
  return (
    <div className="setup-reset is-asking" role="group" aria-label={label} data-testid={testId}>
      <p>{question}</p>
      <div className="setup-reset-actions">
        <button
          ref={yes}
          type="button"
          className="small-button"
          onClick={() => {
            onReset()
            done()
          }}
        >
          Put it back
        </button>
        <button type="button" className="ghost-button setup-quiet-button" onClick={done}>
          Keep mine
        </button>
      </div>
    </div>
  )
}

/** A size: − [n] +. Empty means "the entry's size"; − from 1 empties it. */
export function SizeStepper({ value, onChange, label, testId }: { value: number | null; onChange: (next: number | null) => void; label: string; testId?: string }) {
  return (
    <span className="setup-stepper" role="group" aria-label={label} data-testid={testId}>
      <button type="button" className="icon-button" aria-label={`Fewer: ${label}`} disabled={value === null} onClick={() => onChange(value === null || value <= 1 ? null : value - 1)}>
        <Minus size={13} aria-hidden="true" />
      </button>
      <WholeField value={value} onCommit={(next) => onChange(next === null || next < 1 ? null : next)} label={label} placeholder="entry’s" className="setup-stepper-field" max={100_000} />
      <button type="button" className="icon-button" aria-label={`More: ${label}`} onClick={() => onChange(value === null ? 1 : value + 1)}>
        <Plus size={13} aria-hidden="true" />
      </button>
    </span>
  )
}

/** An account's dot as a button; it opens the six colours. */
export function ColorButton({ color, onChange, name }: { color: AccountColor; onChange: (next: AccountColor) => void; name: string }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const close = (): void => setOpen(false)
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const radios = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
    const at = radios.indexOf(document.activeElement as HTMLButtonElement)
    radios[(at + step + radios.length) % radios.length]?.focus()
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className="setup-color"
        aria-label={`Colour of ${name}: ${COLOR_NAMES[color]}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Colour"
        onClick={() => setOpen(!open)}
        data-testid="setup-account-color"
      >
        <span className={`account-dot is-${color}`} aria-hidden="true" />
      </button>
      <Popover anchor={button.current} open={open} onClose={close} label={`Colour of ${name}`} className="setup-colors">
        <div role="radiogroup" aria-label={`Colour of ${name}`} className="setup-color-row" onKeyDown={onKeyDown}>
          {ACCOUNT_COLORS.map((each) => (
            <button
              key={each}
              type="button"
              role="radio"
              aria-checked={each === color}
              aria-label={COLOR_NAMES[each]}
              title={COLOR_NAMES[each]}
              className={`setup-color-choice${each === color ? ' is-chosen' : ''}`}
              data-autofocus={each === color ? '' : undefined}
              onClick={() => {
                onChange(each)
                close()
                button.current?.focus()
              }}
            >
              <span className={`account-dot is-${each}`} aria-hidden="true" />
            </button>
          ))}
        </div>
      </Popover>
    </>
  )
}

export interface MenuSelectProps<T extends string | number> {
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (next: T) => void
  /** The button's accessible name; it reads "label: chosen". */
  label: string
  testId?: string
  id?: string
  className?: string
}

/**
 * One of a few choices, drawn like the app's other menus (the Log's "Group: Day ▾"): a quiet
 * button naming what is chosen, and a menu with a tick on it. The keyboard lands on the chosen
 * one; Esc closes and gives the keyboard back to the button.
 */
export function MenuSelect<T extends string | number>({ value, options, onChange, label, testId, id, className }: MenuSelectProps<T>) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useId()
  const chosen = options.find((option) => option.value === value)
  useEffect(() => {
    if (open) document.querySelector<HTMLElement>(`[data-menu="${CSS.escape(menu)}"] [aria-checked="true"]`)?.focus({ preventScroll: true })
  }, [open, menu])
  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        className={`setup-menu-button${className ? ` ${className}` : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: ${chosen?.label ?? ''}`}
        data-testid={testId}
        data-value={String(value)}
        onClick={() => setOpen(!open)}
      >
        <span className="setup-menu-text">{chosen?.label ?? ''}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <Popover anchor={button.current} open={open} onClose={() => setOpen(false)} role="menu" label={label} className="setup-menu">
        <div data-menu={menu}>
          <MenuList
            entries={options.map((option) => ({
              label: option.label,
              checked: option.value === value,
              onSelect: () => {
                if (option.value !== value) onChange(option.value)
                button.current?.focus()
              }
            }))}
            onDone={() => setOpen(false)}
          />
        </div>
      </Popover>
    </>
  )
}

const KIND_OPTIONS = ACCOUNT_KINDS.map((kind) => ({ value: kind, label: KIND_NAMES[kind] }))

export function KindSelect({ value, onChange, label, testId }: { value: AccountKind; onChange: (next: AccountKind) => void; label: string; testId?: string }) {
  return <MenuSelect value={value} options={KIND_OPTIONS} onChange={onChange} label={label} testId={testId} className="setup-kind" />
}

/** The input and button at the bottom of a list: type a name, Enter (or Add) puts it in. */
export function AddLine({ label, placeholder, onAdd, testId, maxLength = 80 }: { label: string; placeholder: string; onAdd: (text: string) => boolean | void; testId?: string; maxLength?: number }) {
  const input = useRef<HTMLInputElement>(null)
  const add = (): void => {
    const element = input.current
    if (!element || element.value.trim() === '') return
    if (onAdd(element.value) !== false) element.value = ''
    element.focus()
  }
  return (
    <div className="setup-add" data-testid={testId}>
      <input
        ref={input}
        type="text"
        className="setup-input"
        aria-label={label}
        placeholder={placeholder}
        maxLength={maxLength}
        autoComplete="off"
        spellCheck={false}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.key !== 'Enter') return
          event.preventDefault()
          add()
        }}
      />
      <button type="button" className="small-button" onClick={add}>
        <Plus size={13} aria-hidden="true" />
        Add
      </button>
    </div>
  )
}
