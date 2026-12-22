/**
 * The editor behind a chip, in a popover attached to it (spec 6.2):
 *   pickers   for the lists (market, setup, timeframes, confluences, states, mistakes): his six
 *             most used first, type-ahead, "Add …" for a new item of his own lists, "Edit list…"
 *             to Journal setup;
 *   menus     for direction, bias, outcome, session, a confluence's timeframe, a state's phase;
 *   fields    for prices, times, counts, money and R: plain text, read as typed.
 * Every change is `setByHand` inside `updateEntry`: the value loses its origin, and no later
 * reading touches it. Nothing is kept here but what is being typed.
 */
import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { INSTRUMENT_KEYS, INSTRUMENTS, type InstrumentKey } from '@shared/risk'
import { setByHand, type HandField, type HandValues } from '@shared/trades/reader/apply'
import { TIMEFRAMES, type EntryData, type JournalConfig, type ListItem, type Phase, type ScalarField, type Timeframe } from '@shared/trades/types'
import { MenuList, Popover, type MenuEntry } from '../../components/ui'
import { useEscape } from '../../lib/escape'
import { useLeaving } from '../../lib/leaving'
import { openSetup, saveConfig, updateEntry } from '../actions'
import { distance, points, r as rText } from '../format'
import { allEntries, todayOf, useConfig, useEntry } from '../select'
import { setKindByHand, tookIt } from '../box/reading'
import { getTrades } from '../store'
import { ClockField, MoneyField, PriceField, WholeField } from '../ui/fields'
import { Picker, type PickerOption } from '../ui/Picker'
import { DayMenu } from './DayMenu'
import { listIdFor, parsePoints, parseR, type FieldId } from './model'

export interface FactEditorProps {
  entryId: string
  field: FieldId
  /** The list item the chip is: a confluence id, a state as `id@phase`. */
  item?: string
  anchor: HTMLElement | null
  onClose: () => void
}

/** True when a single value is already this one and already his own: setting it again would change nothing. */
function alreadySet(data: EntryData, field: HandField, value: unknown): boolean {
  if (value !== null && typeof value === 'object') return false
  if (!(field in data)) return false
  return (data as unknown as Record<string, unknown>)[field] === value && data.origins[field as ScalarField] === undefined
}

/**
 * Set a value by hand, as one step Ctrl+Z takes back. A value that is already there by hand is
 * left alone (a field commits on Enter and again as it loses the keyboard: that is one change,
 * and one undo step).
 */
export function changeByHand<F extends HandField>(entryId: string, field: F, value: HandValues[F], what: string): void {
  void updateEntry(entryId, (data) => (alreadySet(data, field, value) ? data : setByHand(data, field, value, getTrades().config)), { undoLabel: `Change ${what}`, hold: true })
}

type OwnList = 'setups' | 'confluences' | 'states' | 'mistakes'

