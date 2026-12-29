/**
 * The window's side of the trading hotkeys: the quick note strip, the risk calculator and the
 * trade box (which hold the keyboard only while they are open), chart snapshots arriving from
 * the main process, the candle-close chime, and opening today's log.
 */
import { flushSync } from 'react-dom'
import { formatOpacity } from '@shared/preferences'
import { formatContracts } from '@shared/risk'
import { cleanQuickNote, logImage, logParagraph, quickNoteLine } from '@shared/sessionLog'
import type { HotkeyEvent, SnapshotEvent } from '@shared/types'
import { api } from '../lib/api'
import { playChime } from '../lib/chime'
import { overlayDepth } from '../lib/escape'
import { announce, currentEditor, flashOpacityReadout, journal, journalIfLoaded, switchTab, toast } from './actions'
import { cleanMessage } from './saver'
import { draft, flushDrafts, keepDraft } from './drafts'
import { addLineOnce, appendToSessionLog, openSessionLog, takeOutOfSessionLog } from './sessionLog'
import { appNow, getState, setState, useStore } from './store'

/** Where the keyboard was inside the window when a typing hotkey opened its panel. */
let returnFocusTo: Element | null = null

/**
 * Set by the open quick note strip: adds what it holds to today's log (or just closes it when
 * it is empty). Resolves false when the write failed; the strip then keeps the text.
 */
let flushQuickNote: (() => Promise<boolean>) | null = null

export function registerQuickNoteFlush(flush: (() => Promise<boolean>) | null): void {
  flushQuickNote = flush
}

/**
 * The global "log a trade" hotkey led to the Log's own box (Trades was in front with nothing on
 * top): the main process is waiting to hear that typing ended, as it does for the panels.
 */
let inlineTyping: { token: number } | null = null

/** The Log's box is done after the hotkey led to it: the keyboard goes back to where it was. */
export function endInlineTyping(): void {
  const session = inlineTyping
  if (!session) return
  inlineTyping = null
  restoreFocus()
  api.endTyping(session.token)
}

/** True when the hotkey's press was answered by the Log's own box, so no second box opens over it. */
function focusInlineBox(token: number): boolean {
  const state = getState()
  if (state.capture || state.tab !== 'trades') return false
  const before = document.activeElement
  // The caret is already in the Log's box (pressed again, or he had clicked into it before going
  // to the chart): it stays there, and no second box opens over the words he is typing.
  if (before instanceof HTMLElement && before.matches('[data-capture-input="inline"]') && !state.panel) {
    // Where the keyboard goes back to inside the window: nowhere new (it was in this box).
    if (!inlineTyping) returnFocusTo = null
    inlineTyping = { token }
    return true
  }
  if (state.panel || overlayDepth() > 0) return false
  const actions = journalIfLoaded()
  if (!actions) return false
  if (!actions.focusBox()) return false
  // Pressed again while already there: where the keyboard goes back to stays as first remembered.
  if (!inlineTyping) returnFocusTo = before
  inlineTyping = { token }
  return true
}

export function handleHotkey(event: HotkeyEvent): void {
  if (event.action === 'askQ') {
    void openQFromUser(true)
    return
  }
  if (event.action === 'backToNotes') {
    if (getState().tab === 'q' && !getState().capture) void switchTab('notes')
    return
  }
  if (event.action === 'logTrade') {
    // The journal is fetched now if this is its first use; the box shows at once and waits for it.
    void journal().then((actions) => actions.ensureJournalLoaded())
    if (focusInlineBox(event.token)) return
    // The overlay takes the session over from the Log's box (he went elsewhere in between).
    inlineTyping = null
  }
  if (event.action === 'quickNote' || event.action === 'risk' || event.action === 'logTrade') {
    const current = getState().capture
    // Only when nothing is open yet: where the keyboard was before it. A panel still open
    // from an earlier press (the notes were hidden meanwhile, which ended that session) is
    // taken over by the new session, with what was typed in it.
    if (!current) {
      returnFocusTo = document.activeElement
      if (returnFocusTo instanceof HTMLElement && returnFocusTo.closest('.ProseMirror')) currentEditor()?.captureSelection()
    }
    // Drawn and focused right now, not on the next frame: keys typed straight after the
    // hotkey must land in the strip, never in a note open underneath.
    flushSync(() => setState({ capture: { kind: event.action, token: event.token, at: event.at, presses: current ? current.presses + 1 : 1 } }))
  } else if (event.action === 'openLog') {
    void openLogFromHotkey(event.at)
  } else if (event.action === 'seeThrough') {
    flashOpacityReadout()
    announce(event.opacity < 1 ? `See-through, ${formatOpacity(event.opacity)}` : 'Solid')
  }
}

