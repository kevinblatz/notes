/**
 * The box he types into, and the receipt it turns into (spec 6.1).
 *
 *   <CaptureBox variant="inline" onDone={inlineBoxDone} />   at the top of the Log
 *   <CaptureBox variant="overlay" onDone={...} />            in the capture layer, for the global hotkey
 *
 * Both show the same draft (actions.ts: draftText, setDraftText, submitDraft).
 *
 * One text field, from the first key to Done:
 *   typing   writes the draft and reads nothing. Shift+Enter is a new line.
 *   Enter    the words are saved first, always (the draft becomes an entry). Then the paragraph
 *            is read once (box/reading.ts) and what it plainly says goes in as ONE undo step,
 *            "Filled N from your words". The box becomes the receipt: that line with Undo, the
 *            paragraph still in the same field, the fact sheet, the "Not sure" row.
 *   more words and Enter   read the whole paragraph again: what he dropped stays dropped, what
 *            he set by hand is never touched, a value whose words are gone is withdrawn.
 *   Enter on unchanged text   is Done: the receipt folds away and `onDone()` gives the keyboard back.
 *   Esc      closes; nothing typed is ever lost (unsent words are the draft, words added to a
 *            receipt are saved into its entry).
 *
 * What the shell relies on: the root carries data-testid="capture-box" and data-variant; the
 * text field carries data-capture-input={variant}; the box shows at once, also before the
 * journal has arrived, and waits quietly for it (and for the word list) when Enter comes first.
 */
import '../../styles/trades-box.css'
import { ImagePlus, X } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { legAccounts } from '@shared/trades/math'
import { ruleFromWords, setByHand } from '@shared/trades/reader/apply'
import type { AccountKind, DayKey, Entry, EntryData } from '@shared/trades/types'
import { SpellTextArea } from '../../components/SpellInput'
import { Segmented } from '../../components/ui'
import { api } from '../../lib/api'
import { useEscape } from '../../lib/escape'
import { ACCEPT_ATTRIBUTE, imageFilesFrom } from '../../lib/images'
import { loadSpelling, useSpeller } from '../../lib/spelling'
import { registerFlusher } from '../../state/actions'
import { addShots, draftText, openEntry, saveConfig, setBoxBusy, setBoxReceipt, setDraftText, submitDraft, undoEntryStep, updateDraft, updateEntry } from '../actions'
import { DayMenu } from '../facts/DayMenu'
import { FactSheet } from '../facts/FactSheet'
import { clearFlash, flashKeys, pointAt, useLitKeys } from '../facts/light'
import { dayNear, kindWord } from '../format'
import { LookAlikeLine } from '../links/LookAlikeLine'
import { lastEntryWithLegs, useConfig, useEntry, useToday } from '../select'
import { entryById, getTrades, useTrades } from '../store'
import { Chip } from '../ui/Chip'
import { ShotImage } from '../ui/ShotImage'
import { dropOffer, filledLabel, offersOf, planReading, receiptLine, setKindByHand, takeOffer, withoutLastAccounts, wordPieces, type Offer } from './reading'
import { keysAtCaret, keysAtPoint, WordsLight } from './WordsLight'

export interface CaptureBoxProps {
  variant: 'inline' | 'overlay'
  /** He is finished with the box. */
  onDone: () => void
}

/** The receipt the box is showing: which entry, and what its first line says. */
interface Receipt {
  id: string
  line: string
  /** The label of the undo step that holds this fill; null when the reading filled nothing. */
  undo: string | null
  /** The entry as it was before the first fill: his words and nothing read. */
  before: EntryData
}

const NOT_SAVED = 'That could not be saved yet. Your words are still here.'
const TAKEN_BACK = 'Taken back. Your words are saved as typed.'
/** The "Not sure" row holds three at most (spec 6.1 item 3). */
const OFFERS_SHOWN = 3

// The sheet only depends on the entry: typing in the box must not draw it again.
const Sheet = memo(FactSheet)

