/**
 * The Edit menu that right-click (or the menu key, or Shift+F10) opens on text: in a note, its
 * title, image captions, the tag field and the quick note strip. A misspelled word under it
 * gets its suggestions first and Add to dictionary. The words autocorrect teaches the dictionary
 * (what he puts back after a fix) are added here too.
 */
import { BookPlus, ClipboardPaste, Copy, Scissors, TextSelect, Type } from 'lucide-react'
import { MAX_USER_WORDS } from '@shared/preferences'
import { ownWord } from '@shared/spelling'
import { isListedSlip } from '@shared/wordFixes'
import { api } from '../lib/api'
import { announce, toast, updatePreferences } from '../state/actions'
import { getState } from '../state/store'
import type { MenuEntry } from './ui'

/** A misspelled word the menu was opened on, with what it could be instead. */
export interface SpellingChoice {
  word: string
  suggestions: string[]
}

/** Add a word to the user's dictionary, or say why it cannot be added. */
export function addToDictionary(word: string): void {
  const words = getState().prefs.spellingWords
  if (words.some((known) => known.toLowerCase() === word.toLowerCase())) {
    announce(`${word} is already in your dictionary.`)
    return
  }
  if (words.length >= MAX_USER_WORDS) {
    const message = `Your dictionary is full (${MAX_USER_WORDS} words). Remove some in Settings → Spelling to add ${word}.`
    toast(message, { kind: 'error', duration: 8000 })
    announce(message)
    return
  }
  void updatePreferences({ spellingWords: [...words, word] })
  announce(`Added ${word} to your dictionary.`)
}

/**
 * The word he put back right after autocorrect fixed it, until it is settled: it goes into his
 * dictionary once he keeps it (types on, leaves it, or Organize reads the note), and never if he
 * deletes into it instead (Backspace held down).
 */
interface PutBack {
  word: string
  /** Still where he put it, whole. */
  standing: () => boolean
  /** Taken back with Ctrl+Z, which can only mean the fix. Backspace may have been meant for the space. */
  undone: boolean
  /** The space after it was deleted next: the Backspace before was meant for the space too. */
  spaceGone: boolean
}
let putBack: PutBack | null = null

/** Hold a word he put back, with Ctrl+Z (`undone`) or Backspace. */
export function holdPutBack(word: string, standing: () => boolean, undone: boolean): void {
  putBack = { word, standing, undone, spaceGone: false }
}

/** Let go of the word he put back: it teaches nothing. */
export function forgetPutBack(): void {
  putBack = null
}

/**
 * A change since the word was put back. One that cut into it forgets it; a deletion that left it
 * whole (the space after it) waits for the next change; and anything else keeps it, unless the
 * space had gone: then he was only taking the space back, and the key that finishes the word
 * again fixes it again. Returns the word this change keeps as he typed it.
 */
export function followPutBack(deleting: boolean): string | null {
  const held = putBack
  if (!held) return null
  if (!held.standing()) putBack = null
  else if (deleting) held.spaceGone = true
  else if (held.spaceGone && !held.undone) putBack = null
  else {
    keepPutBack()
    return held.word
  }
  return null
}

/**
 * He kept the word he put back: it is his (a possessive's own word), if it still stands. A slip on
 * the fixed list (teh, didnt, im) stays as typed where it is and is fixed the next time: only "Add
 * to dictionary" makes one of those a word.
 */
export function keepPutBack(): void {
  const held = putBack
  putBack = null
  if (!held || !held.standing() || (held.spaceGone && !held.undone)) return
  const word = ownWord(held.word)
  if (!isListedSlip(word)) addToDictionary(word)
}

/** Suggestions first (or "No suggestions"), then Add to dictionary and a separator. Empty without a misspelled word. */
export function spellingEntries(spelling: SpellingChoice | null, replace: (replacement: string) => void): MenuEntry[] {
  if (!spelling) return []
  return [
    ...(spelling.suggestions.length > 0
      ? spelling.suggestions.map((suggestion): MenuEntry => ({ label: suggestion, strong: true, onSelect: () => replace(suggestion) }))
      : [{ kind: 'label', label: 'No suggestions' } as const]),
    { label: 'Add to dictionary', icon: <BookPlus size={15} />, onSelect: () => addToDictionary(spelling.word) },
    { kind: 'separator' }
  ]
}

/**
 * Cut, Copy, Paste, Paste as plain text and Select all. They act on whatever has the keyboard,
 * so `refocus` first gives it back to the text (a menu opened from the keyboard has it).
 */
export function editEntries(hasSelection: boolean, refocus: () => void): MenuEntry[] {
  const run = (command: Parameters<typeof api.edit>[0]) => (): void => {
    refocus()
    void api.edit(command)
  }
  return [
    { label: 'Cut', icon: <Scissors size={15} />, hint: 'Ctrl+X', disabled: !hasSelection, onSelect: run('cut') },
    { label: 'Copy', icon: <Copy size={15} />, hint: 'Ctrl+C', disabled: !hasSelection, onSelect: run('copy') },
    { label: 'Paste', icon: <ClipboardPaste size={15} />, hint: 'Ctrl+V', onSelect: run('paste') },
    { label: 'Paste as plain text', icon: <Type size={15} />, hint: 'Ctrl+Shift+V', onSelect: run('pastePlain') },
    { kind: 'separator' },
    { label: 'Select all', icon: <TextSelect size={15} />, hint: 'Ctrl+A', onSelect: run('selectAll') }
  ]
}

/** The menu was opened from the keyboard (the menu key or Shift+F10), not by a right-click. */
export function openedFromKeyboard(event: { button: number }): boolean {
  return event.button !== 2
}
