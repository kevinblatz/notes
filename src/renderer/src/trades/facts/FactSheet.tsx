/**
 * The fact sheet of one entry (spec 6.2): one component for the receipt, the entry page and compare.
 *   mode 'receipt'   what the entry holds after Enter, in the box; one quiet "+ Add a detail"
 *   mode 'page'      everything, editable, on the entry page; a "+" on each row and a last
 *                    line, "Add: …", for the rows not shown
 *   mode 'compare'   read-only and compact, one of two side by side
 *
 * A fact is a chip; an empty field is nothing, and a row with nothing in it is not drawn.
 * Four chip states (ui/Chip): plain (set by hand), a dot (from his words: hover quotes them),
 * dim italic (a default, or worked out), dashed (not sure: those live in the box's own row).
 * A click opens the chip's editor (FactEditor); every edit is `setByHand`. ✕ or Backspace on a
 * chip that came from his words takes it back (`takeBack`): it is not read again on this entry.
 * Pointing at or focusing a chip lights its words in the box's paragraph (light.ts).
 *
 * What is worked out (session, killzone, R:R, tells, and the arithmetic behind the net) comes
 * from math.ts, time.ts and query.ts through model.ts: shown in soft italic, never editable.
 */
import '../../styles/trades-box.css'
import { ChevronRight, Plus } from 'lucide-react'
import { Fragment, useMemo, useRef, useState, type ReactNode } from 'react'
import { bookOf } from '@shared/trades/book'
import { labelOf } from '@shared/trades/query'
import { setByHand, takeBack } from '@shared/trades/reader/apply'
import type { EntryData, EntryRule, RuleAnswer, ScalarField } from '@shared/trades/types'
import { MenuList, Popover, type MenuEntry } from '../../components/ui'
import { updateEntry } from '../actions'
import { quoteOf } from '../box/reading'
import { LegsEditor } from '../legs/LegsEditor'
import { useConfig, useEntry, useQueryContext, useToday, useUnit } from '../select'
import { getTrades } from '../store'
import { AccountDots } from '../ui/AccountDots'
import { Chip } from '../ui/Chip'
import { FactEditor, changeByHand } from './FactEditor'
import { clearFlash, pointAt, useFlashed, useLit } from './light'
import { addChoices, ANSWER_WORDS, factRows, legDots, netArithmetic, planLine, type AddChoice, type Fact, type FactRow, type FieldId, type RowId } from './model'

export interface FactSheetProps {
  entryId: string
  mode: 'receipt' | 'page' | 'compare'
}

interface OpenEditor {
  field: FieldId
  item?: string
  anchor: HTMLElement
}

const ANSWERS: ReadonlyArray<{ value: RuleAnswer; label: string }> = [
  { value: 'followed', label: 'Followed' },
  { value: 'broken', label: 'Not this time' },
  { value: 'na', label: 'Did not apply' }
]

/** After a chip left the sheet, the keyboard goes to the chip that took its place (or the one before). */
function focusChipAt(sheet: HTMLElement | null, index: number): void {
  if (!sheet || index < 0) return
  requestAnimationFrame(() => {
    const chips = Array.from(sheet.querySelectorAll<HTMLElement>('button.chip-main'))
    ;(chips[Math.min(index, chips.length - 1)] ?? sheet).focus({ preventScroll: true })
  })
}

