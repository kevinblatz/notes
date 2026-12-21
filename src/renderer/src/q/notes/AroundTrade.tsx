/**
 * "Your notes around this trade", a quiet section on every trade's page in Trades: what he wrote
 * in his notes from a while before the entry to a while after the exit (Journal setup → Times →
 * Notes around a trade), each entry with the time he wrote it on Chicago's clock, where it falls
 * against the trade (before entry, in the trade, after exit) and "written later" when its words
 * were changed long after, with Open to go to it in the note. Pictures of that stretch are listed
 * too. Only notes with q on (collect.ts): one switched off, or put in the Trash, leaves the section
 * at once. Nothing is kept here: the words are read from the notes each time it is drawn.
 *
 * The trade is the calendar's entry; these are its context. Nothing here makes or counts a trade.
 */
import { ArrowUpRight } from 'lucide-react'
import type { Entry } from '@shared/trades/types'
import { notesAroundOf } from '@shared/trades/notesAround'
import { attachmentUrl } from '@shared/types'
import { openImagePreview } from '../../state/actions'
import { useConfig } from '../../trades/select'
import { aroundTime, laterText, tradeSpan, type AroundItem, type TradeSpan } from './around'
import { noteName, notesAroundTrade, useShared } from './collect'
import { openNoteAt } from './open'
import './around.css'

/** "From 30 min before entry to 30 min after exit". */
function stretch(beforeMin: number, afterMin: number, exit: boolean): string {
  const end = exit ? 'exit' : 'entry'
  const from = beforeMin === 0 ? 'From the entry' : `From ${beforeMin} min before entry`
  return `${from} to ${afterMin === 0 ? `the ${end}` : `${afterMin} min after ${end}`}`
}

function Row({ item, span }: { item: AroundItem; span: TradeSpan }) {
  const { entry, noteId } = item
  const later = laterText(item)
  const name = noteName(noteId)
  return (
    <li className="notes-around-row" data-testid="notes-around-row" data-place={item.place} data-note={noteId}>
      <div className="notes-around-when">
        <time dateTime={new Date(entry.at).toISOString()}>{aroundTime(entry.at, span)}</time>
        <span className="notes-around-place">{item.place}</span>
        {later ? <span className="notes-around-later">{later}</span> : null}
      </div>
      {entry.kind === 'picture' ? (
        <figure className="notes-around-picture">
          <button type="button" className="notes-around-shot" aria-label="Show the picture" onClick={() => openImagePreview(entry.attachmentId ?? '', entry.caption ?? '')}>
            <img src={attachmentUrl(entry.attachmentId ?? '', 'preview')} alt={entry.caption || 'A picture from your note'} />
          </button>
          {entry.caption ? <figcaption>{entry.caption}</figcaption> : null}
        </figure>
      ) : (
        <p className="notes-around-words">{entry.text}</p>
      )}
      <button type="button" className="link-button notes-around-open" title={name ?? undefined} onClick={() => void openNoteAt(noteId, entry)}>
        Open <ArrowUpRight size={13} aria-hidden="true" />
      </button>
    </li>
  )
}

export function NotesAroundTrade({ entry }: { entry: Entry }) {
  useShared()
  const config = useConfig()
  const span = tradeSpan(entry.data, config.profile.timeZone)
  const items = span ? notesAroundTrade(entry.data, config) : []
  if (!span || items.length === 0) return null
  const { beforeMin, afterMin } = notesAroundOf(config.profile)
  const title = `notes-around-${entry.id}`
  return (
    <section className="notes-around" data-testid="notes-around" aria-labelledby={title}>
      <h2 className="notes-around-title" id={title}>
        Your notes around this trade
      </h2>
      <p className="notes-around-span">{stretch(beforeMin, afterMin, span.tOut !== null)} · Chicago time</p>
      <ol className="notes-around-list">
        {items.map((item) => (
          <Row key={`${item.noteId}:${item.entry.kind}:${item.entry.at}:${item.n}`} item={item} span={span} />
        ))}
      </ol>
    </section>
  )
}
