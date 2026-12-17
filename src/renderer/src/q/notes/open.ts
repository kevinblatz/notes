import { openNote, returnToBoard } from '../../state/actions'

/** A note Q pointed at opens at that entry; another note open first goes back to the board. */
export async function openNoteAt(noteId: string, index: number): Promise<void> {
  if (!(await returnToBoard())) return
  openNote(noteId, { blockIndex: index, textOffset: 0 })
}