/** How many entries use each item of a list: the most used lead the picker. */
function useCounts(pick: (data: EntryData) => readonly string[]): Map<string, number> {
  // Counted once, when the editor opens.
  return useMemo(() => {
    const counts = new Map<string, number>()
    for (const entry of allEntries()) for (const id of pick(entry.data)) counts.set(id, (counts.get(id) ?? 0) + 1)
    return counts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}

function optionsOf(list: readonly ListItem[], selected: readonly string[], counts: Map<string, number>): PickerOption[] {
  return list.filter((item) => !item.archived || selected.includes(item.id)).map((item) => ({ id: item.id, label: item.name, hint: item.aliases[0], used: counts.get(item.id) ?? 0 }))
}

/** Add a new item to one of his lists; resolves its id (the existing one when the name is already there). */
async function addListItem(list: OwnList, name: string): Promise<string | null> {
  const clean = name.trim().slice(0, 80)
  if (!clean) return null
  const existing = getTrades().config[list].find((item) => item.name.toLowerCase() === clean.toLowerCase())
  if (existing) return existing.id
  const id = listIdFor(clean, getTrades().config[list])
  const ok = await saveConfig((config: JournalConfig) => ({ ...config, [list]: [...config[list], { id, name: clean, aliases: [], archived: false }] }))
  return ok && getTrades().config[list].some((item) => item.id === id) ? id : null
}

const LABELS: Record<FieldId, string> = {
  instrument: 'Market', direction: 'Direction', bias: 'Bias', session: 'Session', setup: 'Setup', timeframes: 'Timeframes', confluences: 'Confluences',
  missed: 'Taken or not', kind: 'One trade or several', day: 'Day', entryPrice: 'In', entryMin: 'Time in', stopPrice: 'Stop', stopDistance: 'Stop in points',
  targetPrice: 'Target', exitPrice: 'Out', exitMin: 'Time out', resultPoints: 'Points', window: 'Time window', tradeCount: 'Trades', winners: 'Winners',
  losers: 'Losers', breakevens: 'Breakeven', outcome: 'Outcome', r: 'R', risk: 'Risk', contracts: 'Contracts', legs: 'Accounts', states: 'State of mind', mistakes: 'Mistakes'
}

export function FactEditor({ entryId, field, item, anchor, onClose }: FactEditorProps) {
  const entry = useEntry(entryId)
  const config = useConfig()
  const data = entry?.data
  const label = LABELS[field]
  const what = label.toLowerCase()

  const setupUse = useCounts((d) => (d.setup ? [d.setup] : []))
  const confluenceUse = useCounts((d) => d.confluences.map((c) => c.id))
  const stateUse = useCounts((d) => d.states.map((s) => s.id))
  const mistakeUse = useCounts((d) => d.mistakes.map((m) => m.id))
  const marketUse = useCounts((d) => (d.instrument ? [d.instrument] : []))
  const timeframeUse = useCounts((d) => d.timeframes.map((t) => t.id))

  if (!data) return null

  const close = (): void => {
    onClose()
    anchor?.focus({ preventScroll: true })
  }
  const set = <F extends HandField>(target: F, value: HandValues[F]): void => changeByHand(entryId, target, value, what)
  const menu = (entries: MenuEntry[]): ReactNode => (
    <Popover anchor={anchor} open onClose={onClose} role="menu" label={label}>
      <MenuList onDone={close} entries={entries} />
    </Popover>
  )
  /** A menu of fixed choices; choosing the one already set clears it. */
  const choice = <F extends 'direction' | 'bias' | 'outcome' | 'session'>(target: F, current: string | null, options: ReadonlyArray<{ value: string; label: string }>): ReactNode =>
    menu(options.map((option) => ({ label: option.label, checked: current === option.value, onSelect: () => set(target, (current === option.value ? null : option.value) as HandValues[F]) })))

  switch (field) {
    case 'direction':
      return choice('direction', data.direction, [
        { value: 'long', label: 'Long' },
        { value: 'short', label: 'Short' }
      ])
    case 'bias':
      return choice('bias', data.bias, [
        { value: 'bullish', label: 'Bullish' },
        { value: 'bearish', label: 'Bearish' },
        { value: 'neutral', label: 'Neutral' }
      ])
    case 'outcome':
      return choice('outcome', data.outcome, [
        { value: 'win', label: 'Win' },
        { value: 'loss', label: 'Loss' },
        { value: 'breakeven', label: 'Breakeven' }
      ])
    case 'session':
      return choice('session', data.session, config.windows.filter((window) => window.kind === 'session').map((window) => ({ value: window.id, label: window.name })))
    case 'missed':
      return menu([
        // Always his answer, whatever the flag says now: his words are never read as a setup he did not take again (box/reading.ts tookIt).
        { label: 'I took it', checked: !data.missed, onSelect: () => void updateEntry(entryId, (current) => tookIt(current, getTrades().config), { undoLabel: `Change ${what}`, hold: true }) },
        { label: 'Did not take it', checked: data.missed, onSelect: () => set('missed', true) }
      ])
    case 'kind': {
      const setKind = (kind: EntryData['kind']): void => void updateEntry(entryId, (current) => setKindByHand(current, kind, getTrades().config), { undoLabel: 'Change one trade or several', hold: true })
      return menu([
        { label: 'One trade', checked: data.kind === 'trade', onSelect: () => setKind('trade') },
        { label: 'Several', checked: data.kind === 'run', onSelect: () => setKind('run') }
      ])
    }
    case 'legs':
      // Accounts are edited in the legs editor, which the sheet opens in place under the row.
      return null
    case 'day':
      return <DayMenu anchor={anchor} open onClose={onClose} value={data.day} today={todayOf()} onPick={(key) => set('day', key)} />

    case 'instrument':
      return (
        <Picker
          anchor={anchor}
          open
          onClose={onClose}
          label="Market"
          options={INSTRUMENT_KEYS.map((key) => ({ id: key, label: key, hint: INSTRUMENTS[key].name, used: marketUse.get(key) ?? 0 }))}
          selected={data.instrument ? [data.instrument] : []}
          onChange={(ids) => set('instrument', (ids[0] as InstrumentKey | undefined) ?? null)}
        />
      )
    case 'setup':
      return (
        <Picker
          anchor={anchor}
          open
          onClose={onClose}
          label="Setup"
          options={optionsOf(config.setups, data.setup ? [data.setup] : [], setupUse)}
          selected={data.setup ? [data.setup] : []}
          onChange={(ids) => set('setup', ids[0] ?? null)}
          onAdd={(name) => void addListItem('setups', name).then((id) => id && set('setup', id))}
          onEditList={() => openSetup('lists', 'setups')}
        />
      )
    case 'timeframes':
      return (
        <Picker
          anchor={anchor}
          open
          onClose={onClose}
          label="Timeframes"
          multi
          options={TIMEFRAMES.map((id) => ({ id, label: id, used: timeframeUse.get(id) ?? 0 }))}
          selected={data.timeframes.map((timeframe) => timeframe.id)}
          onChange={(ids) => set('timeframes', TIMEFRAMES.filter((id) => ids.includes(id)).map((id) => data.timeframes.find((timeframe) => timeframe.id === id) ?? { id }))}
        />
      )
    case 'confluences': {
      const mine = item ? data.confluences.find((confluence) => confluence.id === item) : undefined
      if (mine) {
        // One confluence: the timeframe said with it ("5m FVG"), or take it off.
        const withTf = (tf: Timeframe | null): void => set('confluences', data.confluences.map((confluence) => (confluence.id === mine.id ? { ...confluence, tf } : confluence)))
        return menu([
          { kind: 'label', label: 'Timeframe' },
          { label: 'None', checked: mine.tf === null, onSelect: () => withTf(null) },
          ...TIMEFRAMES.map((tf): MenuEntry => ({ label: tf, checked: mine.tf === tf, onSelect: () => withTf(tf) })),
          { kind: 'separator' },
          { label: 'Remove', onSelect: () => set('confluences', data.confluences.filter((confluence) => confluence.id !== mine.id)) }
        ])
      }
      const selected = data.confluences.map((confluence) => confluence.id)
      const withIds = (ids: readonly string[]): void => set('confluences', ids.map((id) => data.confluences.find((confluence) => confluence.id === id) ?? { id, tf: null }))
      return (
        <Picker
          anchor={anchor}
          open
          onClose={onClose}
          label="Confluences"
          multi
          options={optionsOf(config.confluences, selected, confluenceUse)}
          selected={selected}
          onChange={withIds}
          onAdd={(name) => void addListItem('confluences', name).then((id) => id && !selected.includes(id) && withIds([...selected, id]))}
          onEditList={() => openSetup('lists', 'confluences')}
        />
      )
    }
    case 'states': {
      const mine = item ? data.states.find((state) => `${state.id}@${state.phase ?? ''}` === item) : undefined
      if (mine) {
        // One state: when it was felt, or take it off.
        const withPhase = (phase: Phase | null): void => set('states', data.states.map((state) => (state === mine ? { ...state, phase } : state)))
        const phases: Array<{ phase: Phase | null; label: string }> = [
          { phase: null, label: 'Not said' },
          { phase: 'before', label: 'Before' },
          { phase: 'during', label: 'During' },
          { phase: 'after', label: 'After' }
        ]
        return menu([
          { kind: 'label', label: 'When' },
          ...phases.map((option): MenuEntry => ({ label: option.label, checked: mine.phase === option.phase, onSelect: () => withPhase(option.phase) })),
          { kind: 'separator' },
          { label: 'Remove', onSelect: () => set('states', data.states.filter((state) => state !== mine)) }
        ])
      }
      const selected = [...new Set(data.states.map((state) => state.id))]
      const withIds = (ids: readonly string[]): void => set('states', [...data.states.filter((state) => ids.includes(state.id)), ...ids.filter((id) => !selected.includes(id)).map((id) => ({ id, phase: null }))])
      return (
        <Picker
          anchor={anchor}
          open
          onClose={onClose}
          label="State of mind"
          multi
          options={optionsOf(config.states, selected, stateUse)}
          selected={selected}
          onChange={withIds}
          onAdd={(name) => void addListItem('states', name).then((id) => id && !selected.includes(id) && withIds([...selected, id]))}
          onEditList={() => openSetup('lists', 'states')}
        />
      )
    }
    case 'mistakes': {
      const selected = data.mistakes.map((mistake) => mistake.id)
      const withIds = (ids: readonly string[]): void => set('mistakes', ids.map((id) => data.mistakes.find((mistake) => mistake.id === id) ?? { id }))
      return (
        <Picker
          anchor={anchor}
          open
          onClose={onClose}
          label="Mistakes"
          multi
          options={optionsOf(config.mistakes, selected, mistakeUse)}
          selected={selected}
          onChange={withIds}
          onAdd={(name) => void addListItem('mistakes', name).then((id) => id && !selected.includes(id) && withIds([...selected, id]))}
          onEditList={() => openSetup('lists', 'mistakes')}
        />
      )
    }

    case 'entryPrice':
    case 'stopPrice':
    case 'targetPrice':
    case 'exitPrice':
      return (
        <FieldPopover anchor={anchor} label={label} onClose={close}>
          <PriceField value={data[field]} label={label} autoFocus onCommit={(value) => (set(field, value), close())} testId="fact-field" />
        </FieldPopover>
      )
    case 'entryMin':
    case 'exitMin':
      return (
        <FieldPopover anchor={anchor} label={label} onClose={close} hint="On the journal’s clock, like 9:42">
          <ClockField value={data[field]} label={label} autoFocus onCommit={(value) => (set(field, value), close())} testId="fact-field" />
        </FieldPopover>
      )
    case 'contracts':
    case 'winners':
    case 'losers':
    case 'breakevens':
      return (
        <FieldPopover anchor={anchor} label={label} onClose={close} hint={field === 'contracts' ? (data.kind === 'run' ? 'On each account, a trade' : 'On each account') : undefined}>
          <WholeField value={data[field]} label={label} autoFocus max={field === 'contracts' ? 100_000 : 1000} onCommit={(value) => (set(field, value), close())} testId="fact-field" />
        </FieldPopover>
      )
    case 'tradeCount':
      return (
        <FieldPopover anchor={anchor} label="Trades" onClose={close} hint="How many trades the run held">
          <WholeField
            value={data.tradeCountMin !== null && data.tradeCountMin === data.tradeCountMax ? data.tradeCountMin : null}
            placeholder={data.tradeCountMin !== null && data.tradeCountMax !== null && data.tradeCountMin !== data.tradeCountMax ? `${data.tradeCountMin}–${data.tradeCountMax}` : undefined}
            label="Trades"
            autoFocus
            max={1000}
            onCommit={(value) => (set('tradeCount', value === null ? null : { min: value, max: value }), close())}
            testId="fact-field"
          />
        </FieldPopover>
      )
    case 'risk':
      return (
        <FieldPopover anchor={anchor} label="Risk" onClose={close} hint="Dollars risked on each account">
          <MoneyField value={data.riskCents} label="Risk" autoFocus onCommit={(value) => (set('risk', value === null ? null : Math.abs(value)), close())} testId="fact-field" />
        </FieldPopover>
      )
    case 'window':
      return <WindowEditor anchor={anchor} start={data.windowStartMin} end={data.windowEndMin} onClose={close} onSet={(value) => set('window', value)} />
    case 'r':
      return (
        <FieldPopover anchor={anchor} label="R" onClose={close} hint="Like 2, 1.5 or -1">
          <TypedField shown={data.r === null ? '' : rText(data.r).replace(/R$/, '')} label="R" parse={parseR} onCommit={(value) => (set('r', value), close())} />
        </FieldPopover>
      )
    case 'stopDistance':
      return (
        <FieldPopover anchor={anchor} label="Stop in points" onClose={close} hint="How far the stop was, like 10">
          <TypedField
            shown={data.stopDistance === null ? '' : distance(data.stopDistance)}
            label="Stop in points"
            parse={(text) => {
              const value = parsePoints(text)
              return value !== null && value > 0 ? value : null
            }}
            onCommit={(value) => (set('stopDistance', value), close())}
          />
        </FieldPopover>
      )
    case 'resultPoints':
      return (
        <FieldPopover anchor={anchor} label="Points" onClose={close} hint="Made or lost, like 22 or -4.25">
          <TypedField shown={data.resultPoints === null ? '' : points(data.resultPoints)} label="Points" parse={parsePoints} onCommit={(value) => (set('resultPoints', value), close())} />
        </FieldPopover>
      )
  }
}

/** A popover holding one labelled field. Enter on text left as it was closes it. */
function FieldPopover({ anchor, label, hint, onClose, children }: { anchor: HTMLElement | null; label: string; hint?: string; onClose: () => void; children: ReactNode }) {
  const first = useRef<string | null>(null)
  const body = useRef<HTMLDivElement>(null)
  // Closed by a click elsewhere: what the field holds is taken, as leaving a field always does.
  const closing = (): void => {
    const field = body.current?.querySelector<HTMLInputElement>('input:focus')
    field?.blur()
    onClose()
  }
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
    // The field has had the key first: when it took a new value it closed this itself.
    if (event.target.value.trim() === (first.current ?? '').trim()) onClose()
  }
  return (
    <Popover anchor={anchor} open onClose={closing} label={label} className="fact-editor">
      <div
        ref={body}
        className="fact-editor-body"
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          if (first.current === null && event.target instanceof HTMLInputElement) first.current = event.target.value
        }}
      >
        <span className="fact-editor-label">{label}</span>
        {children}
        {hint ? <span className="fact-editor-hint">{hint}</span> : null}
      </div>
    </Popover>
  )
}

