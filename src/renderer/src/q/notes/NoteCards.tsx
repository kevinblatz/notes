/**
 * The cards under Q's answers about his notes: a timeline ("what happened between X and Y") and
 * a list of reads ("have I seen this before?"). The answer keeps ids and times only; the words
 * are read here, each time the card is drawn, through the q switch (collect.ts). A note switched
 * off or put in the Trash shows "This note is no longer shared with Q" instead of its words.
 */
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import { useEffect } from 'react'
import { ctParts, tradeDay } from '@shared/bias/clock'
import { ctStamp, ctTime } from '@shared/timeWindow'
import type { Entry } from '@shared/trades/types'
import { attachmentUrl } from '@shared/types'
import { openEntry } from '../../trades/actions'
import { tradeTitle } from '../../trades/format'
import { useAllEntries } from '../../trades/select'
import type { Navigation, ReadsAnswer, TimelineAnswer } from '../memory'
import { names, receiptText, type Moment } from '../research/decisions'
import { loadMoments, useMoments } from '../research/moments'
import { goLab } from '../research/routes'
import { entriesIn, entryAt, noteName, noteShared, readsIn, readWords, useShared } from './collect'
import { dayInJournal, journalWords, tradeKind } from './journal'
import { openNoteAt } from './open'
import { laterEntries, type MarketReadItem } from './reads'

/** What stands in for words Q may no longer read. */
const NOT_SHARED = 'This note is no longer shared with Q.'

const clip = (text: string, length: number): string => (text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text)

function OpenNote({ noteId, index }: { noteId: string; index: number }) {
  return (
    <button type="button" className="qb-action" title={noteName(noteId) ?? undefined} onClick={() => void openNoteAt(noteId, index)}>
      Open note <ArrowUpRight size={13} />
    </button>
  )
}

/** Lab decisions are read from their own store; an answer shown after a restart loads them once. */
function useDecisions(): Moment[] {
  useEffect(() => {
    void loadMoments().catch(() => undefined)
  }, [])
  return useMoments()
}

type Item = TimelineAnswer['items'][number]
const KINDS: Record<Item['kind'], string> = { entry: 'Note', picture: 'Picture', trade: 'Trade', moment: 'Decision' }

function NoteRow({ item }: { item: Item }) {
  const { noteId, index = 0, at } = item
  if (!noteId || noteShared(noteId) !== 'on') return <p className="q-notes-gone">{NOT_SHARED}</p>
  const entry = entryAt(noteId, index, at, item.kind === 'picture' ? 'picture' : 'text')
  if (!entry) return <p className="q-notes-gone">This entry is no longer in the note.</p>
  const source = entry.atSource === 'log-stamp' ? 'Time from its log line' : entry.atSource === 'caption' ? 'Time from its caption' : ''
  return (
    <>
      {entry.kind === 'picture' ? (
        <figure className="q-notes-picture">
          <img src={attachmentUrl(entry.attachmentId ?? '', 'preview')} alt={entry.caption || 'A picture from your note'} />
          {entry.caption && <figcaption>{entry.caption}</figcaption>}
        </figure>
      ) : (
        <p className="q-notes-words">{clip(entry.text ?? '', 600)}</p>
      )}
      {source && <small>{source}</small>}
      <div className="q-row">
        <OpenNote noteId={noteId} index={entry.index} />
      </div>
    </>
  )
}

function TradeRow({ entry, nav }: { entry: Entry | undefined; nav: Navigation }) {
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

function DecisionRow({ moment }: { moment: Moment | undefined }) {
  if (!moment) return <p className="q-notes-gone">This decision is no longer in Lab.</p>
  return (
    <>
      <p className="q-notes-words">
        {names[moment.kind]} · {clip(moment.text, 300)}
      </p>
      <small>{receiptText(moment)}</small>
      <div className="q-row">
        <button type="button" className="qb-action" onClick={() => goLab('moments')}>
          Decisions <ChevronRight size={14} />
        </button>
      </div>
    </>
  )
}

/** "What happened between X and Y": one row per thing, in the order of their times. */
function TimelineCard({ timeline, nav }: { timeline: TimelineAnswer; nav: Navigation }) {
  useShared()
  const entries = useAllEntries()
  const moments = useDecisions()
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
              <TradeRow entry={entries.find((entry) => entry.id === item.entryId)} nav={nav} />
            ) : item.kind === 'moment' ? (
              <DecisionRow moment={moments.find((moment) => moment.id === item.momentId)} />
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

/** One read: when he wrote it, its words as they are now, what he wrote after it that day, and that day's journal. */
function ReadRow({ read, entries, moments, title }: { read: Read; entries: readonly Entry[]; moments: readonly Moment[]; title?: string }) {
  const words = readWords(read.noteId, read.indexes)
  const known = read.timeKnown !== false
  const when = known ? ctStamp(read.at) : 'Time not known'
  if (words === null)
    return (
      <div className="q-notes-what">
        <div className="q-notes-when">
          <time>{when}</time>
          {title && <span>{title}</span>}
        </div>
        <p className="q-notes-gone">{NOT_SHARED}</p>
      </div>
    )
  // The read as it is now, for what came after it; as kept when it was changed since.
  const live: MarketReadItem = readsIn(read.noteId)?.find((one) => one.at === read.at && one.indexes[0] === read.indexes[0]) ?? { ...read, last: read.at, timeKnown: known, features: [], scenarios: [] }
  const later = laterEntries(entriesIn(read.noteId) ?? [], live)
  const journal = known ? journalWords(dayInJournal(tradeDay(read.at), entries, moments)) : []
  return (
    <div className="q-notes-what" data-testid="q-read">
      <div className="q-notes-when">
        <time>{when}</time>
        {title && <span>{title}</span>}
      </div>
      <p className="q-notes-words">{words ? clip(words, 600) : 'This read is no longer in the note.'}</p>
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
      {known && <small>{journal.length ? `That day: ${journal.join(', ')}.` : 'That day: nothing in your journal or Lab decisions.'}</small>}
      <div className="q-row">
        <OpenNote noteId={read.noteId} index={read.indexes[0] ?? 0} />
      </div>
    </div>
  )
}

/** "Have I seen this before?": his read, then the earlier reads like it. */
function ReadsCard({ reads }: { reads: ReadsAnswer }) {
  useShared()
  const entries = useAllEntries()
  const moments = useDecisions()
  return (
    <div className="q-notes-card" data-testid="q-reads">
      {reads.target && (
        <div className="q-notes-row is-target">
          <ReadRow read={reads.target} entries={entries} moments={moments} title="Your read" />
        </div>
      )}
      {reads.items.length > 0 && (
        <ol>
          {reads.items.map((read, i) => (
            <li key={i} className="q-notes-row">
              <ReadRow read={read} entries={entries} moments={moments} />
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
