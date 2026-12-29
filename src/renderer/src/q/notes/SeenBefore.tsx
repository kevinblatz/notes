/**
 * One quiet line under the open note's stamps when the note's latest market read is like earlier
 * ones: "q has seen this before · 3 earlier reads, last Dec 3, 9:41 AM CT", and a "Show" that
 * lists up to three of them, each with its time, its first words and Open.
 *
 * And one above it with what q counted in the note (told.ts): "q counted 1 missed long here, 9:00 AM",
 * whose "Show" lists each with his words, and "Not a missed trade" for one that is none.
 *
 * Only for a note Q may read (its q switch on), and only when there is something to show. They
 * look again a moment after the note was last saved, never on every key, and they sit under the
 * text, so they move nothing he is writing.
 */
import { useEffect, useMemo, useState } from 'react'
import { clockLabel, CT, ctParts } from '@shared/bias/clock'
import { ctStamp } from '@shared/timeWindow'
import type { Direction, JournalConfig } from '@shared/trades/types'
import { toast } from '../../state/actions'
import { ensureJournalLoaded } from '../../trades/actions'
import { useConfig } from '../../trades/select'
import { getTrades } from '../../trades/store'
import { nthOf } from '../ask/keeps'
import { useLetGo } from '../ask/letGo'
import { byItself } from '../ask/say'
import { kindsOf } from '../ask/setupName'
import { minuteOf, passedOf } from '../ask/trades'
import { allReads, noteShared, readsIn, readsReady, useShared } from './collect'
import { count } from './journal'
import { openNoteAt } from './open'
import { latestRead, readWords, similarReads, writtenWhen, type ReadMatch } from './reads'
import { countTold, toldAside, toldIn, toldReady, useTold, type Told } from './told'

/** How long after a save it looks again. */
export const SEEN_DELAY_MS = 900
const SHOWN = 3

/** The earlier reads like the note's latest read, or null when there are none (or Q may not read the note). */
export function seenBefore(noteId: string): ReadMatch[] | null {
  const target = latestRead(readsIn(noteId) ?? [])
  const matches = target ? similarReads(target, allReads()) : []
  return matches.length ? matches : null
}

/** "q has seen this before · 3 earlier reads, last Dec 3, 9:41 AM CT"; a latest read from before times were kept by the day its note was made. */
export function seenLine(matches: readonly ReadMatch[]): string {
  const latest = matches.reduce((a, b) => (b.read.at > a.read.at ? b : a)).read
  return `q has seen this before · ${count(matches.length, 'earlier read')}, last ${latest.timeKnown ? ctStamp(latest.at) : writtenWhen(latest)}`
}

const clip = (text: string): string => (text.length > 120 ? `${text.slice(0, 119).trimEnd()}…` : text)

// ---------------------------------------------------------------- what q counted in the note

/** The time he named for it: that is when it was. When he wrote it is told apart from that (`whenWords`). */
function namedTime({ timeFrom, entry }: Told): string {
  // On Chicago's clock, as in Q's answers, whatever clock his journal is kept on.
  const { loaded, config } = getTrades()
  const minute = timeFrom === 'said' ? minuteOf(entry.data, loaded ? config.profile.timeZone : CT) : null
  return minute === null ? '' : clockLabel(minute)
}
/** "9:00 AM", or "written 9:34 AM" of one he named no time for; '' when neither is known. */
export function whenWords(told: Told): string {
  if (told.timeFrom !== 'written') return namedTime(told)
  const minute = told.at[0] ? ctParts(told.at[0].ref.at).minutes : null
  return minute === null ? '' : `written ${clockLabel(minute)}`
}

/** The side they are all on, when he named it of each. */
function sideOf(missed: readonly Told[]): Direction | null {
  const side = missed[0]?.entry.data.direction ?? null
  return missed.every(({ entry }) => entry.data.direction === side) ? side : null
}

