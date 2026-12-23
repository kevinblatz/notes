/**
 * One row of what he wrote, the same in every list of it ("Your notes" on a day's page, "Your notes
 * around this trade", Q's cards): his picture, small, with the words under it (items.ts). The list
 * itself says the time the row stands at. A picture or a line says its own only when its minute is
 * another than that of the one above it, and a line says when its words were changed later. A click
 * on a picture opens it large; in a list that opens his note (`opens`) it goes into the note, to write
 * on under it, as on the note's card, and the button in its corner opens it large.
 */
import { Maximize2 } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import type { NoteEntry } from '@shared/noteEntries'
import type { PictureBox } from '@shared/smallPicture'
import { ShotImage } from '../../trades/ui/ShotImage'
import { noteName } from './collect'
import { openNoteAt, openPictureAt, openUnder } from './open'
import './item.css'

interface ShotsProps {
  /** The list it is in, whose own names its picture and its words have: `.dn-words`, `.notes-around-words`, `.q-notes-words`. */
  look: 'dn' | 'notes-around' | 'q-notes'
  noteId: string
  pictures: readonly NoteEntry[]
  /** The most room a picture gets. */
  room: PictureBox
  /** What stands under a picture: its caption, its own time. */
  below?: (picture: NoteEntry, i: number) => ReactNode
  /** A click goes into the note there; a picture's corner opens it large. */
  opens?: boolean
}

export function Shots({ look, noteId, pictures, room, below, opens = false }: ShotsProps) {
  if (pictures.length === 0) return null
  return (
    <div className="ni-shots" style={{ '--ni-across': `${room.across}px`, '--ni-down': `${room.down}px` } as CSSProperties}>
      {pictures.map((picture, i) => (
        <figure key={i} className={`ni-shot ${look}-picture`}>
          <div className="ni-frame">
            <ShotImage
              className={`${look}-shot`}
              box={room}
              shot={{ attachmentId: picture.attachmentId ?? '', caption: picture.caption ?? '', width: null, height: null }}
              label={opens ? 'Write under this picture' : undefined}
              onOpen={() => void (opens ? openUnder : openPictureAt)(noteId, picture)}
            />
            {opens ? (
              <button type="button" className="note-image-zoom" title="Open bigger" aria-label="Open bigger" onClick={() => void openPictureAt(noteId, picture)}>
                <Maximize2 size={13} />
              </button>
            ) : null}
          </div>
          {below?.(picture, i)}
        </figure>
      ))}
    </div>
  )
}

interface NoteItemProps extends Omit<ShotsProps, 'pictures' | 'below' | 'opens'> {
  /** Pictures, then the words under them; the first is what the row stands at. */
  entries: readonly NoteEntry[]
  /** The pictures its words stand under, from before this part of the list, and the most room one gets: they have a row of their own. */
  under?: readonly NoteEntry[]
  beside?: PictureBox
  /** Said over them, in the place of their times. */
  lead?: string
  /** A moment as this list says it. */
  clock: (at: number) => string
  words: (entry: NoteEntry) => string
  /** What is said of an entry after its words: when they were changed. */
  marks?: (entry: NoteEntry) => ReactNode
  /** The words open the note there; a picture without any has the note's name for that. */
  opens?: boolean
}

export function NoteItem({ look, noteId, entries, under = [], beside, lead, room, clock, words, marks, opens = false }: NoteItemProps) {
  const first = entries[0]!
  const pictures = entries.filter((entry) => entry.kind === 'picture')
  const lines = entries.filter((entry) => entry.kind === 'text')
  const time = (at: number | null): string => (at === null ? '' : clock(at))
  const own = (at: number | null, above: string): ReactNode =>
    at !== null && clock(at) !== above ? (
      <time className="ni-time" dateTime={new Date(at).toISOString()}>
        {clock(at)}
      </time>
    ) : null
  const line = (entry: NoteEntry, text: string, own: ReactNode, key: string): ReactNode => (
    <div key={key} className="ni-line">
      {opens ? (
        <button type="button" className={`${look}-words`} title={noteName(noteId) ?? undefined} data-testid="day-note-words" onClick={() => void openNoteAt(noteId, entry)}>
          {text}
        </button>
      ) : (
        <p className={`${look}-words`}>{text}</p>
      )}
      {own}
      {marks?.(entry)}
    </div>
  )
  const captions = opens ? pictures.filter((picture) => words(picture)) : []
  return (
    <div className={`ni ${look}-item`}>
      {lead ? <p className="ni-lead">{lead}</p> : null}
      <Shots look={look} noteId={noteId} pictures={under} room={beside ?? room} opens={opens} below={lead ? undefined : (picture, i) => own(picture.at, i > 0 ? time(under[i - 1]!.at) : time(first.at))} />
      <Shots
        look={look}
        noteId={noteId}
        pictures={pictures}
        room={room}
        opens={opens}
        below={(picture, i) => (
          <>
            {!opens && words(picture) ? <figcaption>{words(picture)}</figcaption> : null}
            {i > 0 ? own(picture.at, time(pictures[i - 1]!.at)) : null}
            {marks?.(picture)}
          </>
        )}
      />
      {captions.length + lines.length > 0 ? (
        <div className="ni-lines">
          {captions.map((picture, i) => line(picture, words(picture), null, `c${i}`))}
          {lines.map((entry, i) => line(entry, words(entry), own(entry.at, time((lines[i - 1] ?? pictures.at(-1) ?? first).at)), `${i}`))}
        </div>
      ) : opens ? (
        <button type="button" className={`${look}-words is-name`} title={noteName(noteId) ?? undefined} data-testid="day-note-words" onClick={() => void openNoteAt(noteId, first)}>
          {noteName(noteId) || 'Open the note'}
        </button>
      ) : null}
    </div>
  )
}