/** "3 evals", "2 accounts", "account": the accounts a new entry would carry over, in words. */
function lastAccountsWords(last: Entry | null, accounts: ReadonlyArray<{ id: string; kind: AccountKind }>): string | null {
  if (!last) return null
  let count = 0
  const kinds = new Set<AccountKind | null>()
  for (const leg of last.data.legs) {
    const account = leg.accountId === null ? null : accounts.find((item) => item.id === leg.accountId)
    if (leg.accountId !== null && !account) continue
    count += legAccounts(leg)
    kinds.add(account ? account.kind : leg.unnamed?.kind ?? null)
  }
  if (count === 0) return null
  const kind = kinds.size === 1 ? [...kinds][0]! : null
  const what = kind ? kindWord(kind, count) : count === 1 ? 'account' : 'accounts'
  return count === 1 ? what : `${count} ${what}`
}

export function CaptureBox({ variant, onDone }: CaptureBoxProps) {
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const dayButton = useRef<HTMLButtonElement>(null)
  /** Enter is being handled: a second press waits its turn. */
  const working = useRef(false)
  /** Enter came again while the first was being handled: it runs once that one is finished. */
  const enterAgain = useRef(false)
  /** Ctrl+N or the log-trade hotkey came while Enter was being handled: a new entry once it is finished. */
  const freshAgain = useRef(false)
  /** When Ctrl+N or the log-trade hotkey was last pressed: the caret arriving right after starts a new entry. */
  const newEntryAt = useRef(-1000)

  const [text, setText] = useState(draftText)
  const [focused, setFocused] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [allOffers, setAllOffers] = useState(false)
  const [dayOpen, setDayOpen] = useState(false)
  // The quiet line's choices for the entry being typed; they go onto it with Enter.
  const [kind, setKind] = useState<'trade' | 'run' | null>(null)
  const [day, setDay] = useState<DayKey | null>(null)
  const [sameAccounts, setSameAccounts] = useState(true)

  const loaded = useTrades((s) => s.loaded)
  const draft = useTrades((s) => s.draft)
  const entries = useTrades((s) => s.entries)
  const last = useTrades(lastEntryWithLegs)
  const config = useConfig()
  const today = useToday()
  const speller = useSpeller()
  const entry = useEntry(receipt?.id ?? null)
  const receiptRef = useRef(receipt)
  receiptRef.current = receipt
  // What the field holds, also once React has let go of the field (the box going away with the Log).
  const textRef = useRef(text)
  textRef.current = text
  const fillStands = useTrades((s) => receipt !== null && receipt.undo !== null && s.undo.some((step) => step.kind === 'data' && step.id === receipt.id && step.label === receipt.undo))
  const lit = useLitKeys(receipt?.id ?? null)

  const storedDraft = draft?.data.rawText ?? ''
  // The draft changed elsewhere (it arrived with the journal, or the other box wrote it, or the
  // other box saved it as an entry, which lands in `entries` and may leave `draft` null all
  // along): show it, unless he is typing here or a receipt is showing.
  useEffect(() => {
    if (receiptRef.current || working.current) return
    const element = field.current
    if (element && document.activeElement !== element && element.value !== draftText()) setText(draftText())
  }, [loaded, storedDraft, entries])

  // The entry of the receipt left the journal (moved to Trash elsewhere): there is nothing to show.
  useEffect(() => {
    if (receipt && loaded && !entry) {
      setReceipt(null)
      setText(draftText())
    }
  }, [receipt, loaded, entry])

  // The chart snapshot goes onto the entry this receipt shows (actions.ts attachSnapshot).
  const receiptId = receipt?.id ?? null
  useEffect(() => {
    setBoxReceipt(variant, receiptId)
    return () => setBoxReceipt(variant, null)
  }, [variant, receiptId])

  // The overlay is opened to be typed into.
  useEffect(() => {
    if (variant === 'overlay') field.current?.focus({ preventScroll: true })
  }, [variant])

  const config$ = (): typeof config => getTrades().config

  /** Words added to a receipt's paragraph are read into its entry (the one way edited text is saved). */
  const readInto = useCallback(async (id: string, typed: string, again: boolean): Promise<boolean> => {
    const current = entryById(id)
    if (!current) return false
    const loadedSpeller = await loadSpelling({ urgent: true }).catch(() => null)
    const now = entryById(id)
    if (!now) return false
    const read = (data: EntryData) => planReading({ id, data: data.rawText === typed ? data : { ...data, rawText: typed } }, config$(), Object.values(getTrades().entries), loadedSpeller)
    const base = now.data
    const plan = read(base)
    const filled = plan.filled.length
    const label = filledLabel(filled)
    // His words first (and what they no longer say taken out); then the fill, as the one step Undo takes back.
    // Changed words are a step of their own: Ctrl+Z on an earlier fill must not take them back under its label.
    let saved = updateEntry(id, (data) => (data === base ? plan.saved : read(data).saved), base.rawText !== typed ? { undoLabel: 'Edit your words' } : {})
    if (plan.fills) saved = updateEntry(id, (data) => (data === plan.saved ? plan.data : read(data).data), filled > 0 ? { undoLabel: label } : {})
    flashKeys(id, plan.filled.map((suggestion) => suggestion.key))
    const text = typed.trim() === '' ? 'Saved your picture.' : receiptLine(filled, plan.withdrawn.length, again)
    setReceipt({ id, line: text, undo: filled > 0 ? label : null, before: plan.saved })
    const ok = await saved
    if (!ok) setNote(NOT_SAVED)
    return ok
  }, [])

  /** Words typed into a receipt and not read yet: saved into its entry (closing, hiding, quitting). */
  const keepReceiptWords = useCallback((): Promise<boolean> => {
    const shown = receiptRef.current
    const typed = field.current?.value ?? textRef.current
    const current = shown ? entryById(shown.id) : null
    if (!shown || !current || typed === current.data.rawText || typed.trim() === '') return Promise.resolve(true)
    return readInto(shown.id, typed, true)
  }, [readInto])
  useEffect(() => registerFlusher(keepReceiptWords), [keepReceiptWords])
  useEffect(
    () => () => {
      void keepReceiptWords()
    },
    [keepReceiptWords]
  )

  /** The receipt folds away; the box is the empty box again (or holds the draft, if one was started elsewhere). */
  const fold = (): void => {
    const shown = receiptRef.current
    if (shown) pointAt(shown.id, [])
    clearFlash()
    setReceipt(null)
    setAllOffers(false)
    setNote(null)
    setKind(null)
    setDay(null)
    setSameAccounts(true)
    setText(draftText())
  }

  /** He is finished: Enter on unchanged text, Done, Esc. */
  const finish = (): void => {
    void keepReceiptWords()
    if (receiptRef.current) fold()
    if (variant === 'inline') field.current?.blur()
    onDone()
  }
  useEscape(variant === 'overlay' || focused, finish)

  /** The quiet line's choices, put onto the entry in the same step that saves his words. */
  const withChoices = (data: EntryData): EntryData => {
    let next = data
    if (kind !== null) next = setKindByHand(next, kind, config$())
    if (day !== null && day !== next.day) next = setByHand(next, 'day', day, config$())
    if (!sameAccounts) next = withoutLastAccounts(next, config$())
    return next
  }

  /** Enter on the draft: the words are saved first, always; then they are read. */
  const submit = async (typed: string): Promise<void> => {
    setNote(null)
    // The word list is fetched while the words are being saved; neither waits for the other.
    void loadSpelling({ urgent: true }).catch(() => null)
    const saved = await submitDraft({ text: typed, recipe: withChoices })
    if (!saved) {
      setNote(NOT_SAVED)
      return
    }
    setReceipt({ id: saved.id, line: '', undo: null, before: saved.data })
    await readInto(saved.id, typed, false)
  }

  /** One Enter at a time; a press that came meanwhile is handled once this one is finished. */
  const work = (job: () => Promise<unknown>): void => {
    working.current = true
    setBusy(true)
    setBoxBusy(variant, true)
    void job()
      .catch(() => setNote(NOT_SAVED))
      .finally(() => {
        working.current = false
        setBusy(false)
        // A snapshot that came meanwhile goes onto the entry the receipt now shows.
        setBoxBusy(variant, false, receiptRef.current?.id ?? null)
        if (freshAgain.current) {
          // "A new entry" came after the Enter: the receipt folds (an Enter pressed meanwhile was for the old one).
          freshAgain.current = false
          enterAgain.current = false
          startFreshRef.current()
          return
        }
        if (!enterAgain.current) return
        enterAgain.current = false
        // The latest Enter handler: it sees the receipt the first press made.
        onEnterRef.current()
      })
  }

  const onEnter = (): void => {
    const element = field.current
    if (!element) return
    if (working.current) {
      enterAgain.current = true
      return
    }
    const typed = element.value
    const shown = receiptRef.current
    if (shown) {
      const current = entryById(shown.id)
      // Unchanged (or emptied: the saved words are never thrown away from here): Done.
      if (!current || typed === current.data.rawText || typed.trim() === '') return finish()
      setNote(null)
      work(() => readInto(shown.id, typed, true))
      return
    }
    if (typed.trim() === '' && (draft?.data.shots.length ?? 0) === 0) return finish()
    work(() => submit(typed))
  }
  const onEnterRef = useRef(onEnter)
  onEnterRef.current = onEnter

  // ---------------------------------------------------------------- the "Not sure" row

  const offers = useMemo(
    () => (entry && receipt ? offersOf(entry, config, Object.values(entries), speller.ready ? speller : null) : []),
    // The row follows the entry, never the typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entry?.data, receipt?.id, config, entries, speller]
  )
  const shownOffers = allOffers ? offers : offers.slice(0, OFFERS_SHOWN)

  /** After a chip left the row the keyboard goes to the chip now in its place, else back to the words. */
  const focusOffer = (index: number): void => {
    requestAnimationFrame(() => {
      const chips = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-offer] button.chip-main') ?? [])
      const next = chips.find((chip) => Number(chip.closest<HTMLElement>('[data-offer]')?.dataset.offer) >= index) ?? chips[chips.length - 1]
      ;(next ?? field.current)?.focus({ preventScroll: true })
    })
  }

  const take = async (offer: Offer, choice: string | null, index: number): Promise<void> => {
    if (!receipt) return
    const id = receipt.id
    // A rule he worded himself goes onto his list first; the entry then carries it.
    if (offer.kind === 'rule' && !(await saveConfig((current) => ruleFromWords(current, offer.suggestion)))) return
    pointAt(id, [])
    void updateEntry(id, (data) => takeOffer(data, offer, choice, config$()), { undoLabel: `Take ${offer.text.replace(/\?$/, '')}` })
    if (offer.kind !== 'logged-time') flashKeys(id, [choice ?? offer.key])
    focusOffer(index)
  }
  const drop = (offer: Offer, index: number): void => {
    if (!receipt) return
    pointAt(receipt.id, [])
    void updateEntry(receipt.id, (data) => dropOffer(data, offer), { undoLabel: `Drop ${offer.text.replace(/\?$/, '')}` })
    focusOffer(index)
  }
  /** Y, Enter: take. N, Delete, Backspace: drop. 1, 2: pick between two readings. */
  const onOfferKey = (event: ReactKeyboardEvent, offer: Offer, index: number): void => {
    if (event.ctrlKey || event.altKey || event.metaKey) return
    const key = event.key.toLowerCase()
    if (key === 'n' || key === 'delete' || key === 'backspace') {
      event.preventDefault()
      drop(offer, index)
    } else if (offer.choices && (key === '1' || key === '2')) {
      const picked = offer.choices[Number(key) - 1]
      if (!picked) return
      event.preventDefault()
      void take(offer, picked.key, index)
    } else if (key === 'y' && !offer.choices) {
      event.preventDefault()
      void take(offer, null, index)
    } else if (event.key === 'Tab' && event.shiftKey && index === 0 && (event.target as HTMLElement).closest('[data-first-choice]')) {
      // The row was entered from the words with Tab; Shift+Tab goes back to them.
      event.preventDefault()
      field.current?.focus({ preventScroll: true })
    }
  }

  // ---------------------------------------------------------------- the field

  const pieces = useMemo(() => (entry && receipt && text === entry.data.rawText ? wordPieces(entry.data.rawText, entry.data.reader.spans) : []), [entry, receipt, text])

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      onEnter()
    } else if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && receipt && offers.length > 0) {
      // Tab enters the "Not sure" row (spec 6.1 item 3).
      const first = root.current?.querySelector<HTMLElement>('[data-offer] button.chip-main')
      if (!first) return
      event.preventDefault()
      first.focus({ preventScroll: true })
    }
  }

  // Ctrl+N and the log-trade hotkey mean "a new entry". While an earlier receipt is still showing
  // (in the Log's box, or in the hotkey's panel pressed again), the caret they bring must never add
  // words to that older entry: the receipt folds first (anything typed into it and not read yet is
  // saved into it).
  const startFresh = (): void => {
    newEntryAt.current = -1000
    // Enter is still being saved and read: remembered, and done once it is (see `work`).
    if (working.current) {
      freshAgain.current = true
      return
    }
    if (!receiptRef.current) return
    void keepReceiptWords()
    fold()
  }
  const startFreshRef = useRef(startFresh)
  startFreshRef.current = startFresh
  useEffect(() => {
    // The hotkey's panel too: pressed again while it still shows a receipt, it means the next trade.
    // While an Enter is being read the receipt may not show yet: the press is listened for then too.
    if (!receipt && !busy) return
    const expect = (): void => {
      // The app answers the same press by putting the caret here: before this runs, or right after.
      if (document.activeElement === field.current) startFreshRef.current()
      else newEntryAt.current = performance.now()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (variant === 'inline' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'n' && document.activeElement !== field.current) expect()
    }
    window.addEventListener('keydown', onKey, true)
    const off = api.on('hotkey', (event) => {
      if (event.action === 'logTrade') expect()
    })
    return () => {
      window.removeEventListener('keydown', onKey, true)
      off()
    }
  }, [receipt, busy, variant])

  const onFieldFocus = (): void => {
    setFocused(true)
    if (performance.now() - newEntryAt.current < 200) startFresh()
  }

  const onFieldPoint = (event: ReactMouseEvent<HTMLTextAreaElement>): void => {
    if (!receipt || pieces.length === 0) return
    pointAt(receipt.id, keysAtPoint(root.current, event.clientX, event.clientY))
  }

  // ---------------------------------------------------------------- pictures, the switch, the day

  const target = receipt ? { entryId: receipt.id } : ('draft' as const)
  const shots = (receipt ? entry?.data.shots : draft?.data.shots) ?? []
  const onPaste = (event: ReactClipboardEvent): void => {
    const files = imageFilesFrom(event.clipboardData)
    if (files.length === 0 || event.clipboardData.getData('text/plain') !== '') return
    // Ours: the Trades tab underneath must not add it a second time.
    event.preventDefault()
    event.stopPropagation()
    void addShots(files, target)
  }
  const removeShot = (id: string): void => {
    const without = (data: EntryData): EntryData => ({ ...data, shots: data.shots.filter((shot) => shot.id !== id) })
    if (receipt) void updateEntry(receipt.id, without, { undoLabel: 'Remove picture' })
    else void updateDraft(without)
    field.current?.focus({ preventScroll: true })
  }

  // The box only ever holds a trade or a run (a day record is never typed here).
  const receiptKind = entry?.data.kind === 'run' ? 'run' : 'trade'
  const shownKind = receipt ? receiptKind : kind ?? 'trade'
  const chooseKind = (next: 'trade' | 'run'): void => {
    if (receipt) void updateEntry(receipt.id, (data) => setKindByHand(data, next, config$()), { undoLabel: next === 'run' ? 'Log as several trades' : 'Log as one trade' })
    else setKind(next)
  }
  const shownDay = receipt ? entry?.data.day ?? today : day ?? today
  const chooseDay = (next: DayKey): void => {
    if (receipt) void updateEntry(receipt.id, (data) => (data.day === next && !data.origins.day ? data : setByHand(data, 'day', next, config$())), { undoLabel: 'Change day' })
    else setDay(next === today ? null : next)
  }
  const lastWords = receipt ? null : lastAccountsWords(last, config.accounts)

  // ---------------------------------------------------------------- undo

  const undoFill = async (): Promise<void> => {
    if (!receipt?.undo) return
    const { id, undo: label, before } = receipt
    // The fill and this entry's later steps (a chip taken, a value changed) go together; steps on
    // other entries stay on the stack for Ctrl+Z.
    if (!(await undoEntryStep(id, label))) await updateEntry(id, () => before)
    pointAt(id, [])
    field.current?.focus({ preventScroll: true })
  }

  const onRootKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.defaultPrevented) return
    const typing = event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement
    if (event.key === 'Escape' && variant === 'inline' && !typing && receipt) {
      // On a chip or a button of the receipt: Esc still closes the box, as it does from the words.
      event.preventDefault()
      event.stopPropagation()
      finish()
    } else if (variant === 'overlay' && !typing && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z') {
      // In the hotkey's panel the window's own Ctrl+Z is off: the fill is still taken back.
      event.preventDefault()
      void undoFill()
    }
  }

  const takenBack = receipt !== null && receipt.undo !== null && !fillStands
  const dirty = receipt !== null && entry !== null && text !== entry.data.rawText
  const line = receipt ? (takenBack ? TAKEN_BACK : receipt.line) : null

  return (
    <div
      ref={root}
      className={`capture-box is-${variant}${receipt ? ' has-receipt' : ''}`}
      data-testid="capture-box"
      data-variant={variant}
      data-receipt={receipt?.id}
      onPaste={onPaste}
      onKeyDown={onRootKeyDown}
    >
      <div className="box-frame">
      <div className="box-text">
        <SpellTextArea
          ref={field}
          multiline
          value={text}
          className="box-input"
          data-capture-input={variant}
          maxLength={20000}
          placeholder="What happened? Type it all, messy is fine."
          aria-label="What happened?"
          aria-describedby={`box-status-${variant}`}
          onChange={(event) => {
            const value = event.target.value
            setText(value)
            if (!receiptRef.current) setDraftText(value)
            if (note) setNote(null)
          }}
          onFocus={onFieldFocus}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
          onSelect={(event) => {
            // The caret among words that were read lights their chips, as the pointer does.
            const element = event.currentTarget
            if (receipt && pieces.length > 0 && document.activeElement === element && element.selectionStart === element.selectionEnd) pointAt(receipt.id, keysAtCaret(pieces, element.selectionStart))
          }}
          onMouseMove={onFieldPoint}
          onMouseLeave={() => receipt && pointAt(receipt.id, [])}
        />
        {pieces.length > 0 ? <WordsLight field={field} text={text} pieces={pieces} lit={lit} /> : null}
      </div>

      <div className="box-line">
        {shots.length > 0 ? (
          <span className="box-shots" role="list" aria-label="Pictures" data-testid="box-shots">
            {shots.map((shot, index) => (
              <span key={shot.id} className="box-shot" role="listitem">
                <ShotImage shot={shot} />
                <button type="button" className="box-shot-remove" aria-label={`Remove picture ${index + 1}`} title="Remove picture" onClick={() => removeShot(shot.id)}>
                  <X size={10} aria-hidden="true" />
                </button>
              </span>
            ))}
          </span>
        ) : null}
        <button type="button" className="box-quiet" data-testid="box-add-picture" onClick={() => filePicker.current?.click()}>
          <ImagePlus size={14} aria-hidden="true" />
          Picture
        </button>
        <input
          ref={filePicker}
          type="file"
          accept={ACCEPT_ATTRIBUTE}
          multiple
          hidden
          tabIndex={-1}
          aria-hidden="true"
          data-testid="box-file"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? [])
            event.target.value = ''
            if (files.length > 0) void addShots(files, target)
          }}
        />
        <Segmented
          label="One trade or several"
          value={shownKind}
          options={[
            { value: 'trade', label: 'One trade' },
            { value: 'run', label: 'Several' }
          ]}
          onChange={chooseKind}
        />
        <button ref={dayButton} type="button" className="box-quiet box-day" aria-haspopup="menu" aria-expanded={dayOpen} aria-label={`Day: ${dayNear(shownDay, today)}`} data-testid="box-day" onClick={() => setDayOpen((open) => !open)}>
          {dayNear(shownDay, today)}
        </button>
        <DayMenu anchor={dayButton.current} open={dayOpen} onClose={() => setDayOpen(false)} value={shownDay} today={today} onPick={chooseDay} />
        {lastWords ? (
          sameAccounts ? (
            <Chip state="dim" onRemove={() => setSameAccounts(false)} removeLabel="Leave them off this entry" title="A new entry starts with the accounts and size of your last one" testId="box-same-accounts">
              same {lastWords} as last time
            </Chip>
          ) : (
            <button type="button" className="box-quiet" data-testid="box-same-accounts-off" onClick={() => setSameAccounts(true)}>
              Use last time’s accounts
            </button>
          )
        ) : null}
        <span id={`box-status-${variant}`} className={`box-status${note ? ' is-note' : ''}`} role="status" data-testid="box-status">
          {note ?? (busy ? 'Saving…' : receipt ? (dirty ? 'Enter reads it again' : '') : 'Enter saves it · Shift+Enter for a new line')}
        </span>
      </div>

      {receipt && entry && line !== null ? (
        <div className="receipt" data-testid="receipt">
          <div className="receipt-head">
            <span className="receipt-line" role="status" data-testid="receipt-line">
              {line}
            </span>
            {receipt.undo && fillStands ? (
              <button type="button" className="box-quiet" data-testid="receipt-undo" onClick={() => void undoFill()}>
                Undo
              </button>
            ) : takenBack && entry.data.rawText.trim() !== '' ? (
              <button type="button" className="box-quiet" data-testid="receipt-refill" onClick={() => void readInto(receipt.id, entry.data.rawText, false)}>
                Fill it in again
              </button>
            ) : null}
          </div>

          <Sheet entryId={receipt.id} mode="receipt" />

          {offers.length > 0 ? (
            <div className="section-row receipt-unsure" role="group" aria-label="Not sure" data-testid="not-sure">
              <span className="section-label">Not sure</span>
              <span className="section-values">
                {shownOffers.map((offer, index) => (
                  <OfferChip
                    key={offer.key}
                    offer={offer}
                    index={index}
                    onTake={(choice) => void take(offer, choice, index)}
                    onDrop={() => drop(offer, index)}
                    onKey={(event) => onOfferKey(event, offer, index)}
                    onPoint={(on) => pointAt(receipt.id, on && offer.spans.length > 0 ? [offer.key] : [])}
                  />
                ))}
                {offers.length > shownOffers.length ? (
                  <button type="button" className="box-quiet" data-testid="not-sure-more" onClick={() => setAllOffers(true)}>
                    +{offers.length - shownOffers.length} more
                  </button>
                ) : null}
              </span>
              <span className="section-end receipt-keys" aria-hidden="true">
                Y takes · N drops
              </span>
            </div>
          ) : null}

          <LookAlikeLine entryId={receipt.id} />

          <div className="receipt-foot">
            <span className="receipt-promise">I only fill what’s plainly said. Add or change anything, or leave it.</span>
            <span className="receipt-actions">
              {variant === 'inline' ? (
                <button
                  type="button"
                  className="box-quiet"
                  data-testid="receipt-open"
                  onClick={() => {
                    const id = receipt.id
                    finish()
                    openEntry(id)
                  }}
                >
                  Open page
                </button>
              ) : null}
              <button type="button" className="small-button" data-testid="receipt-done" onClick={finish}>
                Done
                <kbd className="receipt-key">Enter</kbd>
              </button>
            </span>
          </div>
        </div>
      ) : null}
      </div>
    </div>
  )
}

