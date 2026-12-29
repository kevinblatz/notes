/**
 * The window's side of the upgrade copy (Settings → Backup and import): the copies there are,
 * what happened at this start, and a restore, which the app does at its next start (it restarts
 * for it). The copy and the restore themselves are in store/upgradeCopy.ts and run in index.ts
 * before the notes database opens.
 */
import { ipcMain, shell } from 'electron'
import { z } from 'zod'
import { type DailyState, UPGRADE_CHANNEL, type RestoreReport, type UpgradeResult, type UpgradeStatus } from '@shared/upgrade'
import { plainError } from './store/plainError'
import { cancelRestore, checkCopy, cloudKept, describeCopy, listCopies, requestRestore, type StartReport } from './store/upgradeCopy'
import type { WindowManager } from './windowManager'

const zName = z.string().max(200).regex(/^[A-Za-z0-9._-]+$/)

export interface UpgradeContext {
  profile: string
  version: string
  /** What prepareProfile did at this start. */
  report: StartReport
  /** The developer setting that allows OpenAI (qAi.ts `cloudAllowed`). */
  cloudAllowed: () => boolean
  /** Quit and start again (no new start under test). False when he chose to keep editing instead. */
  restart: () => Promise<boolean>
  now: () => number
  /** Pictures the notes use whose files are gone (store/upgradeCopy.ts countMissingPictures): said after a restore. */
  missingPictures: () => number
  /** Trades marked said only again at this start, after an older version saved them without the mark (store/db.ts restoreSaidMarks). */
  remarked: number
  /** At the first start with the rule that a typed trade is said only: how many he typed with no file behind them (store/db.ts noticeTypedSaid); 0 after. */
  typedSaid: number
  /** Second copies of a trade moved to Trash at this start (store/db.ts settleDoubled). */
  doubled: number
  /** What came of today's copy (store/dailyCopy.ts). */
  daily: () => DailyState
  /** The slips taken out of his dictionary at this start (store/library.ts forgetListedSlips); none after. */
  forgottenWords: readonly string[]
}

export function installUpgrade(windows: Pick<WindowManager, 'window' | 'isTrustedFrameUrl'>, context: UpgradeContext): void {
  let restoring = false
  // A restore done at this start: the pictures its notes miss are counted once, with the library open.
  let restore = context.report.restore
  let counted = false
  const restoreReport = (): RestoreReport | null => {
    if (restore?.ok && !counted) {
      counted = true
      try {
        restore = { ...restore, missingPictures: context.missingPictures() }
      } catch {
        // Only a count for the message.
      }
    }
    return restore
  }
  const handle = <T>(channel: string, fn: (payload: unknown) => T | Promise<T>): void => {
    ipcMain.handle(channel, async (event, payload: unknown) => {
      const frame = event.senderFrame
      if (!frame || frame !== event.sender.mainFrame || event.sender !== windows.window?.webContents || !windows.isTrustedFrameUrl(frame.url)) {
        throw new Error('Request refused.')
      }
      return fn(payload)
    })
  }

  handle(UPGRADE_CHANNEL.status, (): UpgradeStatus => ({
    version: context.version,
    copies: listCopies(context.profile).map(describeCopy),
    atStart: context.report.atStart,
    restore: restoreReport(),
    cloudKept: cloudKept(context.profile, context.cloudAllowed()),
    remarked: context.remarked,
    typedSaid: context.typedSaid,
    doubled: context.doubled,
    daily: context.daily(),
    forgottenWords: [...context.forgottenWords]
  }))

  handle(UPGRADE_CHANNEL.restore, async (payload): Promise<UpgradeResult> => {
    const name = zName.parse(payload)
    if (restoring) return { ok: false, error: 'A restore is already on its way.' }
    const copy = listCopies(context.profile).find((item) => item.name === name)
    if (!copy) return { ok: false, error: 'That copy is no longer in the backups folder.' }
    // A quick look now (every file there, at its size), so a broken copy is refused while the
    // window is still open. Every file's SHA-256 is checked again before anything is replaced.
    const problem = checkCopy(copy, false)
    if (problem) return { ok: false, error: `${problem} Nothing was changed.` }
    restoring = true
    try {
      requestRestore(context.profile, name, context.now())
      if (await context.restart()) return { ok: true }
      cancelRestore(context.profile)
      return { ok: false, error: 'What you were writing could not be saved, so nothing was restored.' }
    } catch (error) {
      cancelRestore(context.profile)
      return { ok: false, error: `The restore could not be started: ${plainError(error)}` }
    } finally {
      restoring = false
    }
  })

  handle(UPGRADE_CHANNEL.reveal, (payload) => {
    const name = zName.parse(payload)
    // Only a copy that is listed: the window never names a path.
    const copy = listCopies(context.profile).find((item) => item.name === name)
    if (copy) shell.showItemInFolder(copy.dir)
  })
}
