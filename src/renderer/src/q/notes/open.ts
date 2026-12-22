import type { NoteEntry } from '@shared/noteEntries'
import { goToNote } from '../../state/actions'

/**
 * A note Q pointed at opens with the caret at the end of the entry's words. The note open in the
 * editor moves its caret there and keeps everything else, its undo included; another note that is
 * open is behind it, and leaving this one goes back to it.
 */
export async function openNoteAt(noteId: string, entry: Pick<NoteEntry, 'index' | 'end'>): Promise<void> {
  await goToNote(noteId, { blockIndex: entry.index, textOffset: entry.end })
}
