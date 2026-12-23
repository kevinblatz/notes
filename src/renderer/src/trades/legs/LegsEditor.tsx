/**
 * The legs editor of one entry (spec 6.3 and 3.4), opened from the fact sheet's Accounts row:
 * which accounts took the idea, at what size, and what each made. Built so that "2 contracts on
 * the 3 evals, 1 on the PA, the copier missed one" is a ten-second job:
 *
 *   Same as last time   the accounts and sizes of the entry logged before this one
 *   his groups          one click puts the whole group on with its sizes; the next takes it off
 *   every account       a contract stepper (typing works too): 0 is off the entry
 *   All                 one size, one status, a total shared by size, fees on each account
 *   each leg            Taken / Skipped / Copier missed; net (typed wins; "split by size" until
 *                       typed over) and fees (empty is unknown, never zero)
 *   a counted leg       "3 evals, not named", with Name them
 *
 * A line at the bottom always says what the legs add up to. Every change is one undo step,
 * made with `setByHand` through `updateEntry`; the arithmetic is legs/model.ts. On a trade in both
 * calendars (Eval | Funded) all of it is about the accounts of the calendar showing.
 */
import '../../styles/trades-entry.css'
import { ChevronDown, Minus, Plus } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { legAccounts, legContracts } from '@shared/trades/math'
import { setByHand } from '@shared/trades/reader/apply'
import { bookOf } from '@shared/trades/book'
import { ACCOUNT_KINDS, type Account, type AccountKind, type EntryData, type JournalConfig, type Leg } from '@shared/trades/types'
import { IconButton, MenuList, Popover } from '../../components/ui'
import { useEscape } from '../../lib/escape'
import { newId } from '../../lib/ids'
import { updateEntry } from '../actions'
import { kindWord, money } from '../format'
import { useBookEntries, useConfig, useEntry, useUnit } from '../select'
import { entryById, getTrades, useTrades } from '../store'
import { MoneyField, WholeField } from '../ui/fields'
import {
  accountRows,
  commonContracts,
  commonFees,
  commonStatus,
  configHere,
  defaultNames,
  feesField,
  groupState,
  isSameAs,
  lastWithLegs,
  LEG_STATUSES,
  MAX_CONTRACTS,
  nameThem,
  netField,
  orphanLegs,
  sameAsLast,
  setAccountContracts,
  setAllContracts,
  setAllFees,
  setAllStatus,
  setLegContracts,
  setLegFees,
  setLegNet,
  setLegStatus,
  shareTotal,
  STATUS_WORDS,
  toggleGroup,
  totalLine,
  typedTotal,
  unnamedWords,
  workedNet,
  type LegStatus
} from './model'
import { nameThemInJournal } from './naming'

export interface LegsEditorProps {
  entryId: string
  onClose: () => void
}

/** Change the legs as one undo step. */
function changeLegs(entryId: string, legsOf: (data: EntryData) => Leg[], label: string): void {
  void updateEntry(entryId, (data) => setByHand(data, 'legs', legsOf(data), getTrades().config), { undoLabel: label, hold: true })
}

/** The journal's setup as it is now, for a change to `now` (the trade as the calendar showing sees it). */
const setupFor = (entryId: string, now: EntryData): JournalConfig => configHere(getTrades().config, entryById(entryId)?.data ?? now, now)

