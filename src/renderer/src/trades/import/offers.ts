/**
 * The Downloads line's words and its bookkeeping (IMPORT.md 5.1), pure: which files are still
 * to be offered, how a file is remembered once dealt with, and how the line reads.
 */
import type { ImportFileInfo } from '@shared/ipc'

/** How a file in Downloads is remembered once imported or dismissed: its name, size and time ("name|size|mtime"). */
export function fileKey(file: { name: string; size: number; modifiedAt: number }): string {
  return `${file.name}|${file.size}|${Math.floor(file.modifiedAt)}`
}

/** The files not yet imported or dismissed. */
export function offersOf(found: readonly ImportFileInfo[], dismissed: readonly string[]): ImportFileInfo[] {
  const gone = new Set(dismissed)
  return found.filter((file) => !gone.has(fileKey(file)))
}

/** "just now", "2 min ago", "3 h ago", "yesterday", "2 days ago". */
export function agoText(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}
