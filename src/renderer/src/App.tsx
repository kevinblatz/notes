/**
 * The window has four tabs. Notes has two states: the Board (all notes) and Focused Note (one
 * note, full window). Trades is the trade journal and News is the market dashboard (headlines,
 * prices, the lean, the calendar); the code of each is fetched the first time it is needed and
 * the board and an open note stay mounted (hidden) underneath. Panels (find, pins, settings,
 * backup, trash) and the image preview are overlays inside this same window.
 */
import { X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { fontVar } from '@shared/content'
import { opacityShortcutSteps } from '@shared/preferences'
import { api } from './lib/api'
import { overlayDepth } from './lib/escape'
import { picturesToPaste } from './lib/images'
import { undoFromMenu } from './lib/menuUndo'
import { loadSpelling } from './lib/spelling'
import { BackupPanel } from './components/BackupPanel'
import { Board } from './components/Board'
import { reopenSheet, useDrawingSession } from './components/editor/drawingSession'
import { NoteEditor } from './components/editor/NoteEditor'
import { ErrorBoundary } from './components/ErrorBoundary'
import { FindPalette } from './components/FindPalette'
import { HotkeyPanels, preloadTradeBox } from './components/HotkeyPanels'
import { ImagePreview } from './components/ImagePreview'
import { SettingsPanel } from './components/SettingsPanel'
import { TitleBar } from './components/TitleBar'
import { Toasts } from './components/Toasts'
import { TrashPanel } from './components/TrashPanel'
import { announceUpgrade } from './components/UpgradeCopies'
import {
  closeImagePreview,
  closePanel,
  flushAll,
  followStoredOpacity,
  giveExport,
  initialize,
  journalIfLoaded,
  leaveNote,
  nextNote,
  openPanel,
  redrawNote,
  registerFinisher,
  stepWindowOpacity,
  switchTab,
  toast,
  trackPointerForOpacity,
  undoLast
} from './state/actions'
import { endCapture, finishQuickNote, handleCandleClose, handleHotkey, handleSnapshot, openQFromUser } from './state/hotkeys'
import { setState, useStore } from './state/store'
import { startSync } from './state/sync'

/** The Trades tab is not part of start-up: its code arrives when the tab is first shown. */
const TradesRoot = lazy(() => import('./trades/TradesRoot'))
/** Nor is the News tab. */
const NewsRoot = lazy(() => import('./news/NewsRoot'))
const TapeWatch = lazy(()=>import('./q/tape/TapeWatch').then(({TapeWatch})=>({default:TapeWatch})))
const LabWatch = lazy(()=>import('./q/research/watch'))
const QRoot = lazy(() => import('./q/QRoot'))
const QWatch = lazy(() => import('./q/QWatch').then(({ QWatch }) => ({ default: QWatch })))
const coachNavigation = {
  openQ: () => void switchTab('q'),
  openTrades: () => void switchTab('trades'),
  openNews: () => void switchTab('news')
}

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element || !element.tagName) return false
  return element.isContentEditable || element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT'
}

/** Something over the views that cannot be drawn closes, and the views are as they were. */
const closed = (close: () => void) => (): void => {
  close()
  toast('That could not be shown. Try it again.', { kind: 'error' })
}

/** The board is what he sees, with nothing open over it. */
function onBoard(): boolean {
  const { tab, view } = useStore.getState()
  return tab === 'notes' && view.mode === 'board' && overlayDepth() === 0
}

const SyncPanel = lazy(async () => ({ default: (await import('./components/SyncPanel')).SyncPanel }))
// Mounted alongside QRoot inside the same Suspense boundary. This waits for
// the home/focus listener even on a cold --q launch with a restored note.
function QActivation() {
  const request = useStore((s) => s.qRequest)
  useEffect(() => {
    if (request === null) return
    let cancelled = false
    const cancel = () => {
      if (useStore.getState().qRequest === request) setState({ qRequest: null })
    }
    window.dispatchEvent(new CustomEvent('q-focus'))
    const activate = async () => {
      if (cancelled || document.hidden || useStore.getState().tab !== 'q') return cancel()
      // qActive acknowledges availability of audio permission in the main process.
      const [{ requestListen }] = await Promise.all([import('./q/activation'), api.qActive(true)])
      const state = useStore.getState()
      if (cancelled || state.qRequest !== request || state.tab !== 'q') return
      cancel()
      if (document.hidden || state.panel || state.preview || state.capture) return
      if (performance.now() - request < 5000) requestListen()
    }
    const frame = requestAnimationFrame(() => void activate().catch(cancel))
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
    }
  }, [request])
  return null
}

