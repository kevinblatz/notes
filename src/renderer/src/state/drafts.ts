/**
 * What he typed or drew that has no note and no trade of its own yet: the day's box before it is
 * placed, the quick note strip before Enter, the strokes on an open drawing sheet. It is kept in
 * the notes file under a name of its own, about as fast as an open note is saved, so a crash, a
 * kill or a power cut costs the last second and never the box.
 *
 * `draft(key)` answers from the window, at once; the writing goes on behind it and is tried again
 * when it fails. Nothing here shows anywhere: the box the draft belongs to reads it when it opens.
 */
import { api } from '../lib/api'
import { registerFlusher, reportUnsavedFrom } from './actions'
import { DEBOUNCE_MS, MAX_WAIT_MS, RETRY_DELAYS } from './saver'

const kept = new Map<string, string>()
/** Changed since they were last written. */
const waiting = new Set<string>()
let since: number | null = null
let timer: number | null = null
let running: Promise<boolean> | null = null
let failures = 0
let known = false

/** What the last run left, from the first snapshot. Later ones say nothing new: the window holds the newest. */
export function receiveDrafts(stored: Record<string, string>): void {
  if (known) return
  known = true
  for (const [key, text] of Object.entries(stored)) if (!kept.has(key)) kept.set(key, text)
  registerFlusher(flushDrafts)
}

export const draft = (key: string): string | null => kept.get(key) ?? null

/** Null (or nothing in it) forgets it. */
export function keepDraft(key: string, text: string | null): void {
  const next = text === '' ? null : text
  if (next === draft(key)) return
  if (next === null) kept.delete(key)
  else kept.set(key, next)
  waiting.add(key)
  const now = Date.now()
  since ??= now
  schedule(Math.max(0, Math.min(DEBOUNCE_MS, since + MAX_WAIT_MS - now)))
  reportUnsavedFrom('drafts', true)
}

function schedule(ms: number): void {
  if (timer !== null) window.clearTimeout(timer)
  timer = window.setTimeout(() => void flushDrafts(), ms)
}

/** Write what is waiting, now. Resolves false when something could not be written; it stays waiting. */
export function flushDrafts(): Promise<boolean> {
  if (timer !== null) window.clearTimeout(timer)
  timer = null
  running ??= write().finally(() => {
    running = null
  })
  return running
}

async function write(): Promise<boolean> {
  while (waiting.size > 0) {
    since = null
    const [key] = waiting as Set<string>
    const text = draft(key!)
    try {
      await api.saveDraft(key!, text)
      failures = 0
      if (draft(key!) === text) waiting.delete(key!)
    } catch {
      schedule(RETRY_DELAYS[Math.min(failures, RETRY_DELAYS.length - 1)]!)
      failures++
      return false
    }
  }
  reportUnsavedFrom('drafts', false)
  return true
}
