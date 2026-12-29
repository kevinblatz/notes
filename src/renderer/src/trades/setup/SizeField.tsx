/**
 * An account's size, written the way traders say it: "50k", "150K", "$50,000". Saved on Enter or
 * on leaving the box; emptied, it is "no size". Text that cannot be read stays in the box with a
 * plain hint and is not saved, as the journal's number fields do.
 */
import { useEffect, useRef, useState } from 'react'
import { useLeaving } from '../../lib/leaving'
import { parseSize, sizeText } from './model'

export function SizeField({ value, onCommit, label, testId }: { value: number | null; onCommit: (cents: number | null) => void; label: string; testId?: string }) {
  const shown = sizeText(value)
  const input = useRef<HTMLInputElement>(null)
  const [unread, setUnread] = useState(false)

  useEffect(() => {
    const element = input.current
    if (element && document.activeElement !== element) element.value = shown
  }, [shown])

  const commit = (element: HTMLInputElement): void => {
    const typed = element.value.trim()
    if (typed === shown) {
      setUnread(false)
      return
    }
    if (typed === '') {
      setUnread(false)
      onCommit(null)
      return
    }
    const cents = parseSize(typed)
    if (cents === null) {
      setUnread(true)
      return
    }
    setUnread(false)
    element.value = sizeText(cents)
    onCommit(cents)
  }
  const leaving = useLeaving(input, () => input.current && commit(input.current))

  return (
    <span className={`setup-size${unread ? ' is-unread' : ''}`}>
      <input
        ref={input}
        type="text"
        inputMode="text"
        className="setup-input num"
        defaultValue={shown}
        placeholder="Size"
        aria-label={label}
        aria-invalid={unread || undefined}
        maxLength={16}
        autoComplete="off"
        spellCheck={false}
        data-testid={testId}
        onInput={() => unread && setUnread(false)}
        {...leaving}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.key !== 'Enter') return
          event.preventDefault()
          commit(event.currentTarget)
        }}
      />
      {unread ? (
        <span className="setup-field-hint" role="status">
          A size, like 50k
        </span>
      ) : null}
    </span>
  )
}
