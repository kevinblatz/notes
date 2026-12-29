/**
 * "What you let go" on Trade insights: the setups he saw and did not take, from his journal and the notes q may read
 * (ask/letGo.ts), of the last 30 days or all of them. By setup, by reason, by the hour, and each of them, newest first,
 * with the way to where he wrote it. Counts of what he wrote and nothing else: no dollars, no rate, no "would have".
 *
 * It is about him and no calendar: both count here, as in the reminder and the line under his week, so the numbers agree.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronDown, Eye } from 'lucide-react'
import { clockLabel, weekdayLabel } from '@shared/bias/clock'
import { openEntry } from '../../trades/actions'
import { useConfig, useToday } from '../../trades/select'
import { groupsBy } from '../ask/groups'
import { lately, ranWords } from '../ask/keeps'
import { useLetGo } from '../ask/letGo'
import type { Of } from '../ask/of'
import { byItself, capital, count, dateOf, WHY_WORDS } from '../ask/say'
import { kindsOf } from '../ask/setupName'
import { writtenAt, type Passed } from '../ask/trades'
import { openTold, toldDone, toldReady } from '../notes/told'
import { letGoShown, useLetGoAsked } from './open'
import './letGo.css'

const NO_WHY = 'No reason found'
const FIRST = 5
const MORE = 20

/** With when he wrote it as he traded, for one he named no time on: that is told, and in no count by the hour. */
type Row = Passed & { written: number | null }
const timeOf = ({ minute, written }: Row): string => (minute !== null ? clockLabel(minute) : written !== null ? `written ${clockLabel(written)}` : '')
const words = ({ entry }: Row): string => {
  const text = byItself(entry?.data.rawText ?? '')
  return text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text
}
const far = (rows: readonly Row[]): string => {
  const ran = ranWords(rows)
  return ran && `${ran} pts`
}

/** One line each. As many as he says in one go ("missed two longs today") have the same words and no time of their own, and are one line. */
export function linesOf(rows: readonly Row[]): Row[][] {
  const lines: Row[][] = []
  for (const row of rows) {
    const last = lines.at(-1)
    const [one] = last ?? []
    const same = one?.note && row.note && one.minute === null && row.minute === null && (['day', 'side', 'ran', 'against'] as const).every((key) => one[key] === row[key]) && words(one) !== '' && words(one) === words(row)
    if (same) last!.push(row)
    else lines.push([row])
  }
  return lines
}

/** Each of them on a line, with the way to where he wrote it. */
function List({ rows, openTrades }: { rows: readonly Row[]; openTrades: () => void }) {
  const today = useToday()
  const [limit, setLimit] = useState(FIRST)
  const lines = linesOf(rows)
  return (
    <div className="qi-trades">
      {lines.slice(0, limit).map(([row, ...more]) => row && (
        <div className="qi-line" key={row.id}>
          <button
            type="button"
            className="qi-trade"
            title={row.note ? 'Open the note there' : 'Open it in your journal'}
            onClick={() => {
              if (row.note) return void openTold(row.id)
              openEntry(row.id)
              openTrades()
            }}
          >
            <span>
              <strong>{[`${weekdayLabel(row.day)} ${dateOf(row.day, today)}`, more.length ? count(more.length + 1, row.side ?? 'setup') : row.side && capital(row.side), timeOf(row)].filter(Boolean).join(' · ')}</strong>
              {words(row) && <small>{words(row)}</small>}
            </span>
            {(row.ran !== null || row.against !== null) && (
              <span>
                <strong>{far([row]) || `${row.against! / 100} pts`}</strong>
                <small>{row.ran !== null ? 'in your words' : 'the other way'}</small>
              </span>
            )}
            <ArrowUpRight size={15} aria-hidden />
          </button>
        </div>
      ))}
      {lines.length > limit && (
        <button type="button" className="qi-link" onClick={() => setLimit((n) => n + MORE)}>
          Show more ({lines.length - limit} left)
        </button>
      )}
    </div>
  )
}

interface Counted {
  name: string
  rows: readonly Row[]
}
/** One heading's counts, each a bar against the one with the most. A click shows the setups behind the count. */
function Counts({ label, groups, openTrades }: { label: string; groups: readonly Counted[]; openTrades: () => void }) {
  const [chosen, setChosen] = useState<string | null>(null)
  const [limit, setLimit] = useState(6)
  const max = Math.max(...groups.map(({ rows }) => rows.length))
  return (
    <div className="qi-groups" role="group" aria-label={label}>
      <div className="qi-letgo-row qi-letgo-label">
        <span>{label}</span>
        <span>Times</span>
      </div>
      {groups.slice(0, limit).map(({ name, rows }) => (
        <div key={name}>
          <button type="button" className="qi-letgo-row" aria-expanded={chosen === name} onClick={() => setChosen(chosen === name ? null : name)}>
            <span>
              {name}
              {far(rows) && <small>ran {far(rows)}</small>}
            </span>
            <span>{rows.length}</span>
            <span className="qi-letgo-bar" aria-hidden>
              <i style={{ width: `${(100 * rows.length) / max}%` }} />
            </span>
            <ChevronDown size={14} aria-hidden />
          </button>
          {chosen === name && (
            <div className="qi-expanded">
              <List rows={rows} openTrades={openTrades} />
            </div>
          )}
        </div>
      ))}
      {groups.length > limit && (
        <button type="button" className="qi-link" onClick={() => setLimit((n) => n + 12)}>
          Show more
        </button>
      )}
    </div>
  )
}

