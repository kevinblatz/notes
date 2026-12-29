/**
 * An entry's Links (spec 6.9), on the entry page:
 *
 *   Session log    that day's session log, matched by date (nothing is stored); opens the note
 *   Notes          the notes the entry is linked with (`entry.data.noteIds`); each opens, each can be unlinked
 *   Link a note    a small picker over his notes, most recent first, type to find
 *
 * Opening a note brings the Notes tab forward (the note's own rule); the entry page stays where
 * it was under the Trades tab. Linking and unlinking are one undo step each. A linked note that is
 * in Trash is not drawn (the link stays, so it comes back with the note).
 */
import '../../styles/trades-study.css'
import { Link2, NotebookText, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { noteLabel } from '@shared/content'
import { MAX_ENTRY_LIST } from '@shared/trades/sanitize'
import type { Note } from '@shared/types'
import { openNote } from '../../state/actions'
import { useStore } from '../../state/store'
import { updateEntry } from '../actions'
import { dayNear } from '../format'
import { useEntry, useToday } from '../select'
import { useSessionLog } from '../sessionLogs'
import { Picker, type PickerOption } from '../ui/Picker'

export interface EntryLinksProps {
  entryId: string
}

function link(entryId: string, noteId: string): void {
  void updateEntry(
    entryId,
    (data) => (data.noteIds.includes(noteId) || data.noteIds.length >= MAX_ENTRY_LIST ? data : { ...data, noteIds: [...data.noteIds, noteId] }),
    { undoLabel: 'Link a note', hold: true }
  )
}

function unlink(entryId: string, noteId: string): void {
  void updateEntry(entryId, (data) => (data.noteIds.includes(noteId) ? { ...data, noteIds: data.noteIds.filter((id) => id !== noteId) } : data), { undoLabel: 'Unlink a note', hold: true })
}

const EMPTY: Note[] = []

/** The calendar day a moment fell on, on this computer's clock: when he last changed a note. */
function localDay(ms: number): string {
  const date = new Date(ms)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

export function EntryLinks({ entryId }: EntryLinksProps) {
  const entry = useEntry(entryId)
  const today = useToday()
  const day = entry?.data.day ?? ''
  const sessionLog = useSessionLog(day)
  const noteIds = entry?.data.noteIds ?? []
  // Only the linked notes are watched: an edit to any other note does not draw this again.
  const linked = useStore(useShallow((s) => (noteIds.length === 0 ? EMPTY : noteIds.map((id) => s.notes[id]).filter((note): note is Note => !!note && note.deletedAt === null))))
  const list = useRef<HTMLUListElement>(null)
  if (!entry) return null
  const shownLinked = linked.filter((note) => note.id !== sessionLog?.id)

  /** After a note leaves the list, the keyboard goes to the row that took its place, else to "Link a note". */
  const unlinkAt = (noteId: string, at: number): void => {
    unlink(entryId, noteId)
    requestAnimationFrame(() => {
      const buttons = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[data-testid="link-note-row"] .entry-link-open') ?? [])
      const target = buttons[Math.min(at, buttons.length - 1)] ?? list.current?.parentElement?.querySelector<HTMLButtonElement>('[data-testid="link-note"]')
      target?.focus({ preventScroll: true })
    })
  }

  return (
    <section className="entry-links" data-testid="entry-links" aria-labelledby={`entry-links-${entryId}`}>
      <h2 className="entry-links-title" id={`entry-links-${entryId}`}>
        Links
      </h2>
      <ul ref={list} className="entry-links-list">
        {sessionLog ? (
          <li className="entry-link" data-testid="link-session-log" data-note={sessionLog.id}>
            <NotebookText size={14} className="entry-link-icon" aria-hidden="true" />
            <button type="button" className="entry-link-open" onClick={() => openNote(sessionLog.id)}>
              Session log, {dayNear(day, today)}
            </button>
          </li>
        ) : null}
        {shownLinked.map((note, at) => {
          const label = noteLabel(note)
          return (
            <li key={note.id} className="entry-link" data-testid="link-note-row" data-note={note.id}>
              <Link2 size={14} className="entry-link-icon" aria-hidden="true" />
              <button type="button" className="entry-link-open" onClick={() => openNote(note.id)} title={label}>
                {label}
              </button>
              <button type="button" className="entry-link-remove" aria-label={`Unlink ${label}`} title="Unlink" onClick={() => unlinkAt(note.id, at)}>
                <X size={13} aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      <LinkANote entryId={entryId} linked={entry.data.noteIds} />
    </section>
  )
}

/** "Link a note": his notes, the most recently changed first; typing narrows them. */
function LinkANote({ entryId, linked }: { entryId: string; linked: readonly string[] }) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={anchor} type="button" className="link-button entry-link-add" data-testid="link-note" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        Link a note
      </button>
      {open ? <NotePicker anchor={anchor.current} linked={linked} onClose={() => setOpen(false)} onPick={(noteId) => link(entryId, noteId)} /> : null}
    </>
  )
}

/** Mounted only while open, so the notes are listed only when he asks. */
function NotePicker({ anchor, linked, onClose, onPick }: { anchor: HTMLElement | null; linked: readonly string[]; onClose: () => void; onPick: (noteId: string) => void }) {
  const notes = useStore((s) => s.notes)
  const today = useToday()
  const options = useMemo((): PickerOption[] => {
    const taken = new Set(linked)
    return Object.values(notes)
      .filter((note) => note.deletedAt === null && !taken.has(note.id))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((note) => ({ id: note.id, label: noteLabel(note), hint: dayNear(localDay(note.updatedAt), today) }))
  }, [notes, linked, today])
  return (
    <Picker
      anchor={anchor}
      open
      onClose={onClose}
      label="Link a note"
      options={options}
      selected={[]}
      lead={0}
      onChange={(ids) => {
        if (ids[0]) onPick(ids[0])
      }}
    />
  )
}
