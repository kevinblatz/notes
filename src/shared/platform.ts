/**
 * What is different on the Mac, in one place. Each of these takes the platform as a value
 * (process.platform in the app, lib/platform.ts in the window), and leaves everything as it is
 * anywhere but on a Mac.
 */
import type { MainEvents } from './types'

export const isMac = (platform: string): boolean => platform === 'darwin'

/** Who says no when a file or a key cannot be had. */
export const systemName = (platform: string): string => (isMac(platform) ? 'macOS' : 'Windows')

/** A program as macOS lists it: `lsappinfo info` of the one in front. Null when it does not say. */
export function programIn(text: string): { pid: number; id: string } | null {
  const pid = /\bpid"?\s*=\s*(\d+)/i.exec(text)?.[1]
  const id = /(?:bundleID|CFBundleIdentifier)"?\s*=\s*"([\w.-]+)"/i.exec(text)?.[1]
  return pid && id ? { pid: Number(pid), id } : null
}

/**
 * Whether the program he was in has to be asked for by name, now that the notes are gone: only when macOS put this app
 * or the Finder in front, which it does when it knows no better. Another program there is one he went to himself.
 */
export const mustAskFor = (wanted: string | null, front: { pid: number; id: string } | null, own: number): boolean =>
  wanted !== null && front !== null && front.id !== wanted && (front.pid === own || front.id === 'com.apple.finder')

const KEY_SIGNS: Record<string, string> = { Minus: '-', Plus: '+', Enter: '↵' }

/** The keys named in a line he reads, as a Mac names them: "Bold (Ctrl+B)" is "Bold (⌘B)". */
export function macKeys(text: string): string {
  return text
    .replace(/Ctrl ?\+ ?Y\b/g, '⇧⌘Z')
    .replace(/Ctrl ?\+ ?(Shift ?\+ ?)?(Minus|Plus|Enter|[A-Z0-9]\b|,)/g, (_all, shift: string | undefined, key: string) => `${shift ? '⇧' : ''}⌘${KEY_SIGNS[key] ?? key}`)
    .replace(/Ctrl (?=↵)/g, '⌘')
    .replace(/Alt ?\+ ?(?=[←→↑↓])/g, '⌥')
}

/** What the Mac's snapshot says while Screen Recording is not switched on for the app. */
export const SCREEN_NOT_ALLOWED = 'Your Mac has to allow snapshots first: System Settings, Privacy & Security, Screen Recording. Turn on Trading Notes there, then quit it and open it again.'

/** What a choice in the Mac's menu bar does. */
export interface MacMenuActions {
  show: () => void
  hide: () => void
  minimize: () => void
  quit: () => void
  /** Undo and Redo go through the page: the app has an undo of its own on every page (lib/menuUndo.ts). */
  edit: (command: MainEvents['menu-edit']['command']) => void
}

export interface MenuRow {
  label?: string
  role?: 'about' | 'hide' | 'hideOthers' | 'cut' | 'copy' | 'paste' | 'pasteAndMatchStyle' | 'selectAll'
  type?: 'separator'
  accelerator?: string
  click?: () => void
  submenu?: MenuRow[]
}

/**
 * The menu bar on the Mac. Without an Edit menu ⌘C and ⌘V do nothing there, and Electron's own menu
 * can load the page again and open the developer tools: neither is here. Null anywhere else.
 */
export function appMenu(platform: string, name: string, act: MacMenuActions): MenuRow[] | null {
  if (!isMac(platform)) return null
  const line: MenuRow = { type: 'separator' }
  return [
    {
      label: name,
      submenu: [
        { role: 'about', label: `About ${name}` },
        line,
        { role: 'hide', label: `Hide ${name}` },
        { role: 'hideOthers' },
        line,
        { label: `Quit ${name}`, accelerator: 'Command+Q', click: act.quit }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'Command+Z', click: () => act.edit('undo') },
        { label: 'Redo', accelerator: 'Shift+Command+Z', click: () => act.edit('redo') },
        line,
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle', label: 'Paste as Plain Text', accelerator: 'Shift+Command+V' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { label: 'Minimize', accelerator: 'Command+M', click: act.minimize },
        { label: 'Hide Notes', accelerator: 'Command+W', click: act.hide },
        { label: 'Show Notes', click: act.show }
      ]
    }
  ]
}
