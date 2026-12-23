import type { RichNode } from '../types'
import { canon } from './canon'
import { inOrder, mergeSet, pick, pickEach } from './three'
import type { Merged, Sides } from './types'
import type { NoteValue } from './values'

/** First version: the later one's blocks, and the older one's that are not in it. */
export function mergeNote(sides: Sides<NoteValue>): Merged<NoteValue> {
  const { base, a, b } = inOrder(sides)
  const has = new Set((b.content.content ?? []).map(canon))
  const was = new Set((base?.content.content ?? []).map(canon))
  const more = (a.content.content ?? []).filter((node: RichNode) => !has.has(canon(node)) && !was.has(canon(node)))
  return {
    value: {
      ...b,
      title: pick(base?.title, a.title, b.title).value,
      content: { type: 'doc', content: [...(b.content.content ?? []), ...more] },
      tags: mergeSet(base?.tags, a.tags, b.tags),
      createdAt: Math.min(a.createdAt, b.createdAt),
      deletedAt: a.deletedAt === null || b.deletedAt === null ? null : b.deletedAt,
      extra: pickEach(base?.extra, a.extra, b.extra),
      pictures: { ...a.pictures, ...b.pictures }
    }
  }
}
