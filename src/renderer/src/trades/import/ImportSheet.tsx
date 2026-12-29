/**
 * The import's review sheet (IMPORT.md 5.1 as changed by DAY.md 5.10): what the files he gave
 * would do, before anything is saved. The shell shows it while the store's `importing` is set
 * (`openImport(files)`, `closeImport()`); with no files it asks for them.
 *
 * Read at a glance: what the file made, how many trades, and the button. Under that, only what
 * applies: a warning in his words, the one question about the clock, the accounts the file names
 * that are new (a short name each), "Also on" for a file of one account, the trades with what
 * happens to each, each account's total. Enter imports, Esc cancels; one Undo takes it back.
 *
 * Nothing is kept here but what he chose on the sheet; the review itself is worked out by
 * flow.ts from the files and the journal each time either changes.
 *
 * Eval | Funded (DAY.md 5.1, 5.10): one file has every account in it, and each account's part of a
 * trade goes to the calendar of that account's kind. A new account's kind stands beside its name,
 * set beforehand. When the trades go anywhere but simply to the calendar showing, one line above the
 * button says where ("8 trades to Eval, 8 to Funded"), and what they make is said for each calendar
 * by itself: the money of the two is never added.
 *
 * A trade he threw away is not new: its line says "In Trash" and starts unticked; ticked, it says
 * "Back from Trash". What is in Trash is asked for once, before the first review is drawn.
 */
import { FileUp } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import '../../styles/trades-import.css'
import { newId } from '../../lib/ids'
import { announce, toast } from '../../state/actions'
import { appNow } from '../../state/store'
import { applyBatch, closeImport, dismissClockQuestion, openDay, saveConfig, switchClock, trashedTrades, undoBatchStep } from '../actions'
import { clock, count, dayLine, price, zoneName } from '../format'
import { BookTag } from '../BookSwitch'
import { useAllRecords, useClockQuestion, useConfig, useShowingBook, useToday, useUnit } from '../select'
import { KindSelect, MenuSelect } from '../setup/parts'
import type { ImportFile } from '../store'
import { Money } from '../ui/Money'
import { Side } from '../ui/Side'
import { WideSheet } from '../ui/WideSheet'
import { endImportToast, holdImportToast } from './afterImport'
import { keysOf } from './downloads'
import { applyImport, idBook, NEW_ACCOUNT, readFiles, reviewOf, startingChoices, stepsOf, withDismissed, withLine, type Choices, type Figures, type FileProblem, type NewAccount, type Review, type ReviewLine } from './flow'
import { giveFiles, isOversize } from './given'
import { BOOK_NAME, otherBook } from '@shared/trades/book'
import { platformName } from '@shared/trades/import'
import type { AccountKind, Entry } from '@shared/trades/types'

/** The words for a count of accounts in a sentence: "Both", "All 4". */
const allOf = (n: number): string => (n === 2 ? 'Both are' : `All ${n} are`)

// ---------------------------------------------------------------- choosing a file

