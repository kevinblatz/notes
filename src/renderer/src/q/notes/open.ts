import type { NoteEntry } from '@shared/noteEntries'
import { editorFor, openNote, returnToBoard } from '../../state/actions'

/**
 * A note Q pointed at opens with the caret at the end of the entry's words. The note open in the
 * editor moves its caret there and keeps everything else, its undo included; another note open
 * first goes back to the board.
 */
export async function openNoteAt(noteId: string, entry: Pick<NoteEntry, 'index' | 'end'>): Promise<void> {
  const caret = { blockIndex: entry.index, textOffset: entry.end }
  const open = editorFor(noteId)
  if (open) return open.moveCaret(caret)
  if (!(await returnToBoard())) return
  openNote(noteId, caret)
}