export function LegsEditor({ entryId }: LegsEditorProps) {
  const entry = useEntry(entryId)
  const whole = useTrades((state) => entryById(entryId, state))
  const journal = useConfig()
  const config = useMemo(() => (whole && entry ? configHere(journal, whole.data, entry.data) : journal), [journal, whole, entry])
  const unit = useUnit()
  // "Same as last time": the last trade with accounts in this trade's own calendar.
  const entries = useBookEntries(entry ? bookOf(entry.data) : undefined)
  const [naming, setNaming] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  // The form closes: the keyboard stays in the editor (Ctrl+Z works from there), never lost to the window.
  const doneNaming = (): void => {
    setNaming(null)
    requestAnimationFrame(() => root.current?.focus({ preventScroll: true }))
  }

  const data = entry?.data ?? null
  const last = useMemo(() => (entry ? lastWithLegs(entries, entry) : null), [entries, entry])
  const lastLegs = useMemo(() => sameAsLast(last?.data ?? null, config, () => 'preview'), [last, config])

  if (!entry || !data) return <div className="legs" data-testid="legs-editor" data-entry={entryId} />

  const rows = accountRows(data, config)
  const unnamed = data.legs.filter((leg) => leg.accountId === null && leg.unnamed)
  const orphans = orphanLegs(data, config)
  const groups = config.groups.filter((group) => group.members.some((member) => config.accounts.some((account) => account.id === member.accountId && !account.archived)))
  const sameNow = lastLegs !== null && isSameAs(data, lastLegs)

  return (
    <div ref={root} className="legs" tabIndex={-1} data-testid="legs-editor" data-entry={entryId} role="group" aria-label="Accounts on this entry">
      {lastLegs || groups.length > 0 ? (
        <div className="legs-quick" role="toolbar" aria-label="Put accounts on quickly">
          {lastLegs ? (
            <button
              type="button"
              className="legs-pill"
              data-testid="legs-same"
              aria-pressed={sameNow}
              disabled={sameNow}
              onClick={() => changeLegs(entryId, (now) => sameAsLast(last!.data, setupFor(entryId, now), newId) ?? [], 'Same as last time')}
            >
              Same as last time
            </button>
          ) : null}
          {groups.map((group) => {
            const state = groupState(data, group, config)
            return (
              <button
                key={group.id}
                type="button"
                className={`legs-pill${state === 'all' ? ' is-on' : state === 'some' ? ' is-part' : ''}`}
                aria-pressed={state === 'all' ? true : state === 'some' ? 'mixed' : false}
                data-testid="legs-group"
                data-group={group.id}
                title={state === 'all' ? `Take ${group.name} off` : `Put ${group.name} on, with its sizes`}
                onClick={() => changeLegs(entryId, (now) => toggleGroup(now, group, setupFor(entryId, now), newId), state === 'all' ? `Take ${group.name} off` : `Put ${group.name} on`)}
              >
                {group.name}
              </button>
            )
          })}
        </div>
      ) : null}

      {data.legs.length > 1 ? <AllRow entryId={entryId} data={data} /> : null}

      <div className="legs-list" role="list" aria-label="Accounts">
        {rows.map(({ account, leg }) => (
          <LegRow key={account.id} entryId={entryId} data={data} leg={leg} account={account} unit={unit} />
        ))}
        {orphans.map((leg) => (
          <LegRow key={leg.id} entryId={entryId} data={data} leg={leg} account={null} unit={unit} />
        ))}
        {unnamed.map((leg) => (
          <LegRow key={leg.id} entryId={entryId} data={data} leg={leg} account={null} unit={unit} onName={() => setNaming(leg.id)}>
            {naming === leg.id ? <NameThem entryId={entryId} data={data} leg={leg} onDone={doneNaming} /> : null}
          </LegRow>
        ))}
        {rows.length === 0 && unnamed.length === 0 && orphans.length === 0 ? <p className="legs-none">No accounts yet. Add them in Journal setup.</p> : null}
      </div>

      <p className="legs-total" data-testid="legs-total" aria-live="polite">
        {totalLine(data, config, unit)}
      </p>
    </div>
  )
}

