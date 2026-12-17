/**
 * The small menu behind a day: Today, Yesterday (the trading day before), or a date he picks.
 * Used by the box's quiet line and by the fact sheet's Day chip. The caller owns the anchor,
 * `open` and what choosing does.
 */
import { useEffect, useRef, useState } from 'react'
import { addDays, isDayKey, weekdayOf } from '@shared/trades/time'
import type { DayKey } from '@shared/trades/types'
import { MenuList, Popover } from '../../components/ui'
import { day as dayText } from '../format'

/** The trading day before: Friday when today is Monday. */
export function tradingDayBefore(today: DayKey): DayKey {
  let key = addDays(today, -1)
  while (weekdayOf(key) === 0 || weekdayOf(key) === 6) key = addDays(key, -1)
  return key
}

export interface DayMenuProps {
  anchor: HTMLElement | null
  open: boolean
  onClose: () => void
  value: DayKey
  today: DayKey
  onPick: (day: DayKey) => void
}

export function DayMenu({ anchor, open, onClose, value, today, onPick }: DayMenuProps) {
  const [picking, setPicking] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const yesterday = tradingDayBefore(today)

  useEffect(() => {
    if (!open) setPicking(false)
  }, [open])
  useEffect(() => {
    if (picking) input.current?.focus({ preventScroll: true })
  }, [picking])

  const close = (): void => {
    onClose()
    anchor?.focus({ preventScroll: true })
  }
  const pick = (key: DayKey): void => {
    onPick(key)
    close()
  }
  const commit = (): void => {
    const typed = input.current?.value ?? ''
    if (isDayKey(typed)) pick(typed)
  }

  return (
    <Popover anchor={anchor} open={open} onClose={onClose} align="end" role={picking ? 'dialog' : 'menu'} label="Day" className={picking ? 'fact-editor' : undefined}>
      {picking ? (
        <div
          className="fact-editor-body"
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            commit()
          }}
        >
          <label className="fact-editor-label" htmlFor="day-menu-date">
            Day
          </label>
          <input ref={input} id="day-menu-date" className="fact-date" type="date" defaultValue={value} max={addDays(today, 7)} data-testid="day-date" />
          <button type="button" className="small-button" onClick={commit}>
            Set
          </button>
        </div>
      ) : (
        <MenuList
          onDone={() => undefined}
          entries={[
            { label: 'Today', hint: dayText(today, today), checked: value === today, onSelect: () => pick(today) },
            { label: 'Yesterday', hint: dayText(yesterday, today), checked: value === yesterday, onSelect: () => pick(yesterday) },
            { label: 'Pick a date…', checked: value !== today && value !== yesterday, onSelect: () => setPicking(true) }
          ]}
        />
      )}
    </Popover>
  )
}
