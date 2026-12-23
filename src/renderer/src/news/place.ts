/**
 * Where he was on the News tab: the story he had open, what he was looking for, the folds he
 * opened. The page is taken down while another tab is in front, so this is held beside it for as
 * long as the app runs: he can write a note in the middle of a story and come back to it.
 */
import { useCallback, useState } from 'react'

const kept = new Map<string, unknown>()

/** Like useState, and what it holds is there again when the page is. `key` names it. */
export function useKept<T>(key: string, initial: T): [T, (next: T | ((before: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : initial))
  const set = useCallback(
    (next: T | ((before: T) => T)): void =>
      setValue((before) => {
        const after = typeof next === 'function' ? (next as (before: T) => T)(before) : next
        kept.set(key, after)
        return after
      }),
    [key]
  )
  return [value, set]
}
