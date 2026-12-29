/**
 * Autocorrect while he types in a note. A word finished by a space, a mark of punctuation or
 * Enter is fixed when the checker is certain (Speller.sureFix): teh -> the, dont -> don't, fvg
 * -> FVG, london -> London, displacment -> displacement. The key goes in first and the fix is an
 * undo step of its own, so Ctrl+Z takes back the fix alone; the fixed word glows for a moment.
 *
 * Words that come in several at once (dictated, or put in by a text expander) are fixed together,
 * as one undo step, and so are the words he typed before the word list was in, once it is.
 *
 * Backspace right after puts back what he typed (the space stays), and so does Ctrl+Z right
 * after; once he keeps that word (types on, leaves the note, Organize), it goes into his
 * dictionary and is never corrected again (editMenu's holdPutBack), unless it is one of the slips
 * on the fixed list: those stay as typed there and are fixed the next time. Backspace that was
 * meant for the space changes nothing: a mark typed next closes up to the fixed word
 * (`keyAfterPutBack`), and a word whose space he deleted too is fixed again. Deleting the word
 * (Backspace held down) teaches nothing, and Ctrl+Backspace right after a fix deletes the word, as
 * it does any other.
 *
 * Nothing is fixed while the switch in Settings is off, in a link, in code, or (until the word
 * list is in) beyond the fixed lists, a lone i and trading terms.
 */
import { Extension, InputRule, type Editor } from '@tiptap/core'
import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { finishesWord, fixAsTyped, fixesBetween, keyAfterPutBack, standsWhole, type TypedFix } from '@shared/spelling'
import { getSpeller, subscribeSpeller } from '../../lib/spelling'
import { MAC } from '../../lib/platform'
import { getState } from '../../state/store'
import { followPutBack, forgetPutBack, holdPutBack, keepPutBack } from '../editMenu'
import { KEEP_TIMES } from './entryTimes'
import { blockText, FLASH_MS } from './spelling'

/** Marks the transaction that fixed a word, with the fix: what was typed starts at the same place. */
const fixedKey = new PluginKey('autocorrect')
/** The glow on fixed words: autocorrect's own, so it never ends Organize's glow early, nor Organize its. */
const glowKey = new PluginKey<DecorationSet>('autocorrectGlow')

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

const glowOn = (from: number, text: string): Decoration => Decoration.inline(from, from + text.length, { class: 'organize-flash' })

/** Put the fix into `tr`, marked for Backspace and Ctrl+Z, glowing unless motion is reduced. */
function applyFix(tr: Transaction, fix: TypedFix): Transaction {
  tr.insertText(fix.fix, fix.from, fix.to)
  tr.setMeta(fixedKey, fix)
  if (!reducedMotion()) tr.setMeta(glowKey, [glowOn(fix.from, fix.fix)])
  return tr
}

/** A part of the document. */
interface Span {
  from: number
  to: number
}

/** What the finished words in some parts of the note should be, in document positions, first to last. */
function fixesIn(state: EditorState, spans: readonly Span[], stays: (fix: TypedFix) => boolean): TypedFix[] {
  const speller = getSpeller()
  const found = new Map<number, TypedFix>()
  const caret = state.selection.empty ? state.selection.from : -1
  for (const span of spans) {
    state.doc.nodesBetween(Math.max(0, span.from), Math.min(state.doc.content.size, span.to), (block, pos) => {
      if (!block.isTextblock) return true
      if (block.type.spec.code) return false
      const start = pos + 1
      const { text, locked } = blockText(block)
      for (const fix of fixesBetween(text, span.from - start, span.to - start, speller, caret !== start + text.length, locked)) {
        const placed = { ...fix, from: start + fix.from, to: start + fix.to }
        if (!stays(placed)) found.set(placed.from, placed)
      }
      return false
    })
  }
  return [...found.values()].sort((a, b) => a.from - b.from)
}

/** Several fixes as one step of their own. */
function applyFixes(tr: Transaction, fixes: readonly TypedFix[]): Transaction {
  const glows: Decoration[] = []
  let shift = 0
  for (const fix of fixes) {
    tr.insertText(fix.fix, fix.from + shift, fix.to + shift)
    glows.push(glowOn(fix.from + shift, fix.fix))
    shift += fix.fix.length - (fix.to - fix.from)
  }
  if (!reducedMotion()) tr.setMeta(glowKey, glows)
  return closeHistory(tr)
}

/** `word` still stands whole at document position `from`. */
function wholeAt(doc: PMNode, from: number, word: string): boolean {
  if (from > doc.content.size) return false
  const $from = doc.resolve(from)
  return $from.parent.isTextblock && standsWhole(blockText($from.parent).text, from - $from.start(), word)
}

/** Several words put in at once, not a key press: "swept the low then" from voice typing. */
const isPhrase = (text: string): boolean => text.length > 1 && /\p{L}/u.test(text) && [...text].some((char) => finishesWord(char))
/** Longer than anybody says or a text expander writes in one go: a script is not gone through. */
const MAX_SPAN = 20_000

