/**
 * The Mac's side of the window and the menu bar. Nothing here does anything on another system.
 *
 * The notes and the banner are panels there: the one kind of window that also shows over a program
 * that fills the screen, on every desktop, while the app keeps its icon in the Dock. A panel takes
 * the keyboard without bringing the app to the front, so hiding it gives the keyboard back to the
 * program he was in by itself. When the app is in front too (he came by the Dock) it has to step
 * back, and where macOS then puts another program in front than the one he was in, that one is asked for.
 */
import { execFile, spawnSync } from 'node:child_process'
import { app, Menu, systemPreferences, type BrowserWindow, type BrowserWindowConstructorOptions, type MenuItemConstructorOptions } from 'electron'
import { appMenu, isMac, mustAskFor, programIn, type MacMenuActions } from '@shared/platform'

export const MAC = isMac(process.platform)

/** The desktop tests size the window for themselves; a build machine's screen can be smaller. */
export const MAC_WINDOW: BrowserWindowConstructorOptions = MAC ? { type: 'panel', enableLargerThanScreen: process.env.TRADING_NOTES_TEST === '1' } : {}

/** Without the last word macOS would take the icon out of the Dock. */
export function onEveryDesktop(win: BrowserWindow): void {
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
}

/** ⌘H put the whole app away: its windows can be shown again. */
export function unhide(): void {
  if (app.isHidden()) app.show()
}

/** The program in front, as macOS has it (some 20 ms). */
const inFront = (): ReturnType<typeof programIn> => programIn(spawnSync('/bin/sh', ['-c', 'lsappinfo info "$(lsappinfo front)"'], { encoding: 'utf8', timeout: 500 }).stdout ?? '')

/** The program he was in when the notes came up; null when that was this app. */
let cameFrom: string | null = null
let turn = 0

/** Before the notes take the keyboard: which program he is in. */
export function noteProgram(): void {
  turn++
  const front = inFront()
  if (front) cameFrom = front.pid === process.pid ? null : front.id
}

/** The app steps back, and the program he was in is in front again; what else it shows (the banner) stays. */
export function handBack(): void {
  if (app.isActive()) {
    app.once('did-resign-active', () => app.show())
    app.hide()
  }
  // Looked at twice: macOS takes a moment to decide, and now and then it decides on the Finder.
  const now = ++turn
  for (const after of [120, 600]) {
    setTimeout(() => {
      if (now === turn && mustAskFor(cameFrom, inFront(), process.pid)) execFile('/usr/bin/open', ['-b', cameFrom!], () => {})
    }, after)
  }
}

/** The notes stay where they are and let go of the keyboard. (blur() would put them behind every other window.) */
export function letGo(win: BrowserWindow): void {
  win.blur()
  win.moveTop()
  handBack()
}

/** macOS shows no other program's windows until he has said so in System Settings. */
export const screenAllowed = (): boolean => !MAC || systemPreferences.getMediaAccessStatus('screen') === 'granted'

/** macOS starts the app without a word of who asked for it: this tells his login from his click. */
export const openedAtLogin = (): boolean => MAC && app.getLoginItemSettings().wasOpenedAtLogin

export function setAppMenu(act: MacMenuActions): void {
  const rows = appMenu(process.platform, app.getName(), act)
  if (rows) Menu.setApplicationMenu(Menu.buildFromTemplate(rows as MenuItemConstructorOptions[]))
}
