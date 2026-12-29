/**
 * The small parts of every merge. Both computers merge on their own and must come to the same words,
 * so nothing here knows "here" from "theirs": the two sides are put in order first, the older one
 * (`a`) before the later one (`b`), and everything after that only sees that order.
 */
import { canon } from './canon'
import type { Sides } from './types'

export interface Ordered<T> {
  base: T | null
  /** The older one. */
  a: T
  /** The later one: where only one can stand, it is this one. */
  b: T
}

export function inOrder<T>({ base, here, hereAt, theirs, theirsAt }: Sides<T>): Ordered<T> {
  const hereFirst = hereAt !== theirsAt ? hereAt < theirsAt : canon(here) <= canon(theirs)
  return hereFirst ? { base, a: here, b: theirs } : { base, a: theirs, b: here }
}

export const same = (a: unknown, b: unknown): boolean => a === b || canon(a) === canon(b)

const says = (value: unknown): boolean => value !== null && value !== undefined && value !== ''

/**
 * One field. The side that changed it has it; where both did, one that says something stands before
 * one that is empty, and else the later one. `lost`: what the older one said there is not in it.
 */
export function pick<T>(base: T | undefined, a: T, b: T): { value: T; lost: boolean } {
  if (same(a, b) || (base !== undefined && same(a, base))) return { value: b, lost: false }
  if (base !== undefined && same(b, base)) return { value: a, lost: false }
  if (!says(b)) return { value: a, lost: false }
  return { value: b, lost: says(a) }
}

/** An object, field by field: also the fields a newer version of the app put there. `lost`: the fields where the older one's said something else. */
export function pickEach<T extends object>(base: T | null | undefined, a: T, b: T, lost?: (field: string) => void): T {
  const out: Record<string, unknown> = {}
  const [was, one, two] = [base, a, b] as Array<Record<string, unknown> | null | undefined>
  for (const field of new Set([...Object.keys(b), ...Object.keys(a)])) {
    // A field that is not there says so: with a base it was taken away, or never put there.
    const found = pick(was ? (was[field] ?? null) : undefined, one![field] ?? null, two![field] ?? null)
    if (found.lost) lost?.(field)
    if (found.value !== null || (one![field] === null && two![field] === null) || (field in one! && field in two!)) out[field] = found.value
  }
  return out as T
}

/**
 * A list whose things have a name of their own. One that a side took out, and the other did not
 * change, is out; one that was changed there stays. In the order of the side that changed the order,
 * else of the later one; what that one lacks comes after the neighbour it had.
 */
export function mergeKeyed<T>(base: readonly T[] | null | undefined, a: readonly T[], b: readonly T[], keyOf: (item: T) => string, mergeItem: (base: T | undefined, a: T, b: T) => T): T[] {
  const byKey = (list: readonly T[]): Map<string, T> => {
    const map = new Map<string, T>()
    for (const item of list) if (!map.has(keyOf(item))) map.set(keyOf(item), item)
    return map
  }
  const [was, one, two] = [byKey(base ?? []), byKey(a), byKey(b)]
  const kept = new Map<string, T>()
  for (const [key, item] of one) {
    const other = two.get(key)
    const before = was.get(key)
    if (other !== undefined) kept.set(key, mergeItem(before, item, other))
    else if (before === undefined || !same(before, item)) kept.set(key, item)
  }
  for (const [key, item] of two) {
    const before = was.get(key)
    if (!one.has(key) && (before === undefined || !same(before, item))) kept.set(key, item)
  }
  const inAll = (list: Map<string, T>): string => [...list.keys()].filter((key) => was.has(key) && one.has(key) && two.has(key)).join('\n')
  const onlyOneMoved = base != null && inAll(two) === inAll(was) && inAll(one) !== inAll(was)
  return orderedLike([...(onlyOneMoved ? one : two).keys()], [...(onlyOneMoved ? two : one).keys()], kept).map((key) => kept.get(key)!)
}

/** The kept names in the order of `lead`; what only `other` has goes after the neighbour it has there. */
function orderedLike(lead: string[], other: string[], kept: ReadonlyMap<string, unknown>): string[] {
  const out = lead.filter((key) => kept.has(key))
  const placed = new Set(out)
  let after = -1
  for (const key of other) {
    if (placed.has(key)) after = out.indexOf(key)
    else if (kept.has(key)) {
      out.splice(++after, 0, key)
      placed.add(key)
    }
  }
  return out
}

/** A list of names: what either has, but for what one of them took out. */
export const mergeSet = (base: readonly string[] | null | undefined, a: readonly string[], b: readonly string[]): string[] => mergeKeyed(base, a, b, (item) => item, (_base, _a, item) => item)
