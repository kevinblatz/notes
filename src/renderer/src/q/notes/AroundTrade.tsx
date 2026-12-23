/**
 * "Your notes around this trade", a quiet section on every trade's page in Trades: what he wrote
 * in his notes from a while before the entry to a while after the exit (Journal setup → Times →
 * Notes around a trade), each entry with the time he wrote it on Chicago's clock, where it falls
 * against the trade (before entry, at entry, in the trade, after exit; for a setup he did not
 * take, before, at or after the setup) and "written later" when its words were changed long
 * after, with Open to go to it in the note. A picture of that stretch has the words under it in its
 * row (items.ts); one written in another part of the trade than the picture stands there by itself, at
 * its own time, with the picture beside it when that was there first. Only notes with q on
 * (collect.ts): one switched off, or put in the Trash, leaves the section at once.
 * Nothing is kept here: the words are read from the notes each time it is drawn. A long stretch
 * shows its first entries (around.ts `firstShown`), and the rest on Show all.
 *
 * What he told Q at the chart ("Looking at an MES long", "I'm in", "I'm out", a bookmark in the
 * replay) stands among them by its time (around.ts `toldAround`, SaidToQ.tsx): what is linked to
 * this trade, whenever it was, and what is linked to none from the same stretch.
 *
 * The trade is the calendar's entry; these are its context. Nothing here makes or counts a trade.
 */
import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { ctParts } from '@shared/bias/clock'
import type { NoteEntry } from '@shared/noteEntries'
import type { Entry } from '@shared/trades/types'
import { notesAroundOf } from '@shared/trades/notesAround'
import { ctStamp } from '@shared/timeWindow'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { useConfig } from '../../trades/select'
import type { Moment } from '../research/decisions'
import { loadMoments, useMoments } from '../research/moments'
import { aroundTime, firstShown, laterText, placeOf, rowKey, toldAround, toldLater, tradeSpan, type AroundItem, type TradeSpan } from './around'
import { noteName, notesAroundTrade, useShared } from './collect'
import { itemRows, type ItemRow } from './items'
import { NoteItem } from './NoteItem'
import { openNoteAt } from './open'
import { SaidToQ } from './SaidToQ'
import './around.css'

/** The most room a picture gets, and the picture beside words from another part of the trade. */
const PICTURE = { across: 260, down: 160 }
const BESIDE = { across: 124, down: 78 }

/** "From 30 min before entry to 30 min after exit"; for a setup he did not take, "From 30 min before the setup to 30 min after it". */
function stretch(beforeMin: number, afterMin: number, span: TradeSpan): string {
  if (span.missed) {
    if (beforeMin === 0 && afterMin === 0) return 'At the setup'
    const from = beforeMin === 0 ? 'From the setup' : `From ${beforeMin} min before the setup`
    return `${from} to ${afterMin === 0 ? 'the setup' : `${afterMin} min after it`}`
  }
  const end = span.tOut !== null ? 'exit' : 'entry'
  const from = beforeMin === 0 ? 'From the entry' : `From ${beforeMin} min before entry`
  return `${from} to ${afterMin === 0 ? `the ${end}` : `${afterMin} min after ${end}`}`
}

function Later({ entry }: { entry: NoteEntry & { at: number } }) {
  const later = laterText({ entry, later: entry.editedAt ?? null })
  return later ? <span className="notes-around-later">{later}</span> : null
}

function Row({ items: [first, ...rest], under, span }: { items: ItemRow<AroundItem>['all']; under: readonly NoteEntry[]; span: TradeSpan }) {
  const { entry, noteId } = first
  return (
    <li className="notes-around-row" data-testid="notes-around-row" data-place={first.place} data-note={noteId}>
      <div className="notes-around-when">
        <time dateTime={new Date(entry.at).toISOString()}>{aroundTime(entry.at, span)}</time>
        <span className="notes-around-place">{first.place}</span>
        <Later entry={entry} />
      </div>
      <NoteItem
        look="notes-around"
        noteId={noteId}
        entries={[entry, ...rest.map((item) => item.entry)]}
        under={under}
        beside={BESIDE}
        room={PICTURE}
        clock={(at) => aroundTime(at, span)}
        words={(one) => (one.kind === 'picture' ? one.caption : one.text) ?? ''}
        marks={(one) => (one === entry || one.at === null ? null : <Later entry={{ ...one, at: one.at }} />)}
      />
      <button type="button" className="link-button notes-around-open" title={noteName(noteId) ?? undefined} onClick={() => void openNoteAt(noteId, entry)}>
        Open <ArrowUpRight size={13} aria-hidden="true" />
      </button>
    </li>
  )
}

