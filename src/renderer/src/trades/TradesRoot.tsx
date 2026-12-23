/**
 * The Trades tab: the strip (Eval | Funded, then Calendar, Trades, Stats, Study: DAY.md 5.1), the
 * lens (which accounts, which period, dollars or R), the chips of the filters in force, and under
 * them the view. The switch at the start of the strip flips the whole tab between his two
 * calendars (BookSwitch.tsx); the tab carries the calendar's accent (`data-book`). The tab opens
 * on the calendar. The list of trades is called "Trades" wherever he reads
 * it; in the code, in the stored view key and in the test ids it is still the log. Pages
 * (an entry, a day, the study player, compare) open over all of it in the note editor's
 * Back-bar pattern; Journal setup opens as a sheet.
 *
 * Loaded lazily by App the first time the tab is shown, and kept mounted (hidden) afterwards so
 * the Log keeps its place. Calendar and Stats are unmounted whenever they are not showing.
 * Nothing here runs at rest: no timers, no polling.
 *
 * The views are the stage-B components; until they exist their stubs stand in.
 */
import { ChevronDown, FileUp, MoreHorizontal, Settings2, Table2 } from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { isDayKey } from '@shared/trades/time'
import { ACCOUNT_KINDS, type Book, type Period, type Scope, type TradesViewKey } from '@shared/trades/types'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { IconButton, MenuList, Popover, Segmented, type MenuEntry } from '../components/ui'
import { useEscape } from '../lib/escape'
import { hasFiles, imageFilesFrom } from '../lib/images'
import { announce, toast } from '../state/actions'
import {
  addShots,
  backPage,
  closeImport,
  closeSetup,
  ensureJournalLoaded,
  exportCsv,
  openSetup,
  setPeriod,
  setScope,
  setUnit,
  setView
} from './actions'
import { BookSwitch } from './BookSwitch'
import { CalendarView } from './calendar/CalendarView'
import { DayPage } from './day/DayPage'
import { EntryPage } from './entry/EntryPage'
import { readKeptWords } from './entry/keptWords'
import { periodLabel, scopeLabel } from './format'
import { endImportToast } from './import/afterImport'
import { DownloadsLine } from './import/DownloadsLine'
import { lookInDownloads } from './import/downloads'
import { giveFiles, isImportFile } from './import/given'
import { ImportSheet, pictureOnSheet } from './import/ImportSheet'
import { WalkPage } from './import/WalkPage'
import { FilterRow } from './log/FilterRow'
import { LogView } from './log/LogView'
import { bothCalendarsUnderLens, useConfig, useLens, useQueryContext, useShowingBook, useToday } from './select'
import { JournalSetup } from './setup/JournalSetup'
import { StatsView } from './stats/StatsView'
import { getTrades, topPage, useTrades, type TradesPage } from './store'
import { ComparePage } from './study/ComparePage'
import { StudyPlayer } from './study/StudyPlayer'
import { StudyView } from './study/StudyView'
import { Picker, type PickerOption } from './ui/Picker'

const VIEWS: ReadonlyArray<{ key: TradesViewKey; label: string }> = [
  { key: 'calendar', label: 'Calendar' },
  { key: 'log', label: 'Trades' },
  { key: 'stats', label: 'Stats' },
  { key: 'study', label: 'Study' }
]

/** A picture's name, for a file the system dropped with no type at all. */
const PICTURE_NAME = /\.(png|jpe?g|gif|webp|bmp|avif)$/i

const untypedPicture = (file: File): boolean => file.type === '' && PICTURE_NAME.test(file.name)

/** The pictures dropped; one with no type is typed by its name, so it is taken (or answered) as a picture, never as an export. */
function picturesIn(transfer: DataTransfer): File[] {
  const untyped = Array.from(transfer.files ?? []).filter(untypedPicture)
  return [
    ...imageFilesFrom(transfer),
    ...untyped.map((file) => {
      const ext = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase()
      return new File([file], file.name, { type: `image/${ext === 'jpg' ? 'jpeg' : ext}`, lastModified: file.lastModified })
    })
  ]
}

const KIND_LABELS = { evaluation: 'Evals', funded: 'Funded', personal: 'Personal', sim: 'Sim' } as const

// ---------------------------------------------------------------- the strip