export function FactSheet({ entryId, mode }: FactSheetProps) {
  const entry = useEntry(entryId)
  const config = useConfig()
  const unit = useUnit()
  const today = useToday()
  // The tells are its own calendar's: side by side can show a trade of each (Eval | Funded).
  const ctx = useQueryContext(entry && !entry.data.draft ? bookOf(entry.data) : undefined)
  const sheet = useRef<HTMLDivElement>(null)
  const [editor, setEditor] = useState<OpenEditor | null>(null)
  const [adding, setAdding] = useState<{ anchor: HTMLElement; row: RowId | null } | null>(null)
  const [legsOpen, setLegsOpen] = useState(false)
  const [planOpen, setPlanOpen] = useState(false)
  const [sumOpen, setSumOpen] = useState(false)

  const data = entry?.data ?? null
  const tellKeys = ctx.tells.get(entryId)
  const rows = useMemo((): FactRow[] => {
    if (!data) return []
    const tells = (tellKeys ?? []).map((tell) => labelOf('tell', tell, ctx))
    return factRows(data, config, { today, unit, tells, ruleChips: mode === 'receipt' })
    // The tells' words only change with the tells themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, config, today, unit, tellKeys, mode])
  const choices = useMemo(() => (data && mode !== 'compare' ? addChoices(data) : []), [data, mode])

  if (!data) return null
  const readOnly = mode === 'compare'
  const shown = new Set(rows.map((row) => row.id))

  const openField = (field: FieldId, anchor: HTMLElement, item?: string): void => {
    if (field === 'legs') setLegsOpen(true)
    else setEditor({ field, item, anchor })
  }

  /** ✕ or Backspace: a value from his words is taken back; a default is cleared by hand. */
  const removerOf = (fact: Fact): (() => void) | undefined => {
    if (readOnly) return undefined
    const leave = (recipe: (current: EntryData) => EntryData, label: string): (() => void) => () => {
      const chips = Array.from(sheet.current?.querySelectorAll('button.chip-main') ?? [])
      const at = chips.findIndex((chip) => chip.closest('[data-testid]')?.getAttribute('data-testid') === `fact-${fact.id}`)
      pointAt(entryId, [])
      void updateEntry(entryId, recipe, { undoLabel: label, hold: true })
      focusChipAt(sheet.current, at)
    }
    if (fact.key) {
      const key = fact.key
      return leave((current) => takeBack(current, key, getTrades().config), `Take back ${fact.text}`)
    }
    if (fact.state !== 'dim' || fact.field === null) return undefined
    if (fact.id === 'legs') return leave((current) => setByHand(current, 'legs', [], getTrades().config), 'Leave the accounts off')
    if (fact.field === 'instrument' || fact.field === 'contracts') {
      const field = fact.field
      if (data.origins[field as ScalarField]?.from !== 'default') return undefined
      return leave((current) => setByHand(current, field, null, getTrades().config), `Clear ${fact.text}`)
    }
    return undefined
  }

  const chipOf = (fact: Fact): ReactNode => {
    const click = readOnly
      ? undefined
      : fact.id === 'net'
        ? () => setSumOpen((open) => !open)
        : fact.id === 'legs' || fact.id === 'legSizes'
          ? () => setLegsOpen((open) => !open)
          : fact.id.startsWith('rule:')
            ? () => setPlanOpen(true)
            : fact.field
              ? (anchor: HTMLElement) => openField(fact.field!, anchor, fact.item)
              : undefined
    return (
      <FactChip
        key={fact.id}
        entryId={entryId}
        // Side by side reads plain: where a value came from is the entry page's business.
        fact={readOnly && fact.state === 'words' ? { ...fact, state: 'plain' } : fact}
        quote={fact.key ? quoteOf(data.rawText, data.reader.spans[fact.key]) : ''}
        onClick={click}
        onRemove={removerOf(fact)}
        expanded={fact.id === 'net' ? sumOpen : fact.id === 'legs' || fact.id === 'legSizes' ? legsOpen : editor?.field === fact.field && editor?.item === fact.item && fact.field !== null ? true : undefined}
      />
    )
  }

  const rowAdd = (row: RowId): ReactNode => {
    if (mode !== 'page') return null
    const group = choices.find((item) => item.row === row)
    if (!group) return null
    return (
      <button
        type="button"
        className="fact-add"
        aria-label={`Add to ${group.label}`}
        title={`Add to ${group.label}`}
        onClick={(event) => (group.choices.length === 1 ? openField(group.choices[0]!.field, event.currentTarget) : setAdding({ anchor: event.currentTarget, row }))}
      >
        <Plus size={13} aria-hidden="true" />
      </button>
    )
  }

  const toggle = (open: boolean, set: (next: boolean) => void, label: string, testId: string): ReactNode => (
    <button type="button" className={`fact-toggle${open ? ' is-open' : ''}`} aria-expanded={open} aria-label={label} title={label} data-testid={testId} onClick={() => set(!open)}>
      <ChevronRight size={15} aria-hidden="true" />
    </button>
  )

  const drawRow = (row: FactRow): ReactNode => {
    const end = readOnly ? null : row.id === 'accounts' ? toggle(legsOpen, setLegsOpen, 'Accounts in detail', 'fact-legs-toggle') : row.id === 'plan' ? toggle(planOpen, setPlanOpen, 'Every rule', 'fact-plan-toggle') : null
    return (
      <div key={row.id} className="fact-block" data-row={row.id}>
        <div className="section-row fact-row" data-testid={`fact-row-${row.id}`}>
          <span className="section-label">{row.label}</span>
          <span className="section-values">
            {row.id === 'plan' && planLine(data) ? <span className="fact-plan-line">{planLine(data)}</span> : null}
            {row.id === 'worked' ? (
              <span className="fact-worked">{row.facts.map((fact) => fact.text).join(' · ')}</span>
            ) : row.id === 'accounts' && row.facts[0]?.id === 'legs' ? (
              <>
                {/* The dots stay beside the line they stand for; a long line wraps inside its chip. */}
                <span className="fact-accounts-lead">
                  <AccountDots dots={legDots(data, config)} />
                  {chipOf(row.facts[0])}
                </span>
                {row.facts.slice(1).map(chipOf)}
              </>
            ) : (
              row.facts.map(chipOf)
            )}
            {rowAdd(row.id)}
          </span>
          {end ? <span className="section-end">{end}</span> : null}
        </div>
        {row.id === 'result' && sumOpen ? <NetSum lines={netArithmetic(data, config)} /> : null}
        {row.id === 'accounts' && legsOpen && !readOnly ? (
          <div className="fact-detail" data-testid="fact-legs">
            <LegsEditor entryId={entryId} onClose={() => setLegsOpen(false)} />
          </div>
        ) : null}
        {row.id === 'plan' && planOpen ? <PlanList entryId={entryId} data={data} readOnly={readOnly} /> : null}
      </div>
    )
  }

  // Rows the sheet does not show yet. The Plan row has no editor of its own: with rules on the entry it can be opened.
  const absent = choices.filter((group) => !shown.has(group.row))
  const planAbsent = !readOnly && !shown.has('plan') && data.rules.length > 0
  const menuGroups = adding ? (adding.row ? choices.filter((group) => group.row === adding.row) : mode === 'receipt' ? choices : absent) : []
  const addEntries: MenuEntry[] = adding
    ? menuGroups.flatMap((group, index): MenuEntry[] => [
        ...(menuGroups.length > 1 ? [...(index > 0 ? [{ kind: 'separator' } as MenuEntry] : []), { kind: 'label', label: group.label } as MenuEntry] : []),
        ...group.choices.map((choice: AddChoice): MenuEntry => ({ label: choice.label, onSelect: () => openField(choice.field, adding.anchor) }))
      ])
    : []
  // In the receipt the one menu also leads to the rules, while no rule is answered yet.
  if (adding && adding.row === null && mode === 'receipt' && planAbsent && !planOpen) addEntries.push({ kind: 'separator' }, { label: 'Plan: answer your rules', onSelect: () => setPlanOpen(true) })

  return (
    <div
      ref={sheet}
      className={`fact-sheet is-${mode}`}
      tabIndex={-1}
      data-testid="fact-sheet"
      data-mode={mode}
      data-entry={entryId}
      onAnimationEnd={(event) => {
        if (event.animationName === 'organize-flash') clearFlash()
      }}
    >
      {rows.map(drawRow)}
      {/* Asked for from "Add" while the entry has no accounts yet: the editor opens on its own. */}
      {legsOpen && !shown.has('accounts') && !readOnly ? (
        <div className="fact-detail" data-testid="fact-legs">
          <LegsEditor entryId={entryId} onClose={() => setLegsOpen(false)} />
        </div>
      ) : null}
      {planOpen && !shown.has('plan') ? <PlanList entryId={entryId} data={data} readOnly={readOnly} /> : null}
      {readOnly && rows.length === 0 ? <p className="fact-none">Nothing filled in.</p> : null}
      {mode === 'receipt' ? (
        <div className="fact-add-line">
          <button type="button" className="fact-add-detail" data-testid="fact-add" onClick={(event) => setAdding({ anchor: event.currentTarget, row: null })}>
            <Plus size={13} aria-hidden="true" />
            Add a detail
          </button>
        </div>
      ) : mode === 'page' && (absent.length > 0 || (planAbsent && !planOpen)) ? (
        <div className="fact-add-line" data-testid="fact-add-line">
          <span className="fact-add-word">Add:</span>
          {absent.map((group) => (
            <button
              key={group.row}
              type="button"
              className="fact-add-detail"
              data-testid={`fact-add-${group.row}`}
              onClick={(event) => (group.choices.length === 1 ? openField(group.choices[0]!.field, event.currentTarget) : setAdding({ anchor: event.currentTarget, row: group.row }))}
            >
              {group.label}
            </button>
          ))}
          {planAbsent && !planOpen ? (
            <button type="button" className="fact-add-detail" data-testid="fact-add-plan" onClick={() => setPlanOpen(true)}>
              Plan
            </button>
          ) : null}
        </div>
      ) : null}

      <Popover anchor={adding?.anchor ?? null} open={adding !== null} onClose={() => setAdding(null)} role="menu" label="Add a detail">
        <MenuList onDone={() => setAdding(null)} entries={addEntries} />
      </Popover>
      {editor ? <FactEditor entryId={entryId} field={editor.field} item={editor.item} anchor={editor.anchor} onClose={() => setEditor(null)} /> : null}
    </div>
  )
}

/** One fact as a chip, lit while its words are pointed at and glowing once after a fill. */
function FactChip({ entryId, fact, quote, onClick, onRemove, expanded }: { entryId: string; fact: Fact; quote: string; onClick?: (anchor: HTMLElement) => void; onRemove?: () => void; expanded?: boolean }) {
  const button = useRef<HTMLButtonElement>(null)
  const lit = useLit(entryId, fact.key)
  const flashed = useFlashed(entryId, fact.key)
  const key = fact.key
  return (
    <Chip
      ref={button}
      state={fact.state}
      quote={quote || undefined}
      title={fact.state === 'dim' && fact.id !== 'net' && fact.field !== null && !fact.key ? `${fact.text}: not from your words` : undefined}
      lit={lit}
      expanded={expanded}
      onClick={onClick ? () => button.current && onClick(button.current) : undefined}
      onRemove={onRemove}
      removeLabel={key ? `Take back ${fact.text}` : `Clear ${fact.text}`}
      onPoint={key ? (on) => pointAt(entryId, on ? [key] : []) : undefined}
      className={`${fact.figure ? 'is-figure' : ''}${fact.id === 'net' ? ' is-net' : ''}${flashed ? ' organize-flash' : ''}`}
      testId={`fact-${fact.id}`}
    >
      {fact.id === 'legs' ? <Phrases text={fact.text} /> : fact.text}
    </Chip>
  )
}

/** A line of ", " parts that wraps only between parts: "−$250 in total" never splits. */
export function Phrases({ text }: { text: string }) {
  const parts = text.split(', ')
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? ' ' : null}
          <span className="fact-phrase">
            {part}
            {index < parts.length - 1 ? ',' : ''}
          </span>
        </Fragment>
      ))}
    </>
  )
}