let lastQPress = -Infinity

/** Only an explicit press should arm local dictation. Review links and restoring a
 * hidden window use ordinary navigation, even when the last tab was Q. */
export async function openQFromUser(globalShortcut = false): Promise<void> {
  const state = getState()
  // Do not dismiss a pending edit, import review or other modal behind the user's back.
  if (state.panel || state.preview || state.capture) {
    toast('Finish or close the open panel before asking Q.')
    return
  }
  const pressed = performance.now()
  // Some globalShortcut implementations send a stream of presses on key hold.
  const repeat = globalShortcut && pressed - lastQPress < 550 && state.tab === 'q'
  if (globalShortcut) lastQPress = pressed
  if (!(await switchTab('q')) || getState().tab !== 'q') return
  if (repeat) window.dispatchEvent(new CustomEvent('q-focus'))
  else setState({ qRequest: pressed })
}

async function openLogFromHotkey(at: number): Promise<void> {
  // Text waiting in the quick note strip goes into the log first, so it is never thrown away.
  // If that write fails, the strip stays open with the text and the error.
  if (getState().capture?.kind === 'quickNote' && flushQuickNote && !(await flushQuickNote())) return
  // The main process has already ended any typing session: the keyboard stays here now.
  returnFocusTo = null
  setState({ capture: null })
  await openSessionLog(at).catch((error) => toast(`Today’s log could not be opened. ${cleanMessage(error)}`, { kind: 'error', duration: 9000 }))
}

/** Put the keyboard back where it was in the window: the caret in the note, a button, or nowhere. */
function restoreFocus(): void {
  const target = returnFocusTo
  returnFocusTo = null
  const editor = currentEditor()
  if (target instanceof HTMLElement && target.isConnected && target !== document.body) {
    if (editor && target.closest('.ProseMirror')) editor.restoreFocus()
    else target.focus({ preventScroll: true })
    return
  }
  const active = document.activeElement
  if (active instanceof HTMLElement) active.blur()
}

/** Close the quick note strip, the risk calculator or the trade box; the main process gives the keyboard back. */
export function endCapture(): void {
  const capture = getState().capture
  if (!capture) return
  setState({ capture: null })
  restoreFocus()
  api.endTyping(capture.token)
}

/**
 * What the strip holds is kept as it is typed (state/drafts.ts): Esc closes the strip and the next
 * press brings the words back. Quitting puts them in the log of the day they were typed on, as
 * Enter would have; so does the next start after a crash.
 */
const STRIP_DRAFT = 'quick-note'

export function quickNoteDraft(): { text: string; at: number } | null {
  try {
    const kept = JSON.parse(draft(STRIP_DRAFT) ?? 'null') as { text?: unknown; at?: unknown } | null
    return typeof kept?.text === 'string' && typeof kept.at === 'number' ? { text: kept.text, at: kept.at } : null
  } catch {
    return null
  }
}

export function keepQuickNote(text: string, at: number): void {
  keepDraft(STRIP_DRAFT, text.trim() === '' ? null : JSON.stringify({ text, at }))
}

/** The line left in the strip into its day's log. True when there is none, or it is in. */
export async function finishQuickNote(): Promise<boolean> {
  // The strip is open: it adds its own line, and says so itself when it cannot.
  if (flushQuickNote) return flushQuickNote()
  const left = quickNoteDraft()
  if (!left) return true
  const line = cleanQuickNote(left.text)
  try {
    if (line) await addLineOnce(left.at, quickNoteLine(left.at, line))
  } catch {
    return false
  }
  keepDraft(STRIP_DRAFT, null)
  void flushDrafts()
  return true
}

