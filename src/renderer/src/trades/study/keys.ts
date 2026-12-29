/**
 * The keys of a page of this package (the player, side by side): read on the window while the
 * page is the only thing open, and never while he types or while a control that has arrow keys
 * of its own (role tabs, a menu, a list) holds the keyboard.
 */
import { useEffect, useRef, type RefObject } from 'react'
import { overlayDepth } from '../../lib/escape'

/** A key pressed here belongs to the text he is typing, not to the page. */
export function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element || !element.tagName) return false
  return element.isContentEditable || element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT'
}

/** Places where ← and → already mean something of their own. */
const OWN_ARROWS = '[role="tablist"], [role="menu"], [role="listbox"]'

/** True when an arrow key pressed on `target` is the control's own. */
export function arrowsAreOwn(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(OWN_ARROWS) !== null
}

/**
 * Calls `onKey` for a plain key (no Ctrl, Alt or Meta) pressed inside the page whose root is
 * `root`, when nothing is open above the page and he is not typing. `onKey` returns true when it
 * used the key (the browser's own action is then stopped).
 */
export function usePageKeys(root: RefObject<HTMLElement | null>, onKey: (event: KeyboardEvent) => boolean): void {
  const latest = useRef(onKey)
  latest.current = onKey
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
      const layer = root.current?.closest('.trades-page')
      if (!layer || !(event.target instanceof Node) || !layer.contains(event.target)) return
      if (isTyping(event.target) || overlayDepth() !== 1) return
      if (latest.current(event)) event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [root])
}
