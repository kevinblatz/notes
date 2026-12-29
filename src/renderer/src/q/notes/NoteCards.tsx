/**
 * The cards under Q's answers about his notes: a timeline ("what happened between X and Y") and
 * a list of reads ("have I seen this before?"). The answer keeps ids and times only; the words
 * are read here, each time the card is drawn, through the q switch (collect.ts), and found again
 * by when they were written. A picture has the words under it in its row, and words shown apart from
 * their picture have it beside them, small: "Under your 8:52 AM chart you wrote" (items.ts). A note
 * switched off or put in the Trash shows "This note is no longer shared with Q" instead of its words,
 * and an entry or a read no longer in the note says so. A
 * trade, or a line he told Q at the chart, is gone only once the journal or those lines have loaded:
 * until then the card says it is loading, and one that could not be read says that.
 */
import { ArrowUpRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ctParts, tradeDay } from '@shared/bias/clock'
import type { NoteEntry } from '@shared/noteEntries'
import { dayOfWriting } from '@shared/sessionLog'
import { ctStamp, ctTime, dayName } from '@shared/timeWindow'
import type { Entry } from '@shared/trades/types'
import { openEntry } from '../../trades/actions'
import { tradeTitle } from '../../trades/format'
import { useAllEntries } from '../../trades/select'
import { useTrades } from '../../trades/store'
import type { Navigation, ReadsAnswer, TimelineAnswer } from '../memory'
import { names, receiptText, type Moment } from '../research/decisions'
import { loadMoments, useMomentError, useMoments, useMomentsLoaded } from '../research/moments'
import { openDayInTrades } from '../reviewReminder'
import { entriesIn, entryAt, noteName, noteShared, readAt, useShared } from './collect'
import { itemRows, underSaid } from './items'
import { dayInJournal, journalWords, tradeKind } from './journal'
import { NoteItem, Shots } from './NoteItem'
import { openNoteAt } from './open'
import { laterEntries, readWords, type MarketReadItem } from './reads'

/** What stands in for words Q may no longer read. */
const NOT_SHARED = 'This note is no longer shared with Q.'
/** The most room a picture gets, and the picture beside words shown apart from it. */
const PICTURE = { across: 320, down: 200 }
const BESIDE = { across: 160, down: 100 }
/** The most of a read one row shows: its letters, and the pictures beside them. */
const READ_LETTERS = 600
const READ_PICTURES = 3

const clip = (text: string, length: number): string => (text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text)

function OpenNote({ noteId, entry }: { noteId: string; entry: NoteEntry }) {
  return (
    <button type="button" className="qb-action" title={noteName(noteId) ?? undefined} onClick={() => void openNoteAt(noteId, entry)}>
      Open note <ArrowUpRight size={13} />
    </button>
  )
}

/** Whether the journal, or what he told Q, is here yet, or could not be read. */
type Loaded = 'loading' | 'ready' | 'unread'

/** The journal, which Q loads when it opens. */
function useJournal(): { entries: Entry[]; loaded: Loaded } {
  const entries = useAllEntries()
  const loaded = useTrades((s) => s.loaded)
  const error = useTrades((s) => s.loadError)
  return { entries, loaded: loaded ? 'ready' : error ? 'unread' : 'loading' }
}

/** What he told Q is read from its own store; an answer shown after a restart loads it once. */
function useTold(): { moments: Moment[]; loaded: Loaded } {
  useEffect(() => {
    void loadMoments().catch(() => undefined)
  }, [])
  const moments = useMoments()
  const loaded = useMomentsLoaded()
  const error = useMomentError()
  return { moments, loaded: loaded ? 'ready' : error ? 'unread' : 'loading' }
}

type Item = TimelineAnswer['items'][number]
const KINDS: Record<Item['kind'], string> = { entry: 'Note', picture: 'Picture', trade: 'Trade', moment: 'To Q' }

