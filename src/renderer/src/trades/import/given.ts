/**
 * Files he gave by hand (a drop on the Trades tab, the file picker): read as text and handed to
 * the review sheet. A file already under review is not added twice; files given while the sheet
 * is open join the same review (the second page of an export, dropped onto the first).
 */
import { toast } from '../../state/actions'
import { cleanMessage } from '../../state/saver'
import { openImport } from '../actions'
import { getTrades, type ImportFile } from '../store'
import { rememberKey } from './downloads'
import { MAX_FILE_BYTES } from './flow'
import { fileKey } from './offers'

/** Files too large to be an export: not read at all, and said so on the sheet. */
const oversize = new WeakSet<ImportFile>()

export const isOversize = (file: ImportFile): boolean => oversize.has(file)

/** Whether a dropped file is one for the import: anything that is not a picture (a picture goes onto an entry, as before). */
export function isImportFile(file: File): boolean {
  return !file.type.startsWith('image/')
}

/** Read the files and open the review with them (added to the ones it already holds). */
export async function giveFiles(list: readonly File[]): Promise<void> {
  if (list.length === 0) return
  const read: ImportFile[] = []
  for (const file of list) {
    try {
      const given: ImportFile = file.size > MAX_FILE_BYTES ? { name: file.name, text: '' } : { name: file.name, text: await file.text() }
      if (file.size > MAX_FILE_BYTES) oversize.add(given)
      // The same file in Downloads is not offered once this one is imported.
      rememberKey(given, fileKey({ name: file.name, size: file.size, modifiedAt: file.lastModified }))
      read.push(given)
    } catch (error) {
      toast(`${file.name} could not be read. ${cleanMessage(error)}`, { kind: 'error', duration: 9000 })
    }
  }
  if (read.length === 0) return
  const held = getTrades().importing?.files ?? []
  const fresh = read.filter((file) => !held.some((other) => other.name === file.name && other.text === file.text))
  openImport([...held, ...fresh])
}
