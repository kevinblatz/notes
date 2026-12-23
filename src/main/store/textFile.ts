/**
 * Writing a text file the user asked for (the journal's CSV export) to a place they chose.
 * No Electron imports: the save dialog is the caller's business, this is only the file.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { renameRetrying } from './rename'

/** The most text one export may hold, in bytes once written. */
export const MAX_TEXT_FILE_BYTES = 50 * 1024 * 1024

/** Windows keeps these names for devices, with or without an extension. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/**
 * A file name that is safe to offer in a save dialog: no folders, none of the characters
 * Windows refuses, a sensible length, and always the given extension. The window suggests a
 * name; it never chooses a path.
 */
export function safeFileName(suggested: string, extension: string, fallback: string): string {
  const ending = new RegExp(`\\.${extension}$`, 'i')
  const base = suggested
    .replace(ending, '')
    // Path separators, the characters Windows refuses, and control characters.
    .replace(/[\\/:*?"<>|\p{C}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    // Windows drops trailing dots and spaces, so they must not be relied on.
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 100)
    .trim()
  return `${base && !RESERVED.test(base) ? base : fallback}.${extension}`
}

/**
 * Write beside the destination and rename at the end, so an interrupted export never leaves
 * something that looks like a complete file.
 */
export function writeTextFile(destPath: string, text: string): void {
  if (Buffer.byteLength(text, 'utf8') > MAX_TEXT_FILE_BYTES) throw new Error(`The file would be larger than ${MAX_TEXT_FILE_BYTES / 1024 / 1024} MB.`)
  mkdirSync(dirname(destPath), { recursive: true })
  const partial = `${destPath}.partial`
  try {
    writeFileSync(partial, text, { encoding: 'utf8', flush: true })
    renameRetrying(partial, destPath)
  } catch (error) {
    rmSync(partial, { force: true })
    throw error
  }
}
