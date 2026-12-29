/**
 * In an open note, what he types belongs in the note. After a control is done (a tag added or
 * taken off, a button clicked, a menu or a sheet closed) nothing may have the keyboard, or a
 * button he clicked with the mouse still has it: the next letter then goes into the text, where
 * the caret was. A button he reached with Tab keeps its keys, and so does every box.
 */
import type { Editor } from '@tiptap/core'
import { useEffect, useRef } from 'react'

/** Keys that write or change words; every other key is left alone. */
function writes(event: KeyboardEvent): boolean {
  if (event.altKey) return false
  if (event.ctrlKey || event.metaKey) return !event.shiftKey && ['v', 'z', 'y'].includes(event.key.toLowerCase())
  return event.key.length === 1 || event.key === 'Enter' || event.key === 'Backspace' || event.key === 'Delete'
}

/** `busy`: something else is in front (another tab, a menu, the drawing sheet), and the keys are its own. */
export function useKeyboardHome(editor: Editor, busy: () => boolean): void {
  const busyNow = useRef(busy)
  busyNow.current = busy
  useEffect(() => {
    /** The pointer was used last, not Tab: the button that has the keyboard was clicked, not chosen. */
    let clicked = false
    const onPointerDown = (): void => {
      clicked = true
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Tab') clicked = false
      if (event.isComposing || !writes(event) || busyNow.current() || editor.isDestroyed) return
      const held = document.activeElement
      if (held && held !== document.body && !(clicked && held instanceof HTMLButtonElement)) return
      editor.view.focus()
      // A letter, and what is pasted, follow the keyboard there; a key the editor itself acts on is handed to it.
      if (event.key.length === 1 && !((event.ctrlKey || event.metaKey) && event.key.toLowerCase() !== 'v')) return
      event.preventDefault()
      event.stopPropagation()
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: event.key, code: event.code, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, bubbles: true, cancelable: true }))
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [editor])
}
