/**
 * The tiny "Created … Edited …" line at the foot of a note: on its card on the board and under
 * the tags of the open note. Hovering a stamp gives the moment to the second, with the zone.
 */
import { memo } from 'react'
import { noteStamps } from '@shared/noteStamps'
import { appNow } from '../state/store'

export const NoteStamps = memo(function NoteStamps({ createdAt, updatedAt }: { createdAt: number; updatedAt: number }) {
  const stamps = noteStamps(createdAt, updatedAt, appNow())
  if (stamps.length === 0) return null
  return (
    <p className="note-stamps" data-testid="note-stamps">
      {stamps.map((stamp) => (
        <span key={stamp.label} className="note-stamp" data-stamp={stamp.label.toLowerCase()} title={`${stamp.label} ${stamp.full}`}>
          <span className="note-stamp-label">{stamp.label}</span> <time dateTime={stamp.iso}>{stamp.words}</time>
        </span>
      ))}
    </p>
  )
})
