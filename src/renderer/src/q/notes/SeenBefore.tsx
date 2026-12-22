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
import { allReads, noteShared, readsIn, readsReady, useShared } from './collect'
import { count } from './journal'
import { openNoteAt } from './open'
import { latestRead, readWords, similarReads, writtenWhen, type ReadMatch } from './reads'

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

export function SeenBefore({ noteId }: { noteId: string }) {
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