/** − [2] +, typing works too. `value` null: no size known. */
function Stepper({ value, base = 0, min, onChange, name, testId }: { value: number | null; base?: number; min: number; onChange: (next: number) => void; name: string; testId?: string }) {
  // No single size (the All row over mixed sizes): the steps start from the largest.
  const shown = value ?? base
  return (
    <span className="legs-stepper" data-testid={testId}>
      <IconButton label={`Fewer contracts on ${name}`} className="legs-step" disabled={shown <= min} onClick={() => onChange(shown - 1)}>
        <Minus size={13} />
      </IconButton>
      <WholeField label={`Contracts on ${name}`} value={value} max={MAX_CONTRACTS} className="legs-count" placeholder={base > 0 ? '–' : '0'} onCommit={(next) => onChange(next ?? min)} />
      <IconButton label={`More contracts on ${name}`} className="legs-step" disabled={shown >= MAX_CONTRACTS} onClick={() => onChange(shown + 1)}>
        <Plus size={13} />
      </IconButton>
    </span>
  )
}

const kindName = (kind: AccountKind): string => kindWord(kind).replace(/^./, (first) => first.toUpperCase())

/** Evaluation ▾: the kind of the accounts being named, from the same small menu as the statuses (not a native select). */
function KindMenu({ value, onChange }: { value: AccountKind; onChange: (next: AccountKind) => void }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={button}
        type="button"
        className="legs-input legs-kind"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Kind: ${kindName(value)}`}
        data-testid="legs-name-kind"
        data-kind={value}
        onClick={() => setOpen((now) => !now)}
      >
        <span className="legs-kind-text">{kindName(value)}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <Popover anchor={button.current} open={open} onClose={() => setOpen(false)} role="menu" label="Kind">
        <MenuList
          onDone={() => {
            setOpen(false)
            button.current?.focus()
          }}
          entries={ACCOUNT_KINDS.map((kind) => ({ label: kindName(kind), checked: kind === value, onSelect: () => onChange(kind) }))}
        />
      </Popover>
    </>
  )
}

/** Taken ▾: one of the three statuses, from a small menu. */
function StatusMenu({ value, onChange, name, testId }: { value: LegStatus | null; onChange: (next: LegStatus) => void; name: string; testId: string }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`legs-status is-${value ?? 'mixed'}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${name}: ${value ? STATUS_WORDS[value] : 'mixed'}`}
        data-testid={testId}
        data-status={value ?? ''}
        onClick={() => setOpen((now) => !now)}
      >
        <span className="legs-status-text">{value ? STATUS_WORDS[value] : 'Mixed'}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <Popover anchor={button.current} open={open} onClose={() => setOpen(false)} role="menu" label={name}>
        <MenuList
          onDone={() => {
            setOpen(false)
            button.current?.focus()
          }}
          entries={LEG_STATUSES.map((status) => ({ label: STATUS_WORDS[status], checked: status === value, onSelect: () => onChange(status) }))}
        />
      </Popover>
    </>
  )
}

/** The All row: one size, one status, a total shared by size, fees on each account. */
function AllRow({ entryId, data }: { entryId: string; data: EntryData }) {
  const unit = useUnit()
  const profile = useConfig().profile
  const fees = commonFees(data, profile)
  return (
    <div className="legs-row is-all" data-testid="legs-all">
      <span className="legs-who">
        <span className="legs-name">All</span>
      </span>
      <Stepper value={commonContracts(data)} base={Math.max(1, ...data.legs.map((leg) => legContracts(leg, data) ?? 1))} min={1} name="every account" testId="legs-all-contracts" onChange={(next) => changeLegs(entryId, (now) => setAllContracts(now, next), 'Size on every account')} />
      <span className="legs-money">
        <StatusMenu value={commonStatus(data)} name="Every account" testId="legs-all-status" onChange={(status) => changeLegs(entryId, (now) => setAllStatus(now, status), STATUS_WORDS[status])} />
        {unit === 'money' ? (
          <>
            <Labelled label="Net">
              <MoneyField label="Net in total, shared by size" value={typedTotal(data, profile)} placeholder="in total" className="legs-net" testId="legs-all-net" onCommit={(cents) => changeLegs(entryId, (now) => shareTotal(now, cents), 'Net in total')} />
            </Labelled>
            <Labelled label="Fees">
              <MoneyField label="Fees on each account" value={fees.cents} placeholder={fees.usual === null ? 'each' : (fees.usual / 100).toFixed(2)} className="legs-fees" testId="legs-all-fees" onCommit={(cents) => changeLegs(entryId, (now) => setAllFees(now, cents), 'Fees on every account')} />
            </Labelled>
          </>
        ) : null}
      </span>
    </div>
  )
}

function Labelled({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) {
  return (
    <span className="legs-field">
      <span className="legs-field-label" aria-hidden="true">
        {label}
      </span>
      {children}
      {note}
    </span>
  )
}

/** One account (on the entry or not), a leg on an account since removed, or a counted leg. */
function LegRow({ entryId, data, leg, account, unit, onName, children }: { entryId: string; data: EntryData; leg: Leg | null; account: Account | null; unit: 'money' | 'r'; onName?: () => void; children?: ReactNode }) {
  const name = account ? account.name : leg?.unnamed ? unnamedWords(leg.unnamed) : 'Account removed'
  const counted = leg !== null && leg.accountId === null
  const on = leg !== null
  const contracts = leg ? legContracts(leg, data) : null
  const profile = useConfig().profile
  const worked = leg ? workedNet(leg, data, profile) : null
  const fees = leg ? feesField(leg, data, profile) : null

  const setSize = (next: number): void => {
    if (account) changeLegs(entryId, (now) => setAccountContracts(now, account.id, next, newId), `Contracts on ${account.name}`)
    else if (leg) changeLegs(entryId, (now) => setLegContracts(now, leg.id, next), `Contracts on ${name}`)
  }

  return (
    <div
      className={`legs-row${on ? ' is-on' : ' is-off'}${leg && leg.status !== 'taken' ? ' is-left-out' : ''}`}
      role="listitem"
      data-testid="leg-row"
      data-account={account?.id ?? ''}
      data-leg={leg?.id ?? ''}
      data-status={leg?.status ?? ''}
    >
      <span className="legs-who">
        <span className={`account-dot${account ? ` is-${account.color}` : ' is-unnamed'}`} aria-hidden="true" />
        <span className="legs-name" title={name}>
          {name}
          {counted ? <span className="legs-unnamed">, not named</span> : null}
          {account?.archived ? <span className="legs-unnamed"> (archived)</span> : null}
        </span>
      </span>
      <Stepper value={on ? contracts : null} min={0} name={name} testId="leg-contracts" onChange={setSize} />
      {leg ? (
        <span className="legs-money">
          <StatusMenu value={leg.status} name={name} testId="leg-status" onChange={(status) => changeLegs(entryId, (now) => setLegStatus(now, leg.id, status), `${STATUS_WORDS[status]}: ${name}`)} />
          {unit === 'money' ? (
            <>
              <Labelled label="Net" note={leg.netFrom === 'split' && leg.netCents !== null ? <span className="legs-note" data-testid="leg-split">split by size</span> : null}>
                <MoneyField
                  label={`Net on ${name}`}
                  value={netField(leg, data, profile)}
                  placeholder={worked ? (money(worked.cents) ?? '') : ''}
                  className="legs-net"
                  testId="leg-net"
                  onCommit={(cents) => changeLegs(entryId, (now) => setLegNet(now, leg.id, cents), `Net on ${name}`)}
                />
              </Labelled>
              <Labelled label="Fees">
                <MoneyField label={`Fees on ${name}`} value={fees?.cents ?? null} placeholder={fees?.usual == null ? '' : (fees.usual / 100).toFixed(2)} className="legs-fees" testId="leg-fees" onCommit={(cents) => changeLegs(entryId, (now) => setLegFees(now, leg.id, cents), `Fees on ${name}`)} />
              </Labelled>
            </>
          ) : null}
          {counted && onName ? (
            <button type="button" className="link-button legs-name-them" data-testid="leg-name-them" onClick={onName}>
              Name them
            </button>
          ) : null}
        </span>
      ) : null}
      {children}
    </div>
  )
}

/** Name them: names prefilled by kind ("Eval 1" to "Eval 3", skipping names taken), optionally a group. */
function NameThem({ entryId, data, leg, onDone }: { entryId: string; data: EntryData; leg: Leg; onDone: () => void }) {
  const config = useConfig()
  const unnamed = leg.unnamed!
  const [kind, setKind] = useState<AccountKind>(unnamed.kind ?? 'evaluation')
  const [names, setNames] = useState<string[]>(() => defaultNames(unnamed.count, unnamed.kind ?? 'evaluation', config.accounts.map((account) => account.name)))
  const [edited, setEdited] = useState(false)
  const [firm, setFirm] = useState(unnamed.firm ?? '')
  const [grouped, setGrouped] = useState(unnamed.count > 1)
  const [groupName, setGroupName] = useState(() => `${unnamed.firm ? `${unnamed.firm} ` : ''}${kindWord(unnamed.kind ?? 'evaluation', unnamed.count)}`.replace(/^./, (first) => first.toUpperCase()))
  const [busy, setBusy] = useState(false)
  const ready = names.every((name) => name.trim() !== '') && (!grouped || groupName.trim() !== '')
  // Esc closes the form, the top-most thing, not the page under it.
  useEscape(!busy, onDone)

  const submit = async (): Promise<void> => {
    if (!ready || busy) return
    const made = nameThem(data, leg.id, { names, kind, firm, groupName: grouped ? groupName : null }, getTrades().config, newId)
    if (!made) return
    setBusy(true)
    await nameThemInJournal(entryId, leg.id, made)
    setBusy(false)
    onDone()
  }

  return (
    <form
      className="legs-naming"
      data-testid="legs-name-form"
      aria-label={`Name ${unnamedWords(unnamed)}`}
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <p className="legs-naming-title">Name {unnamedWords(unnamed)}</p>
      <div className="legs-naming-names">
        {names.map((name, index) => (
          <input
            key={index}
            type="text"
            className="legs-input"
            value={name}
            maxLength={80}
            spellCheck={false}
            autoFocus={index === 0}
            aria-label={`Name of account ${index + 1}`}
            data-testid="legs-name"
            onChange={(event) => {
              const next = [...names]
              next[index] = event.target.value
              setNames(next)
              setEdited(true)
            }}
          />
        ))}
      </div>
      <div className="legs-naming-line">
        <div className="legs-naming-field">
          <span aria-hidden="true">Kind</span>
          <KindMenu
            value={kind}
            onChange={(next) => {
              setKind(next)
              if (!edited) setNames(defaultNames(unnamed.count, next, config.accounts.map((account) => account.name)))
            }}
          />
        </div>
        <label className="legs-naming-field">
          <span>Firm</span>
          <input type="text" className="legs-input" value={firm} maxLength={80} spellCheck={false} placeholder="Optional" data-testid="legs-name-firm" onChange={(event) => setFirm(event.target.value)} />
        </label>
      </div>
      <div className="legs-naming-line">
        <label className="legs-check">
          <input type="checkbox" checked={grouped} data-testid="legs-name-group" onChange={(event) => setGrouped(event.target.checked)} />
          <span>Make them a group</span>
        </label>
        {grouped ? <input type="text" className="legs-input" value={groupName} maxLength={80} spellCheck={false} aria-label="Group name" data-testid="legs-name-group-name" onChange={(event) => setGroupName(event.target.value)} /> : null}
      </div>
      <p className="legs-naming-note">
        {leg.netCents !== null ? 'The net is shared evenly between them. ' : ''}
        {legAccounts(leg) > 1 ? `Each keeps ${legContracts(leg, data) ?? 'its'} ${legContracts(leg, data) === 1 ? 'contract' : 'contracts'}.` : ''}
      </p>
      <div className="legs-naming-end">
        <button type="button" className="ghost-button" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="primary-button" disabled={!ready || busy} data-testid="legs-name-save">
          Add {unnamed.count === 1 ? 'account' : `${unnamed.count} accounts`}
        </button>
      </div>
    </form>
  )
}
