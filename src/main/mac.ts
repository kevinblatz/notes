/**
 * The Mac's side of the window and the menu bar. Nothing here does anything on another system.
 *
 * The notes and the banner are panels there: the one kind of window that also shows over a program
 * that fills the screen, on every desktop, while the app keeps its icon in the Dock. A panel takes
 * the keyboard without bringing the app to the front, so hiding it gives the keyboard back to the
 * program he was in by itself. Only when the app is in front too (he came by the Dock) does it have
 * to step back.
 */
import { app, Menu, systemPreferences, type BrowserWindow, type BrowserWindowConstructorOptions, type MenuItemConstructorOptions } from 'electron'
import { appMenu, isMac, type MacMenuActions } from '@shared/platform'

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

/** The app steps back, and the program he was in is in front again; what else it shows (the banner) stays. */
export function handBack(): void {
  if (!app.isActive()) return
  app.once('did-resign-active', () => app.show())
  app.hide()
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
