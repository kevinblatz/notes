/**
 * Text fields with the app's own spelling underlines: SpellInput for one-line fields (the quick
 * note strip, the tag field) and SpellTextArea for text that wraps onto as many lines as it
 * needs (the note title and image captions, which must stay readable in a narrow window).
 *
 * A word finished with a space, a mark of punctuation or Enter is fixed as it is typed when the
 * checker is certain, as in a note (editor/autocorrect.ts), with the same rules: the fix is an
 * undo step of its own, Backspace right after (or Ctrl+Z) puts back what was typed, which goes
 * into the dictionary once it is kept (typed on, Enter, the field left) and not when it is
 * deleted or a slip on the fixed list, and a mark typed right after that Backspace closes up to
 * the fixed word. Several words put in at once are fixed together, and what was typed before the
 * word list was in is fixed once it is. A field can opt out (the tag field), and Enter's fix is
 * in before the owner reads the text.
 *
 * A field cannot draw decorations inside itself, so a transparent copy of its text lies exactly
 * over it, with the misspelled words underlined; it is laid out from the field's own computed
 * style (again whenever the font or text size changes) and follows it when it scrolls. The copy
 * of a wrapping field wraps exactly as the field does, so every line's underlines stay under
 * their words. Right-click (or the menu key) opens the Edit menu, with the suggestions for a
 * misspelled word first.
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEventHandler,
  type ClipboardEventHandler,
  type FocusEventHandler,
  type ForwardedRef,
  type InputHTMLAttributes,
  type KeyboardEventHandler,
  type MouseEvent as ReactMouseEvent,
  type ReactEventHandler,
  type ReactNode,
  type TextareaHTMLAttributes,
  type UIEventHandler
} from 'react'
import { createPortal, flushSync } from 'react-dom'
import { findMisses, finishesWord, fixAsTyped, fixesBetween, keyAfterPutBack, standsWhole, type TypedFix } from '@shared/spelling'
import { getSpeller, useSpeller } from '../lib/spelling'
import { getState, useStore } from '../state/store'
import { editEntries, followPutBack, forgetPutBack, holdPutBack, keepPutBack, openedFromKeyboard, spellingEntries } from './editMenu'
import { MenuList, Popover } from './ui'

type FieldElement = HTMLInputElement | HTMLTextAreaElement

interface FieldMenu {
  x: number
  y: number
  /** Opened from the keyboard: the menu takes the keyboard, and gives it back when it closes. */
  keyboard: boolean
  hasSelection: boolean
  miss: { from: number; to: number; word: string; suggestions: string[] } | null
}