export function App() {
  const ready = useStore((s) => s.ready)
  const loadError = useStore((s) => s.loadError)
  const view = useStore((s) => s.view)
  const tab = useStore((s) => s.tab)
  const panel = useStore((s) => s.panel)
  const prefs = useStore((s) => s.prefs)
  const shortcut = useStore((s) => s.shortcut)
  const noticeDismissed = useStore((s) => s.shortcutNoticeDismissed)
  const announcement = useStore((s) => s.announcement)
  const [returning, setReturning] = useState(false)
  const wasNote = useRef(false)
  // Once shown, Trades stays mounted (hidden) so it keeps its place when he comes back to it.
  const [tradesOpened, setTradesOpened] = useState(false)
  if (tab === 'trades' && !tradesOpened) setTradesOpened(true)
  const [newsOpened, setNewsOpened] = useState(false)
  if (tab === 'news' && !newsOpened) setNewsOpened(true)

  // Once the window has settled: fetch the trade box's code, so the "log a trade" hotkey opens
  // it in the frame it is pressed. One request when idle; nothing is loaded from the journal itself.
  useEffect(() => {
    if (!ready) return
    const handle = window.requestIdleCallback(() => void preloadTradeBox().catch(() => undefined), { timeout: 4000 })
    return () => window.cancelIdleCallback(handle)
  }, [ready])
  // ... and the word list, so the first line of the morning is fixed like every other.
  useEffect(() => {
    if (!ready) return
    const handle = window.requestIdleCallback(() => void loadSpelling().catch(() => undefined), { timeout: 6000 })
    return () => window.cancelIdleCallback(handle)
  }, [ready])

  useEffect(() => {
    // Then, once: a quiet line when this start made the update's safety copy or restored one.
    void initialize().then(() => {
      void announceUpgrade()
      // After a crash: a quick note left in its strip goes into its day's log, as quitting puts it
      // there, and a drawing left on its sheet opens again over its note.
      void finishQuickNote()
      reopenSheet()
    })
    // Cancel even if Q is still loading. An ordinary restore must never start a mic.
    // Losing focus to the chart on another monitor is fine while Q stays visible.
    const onVisibility = () => {
      if (document.hidden && useStore.getState().qRequest !== null) setState({ qRequest: null })
    }
    document.addEventListener('visibilitychange', onVisibility)
    const unsubscribe = [
      () => document.removeEventListener('visibilitychange', onVisibility),
      // The main process asks for pending edits to be written before hiding or quitting.
      api.on('flush-request', ({ token, last }) => void flushAll(last).then((saved) => api.flushDone(token, saved))),
      registerFinisher(finishQuickNote, 'end'),
      startSync(),
      api.on('shortcut-status', (status) => setState({ shortcut: status })),
      api.on('hotkey-status', (statuses) => setState({ hotkeys: statuses })),
      // Hotkeys the window acts on: quick note, risk calculator, today's log, see-through.
      api.on('hotkey', handleHotkey),
      api.on('snapshot', (event) => void handleSnapshot(event)),
      api.on('candle-close', handleCandleClose),
      // Only the desktop tests move the clock, and they go on once it says here that it is in.
      api.on('clock', ({ offsetMs }) => {
        setState({ clockOffsetMs: offsetMs })
        document.documentElement.dataset.clock = String(offsetMs)
      }),
      api.on('window-status', (status) => setState({ windowStatus: status })),
      api.on('preferences-changed', (next) => setState({ prefs: next })),
      api.on('menu-edit', ({ command }) => undoFromMenu(command)),
      api.on('trouble', ({ text }) => {
        toast(text, { kind: 'error', duration: 9000 })
        setState((s) => ({ app: s.app && { ...s.app, errors: true } }))
      }),
      // "Solid while I use it" needs to know when the pointer is over the notes.
      trackPointerForOpacity(),
      // An opacity chosen in the tray while the opacity control is open reaches the window too.
      followStoredOpacity()
    ]
    return () => unsubscribe.forEach((off) => off())
  }, [])

  // Tell the launcher that initialization finished, including any restored note.
  // On Windows this also keeps the active tab and the pinnable shortcut in sync.
  useEffect(() => {
    if (ready && !loadError) void api.qActive(tab === 'q')
    if (tab !== 'q' && useStore.getState().qRequest !== null) setState({ qRequest: null })
  }, [ready, loadError, tab])

  // Appearance and writing defaults are plain CSS variables on the document.
  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = prefs.theme
    root.style.setProperty('--note-font', fontVar(prefs.fontFamily))
    root.style.setProperty('--note-size', `${prefs.fontSize}px`)
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const apply = (): void => {
      root.dataset.motion = prefs.reducedMotion === 'on' || (prefs.reducedMotion === 'system' && media.matches) ? 'reduce' : 'normal'
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [prefs.theme, prefs.fontFamily, prefs.fontSize, prefs.reducedMotion])

  // A short "back out to the board" transition when leaving a note.
  useEffect(() => {
    if (view.mode === 'board' && wasNote.current) {
      setReturning(true)
      const timer = window.setTimeout(() => setReturning(false), 260)
      wasNote.current = false
      return () => window.clearTimeout(timer)
    }
    wasNote.current = view.mode === 'note'
  }, [view.mode])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const mod = event.ctrlKey || event.metaKey
      if (event.key === 'Enter' && !mod && !event.altKey && !event.shiftKey && !event.repeat && !event.defaultPrevented && document.activeElement === document.body && onBoard()) {
        // No card has the keyboard: Enter is the next note.
        event.preventDefault()
        void nextNote()
        return
      }
      if (!mod || event.altKey) return
      // Ctrl+Shift+Minus / Ctrl+Shift+Plus: window opacity, from anywhere in the window.
      const opacitySteps = opacityShortcutSteps(event)
      if (opacitySteps !== 0) {
        event.preventDefault()
        stepWindowOpacity(opacitySteps, 'shortcut')
        return
      }
      // Quick note, the risk calculator and the trade box keep the keyboard to themselves while open.
      if (useStore.getState().capture) return
      const key = event.key.toLowerCase()
      const inFront = useStore.getState().tab
      if ((key === '1' || key === '2' || key === '3' || key === '4') && !event.shiftKey) {
        event.preventDefault()
        if (key === '4') {
          if (!event.repeat) void openQFromUser()
        } else void switchTab(key === '1' ? 'notes' : key === '2' ? 'trades' : 'news')
      } else if ((key === 'k' || key === 'f') && !event.shiftKey) {
        event.preventDefault()
        openPanel('find')
      } else if (key === ',' && !event.shiftKey) {
        event.preventDefault()
        openPanel('settings')
      } else if (inFront === 'trades') {
        // In Trades these keys belong to the journal; they never reach the board underneath.
        // An open page is the tab's ground (it sits on the Esc stack): these keys work there too.
        const journalActions = journalIfLoaded()
        if (overlayDepth() !== (journalActions?.baseDepth() ?? 0) || isTypingTarget(event.target)) return
        if (event.shiftKey) {
          // Ctrl+Shift+E: Eval | Funded, the calendar the whole tab shows (DAY.md 5.1).
          if (key === 'e') {
            event.preventDefault()
            if (!event.repeat) journalActions?.toggleBook()
          }
          return
        }
        if (key === 'n') {
          event.preventDefault()
          journalActions?.caretToBox()
        } else if (key === 'z') {
          event.preventDefault()
          void journalActions?.undoJournal()
        }
      } else if (inFront === 'notes' && key === 'n' && !event.shiftKey) {
        // On the board, and in a note, which is logged first.
        const open = useStore.getState().view.mode === 'note'
        if (event.repeat || overlayDepth() > (open ? 1 : 0) || useDrawingSession.getState().target) return
        event.preventDefault()
        void nextNote()
      } else if (key === 'z' && !event.shiftKey && onBoard() && !isTypingTarget(event.target)) {
        event.preventDefault()
        void undoLast()
      }
    }
    // Pasted on the board: a new note with it in it.
    const onPaste = (event: ClipboardEvent): void => {
      if (event.defaultPrevented || !onBoard() || isTypingTarget(event.target) || useStore.getState().capture) return
      const files = picturesToPaste(event.clipboardData)
      const html = event.clipboardData?.getData('text/html') ?? ''
      const text = event.clipboardData?.getData('text/plain') ?? ''
      if (files.length === 0 && !text.trim()) return
      event.preventDefault()
      void nextNote(files, files.length > 0 ? undefined : { html, text })
    }
    // Files dropped outside a drop zone must not make the window navigate to them.
    const blockDrop = (event: DragEvent): void => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
    }
    const onDrop = (event: DragEvent): void => {
      const { tab } = useStore.getState()
      if (!event.defaultPrevented && (tab === 'notes' || tab === 'news')) giveExport([...(event.dataTransfer?.files ?? [])])
      blockDrop(event)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('paste', onPaste)
    window.addEventListener('dragover', blockDrop)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('dragover', blockDrop)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('paste', onPaste)
    }
  }, [])

  return (
    <div className={`app${returning ? ' is-returning' : ''}`} data-view={tab === 'notes' ? view.mode : 'board'} data-tab={tab} data-ready={ready}>
      <ErrorBoundary where="the title bar">
        <TitleBar />
      </ErrorBoundary>
      {shortcut.enabled && !shortcut.registered && !noticeDismissed && ready ? (
        <div className="banner" role="alert" data-testid="shortcut-banner">
          <span>{shortcut.error ?? 'The show/hide shortcut could not be registered.'} It will not open your notes until you pick another.</span>
          <button type="button" className="link-button" onClick={() => openPanel('settings')}>
            Choose another shortcut
          </button>
          <button type="button" className="banner-close" aria-label="Dismiss" onClick={() => setState({ shortcutNoticeDismissed: true })}>
            <X size={14} />
          </button>
        </div>
      ) : null}

      <main className="stage">
        {loadError ? (
          <div className="load-error" role="alert">
            <h1>Your notes could not be loaded</h1>
            <p>{loadError}</p>
            <button type="button" className="primary-button" onClick={() => void initialize()}>
              Try again
            </button>
          </div>
        ) : (
          <>
            <ErrorBoundary where="the board" hidden={view.mode !== 'board' || tab !== 'notes'}>
              <Board hidden={view.mode !== 'board' || tab !== 'notes'} />
            </ErrorBoundary>
            {view.mode === 'note' ? (
              <ErrorBoundary key={view.noteId} where="an open note" hidden={tab !== 'notes'} before={redrawNote} back={() => void leaveNote()}>
                <NoteEditor key={view.noteId} view={view} hidden={tab !== 'notes'} />
              </ErrorBoundary>
            ) : null}
            {tradesOpened ? (
              <ErrorBoundary where="Trades" hidden={tab !== 'trades'}>
                <Suspense fallback={null}>
                  <TradesRoot hidden={tab !== 'trades'} />
                </Suspense>
              </ErrorBoundary>
            ) : null}
            {tab === 'q' && ready ? (
              <ErrorBoundary where="Q">
                <Suspense fallback={null}>
                  <QRoot {...coachNavigation} />
                  <QActivation />
                </Suspense>
              </ErrorBoundary>
            ) : null}
            {newsOpened ? (
              <ErrorBoundary where="News" hidden={tab !== 'news'}>
                <Suspense fallback={null}>
                  <NewsRoot hidden={tab !== 'news'} />
                </Suspense>
              </ErrorBoundary>
            ) : null}
          </>
        )}
      </main>

      <ErrorBoundary where={`the ${panel} panel`} instead={null} onBroken={closed(closePanel)}>
        {panel === 'find' || panel === 'pins' ? <FindPalette mode={panel} /> : null}
        {panel === 'settings' ? <SettingsPanel /> : null}
        {panel === 'backup' ? <BackupPanel /> : null}
        {panel === 'trash' ? <TrashPanel /> : null}
        {panel === 'sync' ? (
          <Suspense fallback={null}>
            <SyncPanel />
          </Suspense>
        ) : null}
      </ErrorBoundary>
      {/* What watches in the background fails in silence; the error log has it. */}
      {ready && !loadError ? (
        <>
          <ErrorBoundary where="Q, in the background" instead={null}>
            <Suspense fallback={null}>
              <QWatch {...coachNavigation} />
            </Suspense>
          </ErrorBoundary>
          <ErrorBoundary where="the lab, in the background" instead={null}>
            <Suspense fallback={null}>
              <TapeWatch />
              <LabWatch />
            </Suspense>
          </ErrorBoundary>
        </>
      ) : null}
      <ErrorBoundary where="a picture" instead={null} onBroken={closed(closeImagePreview)}>
        <ImagePreview />
      </ErrorBoundary>
      <ErrorBoundary where="a strip a hotkey opens" instead={null} onBroken={closed(endCapture)}>
        <HotkeyPanels />
      </ErrorBoundary>
      <ErrorBoundary where="a message" instead={null} onBroken={() => setState({ toasts: [] })}>
        <Toasts />
      </ErrorBoundary>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </div>
  )
}
