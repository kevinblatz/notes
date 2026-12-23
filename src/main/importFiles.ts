/**
 * The copier's exports waiting in the Downloads folder (IMPORT.md 5.1): the import offers them so
 * he does not have to find the file.
 *
 * Looked at only when the window asks (the Trades tab came to the front); nothing here watches
 * the folder or runs on a timer. A file counts when it is a `.csv` changed in the last two days,
 * at most 20 MB, and its first line is the header of an export the import knows: only that first
 * line is read while listing.
 *
 * The window never sees a path. It gets an id, the name, the size and the time of each file, and
 * reads one by its id; the paths stay in this map, so no other file can be read through here.
 * No Electron imports: the caller says which folder.
 */
import { randomUUID } from 'node:crypto'
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs'
import { join } from 'node:path'
import type { ImportFileInfo } from '@shared/ipc'
import { looksLikeExport } from '@shared/trades/import'

export const MAX_IMPORT_FILE_BYTES = 20 * 1024 * 1024
/** "Changed in the last two days". */
export const RECENT_MS = 2 * 24 * 60 * 60 * 1000
/** How many are offered at once (the newest), and how many `.csv` files of the folder are looked at for it. */
const MAX_OFFERED = 6
const MAX_LOOKED_AT = 300
/** Enough for the header line of any export; a longer first line is not one. */
const FIRST_LINE_BYTES = 4096

interface Held {
  path: string
  name: string
  size: number
  modifiedAt: number
}

/** The first line of a file, reading no more than its first 4 KB; null when it cannot be read. */
function firstLine(path: string): string | null {
  let handle: number | null = null
  try {
    handle = openSync(path, 'r')
    const buffer = Buffer.alloc(FIRST_LINE_BYTES)
    const read = readSync(handle, buffer, 0, FIRST_LINE_BYTES, 0)
    return buffer.subarray(0, read).toString('utf8').replace(/^﻿/, '').split(/\r\n|\n|\r/)[0] ?? ''
  } catch {
    return null
  } finally {
    if (handle !== null) closeSync(handle)
  }
}

export class ImportFiles {
  /** What the last listing offered, by id. Only these can be read. */
  private held = new Map<string, Held>()

  /** `folder`: where to look (null: nowhere). `now`: the app's clock. */
  constructor(
    private readonly folder: () => string | null,
    private readonly now: () => number
  ) {}

  /** The exports in the folder now, newest first. A file offered before keeps its id. */
  list(): ImportFileInfo[] {
    const folder = this.folder()
    const next = new Map<string, Held>()
    if (folder === null) {
      this.held = next
      return []
    }
    const since = this.now() - RECENT_MS
    const found: Held[] = []
    let names: string[]
    try {
      names = readdirSync(folder).filter((name) => /\.csv$/i.test(name))
    } catch {
      // No Downloads folder, or not readable: nothing to offer.
      this.held = next
      return []
    }
    for (const name of names.slice(0, MAX_LOOKED_AT)) {
      const path = join(folder, name)
      try {
        // lstat: a link is not followed, so nothing outside the folder is ever opened.
        const stat = lstatSync(path)
        if (!stat.isFile() || stat.size === 0 || stat.size > MAX_IMPORT_FILE_BYTES || stat.mtimeMs < since) continue
        found.push({ path, name, size: stat.size, modifiedAt: Math.floor(stat.mtimeMs) })
      } catch {
        // Gone between the listing and the look: skipped.
      }
    }
    found.sort((a, b) => b.modifiedAt - a.modifiedAt || (a.name < b.name ? -1 : 1))
    const offered: ImportFileInfo[] = []
    for (const file of found) {
      if (offered.length >= MAX_OFFERED) break
      const line = firstLine(file.path)
      if (line === null || !looksLikeExport(line)) continue
      const before = [...this.held].find(([, held]) => held.path === file.path && held.size === file.size && held.modifiedAt === file.modifiedAt)
      const id = before?.[0] ?? randomUUID()
      next.set(id, file)
      offered.push({ id, name: file.name, size: file.size, modifiedAt: file.modifiedAt })
    }
    this.held = next
    return offered
  }

  /** The text of a file the last listing offered; null when the id is not one of them, or the file is gone or no longer an export. */
  read(id: string): { name: string; text: string } | null {
    const file = this.held.get(id)
    if (!file) return null
    try {
      const stat = lstatSync(file.path)
      if (!stat.isFile() || stat.size > MAX_IMPORT_FILE_BYTES) return null
      const text = readFileSync(file.path, 'utf8')
      if (!looksLikeExport(text.replace(/^﻿/, '').slice(0, FIRST_LINE_BYTES))) return null
      return { name: file.name, text }
    } catch {
      return null
    }
  }
}