/** Set a field's text as if typed, so its owner's onChange runs. */
function typeInto(field: FieldElement, value: string): void {
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** The field's own fix is going in: not something he typed. */
let replacing = false

/**
 * Put `text` in place of part of a field's text as an undo step of its own, the caret kept where
 * it was: setting the selection ends the run of typing before it and after it, so Ctrl+Z takes
 * back just this. The owner's onChange runs, as for typing.
 */
function replaceAsTyped(field: FieldElement, from: number, to: number, text: string): void {
  const caret = field.selectionEnd ?? field.value.length
  field.setSelectionRange(from, to)
  replacing = true
  try {
    if (text) document.execCommand('insertText', false, text)
    else document.execCommand('delete')
  } finally {
    replacing = false
  }
  const after = caret >= to ? caret + text.length - (to - from) : from + text.length
  field.setSelectionRange(after, after)
}

/** A fix made as he typed, while Backspace or Ctrl+Z right after may still take it back. */
interface FieldFix {
  /** The text and the caret before the fix, and after it. */
  before: string
  caretBefore: number
  after: string
  caret: number
  from: number
  word: string
  fix: string
}

interface Common {
  value: string
  /** Class of the wrapper that takes the field's place in the layout. */
  fieldClassName?: string
  /** Fix spelling as it is typed (when Settings has it on). Off for fields that are not prose: tags. */
  fixAsYouType?: boolean
}
type SpellInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & Common
type SpellTextAreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'rows'> &
  Common & {
    /** Keep line breaks (the trade box): typed ones (the owner lets Shift+Enter through) and pasted ones stay as they are. */
    multiline?: boolean
  }

/** Style properties that decide where each character of a field's text is drawn. */
const COPIED = [
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariant', 'fontFeatureSettings', 'fontVariationSettings', 'fontKerning',
  'letterSpacing', 'wordSpacing', 'textTransform', 'textIndent', 'textAlign', 'textRendering', 'lineHeight', 'boxSizing', 'tabSize',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'
] as const
/** ... and, for a field that wraps, where its lines break. */
const COPIED_WRAPPING = ['whiteSpace', 'overflowWrap', 'wordBreak', 'lineBreak', 'hyphens'] as const

/**
 * How far below a word's box (its font's descent) the wave of a field's underline is drawn, so
 * it sits where a wavy text decoration 0.2em under the baseline would (see spelling.css). Found
 * once per font by measuring where the baseline falls in a word's box.
 */
const waveDrops = new Map<string, number>()
document.fonts?.addEventListener('loadingdone', () => waveDrops.clear())
const FONT_KEYS = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariationSettings', 'fontFeatureSettings'] as const
function waveDrop(style: CSSStyleDeclaration): number {
  const key = FONT_KEYS.map((name) => style[name]).join('|')
  let drop = waveDrops.get(key)
  if (drop === undefined) {
    const probe = document.createElement('div')
    probe.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden;white-space:nowrap;line-height:normal'
    for (const name of FONT_KEYS) probe.style[name] = style[name]
    const word = document.createElement('span')
    word.textContent = 'x'
    // An empty inline block sits on the baseline.
    const baseline = document.createElement('span')
    baseline.style.cssText = 'display:inline-block;width:0;height:0'
    probe.append(word, baseline)
    document.body.append(probe)
    const descent = word.getBoundingClientRect().bottom - baseline.getBoundingClientRect().bottom
    probe.remove()
    drop = Math.max(0, Math.round((parseFloat(style.fontSize) * 0.2 + 3 - descent) * 10) / 10)
    waveDrops.set(key, drop)
  }
  return drop
}

interface Handlers<E extends FieldElement> {
  onChange?: ChangeEventHandler<E>
  onBlur?: FocusEventHandler<E>
  onSelect?: ReactEventHandler<E>
  onKeyDown?: KeyboardEventHandler<E>
  onKeyUp?: KeyboardEventHandler<E>
  onScroll?: UIEventHandler<E>
}

/** Everything a spell-checked field needs: its ref, the handlers to put on it, and the underlines and menu to render beside it. */
function useSpellField<E extends FieldElement>(value: string, forwarded: ForwardedRef<E>, own: Handlers<E>, wraps: boolean, fixAsYouType: boolean) {
  const speller = useSpeller()
  const enabled = useStore((s) => s.prefs.spellcheck)
  const fontFamily = useStore((s) => s.prefs.fontFamily)
  const fontSize = useStore((s) => s.prefs.fontSize)
  const input = useRef<E | null>(null)
  const mirror = useRef<HTMLSpanElement>(null)
  const track = useRef<HTMLSpanElement>(null)
  const menuAnchor = useRef<HTMLSpanElement>(null)
  // Where the caret was when the user last typed: the word there is not underlined yet.
  const [typedAt, setTypedAt] = useState<number | null>(null)
  const [menu, setMenu] = useState<FieldMenu | null>(null)
  const lastFix = useRef<FieldFix | null>(null)
  /** The fix Backspace just took back, with its space still there. */
  const taken = useRef<TypedFix | null>(null)
  /** The word he put back last, and the place where one stays as he typed it, whatever finishes it again. */
  const put = useRef<{ from: number; word: string } | null>(null)
  const stay = useRef<{ from: number; word: string } | null>(null)
  /** Where he typed while the word list was not in: gone through once it is. */
  const early = useRef<{ from: number; to: number } | null>(null)

  const setRef = useCallback(
    (element: E | null) => {
      input.current = element
      if (typeof forwarded === 'function') forwarded(element)
      else if (forwarded) forwarded.current = element
    },
    [forwarded]
  )

  const misses = useMemo(() => (enabled && speller.ready ? findMisses(value, speller) : []), [value, speller, enabled])
  const shown = typedAt === null ? misses : misses.filter((miss) => !(miss.from <= typedAt && typedAt <= miss.to))

  // Lay the copy over the field: same box, same font, same line breaks, same scroll.
  const place = useCallback(() => {
    const field = input.current
    const copy = mirror.current
    if (!field || !copy) return
    const style = getComputedStyle(field)
    for (const key of COPIED) copy.style[key] = style[key]
    if (wraps) for (const key of COPIED_WRAPPING) copy.style[key] = style[key]
    copy.style.borderStyle = 'solid'
    copy.style.setProperty('--spell-drop', `${waveDrop(style)}px`)
    copy.style.left = `${field.offsetLeft}px`
    copy.style.top = `${field.offsetTop}px`
    copy.style.width = `${field.offsetWidth}px`
    copy.style.height = `${field.offsetHeight}px`
    if (track.current) {
      const shift = wraps ? (field.scrollTop ? `translateY(${-field.scrollTop}px)` : '') : field.scrollLeft ? `translateX(${-field.scrollLeft}px)` : ''
      track.current.style.transform = shift
    }
  }, [wraps])

  const hasMirror = shown.length > 0
  useLayoutEffect(() => {
    if (!hasMirror) return
    place()
    const field = input.current
    if (!field) return
    // A wrapping field grows and shrinks with its text and with the window's width.
    const observer = new ResizeObserver(place)
    observer.observe(field)
    return () => observer.disconnect()
  }, [hasMirror, place, value])
  // A new default font or text size reaches the field's style once the window has applied it
  // (in the same frame, after this component's effects), and a font file may still be loading.
  useEffect(() => {
    if (!hasMirror) return
    const frame = requestAnimationFrame(place)
    document.fonts?.addEventListener('loadingdone', place)
    return () => {
      cancelAnimationFrame(frame)
      document.fonts?.removeEventListener('loadingdone', place)
    }
  }, [hasMirror, place, fontFamily, fontSize])

  const openMenu = (event: ReactMouseEvent<E>): void => {
    event.preventDefault()
    event.stopPropagation()
    const field = event.currentTarget
    const keyboard = openedFromKeyboard(event)
    const caret = field.selectionStart ?? 0
    const found = keyboard ? misses.find((range) => range.from <= caret && caret <= range.to) : inputMissAt(field, event.clientX, event.clientY)
    const miss = enabled && speller.ready && found ? { from: found.from, to: found.to, word: value.slice(found.from, found.to), suggestions: speller.suggest(value.slice(found.from, found.to)) } : null
    const box = field.getBoundingClientRect()
    setMenu({
      x: keyboard ? box.left + 8 : event.clientX,
      y: keyboard ? box.bottom : event.clientY,
      keyboard,
      hasSelection: (field.selectionStart ?? 0) !== (field.selectionEnd ?? 0),
      miss
    })
  }
  const refocus = (): void => input.current?.focus({ preventScroll: true })
  const closeMenu = (): void => {
    if (menu?.keyboard) refocus()
    setMenu(null)
  }
  const replace = (miss: NonNullable<FieldMenu['miss']>, replacement: string): void => {
    const field = input.current
    if (!field || field.value.slice(miss.from, miss.to) !== miss.word) return
    typeInto(field, field.value.slice(0, miss.from) + replacement + field.value.slice(miss.to))
    refocus()
    const caret = miss.from + replacement.length
    field.setSelectionRange(caret, caret)
    setTypedAt(null)
  }

  /**
   * Fix the word a key has just finished, if autocorrect is on and the checker is certain. The
   * key is at `at` and put in `width` characters (none for Enter, which is at the caret).
   */
  const fixFinished = (field: E, at: number, width: number): void => {
    if (!fixAsYouType || !getState().prefs.autocorrect || field.readOnly || document.activeElement !== field) return
    const text = field.value
    const found = fixAsTyped(text.slice(0, at), text.slice(at + width), getSpeller())
    if (!found || (stay.current?.from === found.from && stay.current.word === found.word) || (field.maxLength >= 0 && text.length + found.fix.length - found.word.length > field.maxLength)) return
    const caretBefore = field.selectionEnd ?? text.length
    replaceAsTyped(field, found.from, found.to, found.fix)
    lastFix.current = { before: text, caretBefore, after: field.value, caret: field.selectionStart ?? 0, from: found.from, word: found.word, fix: found.fix }
  }
  /** Every finished word between two places, each put right in turn: the words of a phrase, or those typed before the word list was in. */
  const fixAll = (field: E, from: number, to: number): void => {
    if (!fixAsYouType || !getState().prefs.autocorrect || field.readOnly || document.activeElement !== field || field.selectionStart !== field.selectionEnd) return
    const ended = field.selectionStart !== field.value.length
    for (const fix of fixesBetween(field.value, from, to, getSpeller(), ended).reverse()) {
      if (field.maxLength < 0 || field.value.length + fix.fix.length - fix.word.length <= field.maxLength) replaceAsTyped(field, fix.from, fix.to, fix.fix)
    }
    lastFix.current = null
  }
  /** A change after a word was put back: one that keeps it keeps its place too. */
  const settle = (deleting: boolean): void => {
    if (followPutBack(deleting) !== null) stay.current = put.current
  }
  /** Backspace right after a fix: what he typed comes back, to go into his dictionary if he keeps it. */
  const takeBack = (field: E): boolean => {
    const fix = lastFix.current
    if (!fix || field.value !== fix.after || field.selectionStart !== fix.caret || field.selectionEnd !== fix.caret) return false
    lastFix.current = null
    replaceAsTyped(field, fix.from, fix.from + fix.fix.length, fix.word)
    holdPutBack(fix.word, () => standsWhole(field.value, fix.from, fix.word), false)
    put.current = { from: fix.from, word: fix.word }
    taken.current = { from: fix.from, to: fix.from + fix.word.length, word: fix.word, fix: fix.fix }
    return true
  }
  /** The key typed right after that, at `at`: a mark closes up to the fixed word, a space is the one already there. True when it did. */
  const settleTaken = (field: E, back: TypedFix, at: number): boolean => {
    const edit = keyAfterPutBack(field.value, at, back)
    if (!edit) return false
    if (edit.fixed) forgetPutBack()
    else settle(false)
    replaceAsTyped(field, edit.from, edit.to, edit.text)
    lastFix.current = null
    return true
  }
  // The word list is in: what he typed in this field before that is gone through once.
  useEffect(() => {
    const field = input.current
    const typed = early.current
    if (!speller.ready || !typed) return
    early.current = null
    if (field) fixAll(field, typed.from, typed.to)
    // The other things it reads are the field's own at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speller])

  const caretMoved = (): void => {
    const field = input.current
    if (typedAt !== null && field && field.selectionStart !== typedAt) setTypedAt(null)
    place()
  }

  const segments: ReactNode[] = []
  let cursor = 0
  for (const miss of shown) {
    if (miss.from > cursor) segments.push(value.slice(cursor, miss.from))
    segments.push(
      <span key={miss.from} className="spell-miss" data-miss-from={miss.from} data-miss-to={miss.to}>
        {value.slice(miss.from, miss.to)}
      </span>
    )
    cursor = miss.to
  }
  if (cursor < value.length) segments.push(value.slice(cursor))

  const fieldProps = {
    spellCheck: false,
    onChange: (event: Parameters<ChangeEventHandler<E>>[0]) => {
      const field = event.currentTarget
      setTypedAt(field.selectionStart)
      own.onChange?.(event)
      if (replacing) return
      const input = event.nativeEvent as InputEvent
      const back = taken.current
      taken.current = null
      const one = input.inputType === 'insertText' && input.data !== null && input.data.length === 1
      const caret = field.selectionStart ?? 0
      if (back && one && field.selectionStart === field.selectionEnd && keyAfterPutBack(field.value, caret - 1, back)) {
        // Once the owner has had the change, as for a fix.
        queueMicrotask(() => {
          if (field.selectionStart === caret) settleTaken(field, back, caret - 1)
        })
        lastFix.current = null
        return
      }
      settle(/^(?:delete|history)/.test(input.inputType))
      // Ctrl+Z right after a fix took it back: he meant what he typed, if he keeps it. The caret
      // goes back after the key that finished the word (the field's own undo would leave the word
      // selected).
      const undone = lastFix.current
      if (input.inputType === 'historyUndo' && undone?.before === field.value) {
        field.setSelectionRange(undone.caretBefore, undone.caretBefore)
        holdPutBack(undone.word, () => standsWhole(field.value, undone.from, undone.word), true)
        put.current = { from: undone.from, word: undone.word }
      }
      lastFix.current = null
      if (input.inputType !== 'insertText' || input.data === null) return
      const typed = input.data
      if (!getSpeller().ready && fixAsYouType) {
        const from = Math.max(0, caret - typed.length)
        early.current = { from: Math.min(early.current?.from ?? from, from), to: Math.max(early.current?.to ?? caret, caret) }
      }
      // Several words at once (dictated, or from a text expander): every finished one of them.
      if (typed.length > 1 && /\p{L}/u.test(typed) && [...typed].some((char) => finishesWord(char))) {
        queueMicrotask(() => {
          if (field.selectionStart === caret) fixAll(field, caret - typed.length - 1, caret)
        })
        return
      }
      // A word finished: fixed once the key is in and the owner has had the change.
      if (!finishesWord(typed)) return
      queueMicrotask(() => {
        const at = (field.selectionStart ?? 0) - 1
        if (field.selectionStart === field.selectionEnd && field.value.charAt(at) === typed) fixFinished(field, at, 1)
      })
    },
    onBlur: (event: Parameters<FocusEventHandler<E>>[0]) => {
      setTypedAt(null)
      lastFix.current = null
      taken.current = null
      early.current = null
      stay.current = null
      keepPutBack()
      own.onBlur?.(event)
    },
    onKeyDown: (event: Parameters<KeyboardEventHandler<E>>[0]) => {
      const field = event.currentTarget
      const plain = !event.nativeEvent.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey
      if (plain && event.key === 'Backspace' && takeBack(field)) {
        event.preventDefault()
        return
      }
      // Enter finishes the word too: its fix is in (and the owner's state has it) before the
      // owner's Enter reads the text, to save it or move on. A word he put back is kept.
      if (plain && event.key === 'Enter') {
        settle(false)
        if (field.selectionStart === field.selectionEnd) flushSync(() => fixFinished(field, field.selectionStart ?? 0, 0))
      }
      own.onKeyDown?.(event)
    },
    onSelect: (event: Parameters<ReactEventHandler<E>>[0]) => {
      caretMoved()
      own.onSelect?.(event)
    },
    onKeyUp: (event: Parameters<KeyboardEventHandler<E>>[0]) => {
      caretMoved()
      own.onKeyUp?.(event)
    },
    onScroll: (event: Parameters<UIEventHandler<E>>[0]) => {
      place()
      own.onScroll?.(event)
    },
    onContextMenu: openMenu
  }

  const overlay = (
    <>
      {hasMirror ? (
        <span ref={mirror} className="spell-mirror" aria-hidden="true">
          <span ref={track} className="spell-mirror-text">
            {segments}
          </span>
        </span>
      ) : null}
      {createPortal(<span ref={menuAnchor} className="context-anchor" style={menu ? { left: menu.x, top: menu.y } : undefined} />, document.body)}
      <Popover anchor={menuAnchor.current} open={menu !== null} onClose={closeMenu} role="menu" label="Edit" keepFocus={!menu?.keyboard} closeOnScroll>
        {menu ? (
          <MenuList
            onDone={closeMenu}
            keepFocus={!menu.keyboard}
            entries={[...spellingEntries(menu.miss, (replacement) => menu.miss && replace(menu.miss, replacement)), ...editEntries(menu.hasSelection, refocus)]}
          />
        ) : null}
      </Popover>
    </>
  )

  return { setRef, fieldProps, overlay, input }
}

/** A one-line text field with spelling underlines. */
export const SpellInput = forwardRef<HTMLInputElement, SpellInputProps>(function SpellInput({ value, fieldClassName, fixAsYouType = true, onChange, onBlur, onSelect, onKeyDown, onKeyUp, onScroll, ...rest }, forwarded) {
  const spell = useSpellField<HTMLInputElement>(value, forwarded, { onChange, onBlur, onSelect, onKeyDown, onKeyUp, onScroll }, false, fixAsYouType)
  return (
    <span className={`spell-field${fieldClassName ? ` ${fieldClassName}` : ''}`}>
      <input ref={spell.setRef} value={value} {...rest} {...spell.fieldProps} />
      {spell.overlay}
    </span>
  )
})

const LINE_BREAKS = /\r\n|\r|\n/g

/**
 * A field for a single line of text that wraps onto as many lines as it needs, growing with its
 * text (no scroll bar, nothing cut off). It never holds a line break: Enter and Shift+Enter are
 * left to the owner's onKeyDown, and pasted or dropped line breaks become spaces.
 *
 * React does not hold the textarea's text (no `value` prop): a controlled textarea also gets its
 * default text (its child text node) rewritten on every change, and that ends Chromium's run of
 * typing, so Ctrl+Z would take back one letter at a time instead of what was typed. The text is
 * put in from `value` whenever the two differ (a note opened, Organize, a suggestion picked).
 *
 * With `multiline` it is a field for several lines instead (the trade box): line breaks are
 * kept, whether typed or pasted. Which key makes one is still the owner's to say in onKeyDown.
 */
export const SpellTextArea = forwardRef<HTMLTextAreaElement, SpellTextAreaProps>(function SpellTextArea(
  { value, fieldClassName, multiline = false, fixAsYouType = true, onChange, onBlur, onSelect, onKeyDown, onKeyUp, onScroll, onPaste, ...rest },
  forwarded
) {
  const oneLine: ChangeEventHandler<HTMLTextAreaElement> = (event) => {
    const field = event.target
    if (!multiline && /[\r\n]/.test(field.value)) {
      const caret = field.value.slice(0, field.selectionStart ?? field.value.length).replace(LINE_BREAKS, ' ').length
      field.value = field.value.replace(LINE_BREAKS, ' ')
      field.setSelectionRange(caret, caret)
    }
    onChange?.(event)
  }
  const spell = useSpellField<HTMLTextAreaElement>(value, forwarded, { onChange: oneLine, onBlur, onSelect, onKeyDown, onKeyUp, onScroll }, true, fixAsYouType)
  useLayoutEffect(() => {
    const field = spell.input.current
    if (field && field.value !== value) field.value = value
  }, [spell.input, value])
  // A line break is never typed in, whatever key or input method asks for one.
  useEffect(() => {
    const field = spell.input.current
    if (!field || multiline) return
    const refuse = (event: InputEvent): void => {
      if (event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph') event.preventDefault()
    }
    field.addEventListener('beforeinput', refuse)
    return () => field.removeEventListener('beforeinput', refuse)
  }, [spell.input, multiline])
  // Pasted lines are joined with spaces as they go in, so Ctrl+Z takes the paste back, as one
  // step of its own (putting the selection back where it is ends the run of typing around it).
  const pasteOnOneLine: ClipboardEventHandler<HTMLTextAreaElement> = (event) => {
    onPaste?.(event)
    const text = event.clipboardData.getData('text/plain')
    if (multiline || event.defaultPrevented || !/[\r\n]/.test(text)) return
    event.preventDefault()
    const field = event.currentTarget
    const endTyping = (): void => field.setSelectionRange(field.selectionStart, field.selectionEnd, field.selectionDirection)
    endTyping()
    document.execCommand('insertText', false, text.replace(LINE_BREAKS, ' '))
    endTyping()
  }
  return (
    <span className={`spell-field is-wrapping${fieldClassName ? ` ${fieldClassName}` : ''}`}>
      <textarea ref={spell.setRef} rows={1} {...rest} {...spell.fieldProps} onPaste={pasteOnOneLine} />
      {spell.overlay}
    </span>
  )
})

/** The caret of a wrapping field is on its last line (as wrapped on screen): the next line down is outside the field. */
export function caretOnLastLine(field: HTMLTextAreaElement): boolean {
  const value = field.value
  const caret = field.selectionEnd ?? value.length
  if (caret >= value.length - 1) return true
  const probe = document.createElement('div')
  const style = getComputedStyle(field)
  for (const key of [...COPIED, ...COPIED_WRAPPING]) probe.style[key] = style[key]
  probe.style.borderStyle = 'solid'
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  probe.style.left = '-10000px'
  probe.style.top = '0'
  probe.style.width = `${field.offsetWidth}px`
  // The line of the character after the caret (a caret where a line wraps shows at the start
  // of the next line), against the line of the last character.
  const at = document.createElement('span')
  const end = document.createElement('span')
  at.textContent = value.charAt(caret)
  end.textContent = value.charAt(value.length - 1)
  probe.append(value.slice(0, caret), at, value.slice(caret + 1, -1), end)
  document.body.append(probe)
  const last = at.offsetTop >= end.offsetTop
  probe.remove()
  return last
}

/** The misspelled word of a SpellInput or SpellTextArea under a point on screen, from its underlines. */
export function inputMissAt(field: HTMLElement, x: number, y: number): { from: number; to: number; word: string } | null {
  const wrapper = field.closest('.spell-field')
  for (const span of Array.from(wrapper?.querySelectorAll<HTMLElement>('.spell-mirror .spell-miss') ?? [])) {
    // A word may be split over two lines: each of its pieces counts.
    for (const box of Array.from(span.getClientRects())) {
      if (x >= box.left && x <= box.right && y >= box.top - 4 && y <= box.bottom + 4) {
        return { from: Number(span.dataset.missFrom), to: Number(span.dataset.missTo), word: span.textContent ?? '' }
      }
    }
  }
  return null
}
