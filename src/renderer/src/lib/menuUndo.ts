/**
 * Undo and Redo of the Mac's menu bar. They are the keys, pressed where the keyboard is: whatever
 * takes ⌘Z there (the note, the drawing, the journal, the board) takes this, and only where nothing
 * does is it the field's own undo.
 */
import { MAC } from './platform'

export function undoFromMenu(command: 'undo' | 'redo'): void {
  const press = new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: MAC, ctrlKey: !MAC, shiftKey: command === 'redo', bubbles: true, cancelable: true })
  if ((document.activeElement ?? document.body).dispatchEvent(press)) document.execCommand(command)
}
