/**
 * One quiet line under the open note's stamps when the note's latest market read is like earlier
 * ones: "q has seen this before · 3 earlier reads, last Dec 3, 9:41 AM CT", and a "Show" that
 * lists up to three of them, each with its time, its first words and Open.
 *
 * Only for a note Q may read (its q switch on), and only when there is something to show. It
 * looks again a moment after the note was last saved, never on every key, and it sits under the
 * text, so it moves nothing he is writing.
 */
import { useEffect, useState } from 'react'
import { ctStamp } from '@shared/timeWindow'
import { allReads, noteShared, readsIn, readWords, useShared } from './collect'
import { openNoteAt } from './open'
import { latestRead, similarReads, type ReadMatch } from './reads'

/** How long after a save it looks again. */
export const SEEN_DELAY_MS = 900
const SHOWN = 3

/** The earlier reads like the note's latest read, or null when there are none (or Q may not read the note). */
export function seenBefore(noteId: string): ReadMatch[] | null {
  const target = latestRead(readsIn(noteId) ?? [])
  const matches = target ? similarReads(target, allReads()) : []
  return matches.length ? matches : null
}

const clip = (text: string): string => (text.length > 120 ? `${text.slice(0, 119).trimEnd()}…` : text)

export function SeenBefore({ noteId }: { noteId: string }) {
  const version = useShared()
  const [matches, setMatches] = useState<ReadMatch[] | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setMatches(seenBefore(noteId)), SEEN_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [noteId, version])
  // Switched off: gone at once, not a moment later.
  if (!matches || noteShared(noteId) !== 'on') return null
  const last = Math.max(...matches.map((match) => match.read.at))
  return (
    <div className="seen-before" data-testid="q-seen-before">
      <p className="seen-before-line">
        <span>
          q has seen this before · {matches.length} earlier {matches.length === 1 ? 'read' : 'reads'}, last {ctStamp(last)}
        </span>
        <button type="button" className="seen-before-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </p>
      {open && (
        <ol className="seen-before-list">
          {matches.slice(0, SHOWN).map(({ read }) => (
            <li key={`${read.noteId}:${read.at}:${read.indexes[0]}`}>
              <time>{read.timeKnown ? ctStamp(read.at) : 'Time not known'}</time>
              <span className="seen-before-words">{clip(readWords(read.noteId, read.indexes) ?? '')}</span>
              <button type="button" className="seen-before-toggle" onClick={() => void openNoteAt(read.noteId, read.indexes[0] ?? 0)}>
                Open
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
