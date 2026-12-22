/**
 * The cards under Q's answers about his notes: a timeline ("what happened between X and Y") and
 * a list of reads ("have I seen this before?"). The answer keeps ids and times only; the words
 * are read here, each time the card is drawn, through the q switch (collect.ts), and found again
 * by when they were written. A note switched off or put in the Trash shows "This note is no longer
 * shared with Q" instead of its words, and an entry or a read no longer in the note says so. A
 * trade, or a line he told Q at the chart, is gone only once the journal or those lines have loaded:
 * until then the card says it is loading, and one that could not be read says that.
 */
import { ArrowUpRight } from 'lucide-react'
import { useEffect } from 'react'
import { ctParts, tradeDay } from '@shared/bias/clock'
import type { NoteEntry } from '@shared/noteEntries'
import { dayOfWriting } from '@shared/sessionLog'
import { ctStamp, ctTime } from '@shared/timeWindow'
import type { Entry } from '@shared/trades/types'
import { pictureIn } from '../../lib/smallPictures'
import { openEntry } from '../../trades/actions'
import { tradeTitle } from '../../trades/format'
import { useAllEntries } from '../../trades/select'
import { useTrades } from '../../trades/store'
import type { Navigation, ReadsAnswer, TimelineAnswer } from '../memory'
import { names, receiptText, type Moment } from '../research/decisions'
import { loadMoments, useMomentError, useMoments, useMomentsLoaded } from '../research/moments'
import { openDayInTrades } from '../reviewReminder'
import { entriesIn, entryAt, noteName, noteShared, readAt, useShared } from './collect'
import { dayInJournal, journalWords, tradeKind } from './journal'
import { openNoteAt } from './open'
import { laterEntries, readWords } from './reads'

/** What stands in for words Q may no longer read. */
const NOT_SHARED = 'This note is no longer shared with Q.'
/** The most room a picture gets (coach.css). */
const PICTURE = { across: 320, down: 200 }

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

function NoteRow({ item }: { item: Item }) {
  const { noteId, at, attachmentId, n } = item
  if (!noteId || noteShared(noteId) !== 'on') return <p className="q-notes-gone">{NOT_SHARED}</p>
  const entry = entryAt(noteId, { kind: item.kind === 'picture' ? 'picture' : 'text', at, attachmentId, n })
  if (!entry) return <p className="q-notes-gone">This entry is no longer in the note.</p>
  const source = entry.atSource === 'log-stamp' ? 'Time from its log line' : entry.atSource === 'caption' ? 'Time from its caption' : ''
  const changed = entry.editedAt === undefined ? null : ctParts(entry.editedAt).day === ctParts(at).day ? ctTime(entry.editedAt) : ctStamp(entry.editedAt)
  return (
    <>
      {entry.kind === 'picture' ? (
        <figure className="q-notes-picture">
          <img {...pictureIn(PICTURE, entry.attachmentId ?? '')} alt={entry.caption || 'A picture from your note'} />
          {entry.caption && <figcaption>{entry.caption}</figcaption>}
        </figure>
      ) : (
        <p className="q-notes-words">{clip(entry.text ?? '', 600)}</p>
      )}
      {source && <small>{source}</small>}
      {changed && <small>Words changed {changed}</small>}
      <div className="q-row">
        <OpenNote noteId={noteId} entry={entry} />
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

/** "What happened between X and Y": one row per thing, in the order of their times. */
function TimelineCard({ timeline, nav }: { timeline: TimelineAnswer; nav: Navigation }) {
  useShared()
  const journal = useJournal()
  const told = useTold()
  const days = ctParts(timeline.from).day !== ctParts(timeline.to - 1).day
  return (
    <ol className="q-notes-card" data-testid="q-timeline" aria-label={timeline.label}>
      {timeline.items.map((item, i) => (
        <li key={i} className="q-notes-row" data-kind={item.kind} data-testid="q-timeline-row">
          <div className="q-notes-when">
            <time dateTime={new Date(item.at).toISOString()}>{days ? ctStamp(item.at) : ctTime(item.at)}</time>
            <span>{KINDS[item.kind]}</span>
          </div>
          <div className="q-notes-what">
            {item.kind === 'trade' ? (
              <TradeRow entry={journal.entries.find((entry) => entry.id === item.entryId)} loaded={journal.loaded} nav={nav} />
            ) : item.kind === 'moment' ? (
              <ToldRow moment={told.moments.find((moment) => moment.id === item.momentId)} loaded={told.loaded} nav={nav} />
            ) : (
              <NoteRow item={item} />
            )}
          </div>
        </li>
      ))}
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
  const later = laterEntries(entriesIn(read.noteId) ?? [], live)
  return (
    <div className="q-notes-what" data-testid="q-read">
      {head}
      <p className="q-notes-words">{clip(readWords(live), 600)}</p>
      {live.changed !== null && <small>Words changed {ctStamp(live.changed)}</small>}
      {later.length > 0 && (
        <div className="q-notes-later">
          <small>Later that day</small>
          {later.map((entry, i) => (
            <p key={i}>
              <time>{ctTime(entry.at)}</time> {clip(entry.text ?? '', 300)}
            </p>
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