/** The entry a row of the answer is of, as the note has it now; null when it is gone, or not his notes'. */
const entryOf = ({ kind, noteId, at, attachmentId, n }: Item): NoteEntry | null =>
  noteId && (kind === 'entry' || kind === 'picture') ? entryAt(noteId, { kind: kind === 'picture' ? 'picture' : 'text', at, attachmentId, n }) : null

/** Where an entry's time is from when it is not its own, and when its words were changed. */
function Marks({ entry }: { entry: NoteEntry }) {
  const source = entry.atSource === 'log-stamp' ? 'Time from its log line' : entry.atSource === 'caption' ? 'Time from its caption' : ''
  const changed = entry.editedAt === undefined || entry.at === null ? null : ctParts(entry.editedAt).day === ctParts(entry.at).day ? ctTime(entry.editedAt) : ctStamp(entry.editedAt)
  return (
    <>
      {source && <small>{source}</small>}
      {changed && <small>Words changed {changed}</small>}
    </>
  )
}

/** `entries`: the one of the row, or a picture with the words under it; none when it is gone. */
function NoteRow({ noteId, entries, under, clock }: { noteId?: string; entries: readonly NoteEntry[]; under: readonly NoteEntry[]; clock: (at: number) => string }) {
  if (!noteId || noteShared(noteId) !== 'on') return <p className="q-notes-gone">{NOT_SHARED}</p>
  const [first] = entries
  if (!first) return <p className="q-notes-gone">This entry is no longer in the note.</p>
  return (
    <>
      <NoteItem
        look="q-notes"
        noteId={noteId}
        entries={entries}
        under={under}
        lead={under.length > 0 && first.at !== null ? underSaid(under, first.at) : undefined}
        beside={BESIDE}
        room={PICTURE}
        clock={clock}
        words={(entry) => (entry.kind === 'picture' ? (entry.caption ?? '') : clip(entry.text ?? '', 600))}
        marks={(entry) => <Marks entry={entry} />}
      />
      <div className="q-row">
        <OpenNote noteId={noteId} entry={first} />
      </div>
    </>
  )
}

function TradeRow({ entry, loaded, nav }: { entry: Entry | undefined; loaded: Loaded; nav: Navigation }) {
  if (loaded === 'loading') return <p className="q-notes-gone">Loading your journal…</p>
  if (loaded === 'unread') return <p className="q-notes-gone">I couldn’t read your journal, so this trade can’t be shown.</p>
  if (!entry) return <p className="q-notes-gone">This trade is no longer in the journal.</p>
  return (
    <>
      <p className="q-notes-words">
        {tradeTitle(entry.data)} · <b>{tradeKind(entry.data)}</b>
      </p>
      <div className="q-row">
        <button
          type="button"
          className="qb-action"
          onClick={() => {
            openEntry(entry.id)
            nav.openTrades()
          }}
        >
          View trade <ArrowUpRight size={13} />
        </button>
      </div>
    </>
  )
}

function ToldRow({ moment, loaded, nav }: { moment: Moment | undefined; loaded: Loaded; nav: Navigation }) {
  if (loaded === 'loading') return <p className="q-notes-gone">Loading what you told Q…</p>
  if (loaded === 'unread') return <p className="q-notes-gone">I couldn’t read what you told Q, so this line can’t be shown.</p>
  if (!moment) return <p className="q-notes-gone">This line is no longer there.</p>
  const { at, entryId } = moment
  return (
    <>
      <p className="q-notes-words">
        {names[moment.kind]} · {clip(moment.text, 300)}
      </p>
      <small>{receiptText(moment)}</small>
      <div className="q-row">
        <button
          type="button"
          className="qb-action"
          onClick={() => {
            if (!entryId) return void openDayInTrades(() => dayOfWriting(at))
            openEntry(entryId)
            nav.openTrades()
          }}
        >
          {entryId ? 'View trade' : 'Open the day'} <ArrowUpRight size={13} />
        </button>
      </div>
    </>
  )
}

