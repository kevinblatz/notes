/**
 * Optional "start with Windows". Off unless he turns it on. Windows is asked what is true, for he
 * can switch it off there too (Task Manager, Settings > Apps > Startup) or take the entry out; it
 * then stays that way until he turns it on here again.
 */
import { existsSync, statSync } from 'node:fs'
import { app } from 'electron'
import type { Startup } from '@shared/types'

export const AUTOSTART_ARG = '--autostart'

/** The program Windows starts. A portable build unpacks itself to a temp folder; the file he keeps is named here. */
const program = (): string => process.env.PORTABLE_EXECUTABLE_FILE || process.execPath

/** The copy of the app that was entered last, kept in the notes file. */
export interface EnteredCopy {
  get: () => string | null
  set: (copy: string) => void
}

/**
 * This copy: when its file was put there, and where. Installed again it is another one. Not by the date it
 * was created: a file that takes the place of another within 15 seconds, as in an update, gets the old one's
 * from Windows.
 */
const thisCopy = (): string => `${Math.round(statSync(program()).ctimeMs)} ${program()}`
const fileOf = (copy: string): string => copy.slice(copy.indexOf(' ') + 1)

export function autostartSupported(): boolean {
  return app.isPackaged && (process.platform === 'win32' || process.platform === 'darwin')
}

export function applyAutostart(enabled: boolean, entered: EnteredCopy): void {
  if (!autostartSupported()) return
  // Turned on here, it is also no longer switched off in Task Manager.
  app.setLoginItemSettings({ openAtLogin: enabled, path: program(), args: [AUTOSTART_ARG] })
  if (enabled) entered.set(thisCopy())
}

export function startupState(): Startup {
  if (!autostartSupported()) return 'off'
  const { openAtLogin, executableWillLaunchAtLogin } = app.getLoginItemSettings({ path: program(), args: [AUTOSTART_ARG] })
  if (!openAtLogin) return 'off'
  return process.platform === 'win32' && !executableWillLaunchAtLogin ? 'switched-off' : 'on'
}

/**
 * At the start, when he has it on. The entry follows the app to another folder and comes back with
 * a new installation. One he took out himself is not put back: false, and the switch is off then.
 */
export function followAutostart(entered: EnteredCopy): boolean {
  if (!autostartSupported()) return true
  const last = entered.get()
  if (startupState() !== 'off') {
    if (last !== thisCopy()) entered.set(thisCopy())
    return true
  }
  if (last === thisCopy()) return false
  // Another copy that is still there (the installed one, and this is the portable): the entry is that one's.
  if (last === null || fileOf(last) === program() || !existsSync(fileOf(last))) applyAutostart(true, entered)
  return true
}