/** "q counted 1 missed long here, 9:00 AM", "q counted 2 missed longs here", "q counted 2 setups you let go here", "q read 2 trades you took here"; '' when the note tells of none. */
export function toldLine(told: readonly Told[]): string {
  const missed = told.filter(({ kind }) => kind === 'missed')
  const taken = told.length - missed.length
  if (missed.length === 0) return taken ? `q read ${count(taken, 'trade')} you took here` : ''
  const time = missed.length === 1 && namedTime(missed[0]!)
  const side = sideOf(missed)
  return `q counted ${side ? count(missed.length, `missed ${side}`) : `${count(missed.length, 'setup')} you let go`} here${time ? `, ${time}` : ''}${taken ? `, and ${count(taken, 'trade')} you took` : ''}`
}

/** "Missed long, 9:12 AM", "Short you took, written 9:34 AM"; "2 missed longs" of as many as he says in one go. */
export function whatWords(told: Told, more: readonly Told[] = []): string {
  const { direction } = told.entry.data
  const side = more.length ? sideOf([told, ...more]) : null
  const what = more.length
    ? side ? count(more.length + 1, `missed ${side}`) : `${count(more.length + 1, 'setup')} let go`
    : told.kind === 'missed' ? (direction ? `Missed ${direction}` : 'Let go') : direction ? `${direction === 'long' ? 'Long' : 'Short'} you took` : 'Trade you took'
  return [what, whenWords(told)].filter(Boolean).join(', ')
}

/**
 * One row each. As many as he says in one go ("missed two longs today") have the same words, and are one row: "Not a
 * missed trade" stands on the words (told.ts), so it is said of them all.
 */
export function rowsOf(told: readonly Told[]): Told[][] {
  const rows = new Map<string, Told[]>()
  for (const one of told) {
    const [first] = one.at
    const key = one.kind === 'missed' && one.known === null && first ? JSON.stringify([first.noteId, first.ref.at, first.ref.n, first.words]) : one.id
    const row = rows.get(key)
    if (row) row.push(one)
    else rows.set(key, [one])
  }
  return [...rows.values()]
}

/** The setup it is, as "What you let go" names it; at most two of its names. '' when he named none. */
export function setupWords({ entry }: Told, config: JournalConfig): string {
  const [pass] = passedOf([{ ...entry, data: { ...entry.data, missed: true } }], config, entry.data.day)
  return pass
    ? kindsOf([pass], config)
        .slice(0, 2)
        .map(({ name }) => name)
        .join(', ')
    : ''
}

/** What the note tells, and the ones he said are none: those stay here with the way back, on both of his computers. */
interface Here {
  told: readonly Told[]
  aside: readonly Told[]
}

function ToldHere({ noteId }: { noteId: string }) {
  const version = useShared()
  const changed = useTold()
  const [here, setHere] = useState<Here>({ told: [], aside: [] })
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let gone = false
    const look = (): void => void (gone || setHere({ told: toldIn(noteId) ?? [], aside: toldAside(noteId) }))
    // With the journal: what stands there already is told as that, and counts in how often he let one go.
    const timer = window.setTimeout(() => void ensureJournalLoaded().then(() => toldReady()).then(look, () => undefined), SEEN_DELAY_MS)
    return () => {
      gone = true
      window.clearTimeout(timer)
    }
  }, [noteId, version, changed])
  return here.told.length || here.aside.length ? <ToldLine here={here} setHere={setHere} open={open} setOpen={setOpen} /> : null
}

