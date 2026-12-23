import { inOrder, pickEach } from './three'
import type { Merged, Sides } from './types'
import type { EntryValue } from './values'

/** First version: field by field, the other one to Trash where both changed one. */
export function mergeEntry(sides: Sides<EntryValue>): Merged<EntryValue> {
  const { base, a, b } = inOrder(sides)
  let lost = false
  const data = pickEach(base?.data, a.data, b.data, () => (lost = true))
  const value = { ...b, data, createdAt: Math.min(a.createdAt, b.createdAt), deletedAt: a.deletedAt === null || b.deletedAt === null ? null : b.deletedAt, pictures: { ...a.pictures, ...b.pictures } }
  return lost ? { value, spare: a } : { value }
}