/** A hidden file box and the button that opens it: `.csv`, several at once. */
function ChooseFiles({ label, className, autoFocus, testId }: { label: string; className: string; autoFocus?: boolean; testId: string }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className={className} onClick={() => input.current?.click()} data-autofocus={autoFocus ? '' : undefined} data-testid={testId}>
        {label}
      </button>
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        data-testid={`${testId}-input`}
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

/** No file yet, or none that could be read: where to get one. */
function AskForFile({ problems }: { problems: FileProblem[] }) {
  return (
    <div className="import-ask" data-testid="import-ask">
      <FileUp size={22} aria-hidden="true" className="import-ask-icon" />
      <p className="import-ask-lead">{problems.length > 0 ? 'Drop the copier’s file here instead.' : 'Drop the copier’s file here.'}</p>
      <p className="import-ask-help">In Tradesyncer, export “Orders history”. It lands in Downloads as orders_history_1.csv, with every account in it.</p>
    </div>
  )
}

/** Files that could not be read, each in plain words. `alone`: no other file was read, so nothing at all changes. */
function Problems({ problems, alone }: { problems: FileProblem[]; alone: boolean }) {
  if (problems.length === 0) return null
  return (
    <ul className="import-problems" data-testid="import-problems">
      {problems.map((problem, index) => (
        <li key={index} className="import-note is-main" role="alert" data-testid="import-problem">
          <span className="import-problem-name">{problem.name}</span>
          {problem.message}
          {alone && index === problems.length - 1 ? ' Nothing was changed.' : ''}
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------- the parts of a review

/** What the trades make in one calendar. `tagged`: they are in both, so it says which. */
function Figure({ made, showMoney, tagged }: { made: Figures; showMoney: boolean; tagged: boolean }) {
  const money = showMoney && made.sum !== null
  return (
    <p className={`import-figure${money ? '' : ' is-words'}`}>
      {money ? <Money cents={made.sum} size="xl" beforeFees={made.fees === 'some' ? 'some' : made.fees === 'before'} testId="import-sum" /> : count(made.tally.trades, 'trade', 'trades')}
      {tagged ? <BookTag book={made.of} testId="import-made-tag" /> : null}
    </p>
  )
}

/** How many trades, and how they went. */
function Tally({ made, showMoney, allHere }: { made: Figures; showMoney: boolean; allHere: boolean }) {
  const trades = count(made.tally.trades, 'trade', 'trades')
  return (
    <p className="import-tally" data-testid="import-tally">
      {/* The count in ink: with the money above and the button below, it is what he checks. */}
      <strong>{trades}</strong>
      {dayLine(made.tally).slice(trades.length)}
      {/* Money on accounts no file is from: how many, and that it is worked out. */}
      {made.copies ? ` · on ${count(made.copies.accounts, 'account', 'accounts')}, ${made.copies.worked} worked out by size` : ''}
      {showMoney && made.fees === 'after' ? ' · after fees' : ''}
      {allHere ? ' · all already here' : ''}
    </p>
  )
}

/** The trades went the same way in both calendars: one line says it. */
const wentAlike = (a: Figures, b: Figures): boolean => a.fees === b.fees && !a.copies && !b.copies && (['trades', 'wins', 'losses', 'flats'] as const).every((of) => a.tally[of] === b.tally[of])

function Hero({ review, lines, showMoney, allHere }: { review: Review; lines: number; showMoney: boolean; allHere: boolean }) {
  const once = review.also === null || wentAlike(review, review.also)
  const figures = review.also !== null && (showMoney || !once) ? [review, review.also] : [review]
  return (
    <header className="import-hero" data-testid="import-hero">
      <p className="import-source" data-testid="import-source">
        {review.sourceParts.account ? (
          <>
            {review.sourceParts.files}
            {' · '}
            <span className="import-source-name">{review.sourceParts.account.name}</span>
            {review.sourceParts.account.platform ? <span className="import-source-platform"> {review.sourceParts.account.platform}</span> : null}
            {review.sourceParts.when ? ` · ${review.sourceParts.when}` : ''}
          </>
        ) : (
          review.source
        )}
      </p>
      {review.tally.trades === 0 ? (
        <p className="import-figure is-words">{lines > 0 ? 'Nothing ticked' : review.skipped > 0 ? 'No account ticked' : 'No finished trades in this file'}</p>
      ) : (
        <>
          <div className="import-mades">
            {figures.map((made) => (
              <div key={made.of} className="import-made" data-testid="import-made" data-book={made.of}>
                <Figure made={made} showMoney={showMoney} tagged={figures.length === 2} />
                {once ? null : <Tally made={made} showMoney={showMoney} allHere={allHere} />}
              </div>
            ))}
          </div>
          {once ? <Tally made={review} showMoney={showMoney} allHere={allHere} /> : null}
        </>
      )}
    </header>
  )
}

function Warnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null
  return (
    <ul className="import-warnings" data-testid="import-warnings">
      {warnings.map((warning, index) => (
        <li key={index} className={`import-note${index === 0 ? ' is-main' : ''}`} data-testid="import-warning">
          {warning}
        </li>
      ))}
    </ul>
  )
}

/** DAY.md 5.11, asked once: the journal's clock is not this computer's. */
function ClockLine() {
  const question = useClockQuestion()
  if (!question) return null
  return (
    <div className="import-clock" role="group" aria-label="The journal’s clock" data-testid="import-clock">
      <p>
        This journal runs on {zoneName(question.journal)} time. Your computer is on {zoneName(question.computer)} time.
      </p>
      <span className="import-clock-actions">
        <button type="button" className="small-button" onClick={() => void switchClock(question.computer)} data-testid="import-clock-use">
          Use {zoneName(question.computer)} time
        </button>
        <button type="button" className="ghost-button" onClick={() => void dismissClockQuestion()} data-testid="import-clock-keep">
          Keep {zoneName(question.journal)} time
        </button>
      </span>
    </div>
  )
}

/**
 * A new account's name. The box is the browser's own (typing never redraws it); until he types a
 * name of his own it follows the kind and the firm, and emptied it goes back to doing so.
 */
function NameBox({ account, typed, onName }: { account: NewAccount; typed: boolean; onName: (text: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const element = input.current
    if (element && !typed && document.activeElement !== element && element.value !== account.prefilled) element.value = account.prefilled
  }, [account.prefilled, typed])
  return (
    <input
      ref={input}
      type="text"
      className="setup-input import-account-name"
      defaultValue={account.name}
      placeholder={account.prefilled}
      maxLength={80}
      autoComplete="off"
      spellCheck={false}
      aria-label={`Name for ${account.platform}`}
      data-testid="import-account-name"
      onInput={(event) => onName(event.currentTarget.value === account.prefilled ? '' : event.currentTarget.value)}
      onBlur={(event) => {
        if (event.currentTarget.value.trim() === '') event.currentTarget.value = account.prefilled
      }}
    />
  )
}

/** "This is my Eval 1" or "A new account": which account a file's account is, when he has accounts it could be. */
function TieMenu({ account, onTie }: { account: NewAccount; onTie: (id: string) => void }) {
  const options = [...account.offers.map((offer) => ({ value: offer.id, label: `This is my ${offer.name}` })), { value: NEW_ACCOUNT, label: 'A new account' }]
  return <MenuSelect value={account.tie ?? NEW_ACCOUNT} options={options} onChange={onTie} label={`Account for ${account.platform}`} testId="import-account-tie" className="import-account-tie" />
}

function NewAccounts({ accounts, choices, change }: { accounts: NewAccount[]; choices: Choices; change: (patch: Partial<Choices>) => void }) {
  if (accounts.length === 0) return null
  const n = accounts.length
  // His accounts with no platform name yet: each of the file's can be one of them.
  const asks = accounts.some((account) => account.offers.length > 0)
  const fresh = accounts.filter((account) => account.tie === null).length
  const setName = (platform: string, text: string): void => {
    const key = platformName(platform)
    const names = { ...choices.names }
    if (text.trim() === '') delete names[key]
    else names[key] = text
    change({ names })
  }
  const setTie = (platform: string, id: string): void => change({ ties: { ...choices.ties, [platformName(platform)]: id } })
  const setKind = (platform: string, kind: AccountKind): void => change({ kinds: { ...choices.kinds, [platformName(platform)]: kind } })
  const title = asks ? (n === 1 ? 'Which account is this?' : 'Which accounts are these?') : n === 1 ? 'The account in this file is new' : `${n} accounts in this file are new`
  return (
    <section className="import-section" aria-labelledby="import-accounts-title" data-testid="import-accounts">
      <h2 id="import-accounts-title">{title}</h2>
      <ul className={`import-accounts${asks ? ' has-ties' : ''}`}>
        {accounts.map((account) => {
          return (
            <li key={account.platform} className="import-account" data-testid="import-account" data-tie={account.tie ?? ''}>
              {asks ? <TieMenu account={account} onTie={(id) => setTie(account.platform, id)} /> : null}
              {account.tie === null ? (
                <>
                  <NameBox account={account} typed={choices.names[platformName(account.platform)] !== undefined} onName={(text) => setName(account.platform, text)} />
                  <KindSelect value={account.kind} label={`Kind of ${account.name}`} testId="import-account-kind" onChange={(kind) => setKind(account.platform, kind)} />
                </>
              ) : null}
              <span className="import-account-platform" title={account.platform}>
                {account.platform}
              </span>
            </li>
          )
        })}
      </ul>
      {fresh === 0 ? null : <NewFirm n={fresh} some={asks} choices={choices} change={change} />}
    </section>
  )
}

/** One firm for every new account. */
function NewFirm({ n, some, choices, change }: { n: number; some: boolean; choices: Choices; change: (patch: Partial<Choices>) => void }) {
  return (
    <p className="import-accounts-all">
      {/* Beside his own accounts, which ones are meant: the new ones. */}
      <span>{some ? (n === 1 ? 'The new one is' : `The ${n} new ones are`) : n === 1 ? 'It is' : allOf(n)} at</span>
      <input
        type="text"
        className="setup-input import-accounts-firm"
        defaultValue={choices.firm}
        placeholder="Firm, if you like"
        maxLength={60}
        autoComplete="off"
        spellCheck={false}
        aria-label={n === 1 ? 'Firm of the new account' : 'Firm of the new accounts'}
        data-testid="import-accounts-firm"
        onInput={(event) => change({ firm: event.currentTarget.value })}
      />
    </p>
  )
}

function AlsoOnBoxes({ review, change }: { review: Review; change: (patch: Partial<Choices>) => void }) {
  const alsoOn = review.alsoOn
  if (!alsoOn) return null
  const ticked = alsoOn.options.filter((option) => option.ticked).map((option) => option.id)
  return (
    <section className="import-section" aria-labelledby="import-also-title" data-testid="import-also">
      <h2 id="import-also-title">Also on</h2>
      <div className="import-also-boxes" role="group" aria-label={`Accounts that copy ${alsoOn.lead}`}>
        {alsoOn.options.map((option) => (
          <label key={option.id} className="import-box">
            <input
              type="checkbox"
              className="import-check"
              checked={option.ticked}
              data-testid="import-also-box"
              data-id={option.id}
              onChange={(event) => change({ alsoOn: event.currentTarget.checked ? [...ticked, option.id] : ticked.filter((id) => id !== option.id) })}
            />
            <span>{option.name}</span>
          </label>
        ))}
      </div>
      <p className="import-help" data-testid="import-also-line">
        {alsoOn.line}
      </p>
    </section>
  )
}

function Line({ line, elsewhere, showMoney, allNew, onToggle }: { line: ReviewLine; elsewhere: boolean; showMoney: boolean; allNew: boolean; onToggle: (included: boolean) => void }) {
  const what = `${clock(line.minutes)} ${line.market} ${line.direction}`
  const here = line.action === 'same'
  // "New", "Already here" and "In Trash" fit beside the money; a sentence gets its own line.
  const short = line.action === 'new' || line.action === 'back' || here
  return (
    <li className={`import-line${line.included ? '' : ' is-out'}${short ? '' : ' has-sentence'}${elsewhere ? ' is-elsewhere' : ''}`} data-testid="import-line" data-action={line.action} data-key={line.key}>
      {here ? (
        <span className="import-check-gap" aria-hidden="true" />
      ) : (
        <input type="checkbox" className="import-check" checked={line.included} aria-label={`Import the ${what}`} data-testid="import-line-box" onChange={(event) => onToggle(event.currentTarget.checked)} />
      )}
      <span className="import-line-time">{clock(line.minutes)}</span>
      <span className="import-line-what">
        <Side direction={line.direction} />
        <span className="import-line-size">
          {line.qty} {line.market}
        </span>
      </span>
      <span className="import-line-prices">
        {price(line.entry)}
        <span className="import-arrow" aria-hidden="true">
          {' → '}
        </span>
        <span className="sr-only"> to </span>
        {line.exit === null ? 'open' : price(line.exit)}
      </span>
      <span className="import-line-money">{showMoney ? <Money cents={line.cents} size="sm" /> : null}</span>
      {/* Every trade new: the heading says it once. */}
      {allNew ? null : (
        <span className="import-line-note" data-testid="import-line-note">
          {line.note}
        </span>
      )}
    </li>
  )
}

function Lines({ review, showMoney, choices, change }: { review: Review; showMoney: boolean; choices: Choices; change: (patch: Partial<Choices>) => void }) {
  if (review.days.length === 0) return null
  const toggle = (line: ReviewLine, included: boolean): void => change(withLine(choices, line, included))
  // Every trade new, and all of them in the same calendars: the heading and the foot say it once.
  const every = review.days.flatMap((day) => day.lines)
  const allNew = every.every((line) => line.action === 'new' && line.note === every[0]!.note)
  return (
    <section className={`import-section${allNew ? ' is-all-new' : ''}`} aria-labelledby="import-lines-title" data-testid="import-lines">
      <h2 id="import-lines-title">
        {review.days.length > 1 ? 'The trades, day by day' : 'The trades'}
        {allNew ? ' · all new' : ''}
        {/* In both calendars: whose money the lines say. */}
        {showMoney && review.also ? <BookTag book={review.of} testId="import-lines-tag" /> : null}
      </h2>
      {review.days.map((day) => (
        <div key={day.day} className="import-day" data-testid="import-day" data-day={day.day}>
          {review.days.length > 1 ? (
            <h3 className="import-day-name">
              {day.label}
              <span className="import-day-count">{count(day.lines.length, 'trade', 'trades')}</span>
            </h3>
          ) : null}
          <ul className="import-line-list">
            {day.lines.map((line) => (
              <Line key={line.key} line={line} elsewhere={line.book !== review.book} showMoney={showMoney} allNew={allNew} onToggle={(included) => toggle(line, included)} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

/**
 * Each account's total as the file has it, and the sum (one for each calendar). One account: the
 * figure on top already says it. A box on each says whose trades this import takes: a copier's file
 * has every account in it, also one he keeps no journal of.
 */
function Totals({ review, showMoney, allHere, choices, change }: { review: Review; showMoney: boolean; allHere: boolean; choices: Choices; change: (patch: Partial<Choices>) => void }) {
  if (review.totals.length < 2) return null
  // Every trade here already: nothing to choose, unless he left an account out.
  const boxes = !allHere || review.skipped > 0
  // With results in R no dollar figure is drawn anywhere in the tab: the rows are then only whose trades are taken.
  if (!showMoney && !boxes) return null
  const toggle = (platform: string, ticked: boolean): void => {
    const skipped = new Set(choices.skipped)
    if (ticked) skipped.delete(platformName(platform))
    else skipped.add(platformName(platform))
    change({ skipped })
  }
  const all = review.totals.length
  return (
    <section className="import-section" aria-labelledby="import-totals-title" data-testid="import-totals">
      <h2 id="import-totals-title">Each account, as the file has it</h2>
      <ul className={`import-totals${boxes ? ' has-boxes' : ''}`}>
        {review.totals.map((total) => (
          <li key={total.platform} className={`import-total${total.ticked ? '' : ' is-out'}`} data-testid="import-total">
            {boxes ? <input type="checkbox" className="import-check" checked={total.ticked} aria-label={`Import ${total.name}’s trades`} data-testid="import-total-box" onChange={(event) => toggle(total.platform, event.currentTarget.checked)} /> : null}
            <span className="import-total-name">{total.name}</span>
            <span className="import-total-platform">{total.name === total.platform ? '' : total.platform}</span>
            <span className="import-total-count">{count(total.trades, 'trade', 'trades')}</span>
            <span className="import-total-money">{showMoney ? <Money cents={total.cents} size="sm" /> : null}</span>
          </li>
        ))}
        {showMoney
          ? (review.also ? [review, review.also] : [review]).map((made, index) => (
              <li key={made.of} className={`import-total is-sum${index > 0 ? ' is-second' : ''}`} data-testid="import-total-sum" data-book={made.of}>
                {boxes ? <span className="import-check-gap" aria-hidden="true" /> : null}
                <span className="import-total-name">
                  {review.also ? `${BOOK_NAME[made.of]}, ${count(made.accounts, 'account', 'accounts')}` : review.skipped === 0 ? `All ${all} accounts` : `${all - review.skipped} of ${all} accounts`}
                </span>
                <span className="import-total-platform" />
                <span className="import-total-count" />
                <span className="import-total-money">
                  <Money cents={made.sum} size="md" />
                </span>
              </li>
            ))
          : null}
      </ul>
    </section>
  )
}

// ---------------------------------------------------------------- the sheet

/** Told by the shell when a picture is dropped on the open sheet: the sheet says what it takes. */
let onPicture: (() => void) | null = null

/** A picture was dropped while the sheet is open. False: no sheet to say so. */
export function pictureOnSheet(): boolean {
  if (!onPicture) return false
  onPicture()
  return true
}

export function ImportSheet({ files }: { files: readonly ImportFile[] }) {
  const config = useConfig()
  // Both calendars: a trade on file is matched wherever it is. The days' own pages with them, for his count of a day.
  const live = useAllRecords()
  // And what is in Trash: a trade he threw away is said to be that. null: not known yet (a moment).
  const [trashed, setTrashed] = useState<Entry[] | null>(null)
  useEffect(() => {
    let here = true
    void trashedTrades().then((found) => {
      if (here) setTrashed(found)
    })
    return () => {
      here = false
    }
  }, [])
  const entries = useMemo(() => (trashed === null || trashed.length === 0 ? live : [...live, ...trashed.filter((entry) => !live.some((other) => other.id === entry.id))]), [live, trashed])
  // The calendar showing (`book` below is the sheet's own id book, not a calendar).
  const showing = useShowingBook()
  const today = useToday()
  const showMoney = useUnit() === 'money'
  const zone = config.profile.timeZone
  const [choices, setChoices] = useState<Choices>(startingChoices)
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState<string | null>(null)
  const book = useRef(idBook(newId)).current
  const change = (patch: Partial<Choices>): void => setChoices((now) => ({ ...now, ...patch }))

  const read = useMemo(() => readFiles(files.map((file) => ({ name: file.name, text: file.text, oversize: isOversize(file) })), zone), [files, zone])
  const review = useMemo(
    () => (read.files.length === 0 || trashed === null ? null : reviewOf(read.files, { entries, config }, choices, { now: appNow(), newId, ids: book, today, book: showing })),
    [read, entries, trashed, config, choices, today, showing]
  )
  const lines = review?.days.reduce((sum, day) => sum + day.lines.length, 0) ?? 0
  // Everything is in the journal, or in Trash and left there.
  const allHere = review !== null && lines > 0 && review.days.every((day) => day.lines.every((line) => line.action === 'same' || (line.action === 'back' && !line.included)))

  // Nothing to import and nothing to choose: the sheet only closes. (No account ticked is a choice he can take back.)
  const nothing = review !== null && (allHere || (lines === 0 && review.skipped === 0))

  // The toast of the import before this one sits at the bottom of the window, where this sheet's
  // button is: a new review takes it away (Ctrl+Z still takes that import back).
  useEffect(() => endImportToast(), [])

  // A picture dropped here: one calm line, until the files change.
  const [picture, setPicture] = useState(false)
  useEffect(() => {
    onPicture = () => setPicture(true)
    return () => {
      onPicture = null
    }
  }, [])
  useEffect(() => setPicture(false), [files])

  // The keyboard starts on the default action (the sheet's own focus goes to Close first; a
  // parent's effect runs after it), and again when the first file arrives: Enter is Import.
  // The files are read, and what is in Trash is on its way.
  const waiting = review === null && read.files.length > 0
  const stage = review === null ? 'ask' : allHere ? 'here' : 'review'
  useEffect(() => {
    document.querySelector<HTMLElement>('[data-testid="import-sheet"] [data-autofocus]')?.focus({ preventScroll: true })
  }, [stage])

  // An account left out: the file is not done with, and stays offered.
  const finished = review === null || review.skipped > 0 ? [] : keysOf(files)

  /** Closing with nothing left to import: the Downloads files it came from are done with. */
  const done = (): void => {
    const keys = finished
    if (allHere && keys.length > 0) void saveConfig((now) => withDismissed(now, keys))
    closeImport()
  }

  const run = async (): Promise<void> => {
    if (busy || !review) return
    if (review.count === 0) return
    setBusy(true)
    setTrouble(null)
    const outcome = await applyImport(stepsOf(review, finished, today), {
      saveConfig,
      applyBatch,
      undoBatchStep,
      // It ends when the day's page it opens is shown (TradesRoot): said aloud as well, as it may not stay to be read.
      toast: (message, options) => {
        holdImportToast(toast(message, options))
        announce(message)
      },
      // The sheet goes first, so the keyboard lands on the day's page.
      // It opens in the calendar the trades are in (flow.ts `ImportSteps.book`).
      openDay: (day, book) => {
        closeImport()
        openDay(day, { book })
      }
    })
    if (outcome === 'done') return
    setBusy(false)
    if (outcome === 'config') setTrouble('The accounts could not be saved, so nothing was imported. Nothing is lost: try Import again.')
    else if (outcome === 'partly') setTrouble('Not every trade could be saved. The ones that were are marked “Already here”: Import again brings the rest.')
  }

  const onSubmit = (event: FormEvent): void => {
    event.preventDefault()
    void run()
  }

  return (
    <WideSheet title="Import trades" onClose={closeImport} testId="import-sheet">
      <form className="import" onSubmit={onSubmit} data-count={review?.count ?? 0} data-busy={busy}>
        <div className="import-body">
          {picture ? (
            <p className="import-note is-main import-picture" role="status" data-testid="import-picture">
              This is a picture: the import takes the copier’s .csv file.
            </p>
          ) : null}
          <Problems problems={read.problems} alone={review === null && !waiting} />
          {review ? (
            <>
              <Hero review={review} lines={lines} showMoney={showMoney} allHere={allHere} />
              <Warnings warnings={review.warnings} />
              <ClockLine />
              <NewAccounts accounts={review.newAccounts} choices={choices} change={change} />
              {/* Every trade here already: nothing to copy to, and "Only this account" would be wrong beside them. */}
              {allHere ? null : <AlsoOnBoxes review={review} change={change} />}
              <Lines review={review} showMoney={showMoney} choices={choices} change={change} />
              <Totals review={review} showMoney={showMoney} allHere={allHere} choices={choices} change={change} />
            </>
          ) : waiting ? null : (
            <AskForFile problems={read.problems} />
          )}
        </div>
        <footer className="import-foot">
          {trouble ? (
            <p className="import-note is-main import-trouble" role="alert" data-testid="import-trouble">
              {trouble}
            </p>
          ) : null}
          {review?.goes ? (
            <p className="import-book" data-testid="import-book">
              {review.goes.map((item, index) => (
                <Fragment key={item.book}>
                  {index === 0 ? count(item.trades, 'trade', 'trades') : `, ${item.trades}`} to <BookTag book={item.book} testId="import-book-tag" />
                </Fragment>
              ))}
            </p>
          ) : null}
          {review !== null && review.elsewhere > 0 ? (
            <p className="import-book" data-testid="import-elsewhere">
              {review.elsewhere === lines ? (lines === 1 ? 'It is' : allOf(lines)) : `${review.elsewhere} of these ${review.elsewhere === 1 ? 'is' : 'are'}`} in your <BookTag book={otherBook(showing)} testId="import-elsewhere-tag" /> calendar.
            </p>
          ) : null}
          <div className="import-actions">
            {waiting ? null : review === null ? (
              <ChooseFiles label="Choose a file…" className="primary-button" autoFocus testId="import-choose" />
            ) : nothing ? (
              // Nothing to import: the default action closes the sheet.
              <button type="button" className="primary-button" data-autofocus data-testid="import-done" onClick={done}>
                Done
              </button>
            ) : (
              <button type="submit" className="primary-button" disabled={busy || review.count === 0} data-autofocus data-testid="import-run">
                {busy ? 'Importing…' : review.count === 0 ? 'Nothing ticked' : `Import ${count(review.count, 'trade', 'trades')}`}
                {busy || review.count === 0 ? null : <kbd>Enter</kbd>}
              </button>
            )}
            {nothing ? null : (
              // With nothing to import, Done is the only way out worth a button (Esc and the cross still close).
              <button type="button" className="ghost-button" onClick={closeImport} data-testid="import-cancel">
                Cancel
              </button>
            )}
            {review !== null ? <ChooseFiles label="Add a file…" className="ghost-button import-add" testId="import-add" /> : null}
          </div>
        </footer>
      </form>
    </WideSheet>
  )
}
