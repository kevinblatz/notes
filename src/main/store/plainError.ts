/**
 * What went wrong with a file, in words he can act on, for the usual reasons: a full disk, a file
 * another program holds, a folder that may not be written, a damaged notes file. Windows, Node and
 * SQLite each say it their own way ("ENOSPC: no space left on device, write", "database or disk is
 * full", "disk I/O error"); every message he can meet goes through here.
 */
import { systemName } from '@shared/platform'

export const DISK_FULL = 'The disk is full.'
export const NOTES_DAMAGED = 'Your notes file is damaged. Quit Trading Notes and start it again: it puts back the newest good copy.'

interface Failure {
  code?: string
  /** SQLite's own number; the low byte is the kind (sqlite.org/rescode.html). */
  errcode?: number
}

/** Null when it is none of the usual reasons. */
export function plainReason(error: unknown): string | null {
  const { code, errcode } = (typeof error === 'object' && error !== null ? error : {}) as Failure
  const text = error instanceof Error ? error.message : String(error)
  const kind = typeof errcode === 'number' ? errcode & 0xff : null
  if (code === 'ENOSPC' || code === 'EDQUOT' || kind === 13 || /ENOSPC|disk is full/.test(text)) return DISK_FULL
  if (code === 'EBUSY' || kind === 5 || kind === 6 || /EBUSY|database (?:table )?is locked/.test(text)) return 'Another program is using a file in the notes folder.'
  if (kind === 11 || kind === 26 || /disk image is malformed|file is not a database/.test(text)) return NOTES_DAMAGED
  if (code === 'EROFS' || kind === 8 || /EROFS|readonly database/.test(text)) return 'The folder is on a drive that cannot be written to.'
  if (code === 'EACCES' || code === 'EPERM' || kind === 3 || /EACCES|EPERM/.test(text)) return `${systemName(process.platform)} did not allow it in that folder.`
  if (code === 'EIO' || kind === 10 || /\bEIO\b|disk I\/O error/.test(text)) return 'The drive could not be read or written.'
  if (code === 'ENOENT' || kind === 14 || /ENOENT|unable to open database file/.test(text)) return 'The folder or the file is not there any more.'
  return null
}

/** In plain words when there are any, else as it came. */
export const plainError = (error: unknown): string => plainReason(error) ?? (error instanceof Error ? error.message : String(error))

/**
 * What the window shows of an error: the usual ones in plain words, any other as it came. `safe`: a
 * note, which stays open when it cannot be stored and is tried again by itself: said with it.
 */
export function said(error: unknown, safe: boolean): unknown {
  const reason = plainReason(error)
  if (reason === null) return error
  return new Error(reason === DISK_FULL && safe ? `${reason} Your words are still here; they save by themselves once there is room.` : reason)
}