/** Calendar, Trades, Stats, Study: a tablist in the Find palette's tab style. ← → move between them. */
function ViewTabs({ view }: { view: TradesViewKey }) {
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return
    if (event.ctrlKey || event.altKey || event.metaKey) return
    event.preventDefault()
    const at = VIEWS.findIndex((item) => item.key === view)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? VIEWS.length - 1 : (at + (event.key === 'ArrowRight' ? 1 : -1) + VIEWS.length) % VIEWS.length
    choose(VIEWS[next]!.key)
    event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus()
  }
  return (
    <div className="palette-tabs trades-tabs" role="tablist" aria-label="Views of the journal" onKeyDown={onKeyDown}>
      {VIEWS.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          id={`trades-tab-${item.key}`}
          aria-selected={view === item.key}
          aria-controls="trades-view"
          tabIndex={view === item.key ? 0 : -1}
          className={view === item.key ? 'is-selected' : ''}
          onClick={() => choose(item.key)}
          data-testid={`trades-tab-${item.key}`}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

function choose(view: TradesViewKey): void {
  if (getTrades().config.ui.view === view) return
  setView(view)
  announce(VIEWS.find((item) => item.key === view)!.label)
}

/** Which accounts money is added over: all, a kind, a firm, a group, or the ones he ticks. */
function AccountsMenu() {
  const config = useConfig()
  const scope = useLens().scope
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<'menu' | 'choose' | null>(null)
  const accounts = useMemo(() => config.accounts.filter((account) => !account.archived), [config.accounts])
  const firms = useMemo(() => [...new Set(accounts.map((account) => account.firm).filter(Boolean))], [accounts])
  const kinds = ACCOUNT_KINDS.filter((kind) => accounts.some((account) => account.kind === kind))

  const set = (next: Scope): void => {
    setScope(next)
    announce(`Showing ${scopeLabel(next, config).toLowerCase()}.`)
  }
  const entries: MenuEntry[] = [{ label: 'All accounts', checked: scope.type === 'all', onSelect: () => set({ type: 'all' }) }]
  if (kinds.length > 0) {
    entries.push({ kind: 'separator' }, { kind: 'label', label: 'Kind' })
    for (const kind of kinds) entries.push({ label: KIND_LABELS[kind], checked: scope.type === 'kind' && scope.kind === kind, onSelect: () => set({ type: 'kind', kind }) })
  }
  if (firms.length > 0) {
    entries.push({ kind: 'separator' }, { kind: 'label', label: 'Firm' })
    for (const firm of firms) entries.push({ label: firm, checked: scope.type === 'firm' && scope.firm === firm, onSelect: () => set({ type: 'firm', firm }) })
  }
  if (config.groups.length > 0) {
    entries.push({ kind: 'separator' }, { kind: 'label', label: 'Group' })
    for (const group of config.groups) entries.push({ label: group.name, checked: scope.type === 'group' && scope.groupId === group.id, onSelect: () => set({ type: 'group', groupId: group.id }) })
  }
  entries.push({ kind: 'separator' })
  if (accounts.length > 0) entries.push({ label: 'Choose accounts…', checked: scope.type === 'accounts', onSelect: () => setOpen('choose') })
  entries.push({ label: 'Journal setup…', icon: <Settings2 size={15} />, onSelect: () => openSetup('accounts') })

  const options: PickerOption[] = accounts.map((account) => ({ id: account.id, label: account.name, hint: account.firm || KIND_LABELS[account.kind] }))
  return (
    <>
      <button
        ref={button}
        type="button"
        className="lens-button"
        aria-haspopup="menu"
        aria-expanded={open !== null}
        onClick={() => setOpen(open ? null : 'menu')}
        data-testid="lens-accounts"
      >
        <span className="lens-button-text">{scopeLabel(scope, config)}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <Popover anchor={button.current} open={open === 'menu'} onClose={() => setOpen(null)} align="end" role="menu" label="Accounts">
        {/* Choosing "Choose accounts…" swaps the menu for the picker instead of closing. */}
        <MenuList entries={entries} onDone={() => setOpen((now) => (now === 'menu' ? null : now))} />
      </Popover>
      <Picker
        anchor={button.current}
        open={open === 'choose'}
        onClose={() => setOpen(null)}
        label="Accounts"
        multi
        options={options}
        selected={scope.type === 'accounts' ? scope.accountIds : []}
        onChange={(ids) => setScope(ids.length > 0 ? { type: 'accounts', accountIds: ids } : { type: 'all' })}
        onEditList={() => openSetup('accounts')}
      />
    </>
  )
}

const PERIODS: ReadonlyArray<Exclude<Period, { type: 'range' }>> = [{ type: 'all' }, { type: 'today' }, { type: 'week' }, { type: 'month' }, { type: 'last-month' }, { type: 'year' }]

/** The period the lens covers: all time until changed, the usual stretches, or two dates of his own. */
function PeriodMenu() {
  const period = useLens().period
  const today = useToday()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<'menu' | 'range' | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const set = (next: Period): void => {
    setPeriod(next)
    announce(`Showing ${periodLabel(next, today).toLowerCase()}.`)
  }
  const entries: MenuEntry[] = [
    ...PERIODS.map((item): MenuEntry => ({ label: periodLabel(item, today), checked: period.type === item.type, onSelect: () => set(item) })),
    { kind: 'separator' },
    {
      label: 'Custom range…',
      checked: period.type === 'range',
      onSelect: () => {
        setFrom(period.type === 'range' ? period.from : today)
        setTo(period.type === 'range' ? period.to : today)
        setOpen('range')
      }
    }
  ]
  const valid = isDayKey(from) && isDayKey(to)
  const apply = (): void => {
    if (!valid) return
    // Typed the wrong way round: taken as the same stretch.
    set(from <= to ? { type: 'range', from, to } : { type: 'range', from: to, to: from })
    setOpen(null)
    button.current?.focus()
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className="lens-button"
        aria-haspopup="menu"
        aria-expanded={open !== null}
        onClick={() => setOpen(open ? null : 'menu')}
        data-testid="lens-period"
      >
        <span className="lens-button-text">{periodLabel(period, today)}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <Popover anchor={button.current} open={open === 'menu'} onClose={() => setOpen(null)} align="end" role="menu" label="Period">
        <MenuList entries={entries} onDone={() => setOpen((now) => (now === 'menu' ? null : now))} />
      </Popover>
      <Popover anchor={button.current} open={open === 'range'} onClose={() => setOpen(null)} align="end" label="Custom range" className="lens-range">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            apply()
          }}
        >
          <label>
            <span>From</span>
            <input type="date" value={from} max="9999-12-31" onChange={(event) => setFrom(event.target.value)} data-autofocus data-testid="range-from" />
          </label>
          <label>
            <span>To</span>
            <input type="date" value={to} max="9999-12-31" onChange={(event) => setTo(event.target.value)} data-testid="range-to" />
          </label>
          <button type="submit" className="primary-button" disabled={!valid}>
            Show
          </button>
        </form>
      </Popover>
    </>
  )
}

