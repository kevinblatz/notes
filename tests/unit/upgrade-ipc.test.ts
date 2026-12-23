/**
 * The window's side of the upgrade copy (src/main/upgrade.ts): what Settings is told, a restore
 * asked for (written down, then the app restarts; taken back when he keeps editing), and showing
 * a copy's folder. No Electron window: the IPC handlers are called directly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { doubledLine, UPGRADE_CHANNEL, type UpgradeStatus } from '@shared/upgrade'
import { installUpgrade, type UpgradeContext } from '../../src/main/upgrade'
import { backupDirOf, prepareProfile, RESTORE_REQUEST_FILE, type StartReport } from '../../src/main/store/upgradeCopy'
import { cleanupTempDirs, tempDir } from './helpers'
import { seedProfile, T0 } from './upgrade-seed'

type Listener = (event: unknown, input?: unknown) => Promise<unknown>
const mocks = vi.hoisted(() => ({ handlers: new Map<string, Listener>(), shown: [] as string[] }))
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, listener: Listener) => mocks.handlers.set(channel, listener) },
  shell: { showItemInFolder: (path: string) => mocks.shown.push(path) }
}))

const senderFrame = { url: 'file:///index.html' }
const event = { sender: { mainFrame: senderFrame }, senderFrame }
const stranger = { sender: { mainFrame: { url: 'https://example.com/' } }, senderFrame: { url: 'https://example.com/' } }
const call = (channel: string, input?: unknown, from: unknown = event): Promise<unknown> => mocks.handlers.get(channel)!(from, input)

let profile = ''
let report: StartReport
const restart = vi.fn<() => Promise<boolean>>()

function install(overrides: Partial<UpgradeContext> = {}): void {
  mocks.handlers.clear()
  installUpgrade(
    { window: { webContents: event.sender } as unknown as Electron.BrowserWindow, isTrustedFrameUrl: (url) => url === 'file:///index.html' },
    { profile, version: '0.9.0', report, cloudAllowed: () => false, restart, now: () => T0 + 1000, missingPictures: () => 0, remarked: 0, typedSaid: 0, doubled: 0, daily: () => ({ state: 'none' }), forgottenWords: [], ...overrides }
  )
}

beforeEach(() => {
  profile = tempDir()
  seedProfile(profile, '0.8.1')
  report = prepareProfile({ profile, version: '0.9.0', now: T0 })
  mocks.shown.length = 0
  restart.mockReset()
  install()
})
afterEach(cleanupTempDirs)

describe('what Settings is told', () => {
  it('the copies, what this start did, and the OpenAI setting kept unused', async () => {
    const status = (await call(UPGRADE_CHANNEL.status)) as UpgradeStatus
    expect(status).toMatchObject({ version: '0.9.0', atStart: report.atStart, restore: null, cloudKept: 'setting-and-key', remarked: 0, typedSaid: 0, forgottenWords: [] })
    expect(status.copies).toHaveLength(1)
    expect(status.copies[0]).toMatchObject({ name: (report.atStart as { name: string }).name, kind: 'upgrade', from: null, to: '0.9.0' })
    // With the developer setting on, the setting is in use, so nothing is said about it.
    install({ cloudAllowed: () => true })
    expect(((await call(UPGRADE_CHANNEL.status)) as UpgradeStatus).cloudKept).toBeNull()
  })

  it('after a restore: the pictures its notes miss, counted once the library is open', async () => {
    const missing = vi.fn(() => 2)
    install({ report: { atStart: { state: 'none' }, restore: { ok: true, name: 'upgrade-x', safety: 'before-restore-y', kept: [], missingPictures: 0 }, halfway: false }, missingPictures: missing })
    expect(((await call(UPGRADE_CHANNEL.status)) as UpgradeStatus).restore).toMatchObject({ ok: true, missingPictures: 2 })
    expect(((await call(UPGRADE_CHANNEL.status)) as UpgradeStatus).restore).toMatchObject({ ok: true, missingPictures: 2 })
    expect(missing).toHaveBeenCalledTimes(1)
  })

  it('how many trades this start marked said only again, after an older version saved them without the mark', async () => {
    install({ remarked: 2 })
    expect(((await call(UPGRADE_CHANNEL.status)) as UpgradeStatus).remarked).toBe(2)
  })

  it('at the first start with the rule, how many trades he typed have no file behind them, for its one notice', async () => {
    install({ typedSaid: 12 })
    expect(((await call(UPGRADE_CHANNEL.status)) as UpgradeStatus).typedSaid).toBe(12)
  })

  it('how many second copies of a trade this start moved to Trash, for its one line', async () => {
    install({ doubled: 2 })
    expect(((await call(UPGRADE_CHANNEL.status)) as UpgradeStatus).doubled).toBe(2)
    expect(doubledLine(2)).toBe('2 trades were in your journal twice, so their money counted twice. The extra copies are in Trash now.')
    expect(doubledLine(1)).toBe('1 trade was in your journal twice, so its money counted twice. The extra copy is in Trash now.')
  })

  it('which slips this start took out of his dictionary, for its one notice', async () => {
    install({ forgottenWords: ['teh', 'didnt'] })
    expect(((await call(UPGRADE_CHANNEL.status)) as UpgradeStatus).forgottenWords).toEqual(['teh', 'didnt'])
  })

  it('refuses anything but the app’s own page', async () => {
    await expect(call(UPGRADE_CHANNEL.status, undefined, stranger)).rejects.toThrow('Request refused.')
    await expect(call(UPGRADE_CHANNEL.restore, 'x', stranger)).rejects.toThrow('Request refused.')
    await expect(call(UPGRADE_CHANNEL.reveal, 'x', stranger)).rejects.toThrow('Request refused.')
    expect(restart).not.toHaveBeenCalled()
  })
})

describe('a restore asked for', () => {
  it('is written down, then the app restarts to do it', async () => {
    const name = (report.atStart as { name: string }).name
    restart.mockResolvedValue(true)
    expect(await call(UPGRADE_CHANNEL.restore, name)).toEqual({ ok: true })
    expect(restart).toHaveBeenCalledTimes(1)
    expect(JSON.parse(readFileSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE), 'utf8'))).toMatchObject({ name, requestedAt: T0 + 1000, state: 'requested' })
  })

  it('is taken back when he keeps editing instead of quitting', async () => {
    restart.mockResolvedValue(false)
    expect(await call(UPGRADE_CHANNEL.restore, (report.atStart as { name: string }).name)).toEqual({
      ok: false,
      error: 'What you were writing could not be saved, so nothing was restored.'
    })
    expect(existsSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE))).toBe(false)
  })

  it('a copy that is gone or broken is refused while the window is still open', async () => {
    const name = (report.atStart as { name: string }).name
    expect(await call(UPGRADE_CHANNEL.restore, 'upgrade-0.1.0-to-0.2.0-2020-01-01_000000')).toEqual({ ok: false, error: 'That copy is no longer in the backups folder.' })
    rmSync(join(backupDirOf(profile), name, 'q-provider.json'))
    expect(await call(UPGRADE_CHANNEL.restore, name)).toEqual({ ok: false, error: 'q-provider.json is missing from the copy. Nothing was changed.' })
    writeFileSync(join(backupDirOf(profile), name, 'q-provider.json'), 'a different size altogether')
    expect(await call(UPGRADE_CHANNEL.restore, name)).toEqual({ ok: false, error: 'q-provider.json in the copy has changed since it was made. Nothing was changed.' })
    await expect(call(UPGRADE_CHANNEL.restore, '../outside')).rejects.toThrow()
    expect(restart).not.toHaveBeenCalled()
    expect(existsSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE))).toBe(false)
  })
})

describe('a restore asked for while an earlier one is half done', () => {
  it('is refused, and the record of what that one swapped is kept as it is', async () => {
    const name = (report.atStart as { name: string }).name
    // As a restore that stopped halfway leaves it (the app does not open then; this guards the record all the same).
    const halfDone = JSON.stringify({ name, requestedAt: T0, attempts: 1, state: 'swapping', safety: 'before-restore-2026-12-11_150001', swaps: [{ path: 'library/notes.db', had: true }] })
    writeFileSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE), halfDone)
    restart.mockResolvedValue(true)
    expect(await call(UPGRADE_CHANNEL.restore, name)).toEqual({
      ok: false,
      error: 'The restore could not be started: An earlier restore is still half done. Quit Trading Notes and start it again first: that puts everything back as it was.'
    })
    expect(restart).not.toHaveBeenCalled()
    expect(readFileSync(join(backupDirOf(profile), RESTORE_REQUEST_FILE), 'utf8')).toBe(halfDone)
  })
})

describe('showing a copy', () => {
  it('shows only a listed copy, by name: the window never names a path', async () => {
    const name = (report.atStart as { name: string }).name
    await call(UPGRADE_CHANNEL.reveal, name)
    await call(UPGRADE_CHANNEL.reveal, 'upgrade-0.1.0-to-0.2.0-2020-01-01_000000')
    await expect(call(UPGRADE_CHANNEL.reveal, '/etc/passwd')).rejects.toThrow()
    expect(mocks.shown).toEqual([join(backupDirOf(profile), name)])
  })
})