export function autocorrectExtension() {
  /** The last fix, while the next change may still be its undoing (Backspace or Ctrl+Z right after). */
  let last: TypedFix | null = null
  /** The fix Backspace just took back, with its space still there: the next key may show it was meant for the space. */
  let taken: TypedFix | null = null
  /** Where he put a word back: it stays as typed there, whatever finishes it again. */
  let kept: Array<{ at: number; word: string }> = []
  /** The word he put back last, not settled yet (editMenu.tsx). */
  let held: { at: number; word: string } | null = null
  const settle = (deleting: boolean): void => {
    if (followPutBack(deleting) !== null && held) kept.push(held)
    if (!deleting) held = null
  }
  const stays = (fix: TypedFix): boolean => kept.some((place) => place.at === fix.from && place.word === fix.word)
  /** The last fix of several words at once, while Ctrl+Z may still take it back. */
  let several: TypedFix[] = []
  /** What was typed before the word list was in, gone through once it is. */
  let early: Span[] = []
  /** The note as it was when an input method (voice typing, Japanese) began a word. */
  let composedFrom: PMNode | null = null
  let flashTimer: number | null = null
  let stopWaiting: (() => void) | null = null

  /** The glow fades in FLASH_MS; then its decorations go, so nothing is left running. */
  const endFlash = (editor: Editor): void => {
    if (reducedMotion()) return
    if (flashTimer !== null) window.clearTimeout(flashTimer)
    flashTimer = window.setTimeout(() => {
      flashTimer = null
      if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(glowKey, 'clear').setMeta('addToHistory', false))
    }, FLASH_MS + 60)
  }

  /** Fix every finished word in some parts of the note, as one undo step. */
  const fixAll = (editor: Editor, spans: readonly Span[]): void => {
    if (editor.isDestroyed || editor.view.composing || !getState().prefs.autocorrect) return
    const near = spans.filter((span) => span.to - span.from <= MAX_SPAN)
    const fixes = near.length > 0 ? fixesIn(editor.state, near, stays) : []
    if (fixes.length === 0) return
    editor.view.dispatch(applyFixes(editor.state.tr, fixes))
    editor.view.dispatch(closeHistory(editor.state.tr))
    several = fixes
    endFlash(editor)
  }

  /** Remember what is typed while the word list is not in. Pasted text is not his typing. */
  const noteEarly = (transaction: Transaction): void => {
    early = early.map((span) => ({ from: transaction.mapping.map(span.from, -1), to: transaction.mapping.map(span.to, 1) })).filter((span) => span.to > span.from)
    if (getSpeller().ready || ['paste', 'drop'].includes(transaction.getMeta('uiEvent') as string) || isHistoryTransaction(transaction) || transaction.getMeta(KEEP_TIMES) === true) return
    transaction.mapping.maps.forEach((map, index) => {
      map.forEach((_oldFrom, _oldTo, newFrom, newTo) => {
        const rest = transaction.mapping.slice(index + 1)
        const [from, to] = [rest.map(newFrom, -1), rest.map(newTo, 1)]
        if (to <= from || early.some((span) => span.from <= from && to <= span.to)) return
        const touching = early.find((span) => from <= span.to && span.from <= to)
        if (touching) [touching.from, touching.to] = [Math.min(touching.from, from), Math.max(touching.to, to)]
        else early.push({ from, to })
      })
    })
  }

  const phrases = Extension.create({
    name: 'autocorrectPhrases',
    // Before every rule that reads one typed key.
    priority: 1001,
    addProseMirrorPlugins() {
      const editor = this.editor
      return [
        new Plugin({
          key: new PluginKey('autocorrectPhrases'),
          props: {
            handleTextInput: (view, from, to, text) => {
              if (view.composing || !isPhrase(text) || view.state.doc.resolve(from).parent.type.spec.code) return false
              settle(false)
              view.dispatch(view.state.tr.insertText(text, from, to).scrollIntoView())
              // The word before it too: "displacment" and then ", then up" from the expander.
              fixAll(editor, [{ from: from - 1, to: from + text.length }])
              return true
            },
            handleDOMEvents: {
              compositionstart: (view) => {
                composedFrom ??= view.state.doc
                return false
              },
              compositionend: (view) => {
                // The words are in the note a moment later, and the line has its time (entryTimes.ts) before that.
                window.setTimeout(() => {
                  if (view.isDestroyed || view.composing || !composedFrom) return
                  const before = composedFrom
                  composedFrom = null
                  const start = view.state.doc.content.findDiffStart(before.content)
                  const end = view.state.doc.content.findDiffEnd(before.content)
                  const said = start !== null && end && end.a > start ? [{ from: start - 1, to: end.a }] : []
                  // The word list came in while he was speaking: what he typed before that, too.
                  const waited = getSpeller().ready ? early.splice(0) : []
                  fixAll(editor, [...waited, ...said])
                }, 120)
                return false
              }
            }
          }
        })
      ]
    }
  })

  return Extension.create({
    name: 'autocorrect',
    // Its keys go before the lists' and paragraphs' own, which it lets run after it.
    priority: 1000,

    addExtensions() {
      return [phrases]
    },

    onCreate() {
      if (getSpeller().ready) return
      const { editor } = this
      stopWaiting = subscribeSpeller(() => {
        if (!getSpeller().ready) return
        stopWaiting?.()
        stopWaiting = null
        // Not while an input method is at work: these are gone through with its words when it is done.
        if (!editor.isDestroyed && !editor.view.composing) fixAll(editor, early.splice(0))
      })
    },

    addInputRules() {
      const editor = this.editor
      return [
        new InputRule({
          // Only the key typed is matched: the word before it is read from the document. Enter
          // is never matched (a rule that matches Enter swallows it); it has its own key below.
          // The key is typing on, so a word he put back is his before the word is read.
          find: (text) => (finishesWord(text.slice(-1)) || (taken !== null && /[.:]$/.test(text)) ? { index: text.length - 1, text: text.slice(-1) } : null),
          handler: ({ state, range }) => {
            const back = taken
            taken = null
            if (back) {
              const $at = state.doc.resolve(range.from)
              const start = $at.start()
              const edit = $at.parent.isTextblock ? keyAfterPutBack(blockText($at.parent).text, range.from - start, { ...back, from: back.from - start }) : null
              if (edit?.fixed) {
                forgetPutBack()
                held = null
                applyFix(state.tr, { ...back, to: start + edit.to })
                endFlash(editor)
                return
              }
              if (edit) {
                settle(false)
                state.tr.delete(start + edit.from, start + edit.to)
                return
              }
            }
            settle(false)
            if (!finishesWord(state.doc.textBetween(range.from, range.to))) return null
            const fix = fixAt(state, range.from, 1)
            if (!fix || stays(fix)) return null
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
        settle(false)
        const fix = fixAt(state, state.selection.from, 0)
        if (!fix || stays(fix)) return false
        view.dispatch(closeHistory(applyFix(state.tr, fix)))
        view.dispatch(closeHistory(view.state.tr))
        endFlash(this.editor)
        return false
      }
      // Ctrl+Backspace (on a Mac Option+Delete) deletes the word before the caret. Tiptap's own takes back the last input
      // rule first, so right after a fix it would put back the misspelling: the fix is let go
      // of here (a selection change ends Tiptap's hold on it), and the word goes as usual.
      const deleteWord = (): boolean => {
        const { state, view } = this.editor
        if (last) view.dispatch(state.tr.setSelection(state.selection).setMeta('addToHistory', false))
        return false
      }
      return { Enter: finish, 'Shift-Enter': finish, 'Mod-Backspace': deleteWord, ...(MAC ? { 'Alt-Backspace': deleteWord } : {}) }
    },

    addProseMirrorPlugins() {
      return [
        new Plugin<DecorationSet>({
          key: glowKey,
          state: {
            init: () => DecorationSet.empty,
            apply: (tr, set) => {
              const glow = tr.getMeta(glowKey) as Decoration[] | 'clear' | undefined
              if (glow === 'clear') return DecorationSet.empty
              const mapped = set.map(tr.mapping, tr.doc)
              return glow ? mapped.add(tr.doc, glow) : mapped
            }
          },
          props: { decorations: (state) => glowKey.getState(state) }
        })
      ]
    },

    onTransaction({ transaction }) {
      if (transaction.docChanged) {
        noteEarly(transaction)
        kept = kept.map((place) => ({ ...place, at: transaction.mapping.map(place.at, 1) }))
        if (held) held = { ...held, at: transaction.mapping.map(held.at, 1) }
      }
      const fixed = transaction.getMeta(fixedKey) as TypedFix | undefined
      if (fixed) {
        last = fixed
        taken = null
        return
      }
      if (transaction.docChanged) settle(transaction.doc.content.size < transaction.before.content.size)
      if (!transaction.docChanged && !transaction.selectionSet) return
      taken = null
      if (transaction.docChanged && several.length > 0) {
        // Ctrl+Z took several fixes back at once: those words stay as he said them.
        if (isHistoryTransaction(transaction)) for (const { from, word } of several) if (wholeAt(transaction.doc, from, word)) kept.push({ at: from, word })
        several = []
      }
      if (!last) return
      const { from, word } = last
      const fix = last
      last = null
      // Backspace (Tiptap's undoInputRule) or Ctrl+Z put back what he typed: he meant it, if he keeps it.
      const editor = this.editor
      if (!transaction.docChanged || !wholeAt(transaction.doc, from, word)) return
      const undone = isHistoryTransaction(transaction)
      held = { at: from, word }
      // Backspace may have been meant for the space; the next key says.
      if (!undone) taken = fix
      holdPutBack(word, () => !editor.isDestroyed && wholeAt(editor.state.doc, from, word), undone)
    },

    // Leaving the note keeps a word he put back.
    onBlur() {
      keepPutBack()
    },

    onDestroy() {
      keepPutBack()
      stopWaiting?.()
      if (flashTimer !== null) window.clearTimeout(flashTimer)
    }
  })
}
