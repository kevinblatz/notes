/**
 * Text fields for the journal's numbers. Each is an ordinary text input (no spinner, no mask)
 * read by the shared parsers, as the risk calculator's fields are: he types "6104.25", "942",
 * "1,250" or "3" and it is taken as written.
 *
 *   Enter or leaving the field   commits: `onCommit(value)` with the parsed value, or null when
 *                                the field was emptied. Text that cannot be read is not
 *                                committed: the field keeps it, marked, with a plain hint.
 *                                A look at the chart is not leaving it (lib/leaving.ts).
 *   Escape                       while the field holds an edit: puts back what was there and gives the
 *                                edit up (`onCancel`); the page or popover around it stays open.
 *
 * Values are integers: prices in hundredths, times in minutes after midnight, money in cents.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { parseDecimal, parseDollars } from '@shared/risk'
import { plainMinus } from '@shared/trades/minus'
import { parseClock } from '@shared/trades/time'
import { useEscape } from '../../lib/escape'
import { useLeaving } from '../../lib/leaving'
import { clock, MINUS, price } from '../format'

interface FieldProps<T> {
  value: T | null
  onCommit: (value: T | null) => void
  onCancel?: () => void
  label: string
  placeholder?: string
  autoFocus?: boolean
  className?: string
  testId?: string
}

interface Kind<T> {
  parse: (text: string) => T | null
  show: (value: T) => string
  hint: string
  inputMode: 'decimal' | 'numeric' | 'text'
}

function Field<T>({ kind, value, onCommit, onCancel, label, placeholder, autoFocus, className, testId }: FieldProps<T> & { kind: Kind<T> }) {
  const shown = value === null ? '' : kind.show(value)
  const [text, setText] = useState(shown)
  const [unread, setUnread] = useState(false)
  const [focused, setFocused] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  // Escape closes one thing: while this field holds an edit, that is the edit.
  useEscape(focused && text.trim() !== shown, () => {
    setText(shown)
    setUnread(false)
    onCancel?.()
  })

  // The value changed from outside (undo, a new reading): show it, unless he is typing here.
  useEffect(() => {
    if (document.activeElement !== input.current) setText(shown)
  }, [shown])

  useEffect(() => {
    if (!autoFocus) return
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }, [autoFocus])

  const commit = (): void => {
    const typed = text.trim()
    if (typed === shown) {
      setUnread(false)
      return
    }
    if (typed === '') {
      setUnread(false)
      onCommit(null)
      return
    }
    const parsed = kind.parse(typed)
    if (parsed === null) {
      setUnread(true)
      return
    }
    setUnread(false)
    setText(kind.show(parsed))
    onCommit(parsed)
  }

  const leaving = useLeaving(input, () => {
    setFocused(false)
    commit()
  })

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
    }
  }

  return (
    <span className={`trade-field${unread ? ' is-unread' : ''}${className ? ` ${className}` : ''}`}>
      <input
        ref={input}
        type="text"
        inputMode={kind.inputMode}
        autoComplete="off"
        spellCheck={false}
        value={text}
        placeholder={placeholder}
        aria-label={label}
        aria-invalid={unread || undefined}
        maxLength={24}
        onChange={(event) => {
          setText(event.target.value)
          if (unread) setUnread(false)
        }}
        onFocus={() => {
          setFocused(true)
          leaving.onFocus()
        }}
        onBlur={leaving.onBlur}
        onKeyDown={onKeyDown}
        data-testid={testId}
      />
      {unread ? (
        <span className="trade-field-hint" role="status">
          {kind.hint}
        </span>
      ) : null}
    </span>
  )
}

const PRICE: Kind<number> = { parse: (text) => parseDecimal(text, 2), show: price, hint: 'A price, like 6104.25', inputMode: 'decimal' }
const CLOCK: Kind<number> = { parse: parseClock, show: clock, hint: 'A time, like 9:42 or 942', inputMode: 'text' }

/** Money may be a loss: a leading minus (either kind) or brackets are read, then the amount as the risk panel reads dollars. */
function parseSignedDollars(text: string): number | null {
  const trimmed = plainMinus(text).trim()
  const bracketed = /^\(.*\)$/.test(trimmed)
  const negative = bracketed || /^[-−]/.test(trimmed)
  const cents = parseDollars(trimmed.replace(/^\(|\)$/g, '').replace(/^[-+−]\s*/, ''))
  return cents === null ? null : negative ? -cents : cents
}

function showDollars(cents: number): string {
  const text = (Math.abs(cents) / 100).toFixed(cents % 100 === 0 ? 0 : 2)
  return `${cents < 0 ? MINUS : ''}${text}`
}

const MONEY: Kind<number> = { parse: parseSignedDollars, show: showDollars, hint: 'An amount, like 450 or -150', inputMode: 'text' }

function wholeKind(max: number): Kind<number> {
  return {
    parse: (text) => {
      const value = /^\d{1,9}$/.test(text.trim()) ? Number(text.trim()) : null
      return value === null || value > max ? null : value
    },
    show: String,
    hint: 'A whole number',
    inputMode: 'numeric'
  }
}

/** A price in hundredths of a point ("6104.25" is 610425). */
export function PriceField(props: FieldProps<number>) {
  return <Field kind={PRICE} {...props} />
}

/** A time of day on the journal's clock, in minutes after midnight ("942", "9:42", "2:30 pm"). */
export function ClockField(props: FieldProps<number>) {
  return <Field kind={CLOCK} {...props} />
}

/** Money in cents; may be negative ("-150", "(150)"). */
export function MoneyField(props: FieldProps<number>) {
  return <Field kind={MONEY} {...props} />
}

/** A whole number from 0 to `max` (contracts, a count of trades). */
export function WholeField({ max = 100_000, ...props }: FieldProps<number> & { max?: number }) {
  const kind = useMemo(() => wholeKind(max), [max])
  return <Field kind={kind} {...props} />
}