/** One "Not sure" chip: dashed, offered and never filled. Two readings are two buttons in one chip. */
function OfferChip({ offer, index, onTake, onDrop, onKey, onPoint }: { offer: Offer; index: number; onTake: (choice: string | null) => void; onDrop: () => void; onKey: (event: ReactKeyboardEvent) => void; onPoint: (on: boolean) => void }) {
  const point = { onMouseEnter: () => onPoint(true), onMouseLeave: () => onPoint(false), onFocus: () => onPoint(true), onBlur: () => onPoint(false) }
  const name = offer.text.replace(/\?$/, '')
  return (
    <span className="chip is-unsure has-remove receipt-offer" data-state="unsure" data-offer={index} data-kind={offer.kind} data-testid="offer" onKeyDown={onKey}>
      {offer.choices ? (
        <>
          {offer.lead ? <span className="receipt-lead">{offer.lead}</span> : null}
          {offer.choices.map((choice, at) => (
            <span key={choice.key} className="receipt-choice">
              {at > 0 ? <span className="receipt-or">or</span> : null}
              <button type="button" className="chip-main" data-first-choice={at === 0 ? '' : undefined} aria-label={`${offer.lead ? `${offer.lead} ` : ''}${choice.label} (press ${at + 1})`} title={`Press ${at + 1}`} onClick={() => onTake(choice.key)} {...point}>
                <span className="chip-text">{choice.label}</span>
              </button>
            </span>
          ))}
          <span className="receipt-or" aria-hidden="true">
            ?
          </span>
        </>
      ) : (
        <button type="button" className="chip-main" data-first-choice="" aria-label={`${offer.text} Take it`} title="Enter or Y takes it, N drops it" onClick={() => onTake(null)} {...point}>
          <span className="chip-text">{offer.text}</span>
        </button>
      )}
      <button type="button" className="chip-remove" aria-label={`Drop ${name}`} title="Drop it" onClick={onDrop}>
        <X size={11} aria-hidden="true" />
      </button>
    </span>
  )
}