/** A trade he wrote no time on has its day, never a clock it was not at. */
const dayOnly = (entry: Entry | undefined): string => (entry && entry.data.entryMin === null && !entry.data.imported ? dayName(entry.data.day) : '')

/** This many rows of a list that starts with the newest. */
const FEW = 4
/**
 * "What happened between X and Y": one row per thing, in the order of their times. A list that starts with the newest
 * ("what am I missing?") is one to look into: its first few, and the rest when he asks for them.
 */
function TimelineCard({ timeline, nav }: { timeline: TimelineAnswer; nav: Navigation }) {
  const [whole, setWhole] = useState(false)
  useShared()
  const journal = useJournal()
  const told = useTold()
  const days = ctParts(timeline.from).day !== ctParts(timeline.to - 1).day
  const clock = days ? ctStamp : ctTime
  // A trade, or what he told Q, parts what he wrote before it from what he wrote after: a line under a chart from before it stands after it.
  let part = 0
  const items = timeline.items.map((item) => {
    if (item.kind === 'trade' || item.kind === 'moment') part++
    return { item, entry: entryOf(item), part: `${part} ${ctParts(item.at).day}` }
  })
  const every = itemRows(items, ({ item, entry, part }) => entry && { noteId: item.noteId!, entry, part })
  const newestFirst = timeline.items.length > 1 && timeline.items[0]!.at > timeline.items.at(-1)!.at
  // One more is shown, not offered.
  const rows = newestFirst && !whole && every.length > FEW + 1 ? every.slice(0, FEW) : every
  return (
    <ol className="q-notes-card" data-testid="q-timeline" aria-label={timeline.label}>
      {rows.map(({ all, under }, i) => {
        const [{ item }] = all
        return (
          <li key={i} className="q-notes-row" data-kind={item.kind} data-testid="q-timeline-row">
            <div className="q-notes-when">
              <time dateTime={new Date(item.at).toISOString()}>{(item.kind === 'trade' && dayOnly(journal.entries.find((entry) => entry.id === item.entryId))) || clock(item.at)}</time>
              <span>{KINDS[item.kind]}</span>
            </div>
            <div className="q-notes-what">
              {item.kind === 'trade' ? (
                <TradeRow entry={journal.entries.find((entry) => entry.id === item.entryId)} loaded={journal.loaded} nav={nav} />
              ) : item.kind === 'moment' ? (
                <ToldRow moment={told.moments.find((moment) => moment.id === item.momentId)} loaded={told.loaded} nav={nav} />
              ) : (
                <NoteRow noteId={item.noteId} entries={all.flatMap(({ entry }) => entry ?? [])} under={under} clock={clock} />
              )}
            </div>
          </li>
        )
      })}
      {rows.length < every.length && (
        <li className="q-notes-more">
          <button type="button" className="qb-action" onClick={() => setWhole(true)}>
            Show all {every.length}
          </button>
        </li>
      )}
    </ol>
  )
}

type Read = ReadsAnswer['items'][number]
type Journal = ReturnType<typeof useJournal>
type Told = ReturnType<typeof useTold>

/** That trading day's journal and what he told Q, counted; or that they are still loading, or could not be read. */
function dayWords(day: string, journal: Journal, told: Told): string {
  if (journal.loaded === 'loading' || told.loaded === 'loading') return 'That day: loading your journal…'
  const unread = [journal.loaded === 'unread' && 'your journal', told.loaded === 'unread' && 'what you told Q'].filter(Boolean)
  if (unread.length) return `That day: I couldn’t read ${unread.join(' or ')}.`
  const words = journalWords(dayInJournal(day, journal.entries, told.moments))
  return words.length ? `That day: ${words.join(', ')}.` : 'That day: nothing in your journal.'
}