/** A text field for a value the shared fields do not read (R, signed points): Enter takes it, emptied clears it. */
function TypedField({ shown, label, parse, onCommit }: { shown: string; label: string; parse: (text: string) => number | null; onCommit: (value: number | null) => void }) {
  const [text, setText] = useState(shown)
  const [unread, setUnread] = useState(false)
  useEscape(text.trim() !== shown, () => {
    setText(shown)
    setUnread(false)
  })
  const commit = (): void => {
    const typed = text.trim()
    if (typed === shown) return
    if (typed === '') return onCommit(null)
    const value = parse(typed)
    if (value === null) setUnread(true)
    else onCommit(value)
  }
  const field = useRef<HTMLInputElement>(null)
  const leaving = useLeaving(field, commit)
  return (
    <span className={`trade-field${unread ? ' is-unread' : ''}`}>
      <input
        ref={field}
        type="text"
        data-autofocus
        autoComplete="off"
        spellCheck={false}
        value={text}
        aria-label={label}
        aria-invalid={unread || undefined}
        maxLength={12}
        data-testid="fact-field"
        onChange={(event) => {
          setText(event.target.value)
          if (unread) setUnread(false)
        }}
        {...leaving}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          commit()
        }}
      />
      {unread ? (
        <span className="trade-field-hint" role="status">
          Not read as a number
        </span>
      ) : null}
    </span>
  )
}

/** A run's time window: from and to, both needed. */
function WindowEditor({ anchor, start, end, onClose, onSet }: { anchor: HTMLElement | null; start: number | null; end: number | null; onClose: () => void; onSet: (value: { startMin: number; endMin: number } | null) => void }) {
  const [from, setFrom] = useState(start)
  const [to, setTo] = useState(end)
  const done = (nextFrom: number | null, nextTo: number | null): void => {
    if (nextFrom !== null && nextTo !== null) onSet({ startMin: nextFrom, endMin: nextTo })
    else if (nextFrom === null && nextTo === null && (start !== null || end !== null)) onSet(null)
  }
  return (
    <Popover anchor={anchor} open onClose={onClose} label="Time window" className="fact-editor">
      <div className="fact-editor-body">
        <span className="fact-editor-label">From</span>
        <ClockField
          value={from}
          label="From"
          autoFocus
          onCommit={(value) => {
            setFrom(value)
            done(value, to)
          }}
        />
        <span className="fact-editor-label">To</span>
        <ClockField
          value={to}
          label="To"
          onCommit={(value) => {
            setTo(value)
            done(from, value)
          }}
        />
        <button type="button" className="small-button" onClick={onClose}>
          Done
        </button>
      </div>
    </Popover>
  )
}
