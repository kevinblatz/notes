/** A note changed on both computers: one note with the writing of both (docs/SYNC.md, blocks.ts). */
import { collectAttachmentIds, isBlank, isContentEmpty, sanitizeTags, withoutTimes } from '../content'
import { newerQMark, Q_FIELD, qMarkOf } from '../qSwitch'
import type { RichDoc, RichNode } from '../types'
import { mergeBlocks } from './blocks'
import { inOrder, mergeSet, pick, pickEach, same } from './three'
import type { Merged, Sides } from './types'
import type { NoteValue, PictureRef } from './values'

/** The pictures that are shown, each from the side that has it. */
export function picturesFor(ids: readonly string[], base: Record<string, PictureRef> | undefined, a: Record<string, PictureRef>, b: Record<string, PictureRef>): Record<string, PictureRef> {
  const all = pickEach(undefined, a, b)
  const out: Record<string, PictureRef> = {}
  for (const id of [...new Set(ids)]) {
    const found = all[id] ?? base?.[id]
    if (found) out[id] = found
  }
  return out
}

/**
 * In Trash only when it is on both: thrown away here and changed there, the changed one lives. (With
 * no version both have had, `mergeNote` and `mergeEntry` look whether it was changed there at all.)
 */
export const trashed = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : Math.max(a, b))

/** The blocks of a note, none when there are only empty lines: one both made empty is one empty line, and one empty line is nothing to put above the other's words. */
function blocksIn(doc: RichDoc): RichNode[] {
  const nodes = doc.content ?? []
  return nodes.every((node) => node.type === 'paragraph') && isContentEmpty(null, doc) ? [] : nodes
}

function writing(base: RichDoc | undefined, a: RichDoc, b: RichDoc): RichDoc {
  const content = blocksIn({ type: 'doc', content: mergeBlocks(base ? blocksIn(base) : null, blocksIn(a), blocksIn(b), true) })
  return { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] }
}

function title(base: string | null | undefined, a: string | null, b: string | null): string | null {
  const found = pick(base, a, b)
  // One that was only made longer has the words of both.
  return found.lost && a!.length > b!.length && a!.startsWith(b!) && !isBlank(b!) ? a : found.value
}

/** Tags are the same whatever their capitals, as the app has them. */
function tags(base: string[] | undefined, a: string[], b: string[]): string[] {
  const later = new Map([...(base ?? []), ...a, ...b].map((tag) => [tag.toLowerCase(), tag]))
  const low = (list: string[]): string[] => list.map((tag) => tag.toLowerCase())
  return sanitizeTags(mergeSet(base && low(base), low(a), low(b)).map((tag) => later.get(tag)!))
}

export function mergeNote(sides: Sides<NoteValue>): Merged<NoteValue> {
  const { base, a, b } = inOrder(sides)
  if (same(a, b)) return { value: b }
  const content = writing(base?.content, a.content, b.content)
  const extra = pickEach(base?.extra, a.extra, b.extra)
  const mark = newerQMark(qMarkOf(a), qMarkOf(b))
  if (mark) extra[Q_FIELD] = mark
  const named = title(base?.title, a.title, b.title)
  const tagged = tags(base?.tags, a.tags, b.tags)
  // Two histories of one backup: thrown away since on one, and the other says nothing it did not say then.
  const thrownAway = base === null && a.deletedAt === null && b.deletedAt !== null && named === b.title && tagged.length === b.tags.length && same(withoutTimes(content), withoutTimes(b.content))
  const deletedAt = thrownAway ? b.deletedAt : trashed(a.deletedAt, b.deletedAt)
  return {
    value: {
      ...pickEach(base, a, b),
      title: named,
      content,
      tags: tagged,
      createdAt: Math.min(a.createdAt, b.createdAt),
      deletedAt,
      trashOrigin: deletedAt === null ? null : deletedAt === b.deletedAt ? b.trashOrigin : a.trashOrigin,
      extra,
      pictures: picturesFor(collectAttachmentIds(content), base?.pictures, a.pictures, b.pictures)
    }
  }
}