/** The arithmetic behind the net, shown on a click: "16 pts × $5 × 2 × 3 accounts = +$480". */
function NetSum({ lines }: { lines: string[] }) {
  return (
    <div className="fact-detail fact-sum" data-testid="fact-sum" role="note">
      {lines.length > 0 ? lines.map((line) => <span key={line}>{line}</span>) : <span>Nothing to add up yet.</span>}
    </div>
  )
}

/** Every rule of the entry with its three answers and, when words answered it, those words. */
export function PlanList({ entryId, data, readOnly }: { entryId: string; data: EntryData; readOnly: boolean }) {
  const answer = (rule: EntryRule, next: RuleAnswer): void =>
    changeByHand(entryId, 'rules', data.rules.map((item) => (item.ruleId === rule.ruleId ? { ...item, answer: item.answer === next ? null : next } : item)), 'the plan')
  if (data.rules.length === 0) return <p className="fact-detail fact-none">No rules on this entry.</p>
  return (
    <div className="fact-detail plan-list" data-testid="fact-plan">
      {data.rules.map((rule) => {
        const words = rule.origin?.from === 'words' ? quoteOf(data.rawText, data.reader.spans[rule.origin.key]) : ''
        return (
          <div key={rule.ruleId} className="plan-rule" data-testid="plan-rule" data-answer={rule.answer ?? ''}>
            <span className="plan-rule-text">{rule.text}</span>
            {readOnly ? (
              <span className="plan-rule-answer">{rule.answer ? ANSWER_WORDS[rule.answer] : 'not answered'}</span>
            ) : (
              <span className="plan-answers" role="radiogroup" aria-label={rule.text}>
                {ANSWERS.map((option) => (
                  <button key={option.value} type="button" role="radio" aria-checked={rule.answer === option.value} className={rule.answer === option.value ? 'is-selected' : ''} onClick={() => answer(rule, option.value)}>
                    {option.label}
                  </button>
                ))}
              </span>
            )}
            {words ? <span className="plan-rule-words">“{words}”</span> : rule.origin?.from === 'default' && rule.answer ? <span className="plan-rule-words is-worked">worked out</span> : null}
          </div>
        )
      })}
    </div>
  )
}
