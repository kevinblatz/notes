/** The Mac's differences (shared/platform.ts), and that there are none anywhere else. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { formatAccelerator } from '@shared/accelerator'
import { appMenu, macKeys, SCREEN_NOT_ALLOWED, systemName, type MenuRow } from '@shared/platform'
import { captureChart } from '../../src/main/snapshot'

vi.mock('electron', () => ({}))

const nothing = { show: () => undefined, hide: () => undefined, minimize: () => undefined, quit: () => undefined, edit: () => undefined }

describe('keys, as a Mac names them', () => {
  it.each([
    ['Bold (Ctrl+B)', 'Bold (⌘B)'],
    ['Ctrl+Shift+O', '⇧⌘O'],
    ['Done, or Ctrl + Enter, puts it in your note', 'Done, or ⌘↵, puts it in your note'],
    ['Undo (Ctrl+Z) and redo (Ctrl+Y)', 'Undo (⌘Z) and redo (⇧⌘Z)'],
    ['Ctrl+Shift+Minus, Ctrl+Shift+Plus', '⇧⌘-, ⇧⌘+'],
    ['Ctrl ↵', '⌘↵'],
    ['Move up (Alt+↑)', 'Move up (⌥↑)'],
    ['Nothing to turn', 'Nothing to turn']
  ])('%s', (text, mac) => expect(macKeys(text)).toBe(mac))

  it('knows every key the window names', () => {
    const files = (folder: string): string[] => readdirSync(folder).flatMap((name) => (statSync(join(folder, name)).isDirectory() ? files(join(folder, name)) : /\.tsx?$/.test(name) ? [join(folder, name)] : []))
    const named = files('src/renderer/src').flatMap((file) => readFileSync(file, 'utf8').match(/Ctrl ?\+ ?(?:Shift ?\+ ?)?[A-Z][a-z]*|Ctrl ↵/g) ?? [])
      // The first is only in a line for Windows, the second only in comments.
      .filter((keys) => keys !== 'Ctrl+Alt' && keys !== 'Ctrl+Backspace')
    expect(named.length).toBeGreaterThan(20)
    expect([...new Set(named.map(macKeys))].filter((line) => line.includes('Ctrl'))).toEqual([])
  })

  it('a hotkey is written with the signs of its own menus there, and as before here', () => {
    expect(formatAccelerator('Control+Alt+N', true)).toBe('⌃⌥N')
    expect(formatAccelerator('`', true)).toBe('`')
    expect(formatAccelerator('Control+Alt+N')).toBe('Ctrl + Alt + N')
  })
})

describe('the menu bar', () => {
  const rows = (menu: MenuRow[]): MenuRow[] => menu.flatMap((row) => [row, ...rows(row.submenu ?? [])])

  it('is there on a Mac only: Windows and Linux have none, as before', () => {
    expect(appMenu('win32', 'Trading Notes', nothing)).toBeNull()
    expect(appMenu('linux', 'Trading Notes', nothing)).toBeNull()
  })

  it('has what a Mac needs, each once, and nothing that loads the page again or opens the developer tools', () => {
    const menu = appMenu('darwin', 'Trading Notes', nothing)!
    expect(menu.map((entry) => [entry.label, (entry.submenu ?? []).filter((row) => row.type !== 'separator').map((row) => row.label ?? row.role)])).toEqual([
      ['Trading Notes', ['About Trading Notes', 'Hide Trading Notes', 'hideOthers', 'Quit Trading Notes']],
      ['Edit', ['Undo', 'Redo', 'cut', 'copy', 'paste', 'Paste as Plain Text', 'selectAll']],
      ['Window', ['Minimize', 'Hide Notes', 'Show Notes']]
    ])
    const keys = rows(menu).flatMap((row) => row.accelerator ?? [])
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('⌘Q is the app’s own Quit, ⌘W hides, and Undo and Redo go to the page', () => {
    const done: string[] = []
    const say = (what: string) => () => void done.push(what)
    const menu = rows(appMenu('darwin', 'Trading Notes', { show: say('show'), hide: say('hide'), minimize: say('minimize'), quit: say('quit'), edit: (command) => void done.push(command) })!)
    for (const key of ['Command+Q', 'Command+W', 'Command+M', 'Command+Z', 'Shift+Command+Z']) menu.find((row) => row.accelerator === key)!.click!()
    expect(done).toEqual(['quit', 'hide', 'minimize', 'undo', 'redo'])
  })
})

it('a snapshot the Mac has not allowed says where to allow it, asks macOS once, and keeps no picture', async () => {
  const asked: unknown[] = []
  const getSources = async (options: unknown): Promise<never[]> => (asked.push(options), [])
  const context = { getSources, displays: [], cursorDisplay: {} as never, docked: null, ownTitle: 'Trading Notes', readGeometry: () => ({ ok: false as const, reason: '' }) }
  expect(await captureChart({ ...context, allowed: false })).toEqual({ ok: false, message: SCREEN_NOT_ALLOWED })
  expect(asked).toHaveLength(1)
  expect(await captureChart(context)).not.toMatchObject({ message: SCREEN_NOT_ALLOWED })
})

it('who says no is named by its own name, and is Windows wherever it was', () => {
  expect(['darwin', 'win32', 'linux'].map(systemName)).toEqual(['macOS', 'Windows', 'Windows'])
})
