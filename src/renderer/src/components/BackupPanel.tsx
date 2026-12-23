/**
 * Backup export and import. Import first shows what the chosen file contains, then asks how
 * to bring it in. Replacing the current collection is never the default and needs a second,
 * explicit confirmation. Above them one line for the copy made by itself every day (DailyCopy), below
 * them the copies made when the app was updated (UpgradeCopies).
 */
import { useEffect, useState } from 'react'
import type { ExportResult, ImportMode, ImportPreview, ImportResult } from '@shared/types'
import { api } from '../lib/api'
import { flushAll, reloadAfterImport, restoreNote, restoreTrashedEntry, whileRestoring } from '../state/actions'
import { takePageStore } from '../state/pageStore'
import { cleanMessage } from '../state/saver'
import { Sheet } from './Sheet'
import { DailyCopy, UpgradeCopies, useCopies } from './UpgradeCopies'

/** Shown when the note being written, or something in the trade journal, cannot be stored: a backup taken now would miss it. */
const UNSAVED_NOTE = 'What you were writing could not be saved yet, so nothing was done. Go back to it and try again first.'

/** The line that says what is going on is on screen, however far the panel is scrolled. */
const inView = (line: HTMLElement | null): void => line?.scrollIntoView({ block: 'nearest' })

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`
const megabytes = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

export function BackupPanel() {
  const [busy, setBusy] = useState<string | null>(null)
  const [exported, setExported] = useState<ExportResult | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [mode, setMode] = useState<ImportMode>('merge')
  const [confirmReplace, setConfirmReplace] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  // What a backup would bring is worked out beside the notes as they are: nothing comes in from his other computer meanwhile (state/sync.ts).
  const open = busy !== null || preview !== null
  useEffect(() => {
    document.documentElement.toggleAttribute('data-backup-open', open)
    return () => document.documentElement.removeAttribute('data-backup-open')
  }, [open])
  const copies = useCopies()

  const run = async (label: string, work: () => Promise<void>): Promise<void> => {
    setBusy(label)
    setError(null)
    try {
      await work()
    } catch (problem) {
      setError(cleanMessage(problem))
    } finally {
      setBusy(null)
    }
  }

  const doExport = (): Promise<void> =>
    run('Exporting…', async () => {
      if (!(await flushAll())) throw new Error(UNSAVED_NOTE)
      const outcome = await api.exportBackup()
      if (outcome.canceled) return
      // A new attempt replaces whatever the previous one reported.
      setExported(null)
      if (!outcome.ok) throw new Error(outcome.error ?? 'The backup could not be written.')
      setExported(outcome)
    })

  const chooseFile = (): Promise<void> =>
    run('Reading backup…', async () => {
      setResult(null)
      setBroughtBack(false)
      const inspected = await api.inspectBackup()
      if (!inspected) return
      if ('error' in inspected) throw new Error(inspected.error)
      setPreview(inspected)
      setMode('merge')
      setConfirmReplace(false)
    })

  const doImport = (): Promise<void> =>
    run(mode === 'replace' ? 'Restoring…' : 'Importing…', async () => {
      if (!preview) return
      if (!(await flushAll())) throw new Error(UNSAVED_NOTE)
      await whileRestoring(async () => {
        const outcome = await api.runImport(preview.token, mode)
        setPreview(null)
        if (!outcome.ok) throw new Error(outcome.error ?? 'The import did not complete.')
        try {
          await reloadAfterImport()
          if (outcome.page && !(await takePageStore(outcome.mode, outcome.page))) throw new Error('Your notes are in. Some of what Q remembers could not be read from the backup.')
        } finally {
          // Said once all of it is in: until then the panel cannot be closed.
          setResult(outcome)
        }
      })
    })

  const [broughtBack, setBroughtBack] = useState(false)
  const bringBack = ({ notes, entries }: ImportResult['inTrash']): Promise<void> =>
    run('Bringing them back…', async () => {
      for (const id of notes) await restoreNote(id)
      for (const id of entries) await restoreTrashedEntry(id)
      setBroughtBack(true)
    })

  const inTrash = result ? result.inTrash.notes.length + result.inTrash.entries.length : 0

  return (
    <Sheet title="Backup and import" testId="backup">
      <DailyCopy {...copies} />
      <section className="setting-section">
        <h2>Export</h2>
        <p className="setting-help">
          Writes one <code>.tnbackup</code> file with every note and every trade journal entry (including Trash), every screenshot at full resolution, your board arrangement, pins, journal setup, settings and what Q remembers. Replay videos, and prices saved with Q, are not in it. Keep it somewhere other than this computer.
        </p>
        <button type="button" className="primary-button" disabled={busy !== null} onClick={() => void doExport()} data-testid="export-backup">
          Export backup…
        </button>
        {exported?.ok ? (
          <p className="setting-success" role="status">
            Saved {plural(exported.noteCount ?? 0, 'note')} and {plural(exported.attachmentCount ?? 0, 'image')} ({megabytes(exported.byteSize ?? 0)}).{' '}
            <button type="button" className="link-button" onClick={() => exported.path && void api.showInFolder(exported.path)}>Show file</button>
          </p>
        ) : null}
        {exported?.ok && (exported.entryCount ?? 0) > 0 ? (
          <p className="setting-help" data-testid="export-journal">
            Your trade journal is in it too: {plural(exported.entryCount ?? 0, 'entry', 'entries')}.
          </p>
        ) : null}
        {exported?.ok && (exported.missingFiles ?? 0) > 0 ? (
          <p className="setting-warning" role="alert">
            {plural(exported.missingFiles ?? 0, 'image')} could not be included whole because {exported.missingFiles === 1 ? 'its file is' : 'their files are'} missing from the notes folder or damaged. The notes themselves are in the backup.
          </p>
        ) : null}
      </section>

      <section className="setting-section">
        <h2>Import</h2>
        {!preview ? (
          <>
            <p className="setting-help">Choose a backup file. You will see what it contains before anything changes.</p>
            <button type="button" className="small-button" disabled={busy !== null} onClick={() => void chooseFile()} data-testid="choose-backup">
              Choose backup file…
            </button>
          </>
        ) : (
          <div className="import-preview" data-testid="import-preview">
            <p className="setting-label">{preview.fileName}</p>
            <p className="setting-help">
              {preview.createdAt ? `Made ${new Date(preview.createdAt).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' })}. ` : ''}
              Contains {plural(preview.noteCount, 'note')}, {plural(preview.attachmentCount, 'image')} and {plural(preview.pinCount, 'pin')}
              {preview.trashedCount > 0 ? `, plus ${plural(preview.trashedCount, 'note')} in Trash` : ''}.
              {preview.entryCount + preview.trashedEntryCount > 0
                ? ` Its trade journal holds ${plural(preview.entryCount, 'entry', 'entries')}${preview.trashedEntryCount > 0 ? `, plus ${preview.trashedEntryCount} in Trash` : ''}.`
                : ''}
            </p>
            {preview.warnings.map((warning) => (
              <p key={warning} className="setting-warning">{warning}</p>
            ))}

            <div className="choice-list" role="radiogroup" aria-label="How to import">
              <label className={`choice${mode === 'merge' ? ' is-selected' : ''}`}>
                <input type="radio" name="import-mode" checked={mode === 'merge'} onChange={() => setMode('merge')} />
                <span>
                  <strong>Add to my notes</strong>
                  <span className="setting-help">
                    Keeps everything you have now ({plural(preview.currentNoteCount, 'note')}). Notes from the backup are added at the bottom of the board.
                    {preview.overlappingNotes > 0
                      ? ` ${plural(preview.overlappingNotes, 'note')} in the backup already ${preview.overlappingNotes === 1 ? 'exists' : 'exist'} here: what is here already is skipped, and where the wording differs the backup's version is added as a separate copy. Nothing you wrote is overwritten; a note's q switch keeps whichever setting you chose last.`
                      : ' Nothing you wrote is overwritten.'}
                    {preview.entryCount + preview.trashedEntryCount > 0 ? ' A trade or a day you already have is never added twice, and your own journal setup stays as it is.' : ''}
                  </span>
                </span>
              </label>
              <label className={`choice is-danger${mode === 'replace' ? ' is-selected' : ''}`}>
                <input type="radio" name="import-mode" checked={mode === 'replace'} onChange={() => setMode('replace')} data-testid="mode-replace" />
                <span>
                  <strong>Replace my notes with this backup</strong>
                  <span className="setting-help">
                    Removes your current {plural(preview.currentNoteCount, 'note')}, Trash, pins and arrangement, and restores exactly what the backup holds, including its settings. A safety backup of what you have now is saved automatically first.
                    {preview.currentEntryCount > 0 || preview.entryCount + preview.trashedEntryCount > 0
                      ? ` Your trade journal (${plural(preview.currentEntryCount, 'entry', 'entries')}) and its setup are replaced with the backup’s as well.`
                      : ''}
                  </span>
                </span>
              </label>
            </div>

            {mode === 'replace' ? (
              <label className="confirm-line">
                <input type="checkbox" checked={confirmReplace} onChange={(event) => setConfirmReplace(event.target.checked)} data-testid="confirm-replace" />
                I understand my current notes will be replaced.
              </label>
            ) : null}

            <div className="button-row">
              <button type="button" className={mode === 'replace' ? 'danger-button' : 'primary-button'} disabled={busy !== null || (mode === 'replace' && !confirmReplace)} onClick={() => void doImport()} data-testid="run-import">
                {mode === 'replace' ? 'Replace my notes' : 'Add to my notes'}
              </button>
              <button type="button" className="small-button" disabled={busy !== null} onClick={() => setPreview(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {result?.ok ? (
          <div className="setting-success" role="status" data-testid="import-result">
            {result.mode === 'replace' ? (
              <p>Restored {plural(result.added, 'note')} and {plural(result.attachmentsImported, 'image')} from the backup.</p>
            ) : (
              <p>
                Added {plural(result.added + result.copied, 'note')}
                {result.copied > 0 ? ` (${result.copied} as a separate copy because your version differs)` : ''}
                {result.skipped > 0 ? `, skipped ${result.skipped} you already have` : ''}, with {plural(result.attachmentsImported, 'new image')}.
              </p>
            )}
            {result.mode === 'replace' ? (
              result.entriesAdded > 0 ? <p>Your trade journal is the backup’s now: {plural(result.entriesAdded, 'entry', 'entries')}.</p> : null
            ) : result.entriesAdded + result.entriesSkipped > 0 ? (
              <p>
                Added {plural(result.entriesAdded, 'journal entry', 'journal entries')}
                {result.entriesSkipped > 0 ? `, skipped ${result.entriesSkipped} you already have` : ''}.
              </p>
            ) : null}
            {result.entriesCopied > 0 ? (
              <p data-testid="import-differs">
                {result.entriesCopied === 1 ? 'One of them says' : `${result.entriesCopied} of them say`} something else in the backup. Yours stayed as {result.entriesCopied === 1 ? 'it is' : 'they are'}; the backup’s version is in Trash.
              </p>
            ) : null}
            {inTrash > 0 ? (
              <p data-testid="import-in-trash">
                {broughtBack ? (
                  `Brought back ${inTrash} from your Trash.`
                ) : (
                  <>
                    {inTrash === 1 ? 'One of these is' : `${inTrash} of these are`} in your Trash.{' '}
                    <button type="button" className="link-button" disabled={busy !== null} onClick={() => void bringBack(result.inTrash)}>
                      {inTrash === 1 ? 'Bring it back' : 'Bring them back'}
                    </button>
                  </>
                )}
              </p>
            ) : null}
            {result.missingAttachments > 0 ? <p>{plural(result.missingAttachments, 'image')} could not be found in the backup; those notes show an empty placeholder.</p> : null}
            {result.safetyBackupPath ? (
              <p>
                Your previous notes were saved to a safety backup.{' '}
                <button type="button" className="link-button" onClick={() => void api.showInFolder(result.safetyBackupPath!)}>Show file</button>
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      {busy ? <p ref={inView} className="setting-help" role="status" data-testid="backup-busy">{busy}</p> : null}
      {error ? <p className="setting-warning" role="alert">{error}</p> : null}

      <UpgradeCopies {...copies} />
    </Sheet>
  )
}
