/**
 * Autocorrect while he types in a note. A word finished by a space, a mark of punctuation or
 * Enter is fixed when the checker is certain (Speller.sureFix): teh -> the, dont -> don't, fvg
 * -> FVG, london -> London, displacment -> displacement. The key goes in first and the fix is an
 * undo step of its own, so Ctrl+Z takes back the fix alone; the fixed word glows for a moment.
 * Backspace right after puts back what he typed (the space stays), and so does Ctrl+Z right
 * after; either way the word goes into his dictionary and is never corrected again.
 *
 * Nothing is fixed while the switch in Settings is off, in a link, in code, or (until the word
 * list is in) beyond the fixed lists, a lone i and trading terms.
 */
import { Extension, InputRule, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration } from '@tiptap/pm/view'
import { finishesWord, fixAsTyped, type TypedFix } from '@shared/spelling'
import { getSpeller } from '../../lib/spelling'
import { getState } from '../../state/store'
import { addToDictionary } from '../editMenu'
import { blockText, flashKey, FLASH_MS } from './spelling'

/** Marks the transaction that fixed a word, with the fix: what was typed starts at the same place. */
const fixedKey = new PluginKey('autocorrect')

function reducedMotion(): boolean {
  return document.documentElement.dataset.motion === 'reduce'
}

/**
 * The fix for the word finished at `pos`: the key typed there takes `width` characters (a
 * space, a comma), or none (Enter, at the caret). Positions are the document's.
 */
function fixAt(state: EditorState, pos: number, width: number): TypedFix | null {
  if (!getState().prefs.autocorrect) return null
  const $pos = state.doc.resolve(pos)
  const block = $pos.parent
  if (!block.isTextblock || block.type.spec.code) return null
  const start = $pos.start()
  const { text, locked } = blockText(block)
  const at = pos - start
  const found = fixAsTyped(text.slice(0, at), text.slice(at + width), getSpeller(), locked)
  return found ? { ...found, from: start + found.from, to: start + found.to } : null
}

/** Put the fix into `tr`, marked for Backspace and Ctrl+Z, glowing unless motion is reduced. */
function applyFix(tr: Transaction, fix: TypedFix): Transaction {
  tr.insertText(fix.fix, fix.from, fix.to)
  tr.setMeta(fixedKey, fix)
  if (!reducedMotion()) tr.setMeta(flashKey, [Decoration.inline(fix.from, fix.from + fix.fix.length, { class: 'organize-flash' })])
  return tr
}

export function autocorrectExtension() {
  /** The last fix, while the next change may still be its undoing (Backspace or Ctrl+Z right after). */
  let last: TypedFix | null = null
  let flashTimer: number | null = null

  /** The glow fades in FLASH_MS; then its decoration goes, so nothing is left running. */
  const endFlash = (editor: Editor): void => {
    if (reducedMotion()) return
    if (flashTimer !== null) window.clearTimeout(flashTimer)
    flashTimer = window.setTimeout(() => {
      flashTimer = null
      if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(flashKey, 'clear').setMeta('addToHistory', false))
    }, FLASH_MS + 60)
  }

  return Extension.create({
    name: 'autocorrect',
    // Its Enter goes before the lists' and paragraphs' own, which it lets run after it.
    priority: 1000,

    addInputRules() {
      const editor = this.editor
      return [
        new InputRule({
          // Only the key typed is matched: the word before it is read from the document. Enter
          // is never matched (a rule that matches Enter swallows it); it has its own key below.
          find: (text) => (finishesWord(text.slice(-1)) ? { index: text.length - 1, text: text.slice(-1) } : null),
          handler: ({ state, range }) => {
            const fix = fixAt(state, range.from, 1)
            if (!fix) return null
            applyFix(state.tr, fix)
            endFlash(editor)
          }
        })
      ]
    },

    addKeyboardShortcuts() {
      // Enter (or Shift+Enter) finishes the word too: the fix is its own undo step, and so is
      // the line break that follows, made by the paragraphs' and lists' own Enter.
      const finish = (): boolean => {
        const { state, view } = this.editor
        if (!state.selection.empty || view.composing) return false
        const fix = fixAt(state, state.selection.from, 0)
        if (!fix) return false
        view.dispatch(closeHistory(applyFix(state.tr, fix)))
        view.dispatch(closeHistory(view.state.tr))
        endFlash(this.editor)
        return false
      }
      return { Enter: finish, 'Shift-Enter': finish }
    },

    onTransaction({ transaction }) {
      const fixed = transaction.getMeta(fixedKey) as TypedFix | undefined
      if (fixed) {
        last = fixed
        return
      }
      if (!last || !(transaction.docChanged || transaction.selectionSet)) return
      const { from, word } = last
      last = null
      // Backspace (Tiptap's undoInputRule) or Ctrl+Z put back what he typed: he meant it.
      const { doc } = transaction
      if (transaction.docChanged && from + word.length <= doc.content.size && doc.textBetween(from, from + word.length) === word) queueMicrotask(() => addToDictionary(word))
    },

    onDestroy() {
      if (flashTimer !== null) window.clearTimeout(flashTimer)
    }
  })
}
