/**
 * What he wrote that day, on the day's page (DAY.md 5.3.7): the lines and pictures of his notes with
 * q on by the time he put them there, with what he told Q at the chart, the first first. A picture with
 * the words under it is one row. Times are faint and said once a minute; a click on a line opens the
 * note at it, one on a picture shows it large. Nothing is kept or copied here: a note switched off, or
 * a line deleted, is gone from the day.
 *
 *   YourNotes    the list at the foot of the page, its first rows and "Show all". What already stands
 *                on the pages of the trades his file brought is folded into "6 lines on your trades"
 *   NoteRows     the rows, also in the place of a plan he did not type (Plan.tsx). One that cannot be
 *                drawn is its bare words, and the others are as they are
 *   useDayNotes  the day's rows in those three parts
 */
import { useEffect, useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { ctMoment } from '@shared/bias/clock'
import type { NoteEntry } from '@shared/noteEntries'
import { LOG_LINE } from '@shared/sessionLog'
import { journalClock } from '@shared/trades/time'
import type { DayKey, Entry } from '@shared/trades/types'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { rowKey, toldApart, toldAround } from '../../q/notes/around'
import { notesAroundTrade, useShared } from '../../q/notes/collect'
import { dayItems, dayRows, laterOf, partsOf, type DayItem, type DayParts } from '../../q/notes/dayNotes'
import { NoteItem } from '../../q/notes/NoteItem'
import { openNoteAt } from '../../q/notes/open'
import { SaidToQ } from '../../q/notes/SaidToQ'
import { loadMoments, useMoments, useMomentsLoaded } from '../../q/research/moments'
import { clock, count, day as dateOf } from '../format'
import { useConfig } from '../select'
import { entryById } from '../store'

/** The New York open, on Chicago's clock: what he wrote before it is his plan for the day. */
export const OPEN_MIN = 8 * 60 + 30
/** The rows shown before "Show all", and the lines of one. */
const SHOWN = 5

/** `planned`: he typed a plan for the day, so nothing stands in for one. `known`: all of the day has been read. */
export function useDayNotes(day: DayKey, trades: readonly Entry[], planned: boolean): DayParts & { known: boolean } {
  const version = useShared()
  const config = useConfig()
  const moments = useMoments()
  const known = useMomentsLoaded()
  useEffect(() => void loadMoments().catch(() => undefined), [])
  const parts = useMemo(() => {
    const filed = trades.filter((entry) => entry.data.imported)
    const held = new Set(filed.flatMap((entry) => [...notesAroundTrade(entry.data, config).map(rowKey), ...toldAround(moments, entry, config.profile).map((moment) => `q:${moment.id}`)]))
    const told = toldApart(moments, (id) => entryById(id)?.data.rawText ?? '')
    return partsOf(dayItems(day, told), { open: planned ? null : ctMoment(day, OPEN_MIN), held })
    // `version` stands for the notes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, day, trades, planned, moments, config])
  return useMemo(() => ({ ...parts, known }), [parts, known])
}

/** A line as it reads beside its time: a quick note without the clock it starts with. */
const wordsOf = (entry: NoteEntry): string => ((entry.kind === 'picture' ? entry.caption : entry.text) ?? '').replace(LOG_LINE, '').replace(/^\d{1,2}:\d{2}(?::\d{2})? · /, '').trim()

/** The room of a picture in the list (styles/trades-day.css, `.dn-shot`). */
const SHOT = { across: 124, down: 78 }

/** What stands beside its time: of a picture with many words under it, its first `lines`. */
function Row({ item, lines }: { item: DayItem; lines: number }) {
  const zone = useConfig().profile.timeZone
  const mark = (of: DayItem) => {
    const later = laterOf(of)
    return later ? <span className="dn-later">{later}</span> : null
  }
  if (item.moment)
    return (
      <>
        <SaidToQ moment={item.moment} />
        {mark(item)}
      </>
    )
  const pictures = item.entries.filter((entry) => entry.kind === 'picture').length
  const own = journalClock(item.order, zone).date
  /** A picture from another day beside his words says which. */
  const said = (at: number): string => {
    const { date, minutes } = journalClock(at, zone)
    return date === own ? clock(minutes) : `${dateOf(date)}, ${clock(minutes)}`
  }
  return (
    <NoteItem
      look="dn"
      noteId={item.noteId}
      entries={item.entries.slice(0, pictures + lines)}
      under={item.under}
      room={SHOT}
      clock={said}
      words={wordsOf}
      marks={(entry) => mark({ ...item, entries: [entry], at: entry.at })}
      opens
    />
  )
}

/** The same when it cannot be drawn: his words alone, and the way to them. */
function Bare({ item }: { item: DayItem }) {
  if (item.moment) return <span>{item.moment.text}</span>
  const { noteId, entries } = item
  return (
    <button type="button" className="dn-words" data-testid="day-note-words" onClick={() => void openNoteAt(noteId, entries[0]!)}>
      {entries.flatMap((entry) => entry.text || entry.caption || []).join('\n') || 'Open the note'}
    </button>
  )
}

const wordsUnder = (item: DayItem): number => (item.moment ? 0 : item.entries.filter((entry) => entry.kind === 'text').length)

export function NoteRows({ items, all: showing = false }: { items: readonly DayItem[]; all?: boolean }) {
  const zone = useConfig().profile.timeZone
  const [asked, ask] = useState(false)
  const all = asked || showing
  const rows = useMemo(() => dayRows(items), [items])
  const shown = all ? rows : rows.slice(0, SHOWN)
  const more = !all && (shown.length < rows.length || shown.some((item) => wordsUnder(item) > SHOWN))
  let said = ''
  return (
    <>
      <ol className="dn-list">
        {shown.map((item) => {
          const time = item.at === null ? '' : clock(journalClock(item.at, zone).minutes)
          const again = time === said
          if (time) said = time
          return (
            <li key={item.key} className="dn-row" data-testid="day-note">
              {time ? (
                <time className={`dn-time${again ? ' is-again' : ''}`} dateTime={new Date(item.at!).toISOString()}>
                  {time}
                </time>
              ) : null}
              <div className="dn-what">
                <ErrorBoundary where="a line of his day" instead={<Bare item={item} />}>
                  <Row item={item} lines={all ? Infinity : SHOWN} />
                </ErrorBoundary>
              </div>
            </li>
          )
        })}
      </ol>
      {more ? (
        <button type="button" className="link-button dp-quiet-link dn-more" data-testid="day-notes-all" onClick={() => ask(true)}>
          Show all {items.length}
        </button>
      ) : null}
    </>
  )
}

export function YourNotes({ rest, onTrades }: Pick<DayParts, 'rest' | 'onTrades'>) {
  const [open, setOpen] = useState(false)
  const items = useMemo(() => (open ? [...rest, ...onTrades].sort((a, b) => a.order - b.order) : rest), [open, rest, onTrades])
  if (rest.length === 0 && onTrades.length === 0) return null
  return (
    <section className="dp-notes" aria-label="Your notes" data-testid="day-notes">
      <h2 className="dp-h">Your notes</h2>
      <NoteRows items={items} all={open} />
      {onTrades.length > 0 ? (
        <button type="button" className="link-button dp-quiet-link dn-more" aria-expanded={open} data-testid="day-notes-on-trades" onClick={() => setOpen(!open)}>
          {count(onTrades.length, 'line', 'lines')} on your trades
          <ChevronDown size={13} aria-hidden="true" />
        </button>
      ) : null}
    </section>
  )
}
