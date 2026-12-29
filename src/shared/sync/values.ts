/** What the items say, without what is each computer's own (revision, collapsed) or worked out again (plain text). */
import type { BoardLayout, Note } from '../types'
import type { Entry } from '../trades/types'

/** Pictures travel by their content: which file belongs to an id a note or a trade shows. */
export interface PictureRef {
  sha256: string
  /** The small one, when there is one. */
  preview: string | null
  mime: string
  byteSize: number
  originalName: string | null
  width: number | null
  height: number | null
  createdAt: number
}

export interface NoteValue extends Pick<Note, 'kind' | 'title' | 'content' | 'tags' | 'createdAt'> {
  deletedAt: number | null
  /** Where on the board it was when it went to Trash. */
  trashOrigin: unknown
  extra: Record<string, unknown>
  pictures: Record<string, PictureRef>
}

export interface EntryValue extends Pick<Entry, 'data' | 'createdAt' | 'deletedAt'> {
  pictures: Record<string, PictureRef>
}

/** The rows of the board, as the ids of their notes: the rows' own ids are each computer's. */
export type BoardValue = Array<BoardLayout['rows'][number]['notes']>