/** A read's words, those under a picture with it: as many as a card has room for. */
function ReadWords({ read: { noteId, entries } }: { read: MarketReadItem }) {
  const rows = itemRows(entries, (entry) => ({ noteId, entry, part: '' }))
  if (rows.every(({ under }) => under.length === 0)) return <p className="q-notes-words">{clip(readWords({ entries }), READ_LETTERS)}</p>
  let letters = READ_LETTERS
  let pictures = READ_PICTURES
  const shown = []
  for (const { all, under } of rows) {
    const words = readWords({ entries: all })
    pictures -= under.length > 0 ? 1 : 0
    if (letters <= 0 || pictures < 0) {
      shown.push(<p key="more" className="q-notes-words">…</p>)
      break
    }
    shown.push(
      <div key={shown.length} className="ni">
        {under.length > 0 && <p className="ni-lead">{underSaid(under, all[0].at!)}</p>}
        <Shots look="q-notes" noteId={noteId} pictures={under} room={BESIDE} />
        <div className="ni-lines">
          <p className="q-notes-words">{clip(words, letters)}</p>
        </div>
      </div>
    )
    letters -= words.length
  }
  return <>{shown}</>
}

/** One read: when he wrote it, its words as they are now, what he wrote after it that day, and that day's journal. */
function ReadRow({ read, journal, told, title }: { read: Read; journal: Journal; told: Told; title?: string }) {
  const known = read.timeKnown !== false
  const head = (
    <div className="q-notes-when">
      <time>{known ? ctStamp(read.at) : 'Time not known'}</time>
      {title && <span>{title}</span>}
    </div>
  )
  const shared = noteShared(read.noteId) === 'on'
  const live = shared ? readAt(read.noteId, read.at, known) : null
  if (!live)
    return (
      <div className="q-notes-what">
        {head}
        <p className="q-notes-gone">{shared ? 'This read is no longer in the note.' : NOT_SHARED}</p>
      </div>
    )
  const later = itemRows(laterEntries(entriesIn(read.noteId) ?? [], live), (entry) => ({ noteId: read.noteId, entry, part: '' }))
  return (
    <div className="q-notes-what" data-testid="q-read">
      {head}
      <ReadWords read={live} />
      {live.changed !== null && <small>Words changed {ctStamp(live.changed)}</small>}
      {later.length > 0 && (
        <div className="q-notes-later">
          <small>Later that day</small>
          {later.map(({ all, under }, i) => (
            <div key={i} className="ni">
              <Shots look="q-notes" noteId={read.noteId} pictures={under} room={BESIDE} />
              <div className="ni-lines">
                {all.map((entry, n) => (
                  <p key={n}>
                    <time>{ctTime(entry.at)}</time> {clip(entry.text ?? '', 300)}
                  </p>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {known && <small>{dayWords(tradeDay(read.at), journal, told)}</small>}
      <div className="q-row">
        <OpenNote noteId={read.noteId} entry={live.entries[0]!} />
      </div>
    </div>
  )
}

/** "Have I seen this before?": his read, then the earlier reads like it. */
function ReadsCard({ reads }: { reads: ReadsAnswer }) {
  useShared()
  const journal = useJournal()
  const told = useTold()
  return (
    <div className="q-notes-card" data-testid="q-reads">
      {reads.target && (
        <div className="q-notes-row is-target">
          <ReadRow read={reads.target} journal={journal} told={told} title="Your read" />
        </div>
      )}
      {reads.items.length > 0 && (
        <ol>
          {reads.items.map((read, i) => (
            <li key={i} className="q-notes-row">
              <ReadRow read={read} journal={journal} told={told} />
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/** The card under an answer about his notes, or nothing. */
export function NoteAnswerCard({ timeline, reads, nav }: { timeline?: TimelineAnswer; reads?: ReadsAnswer; nav: Navigation }) {
  if (timeline) return <TimelineCard timeline={timeline} nav={nav} />
  if (reads) return <ReadsCard reads={reads} />
  return null
}
