/**
 * When is he done with a field? Not when the window went behind another (he is reading the price
 * off the chart) or was hidden, and not when a strip opened over the page by a hotkey has the
 * keyboard for a moment (the quick note, the risk calculator, the trade box): the field is still
 * his, half typed, and the keyboard comes back to it. Everything else is leaving it for good, and
 * then it stores what it holds. So is quitting the app, and so is the page being replaced while he
 * was away.
 */
import { useEffect, useRef, type FocusEvent, type RefObject } from 'react'

/** The strips the hotkeys open (components/HotkeyPanels.tsx). */
const STRIP = '[data-strip]'

export function leftForGood(event: { currentTarget: EventTarget | null; relatedTarget: EventTarget | null }): boolean {
  if (!document.hasFocus()) return false
  const to = event.relatedTarget
  const strip = to instanceof Element ? to.closest(STRIP) : null
  // From one field of a strip to the next is leaving it like anywhere else.
  return strip === null || (event.currentTarget instanceof Node && strip.contains(event.currentTarget))
}

const open = new Set<() => void>()

/** The app is about to quit: every field he is still in stores what it holds, as if he had left it. */
export function finishOpenFields(): void {
  for (const finish of [...open]) finish()
}

/** The handlers of a field that stores what it holds (`done`) once he leaves it for good. */
export function useLeaving(field: RefObject<HTMLElement | null>, done: () => void): { onFocus: () => void; onBlur: (event: FocusEvent) => void } {
  const latest = useRef(done)
  latest.current = done
  /** He left without being done, and has not been back. */
  const away = useRef(false)
  useEffect(() => {
    const finish = (): void => {
      if (!away.current && (field.current === null || document.activeElement !== field.current)) return
      away.current = false
      latest.current()
    }
    open.add(finish)
    return () => {
      open.delete(finish)
      if (!away.current) return
      away.current = false
      latest.current()
    }
  }, [field])
  return {
    onFocus: () => {
      away.current = false
    },
    onBlur: (event) => {
      away.current = !leftForGood(event)
      if (!away.current) latest.current()
    }
  }
}