/**
 * Enter in the quick note strip. Resolves true once the line is in today's log (the strip then
 * closes, unless the hotkey was pressed again meanwhile for another line). An empty line just
 * closes. A failed write rejects and leaves the text in the strip.
 */
export async function submitQuickNote(text: string): Promise<boolean> {
  const capture = getState().capture
  if (!capture || capture.kind !== 'quickNote') return false
  const line = cleanQuickNote(text)
  if (!line) {
    endCapture()
    return true
  }
  const { token, presses, at } = capture
  await appendToSessionLog(at, [logParagraph(quickNoteLine(at, line), at)])
  keepDraft(STRIP_DRAFT, null)
  void flushDrafts()
  announce('Added to today’s session log.')
  const now = getState().capture
  if (now?.token === token && now.presses === presses) endCapture()
  return true
}

/** Enter in the risk calculator: the contract count onto the clipboard, and close. */
export async function copyContractsAndClose(contracts: number): Promise<void> {
  try {
    await api.copyContracts(contracts)
  } catch (error) {
    // The panel stays open with its numbers; nothing is on the clipboard.
    toast(`The count could not be copied. ${cleanMessage(error)}`, { kind: 'error', duration: 9000 })
    return
  }
  endCapture()
  const message = `${formatContracts(contracts)} copied`
  toast(message, { duration: 2500 })
  announce(`${message}.`)
}

/** A chart snapshot was captured and stored by the main process: add it to today's log. */
export async function handleSnapshot(event: SnapshotEvent): Promise<void> {
  if (!event.ok) {
    onceSeen(() => toast(`Chart snapshot failed. ${event.message}`, { kind: 'error', duration: 9000 }))
    return
  }
  try {
    await appendToSessionLog(event.at, [logImage({ attachmentId: event.attachment.id, caption: event.caption, width: event.width, height: event.height }, event.at)])
    // The entry he is working on (its page, or the box) gets the picture too.
    const onEntry = journalIfLoaded()?.attachSnapshot({ attachmentId: event.attachment.id, width: event.width, height: event.height, caption: event.caption }) === true
    if (event.wholeScreen) {
      // It is not the chart, and may show what he would not keep.
      const undo = (): void => {
        journalIfLoaded()?.detachSnapshot(event.attachment.id)
        void takeOutOfSessionLog(event.at, event.attachment.id).catch((error: unknown) => toast(`The picture could not be taken out. ${cleanMessage(error)}`, { kind: 'error', duration: 9000 }))
      }
      const said = `No TradingView window in sight, so the whole screen went into today’s log${onEntry ? ' and this entry' : ''}`
      onceSeen(() => toast(said, { duration: 15_000, action: { label: 'Undo', run: undo } }))
      announce(said)
      return
    }
    if (event.windowShown) toast(onEntry ? 'Chart snapshot added to today’s log and to this entry' : 'Chart snapshot added to today’s log', { duration: 4000, action: { label: 'Open', run: () => void openSessionLog(appNow()) } })
    announce(onEntry ? 'Chart snapshot added to today’s session log and to this entry.' : 'Chart snapshot added to today’s session log.')
  } catch (error) {
    toast(`The chart snapshot could not be added to today’s log. ${cleanMessage(error)}`, { kind: 'error', duration: 9000 })
  }
}

/** Said now, or as he shows the notes: something he has to know must not come and go while they are hidden. */
function onceSeen(say: () => void): void {
  if (getState().windowStatus.shown) return say()
  const off = useStore.subscribe(({ windowStatus }) => {
    if (!windowStatus.shown) return
    off()
    say()
  })
}

/** A candle closed: a soft chime (unless switched off) and a pulse of the chip. */
export function handleCandleClose(): void {
  const { prefs } = getState()
  if (!prefs.candleTimer) return
  setState((s) => ({ candleCloses: s.candleCloses + 1 }))
  if (prefs.candleChime) playChime()
}
