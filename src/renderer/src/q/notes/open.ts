import type { NoteEntry } from '@shared/noteEntries'
import { goToNote, openImagePreview } from '../../state/actions'
import { pictureAt } from './collect'

/**
 * A note Q pointed at opens with the caret at the end of the entry's words. The note open in the
 * editor moves its caret there and keeps everything else, its undo included; another note that is
 * open is behind it, and leaving this one goes back to it.
 */
export async function openNoteAt(noteId: string, entry: Pick<NoteEntry, 'index' | 'end'>): Promise<void> {
  await goToNote(noteId, { blockIndex: entry.index, textOffset: entry.end })
}

/** A picture of a note opens large as it does in the note: with the words under it, and the note's other pictures at ← and →. */
export async function openPictureAt(noteId: string, picture: NoteEntry): Promise<void> {
  const { openNotePictures } = await import('../../components/pictureMenu')
  const found = pictureAt(noteId, picture)
  if (found) openNotePictures(found.doc, found.nth)
  else openImagePreview(picture.attachmentId ?? '', picture.caption ?? '')
}