/** By why he let it go, the most of them first; those he gave no reason for last. */
function reasons(rows: readonly Row[]): Counted[] {
  const by = new Map<string, Row[]>()
  for (const row of rows) {
    const name = row.why ? capital(WHY_WORDS[row.why]) : NO_WHY
    by.set(name, [...(by.get(name) ?? []), row])
  }
  return [...by].map(([name, of]) => ({ name, rows: of })).sort((a, b) => Number(a.name === NO_WHY) - Number(b.name === NO_WHY) || b.rows.length - a.rows.length)
}

export default function LetGo({ openTrades }: { openTrades: () => void }) {
  const passed = useLetGo()
  const config = useConfig()
  const today = useToday()
  const [all, setAll] = useState(false)
  const section = useRef<HTMLElement>(null)
  const { asked, shown } = useLetGoAsked()
  // The notes are read in idle moments; what they tell comes in by itself (`useLetGo`). Until they are, "nothing" is not known.
  const [read, setRead] = useState(toldDone)
  useEffect(() => {
    let here = true
    const done = (): void => {
      if (here) setRead(true)
    }
    void toldReady().then(done, done)
    return () => {
      here = false
    }
  }, [])
  useEffect(() => {
    if (asked === shown) return
    // After the page has gone to its top, as it does whenever it opens (QRoot.tsx).
    const frame = requestAnimationFrame(() => {
      letGoShown()
      section.current?.scrollIntoView({ block: 'start' })
      section.current?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [asked, shown])

  const { rows, since } = useMemo(() => {
    const recent = lately(passed, today)
    return { since: recent.length, rows: (all ? passed : recent).map((pass): Row => ({ ...pass, written: writtenAt(pass) })).reverse() }
  }, [passed, today, all, config])
  const setups = useMemo((): Counted[] => {
    const kinds = kindsOf(rows, config).map((kind) => ({ name: capital(kind.name), rows: kind.rows }))
    const none = rows.filter((row) => row.tags.length === 0)
    return none.length ? [...kinds, { name: 'No setup named', rows: none }] : kinds
  }, [rows, config])
  const known = rows.filter((row) => row.minute !== null)
  const hours = known.length * 2 >= rows.length ? groupsBy('clock', known, { config } as Of) : []
  const [longs, shorts] = (['long', 'short'] as const).map((side) => rows.filter((row) => row.side === side).length)
  const ran = rows.filter((row) => row.ran !== null).length

  return (
    <section ref={section} tabIndex={-1} className="qi-box qi-letgo" aria-label="What you let go" data-testid="q-let-go">
      <h3>
        <Eye size={17} aria-hidden /> What you let go
      </h3>
      {passed.length === 0 ? (
        <p>{read ? 'Nothing here yet. Write one in a note with q on, or choose “Didn’t take it” on a trade’s page.' : 'Reading your notes…'}</p>
      ) : (
        <>
          <div className="qi-options" role="group" aria-label="Which days">
            <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>
              Last 30 days
            </button>
            <button type="button" aria-pressed={all} onClick={() => setAll(true)}>
              All
            </button>
          </div>
          {rows.length === 0 ? (
            <p>None in the last 30 days. {count(passed.length, 'setup')} before that.</p>
          ) : (
            <>
              <div className="qi-metrics" aria-live="polite">
                <span>
                  <small>Setups let go</small>
                  <strong>{rows.length}</strong>
                </span>
                <span>
                  <small>Long and short</small>
                  <strong>
                    {longs} and {shorts}
                  </strong>
                </span>
                <span>
                  <small>You wrote how far it ran</small>
                  <strong>
                    {ran} of {rows.length}
                  </strong>
                </span>
              </div>
              <Counts key={`setups ${all}`} label="Setup" groups={setups} openTrades={openTrades} />
              <div className="qi-letgo-pair">
                <Counts key={`why ${all}`} label="Why" groups={reasons(rows)} openTrades={openTrades} />
                {hours.length > 0 && <Counts key={`hours ${all}`} label="Time" groups={hours.map(({ name, rows: of }) => ({ name: capital(name), rows: of }))} openTrades={openTrades} />}
              </div>
              <h4>Each of them, newest first</h4>
              <List key={`list ${all}`} rows={rows} openTrades={openTrades} />
              <small>
                These are the ones you wrote down, most likely the ones that ran. Both calendars count here, each of them once.
                {setups.length > 1 ? ' One can stand under several setups.' : ''}
              </small>
            </>
          )}
          {!all && rows.length > 0 && passed.length > since && <small>{count(passed.length - since, 'more setup')} from before the last 30 days, under All.</small>}
        </>
      )}
    </section>
  )
}
