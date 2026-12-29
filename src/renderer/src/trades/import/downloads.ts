/**
 * The copier's exports waiting in Downloads (IMPORT.md 5.1), as the window holds them. The main
 * process is asked once each time the Trades tab comes to the front or the window gets the focus
 * with Trades in front (TradesRoot calls `lookInDownloads` from those events): never on a timer.
 * What comes back are ids, names, sizes and times; a file's text is read by its id only when he
 * says Import.
 *
 * A file imported or answered "Not now" is remembered in the journal's config
 * (importing.dismissed) and not offered again.
 */
import { create } from 'zustand'
import type { ImportFileInfo } from '@shared/ipc'
import { api } from '../../lib/api'
import { announce, toast } from '../../state/actions'
import { cleanMessage } from '../../state/saver'
import { appNow } from '../../state/store'
import { openImport, saveConfig } from '../actions'
import { getTrades, useTrades, type ImportFile } from '../store'
import { withDismissed } from './flow'
import { fileKey, offersOf } from './offers'

interface DownloadsState {
  /** What the last look found, newest first. */
  found: ImportFileInfo[]
  /** When that look was (the app's clock): "2 min ago" is told from here, and stays as told until the next look. */
  at: number
}

export const useDownloads = create<DownloadsState>(() => ({ found: [], at: 0 }))

let looking = false

/** Ask the main process once what is in Downloads now. A look already under way is not repeated. */
export async function lookInDownloads(): Promise<void> {
  if (looking) return
  looking = true
  try {
    const found = await api.listImportFiles()
    const before = useDownloads.getState().found
    const same = found.length === before.length && found.every((file, index) => file.id === before[index]!.id)
    // Nothing there, as before: nothing is redrawn. The same files: only "2 min ago" is told again, as of this look.
    if (same && found.length === 0) return
    useDownloads.setState({ found: same ? before : found, at: appNow() })
  } catch {
    // The folder could not be read: nothing is offered, and nothing is said about it.
  } finally {
    looking = false
  }
}

/** The files to offer: what was found, less what he already imported or dismissed. */
export function useOffers(): ImportFileInfo[] {
  const found = useDownloads((s) => s.found)
  const dismissed = useTrades((s) => s.config.importing?.dismissed)
  return found.length === 0 ? found : offersOf(found, dismissed ?? [])
}

/** Which Downloads file a file handed to the sheet is ("name|size|mtime"), when it is one. */
const keys = new WeakMap<ImportFile, string>()

export function rememberKey(file: ImportFile, key: string): void {
  keys.set(file, key)
}

/** The Downloads keys of the files a review was made from: remembered once the import is done. */
export function keysOf(files: readonly ImportFile[]): string[] {
  return files.map((file) => keys.get(file) ?? '').filter(Boolean)
}

/** "Import" on the line: the offered files are read by their ids and handed to the review sheet. */
export async function importOffers(offers: readonly ImportFileInfo[]): Promise<void> {
  const files: ImportFile[] = []
  try {
    for (const offer of offers) {
      const read = await api.readImportFile(offer.id)
      if (!read) continue
      const file: ImportFile = { name: read.name, text: read.text }
      rememberKey(file, fileKey(offer))
      files.push(file)
    }
  } catch (error) {
    toast(`That file could not be read. ${cleanMessage(error)}`, { kind: 'error', duration: 9000 })
    return
  }
  if (files.length === 0) {
    // Moved or deleted since the look: look again, so the line goes.
    toast('That file is no longer in Downloads.')
    void lookInDownloads()
    return
  }
  openImport([...(getTrades().importing?.files ?? []), ...files])
}

/** "Not now": these files are not offered again. */
export function dismissOffers(offers: readonly ImportFileInfo[]): void {
  void saveConfig((config) => withDismissed(config, offers.map(fileKey)))
  announce('Not offered again.')
}
