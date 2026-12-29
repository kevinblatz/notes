/** "Start with Windows" says what is true, follows the app when it moves, and never comes back unasked. */
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Windows' own list: the command that is entered for the app, and whether Task Manager has it on. */
let entry: { path: string; args: string[]; enabled: boolean } | null = null
vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    setLoginItemSettings: ({ openAtLogin, path, args }: { openAtLogin: boolean; path: string; args: string[] }) => void (entry = openAtLogin ? { path, args, enabled: true } : null),
    getLoginItemSettings: ({ path, args }: { path: string; args: string[] }) => ({
      openAtLogin: entry !== null && entry.path === path && entry.args.join() === args.join(),
      executableWillLaunchAtLogin: entry !== null && entry.path === path && entry.enabled
    })
  }
}))

const { applyAutostart, followAutostart, startupState } = await import('../../src/main/autostart')

let folder = ''
let kept: string | null = null
const entered = { get: () => kept, set: (copy: string) => void (kept = copy) }
/** The app runs from this file from now on. */
const runFrom = (name: string): string => (process.env.PORTABLE_EXECUTABLE_FILE = join(folder, name))
const platform = process.platform
const asOn = (name: string): void => void Object.defineProperty(process, 'platform', { value: name })

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'autostart-'))
  writeFileSync(runFrom('app.exe'), '')
  entry = kept = null
  asOn('win32')
})
afterEach(() => {
  delete process.env.PORTABLE_EXECUTABLE_FILE
  asOn(platform)
  rmSync(folder, { recursive: true, force: true })
})

describe('start with Windows', () => {
  it('is on once he turns it on, and off once he turns it off', () => {
    expect(startupState()).toBe('off')
    applyAutostart(true, entered)
    expect(startupState()).toBe('on')
    expect(entry!.args).toEqual(['--autostart'])
    applyAutostart(false, entered)
    expect(startupState()).toBe('off')
  })

  it('says so when he switched it off in Task Manager, leaves it that way, and turns it on again when he asks', () => {
    applyAutostart(true, entered)
    entry!.enabled = false
    expect(startupState()).toBe('switched-off')
    expect(followAutostart(entered)).toBe(true)
    expect(startupState()).toBe('switched-off')
    applyAutostart(true, entered)
    expect(startupState()).toBe('on')
  })

  it('does not put back an entry he took out himself: the switch is off then', () => {
    applyAutostart(true, entered)
    entry = null
    expect(followAutostart(entered)).toBe(false)
    expect(entry).toBeNull()
  })

  it('follows the app when its file was moved to another folder', () => {
    const before = process.env.PORTABLE_EXECUTABLE_FILE!
    applyAutostart(true, entered)
    renameSync(before, runFrom('moved.exe'))
    expect(followAutostart(entered)).toBe(true)
    expect(entry!.path).toBe(join(folder, 'moved.exe'))
    expect(followAutostart(entered)).toBe(true)
  })

  it('comes back with a new installation, whose uninstaller took the entry out', async () => {
    applyAutostart(true, entered)
    entry = null
    rmSync(process.env.PORTABLE_EXECUTABLE_FILE!)
    await new Promise((resolve) => setTimeout(resolve, 20))
    writeFileSync(process.env.PORTABLE_EXECUTABLE_FILE!, '')
    expect(followAutostart(entered)).toBe(true)
    expect(startupState()).toBe('on')
  })

  it('from an earlier version, which did not say what it had entered: as it was before', () => {
    expect(followAutostart(entered)).toBe(true)
    expect(startupState()).toBe('on')
    entry = null
    expect(followAutostart(entered)).toBe(false)
  })

  it('leaves the installed app entered when he tries the portable one', () => {
    applyAutostart(true, entered)
    const installed = entry!.path
    writeFileSync(runFrom('portable.exe'), '')
    expect(followAutostart(entered)).toBe(true)
    expect(entry!.path).toBe(installed)
    expect(startupState()).toBe('off')
  })
})
