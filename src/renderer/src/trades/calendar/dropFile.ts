/**
 * A platform's file dropped on the calendar or on a day page (DAY.md 5.2): its text is read and
 * handed to the import sheet (the import package's; the shell's `openImport` opens it).
 */
import type { DragEvent as ReactDragEvent } from 'react'
import { openImport } from '../actions'

const isCsv = (file: { name: string; type: string }): boolean => /\.csv$/i.test(file.name) || file.type === 'text/csv'

/** True while something dragged over may be a file that is not a picture (names are not known until the drop). */
export function mayBeExport(event: ReactDragEvent): boolean {
  const items = [...event.dataTransfer.items]
  return items.some((item) => item.kind === 'file' && !item.type.startsWith('image/'))
}

/** Takes the dropped .csv files. Returns false when there are none (the drop is someone else's). */
export function takeExportDrop(event: ReactDragEvent): boolean {
  const files = [...event.dataTransfer.files].filter(isCsv)
  if (files.length === 0) return false
  event.preventDefault()
  event.stopPropagation()
  void Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() }))).then(
    (read) => openImport(read),
    () => undefined
  )
  return true
}
