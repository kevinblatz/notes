/**
 * What he writes in this window while words from his other computer come into the same note or trade:
 * put together, never one over the other (shared/sync/mergeNote.ts, mergeEntry.ts).
 */
import { mergeEntry } from '@shared/sync/mergeEntry'
import { mergeNote } from '@shared/sync/mergeNote'
import type { NoteValue } from '@shared/sync/values'
import type { EntryData } from '@shared/trades/types'
import type { Note } from '@shared/types'

export type Words = Pick<Note, 'title' | 'content' | 'tags'>

const valueOf = (note: Note, words: Words = note): NoteValue => ({
  kind: note.kind,
  title: words.title,
  content: words.content,
  tags: words.tags,
  createdAt: note.createdAt,
  deletedAt: null,
  trashOrigin: null,
  extra: note.extra,
  // Both are on this computer already: nothing has to travel.
  pictures: {}
})

/** `here`: what he has written on top of `base`, a moment ago. */
export function wordsTogether(base: Note, here: Words, theirs: Note): Words {
  const { value } = mergeNote({ base: valueOf(base), here: valueOf(base, here), hereAt: Date.now(), theirs: valueOf(theirs), theirsAt: Math.min(theirs.updatedAt, Date.now() - 1) })
  return { title: value.title, content: value.content, tags: value.tags }
}

/** `spare`: what theirs says where both changed one field; it goes to Trash, as it was. */
export function dataTogether(base: EntryData, here: EntryData, theirs: EntryData): { data: EntryData; spare: EntryData | null } {
  const value = (data: EntryData) => ({ data, createdAt: 0, deletedAt: null, pictures: {} })
  const merged = mergeEntry({ base: value(base), here: value(here), hereAt: 1, theirs: value(theirs), theirsAt: 0 })
  return { data: merged.value.data, spare: merged.spare?.data ?? null }
}