/** Its own part, for all he ever let go is gone through for "the 3rd this month": only once his notes are read, and only where there is something to say. */
function ToldLine({ here: { told, aside }, setHere, open, setOpen }: { here: Here; setHere: (here: Here) => void; open: boolean; setOpen: (open: boolean) => void }) {
  const passed = useLetGo()
  const config = useConfig()
  // Which one of its kind the last of them is, when he keeps letting that go.
  const often = useMemo(() => told.flatMap((one) => (one.kind === 'missed' ? nthOf(one.known ?? one.id, passed, config) || [] : [])).at(-1), [told, passed, config])

  const mark = (row: readonly Told[], counts: boolean): void => {
    const without = (all: readonly Told[]): Told[] => all.filter((one) => !row.includes(one))
    // Here at once: the note tells it so a moment later.
    setHere(counts ? { told: [...told, ...row], aside: without(aside) } : { told: without(told), aside: [...aside, ...row] })
    countTold(row[0]!, counts).catch(() => {
      setHere({ told, aside })
      toast('That could not be saved. Try again.', { kind: 'error' })
    })
  }
  const at = ({ at: [first] }: Told): number => first?.ref.at ?? 0
  const line = toldLine(told)
  return (
    <div className="seen-before" data-testid="q-told-here">
      <p className="seen-before-line">
        <span>{line ? [line, often].filter(Boolean).join(' · ') : 'q counts no missed trade here'}</span>
        <button type="button" className="seen-before-toggle" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} what q counted`} onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </p>
      {open && (
        <ol className="seen-before-list">
          {[...rowsOf(told), ...rowsOf(aside)].sort(([a], [b]) => at(a!) - at(b!)).map((row) => {
            const [one, ...more] = row as [Told, ...Told[]]
            const none = aside.includes(one)
            const what = whatWords(one, more)
            const setup = setupWords(one, config)
            const button = more.length ? (none ? 'Count them again' : 'Not missed trades') : none ? 'Count it again' : 'Not a missed trade'
            return (
              <li key={one.id} className={none ? 'is-off' : undefined}>
                <span className="seen-before-what">{what}</span>
                {setup && <small>{setup}</small>}
                <span className="seen-before-words">{clip(byItself(one.at[0]?.words ?? one.entry.data.rawText))}</span>
                {one.known !== null || one.kind === 'taken' ? (
                  <small>{one.known !== null ? 'In your journal' : 'Not in your journal yet'}</small>
                ) : (
                  <button type="button" className="seen-before-toggle" aria-label={`${button}: ${what}`} onClick={() => mark(row, none)}>
                    {button}
                  </button>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

export function SeenBefore({ noteId }: { noteId: string }) {
  useShared()
  // For any other note nothing is asked for: no trades are loaded, and nothing waits.
  if (noteShared(noteId) !== 'on') return null
  return (
    <>
      <ToldHere key={noteId} noteId={noteId} />
      <ReadBefore noteId={noteId} />
    </>
  )
}

function ReadBefore({ noteId }: { noteId: string }) {
  const version = useShared()
  const [matches, setMatches] = useState<ReadMatch[] | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let gone = false
    const timer = window.setTimeout(() => void readsReady().then(() => (gone ? undefined : setMatches(seenBefore(noteId)))), SEEN_DELAY_MS)
    return () => {
      gone = true
      window.clearTimeout(timer)
    }
  }, [noteId, version])
  // Switched off, this note or the one an earlier read is in: gone at once, not a moment later.
  const shown = noteShared(noteId) === 'on' ? matches?.filter((match) => noteShared(match.read.noteId) === 'on') : null
  if (!shown?.length) return null
  return (
    <div className="seen-before" data-testid="q-seen-before">
      <p className="seen-before-line">
        <span>{seenLine(shown)}</span>
        <button type="button" className="seen-before-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </p>
      {open && (
        <ol className="seen-before-list">
          {shown.slice(0, SHOWN).map(({ read }, i) => (
            <li key={`${read.noteId}:${read.at}:${i}`}>
              <time>{read.timeKnown ? ctStamp(read.at) : 'Time not known'}</time>
              {read.changed !== null && <small>changed {ctStamp(read.changed)}</small>}
              <span className="seen-before-words">{clip(readWords(read))}</span>
              <button type="button" className="seen-before-toggle" onClick={() => void openNoteAt(read.noteId, read.entries[0]!)}>
                Open
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