/** Import trades…, Journal setup and the CSV export. (The Log adds its own controls beside its view bar.) */
function MoreMenu() {
  const button = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const entries: MenuEntry[] = [
    // Straight to the file picker: the review sheet opens once there is a file to review.
    {
      label: 'Import trades…',
      icon: <FileUp size={15} />,
      onSelect: () => {
        // The keyboard goes back to "⋯" first: that is where it returns when the sheet closes.
        button.current?.focus({ preventScroll: true })
        picker.current?.click()
      }
    },
    { label: 'Journal setup', icon: <Settings2 size={15} />, onSelect: () => openSetup('accounts') },
    {
      label: 'Export CSV',
      icon: <Table2 size={15} />,
      onSelect: () => {
        // Both calendars under the lens, in the Log's order: the file says which each row is in.
        void exportCsv(bothCalendarsUnderLens(), { both: true })
      }
    }
  ]
  return (
    <>
      <IconButton ref={button} label="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="trades-more">
        <MoreHorizontal size={16} />
      </IconButton>
      <Popover anchor={button.current} open={open} onClose={() => setOpen(false)} align="end" role="menu" label="More">
        <MenuList entries={entries} onDone={() => setOpen(false)} />
      </Popover>
      <input
        ref={picker}
        type="file"
        accept=".csv,text/csv"
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        data-testid="import-picker"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? [])
          // The same file can be chosen again later.
          event.currentTarget.value = ''
          void giveFiles(files)
        }}
      />
    </>
  )
}