/** One thing he told Q. `span` is null on a trade without an entry time: only what is linked to it is there then. */
function Told({ moment, span }: { moment: Moment; span: TradeSpan | null }) {
  const later = toldLater(moment)
  const place = span ? placeOf(moment.at, span) : null
  return (
    <li className="notes-around-row" data-testid="notes-around-row" data-place={place ?? undefined}>
      <div className="notes-around-when">
        <time dateTime={new Date(moment.at).toISOString()}>{span ? aroundTime(moment.at, span) : ctStamp(moment.at)}</time>
        {place ? <span className="notes-around-place">{place}</span> : null}
        {later ? <span className="notes-around-later">{later}</span> : null}
      </div>
      <SaidToQ moment={moment} trade />
    </li>
  )
}

/** A row that cannot be drawn: his words alone. */
const Bare = ({ words }: { words: string | undefined }) => (
  <li className="notes-around-row">
    <p className="notes-around-words">{words}</p>
  </li>
)

export function NotesAroundTrade({ entry }: { entry: Entry }) {
  useShared()
  const config = useConfig()
  const moments = useMoments()
  useEffect(() => void loadMoments().catch(() => undefined), [])
  const told = useMemo(() => toldAround(moments, entry, config.profile), [moments, entry, config.profile])
  const [all, showAll] = useState(false)
  const span = tradeSpan(entry.data, config.profile.timeZone)
  const written = span ? notesAroundTrade(entry.data, config) : []
  const items = [...written.map((item) => ({ at: item.entry.at, item })), ...told.map((moment) => ({ at: moment.at, moment }))].sort((a, b) => a.at - b.at)
  if (items.length === 0) return null
  const { beforeMin, afterMin } = notesAroundOf(config.profile)
  const title = `notes-around-${entry.id}`
  const { shown, more } = firstShown(items, all)
  // Last of all: a line of another part of the trade, or of another day, is never in the row of what stood there before.
  const rows = itemRows(shown, (one) => ('item' in one ? { noteId: one.item.noteId, entry: one.item.entry, part: `${one.item.place} ${ctParts(one.at).day}` } : null))
  return (
    <section className="notes-around" data-testid="notes-around" aria-labelledby={title}>
      <h2 className="notes-around-title" id={title}>
        {entry.data.missed ? 'Your notes around this setup' : 'Your notes around this trade'}
      </h2>
      {span ? <p className="notes-around-span">{stretch(beforeMin, afterMin, span)} · Chicago time</p> : null}
      <ol className="notes-around-list">
        {rows.map(({ all: row, under }) => {
          const [one] = row
          if ('moment' in one)
            return (
              <ErrorBoundary key={one.moment.id} where="a line around a trade" instead={<Bare words={one.moment.text} />}>
                <Told moment={one.moment} span={span} />
              </ErrorBoundary>
            )
          const his = row.flatMap((each) => ('item' in each ? [each.item] : [])) as ItemRow<AroundItem>['all']
          return (
            <ErrorBoundary key={rowKey(one.item)} where="a line around a trade" instead={<Bare words={his.flatMap(({ entry }) => entry.text || entry.caption || []).join('\n')} />}>
              <Row items={his} under={under} span={span!} />
            </ErrorBoundary>
          )
        })}
      </ol>
      {more > 0 ? (
        <p className="notes-around-more" data-testid="notes-around-more">
          and {more} more {more === 1 ? 'entry' : 'entries'}
          <button type="button" className="link-button" onClick={() => showAll(true)}>
            Show all
          </button>
        </p>
      ) : null}
    </section>
  )
}