function Strip() {
  const view = useTrades((s) => s.config.ui.view)
  const unit = useLens().unit
  return (
    <div className="trades-strip" data-testid="trades-strip">
      <BookSwitch />
      <ViewTabs view={view} />
      <div className="trades-lens" role="group" aria-label="What the figures cover">
        <AccountsMenu />
        <PeriodMenu />
        <Segmented
          label="Results in dollars or R"
          value={unit}
          options={[
            { value: 'money', label: '$' },
            { value: 'r', label: 'R' }
          ]}
          onChange={(next) => {
            setUnit(next)
            announce(next === 'r' ? 'Results in R. Dollar figures are hidden.' : 'Results in dollars.')
          }}
        />
        <MoreMenu />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- pages

const PAGE_NAMES: Record<TradesPage['kind'], string> = { entry: 'Entry', day: 'Day', study: 'Study', compare: 'Side by side', walk: 'Going through the day' }

/**
 * A page over the strip. Esc goes back one level; the keyboard moves into the page when it
 * opens and returns to where it was when it closes. Drawn anew when Eval | Funded flips (the
 * shell keys it by the calendar too): a day's page left open opens as that date's page of the
 * other calendar, with its usual opening and the keyboard on it.
 */
function PageLayer({ page, hidden, book }: { page: TradesPage; hidden: boolean; book: Book }) {
  const layer = useRef<HTMLElement>(null)
  // Left open behind the Notes tab, the page is not "on top": Esc and the board's keys are the board's.
  useEscape(!hidden, backPage)
  useEffect(() => {
    const before = document.activeElement
    layer.current?.focus({ preventScroll: true })
    return () => {
      if (before instanceof HTMLElement && before.isConnected && before.offsetParent !== null) before.focus({ preventScroll: true })
    }
  }, [])
  return (
    <section ref={layer} className="focus-view trades-page" tabIndex={-1} aria-label={PAGE_NAMES[page.kind]} data-page={page.kind}>
      <ErrorBoundary where={`Trades, the page ${page.kind}`} hidden={hidden} back={backPage}>
        {page.kind === 'day' ? <DownloadsLine /> : null}
        {page.kind === 'entry' ? (
          <EntryPage key={page.entryId} entryId={page.entryId} />
        ) : page.kind === 'day' ? (
          <DayPage key={page.day} day={page.day} book={book} />
        ) : page.kind === 'study' ? (
          <StudyPlayer ids={page.ids} index={page.index} />
        ) : page.kind === 'walk' ? (
          <WalkPage ids={page.ids} index={page.index} />
        ) : (
          <ComparePage pinnedId={page.pinnedId} otherIds={page.otherIds} />
        )}
      </ErrorBoundary>
    </section>
  )
}

/** A sheet that cannot be drawn closes, and the tab is as it was. */
const closed = (close: () => void) => (): void => {
  close()
  toast('That could not be shown. Try it again.', { kind: 'error' })
}

// ---------------------------------------------------------------- the pieces (a test page)

/** The shared pieces on one sheet (ui/Pieces.tsx): fetched only when asked for. */
const Pieces = lazy(() => import('./ui/Pieces'))

/**
 * True while the window's address ends in "#pieces". Only the desktop tests set that, to look at
 * the shared pieces in the three themes; the app itself never does.
 */
function usePiecesPage(): boolean {
  const [shown, setShown] = useState(() => window.location.hash === '#pieces')
  useEffect(() => {
    const onHash = (): void => setShown(window.location.hash === '#pieces')
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  return shown
}

// ---------------------------------------------------------------- the tab

export default function TradesRoot({ hidden }: { hidden: boolean }) {
  const loaded = useTrades((s) => s.loaded)
  const loadError = useTrades((s) => s.loadError)
  const view = useTrades((s) => s.config.ui.view)
  const depth = useTrades((s) => s.pages.length)
  const page = useTrades((s) => topPage(s))
  const setup = useTrades((s) => s.setup)
  const importing = useTrades((s) => s.importing)
  const book = useShowingBook()
  const pieces = usePiecesPage()
  const root = useRef<HTMLElement>(null)
  const [dropping, setDropping] = useState(false)

  // Coming to the front: a key pressed next must not land on something the Notes tab left
  // focused and that is now hidden.
  useEffect(() => {
    if (hidden) {
      // Going behind Notes: nothing in here keeps the keyboard (a focused box or field holds Esc while focused).
      const active = document.activeElement
      if (active instanceof HTMLElement && root.current?.contains(active)) active.blur()
      return
    }
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || active === document.body || active.offsetParent === null) root.current?.focus({ preventScroll: true })
  }, [hidden])

  // Words he was still writing when the app last ended are stored, not read yet.
  useEffect(() => {
    if (loaded) void readKeptWords()
  }, [loaded])

  // The import's toast lasts until the page changes: the day's page it opens says what came in,
  // and its Undo must not stay over other pages beside theirs. Before paint, so it never flickers.
  useLayoutEffect(() => endImportToast(), [page, view, hidden])

  // What is new in Downloads (IMPORT.md 5.1) is asked once each time the tab comes to the front,
  // and each time the window gets the focus while it is in front: events, never a timer.
  useEffect(() => {
    if (hidden) return
    void lookInDownloads()
    const onFocus = (): void => void lookInDownloads()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [hidden])

  // Ctrl+V with a picture and no words on the clipboard: onto the entry page showing, else the box's draft.
  const onPaste = (event: ReactClipboardEvent): void => {
    const files = imageFilesFrom(event.clipboardData)
    if (files.length === 0 || event.clipboardData.getData('text/plain') !== '') return
    event.preventDefault()
    void addShots(files, 'auto')
  }
  const onDragOver = (event: ReactDragEvent): void => {
    if (!hasFiles(event.dataTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    if (!dropping) setDropping(true)
  }
  const onDrop = (event: ReactDragEvent): void => {
    setDropping(false)
    // Pictures go where they went before; any other file is one for the import (the copier's .csv).
    const pictures = picturesIn(event.dataTransfer)
    const others = Array.from(event.dataTransfer.files ?? []).filter((file) => isImportFile(file) && !untypedPicture(file))
    if (pictures.length === 0 && others.length === 0) return
    event.preventDefault()
    // On the open import sheet a picture is not what it takes: the sheet says so.
    if (pictures.length > 0 && !(getTrades().importing && pictureOnSheet())) void addShots(pictures, 'auto')
    if (others.length > 0 && loaded) void giveFiles(others)
  }

  return (
    <section
      ref={root}
      className={`trades${dropping ? ' is-drop-target' : ''}`}
      hidden={hidden}
      tabIndex={-1}
      aria-label="Trades"
      data-testid="trades"
      data-loaded={loaded}
      data-book={book}
      onPaste={onPaste}
      onDragOver={onDragOver}
      onDragLeave={(event) => {
        if (event.target === event.currentTarget) setDropping(false)
      }}
      onDrop={onDrop}
    >
      {!loaded ? (
        loadError ? (
          <div className="load-error" role="alert" data-testid="trades-load-error">
            <h1>Your journal could not be loaded</h1>
            <p>{loadError}</p>
            <button type="button" className="primary-button" onClick={() => void ensureJournalLoaded()}>
              Try again
            </button>
          </div>
        ) : null
      ) : (
        <>
          <Strip />
          {/* The Log draws its chips under its own view bar, by "+ Filter". */}
          {view === 'log' ? null : <FilterRow />}
          <div className="trades-view" id="trades-view" role="tabpanel" aria-labelledby={`trades-tab-${view}`}>
            <ErrorBoundary key={view} where={`Trades, the ${view}`} hidden={hidden}>
              {/* On the calendar; with the day's page open the line is on that page instead (PageLayer). */}
              {view === 'calendar' && !hidden && !page ? <DownloadsLine /> : null}
              {view === 'log' ? <LogView /> : view === 'study' ? <StudyView /> : hidden ? null : view === 'calendar' ? <CalendarView /> : view === 'stats' ? <StatsView /> : null}
            </ErrorBoundary>
          </div>
          {page ? <PageLayer key={`${depth}|${book}`} page={page} hidden={hidden} book={book} /> : null}
          <ErrorBoundary where="Journal setup" instead={null} onBroken={closed(closeSetup)}>
            {setup ? <JournalSetup section={setup} /> : null}
          </ErrorBoundary>
          <ErrorBoundary where="the import" instead={null} onBroken={closed(closeImport)}>
            {importing ? <ImportSheet files={importing.files} /> : null}
          </ErrorBoundary>
          {pieces ? (
            <section className="focus-view trades-page" aria-label="The shared pieces" data-page="pieces">
              <Suspense fallback={null}>
                <Pieces />
              </Suspense>
            </section>
          ) : null}
        </>
      )}
    </section>
  )
}
