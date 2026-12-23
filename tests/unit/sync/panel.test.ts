/** What the panel says is what is so (components/syncWords.ts, engine.ts `state`). */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SyncState } from '@shared/sync/types'
import { openSync } from '../../../src/main/sync/engine'
import { foundPlaces } from '../../../src/main/sync/places'
import { syncWords, troubleWords } from '../../../src/renderer/src/components/syncWords'
import { cleanupTempDirs, tempDir } from '../helpers'
import { Computer } from './computer'
import { two } from './loss-made'

vi.mock('node:fs', async (real) => (await import('./guard')).guardedFs(await real()))
vi.mock('node:fs/promises', async (real) => (await import('./guard')).guardedPromises(await real()))
afterEach(cleanupTempDirs)

describe('how it stands, from the engine', () => {
  it('"Same as" only when the other has taken it in; waiting while he is busy; stopped when it was stopped there', () =>
    two(() => undefined, async ({ pc, mac, clock, rounds, write }) => {
      const says = (): string => syncWords(pc.sync!.state(), clock.now).join(' ')
      await rounds()
      expect(says()).toMatch(/^Same as your Mac\./)

      write(pc, 'note-1-here', 'line 1', 'more')
      for (let n = 0; n < 8; n++) {
        clock.now += 10_000
        await pc.tick()
      }
      expect(says()).toContain('What you wrote is in OneDrive. Your Mac takes it in when Trading Notes is open there.')
      expect(says()).not.toContain('Same as')
      await rounds()
      expect(says()).toMatch(/^Same as your Mac\./)

      write(mac, 'note-2-here', 'line 2', 'from the Mac')
      for (let n = 0; n < 8; n++) {
        clock.now += 10_000
        await mac.tick()
      }
      pc.busy = 3
      clock.now += 10_000
      await pc.tick()
      expect(says()).toContain('Something new from your Mac comes in when you pause.')
      pc.busy = 0
      await rounds()
      expect(says()).toMatch(/^Same as your Mac\./)

      await mac.sync!.stop()
      clock.now += 10_000
      await pc.tick()
      expect(says()).toContain('Syncing is stopped on your Mac.')
      expect(says()).not.toContain('Same as')
    }))

  it('a Mac he did not let into the folder says where to change that, and goes on once it may', () =>
    two(() => undefined, async ({ pc, mac, clock }) => {
      const round = async (): Promise<void> => {
        clock.now += 10_000
        await mac.tick()
        await pc.tick()
      }
      mac.cloud.fault = pc.cloud.fault = 'refused'
      await round()
      expect(mac.sync!.state().trouble).toBe('not-allowed')
      expect(troubleWords('not-allowed', 'OneDrive', 'PC')).toContain('Open System Settings, Privacy & Security, Files & Folders, Trading Notes, and turn OneDrive on.')
      // Windows has no such question: there it is OneDrive holding a file.
      expect(pc.sync!.state().trouble).toBe('unreachable')
      mac.cloud.fault = pc.cloud.fault = null
      await round()
      expect([mac, pc].map((one) => one.sync!.state().trouble)).toEqual([null, null])
    }))

  it('while the Mac still asks him about the folder it is being looked for, not missing', { timeout: 20_000 }, async () => {
    const home = tempDir()
    const oneDrive = join(home, 'Library', 'CloudStorage', 'OneDrive-Personal')
    mkdirSync(oneDrive, { recursive: true })
    const mac = new Computer('Mac', 'darwin', tempDir(), oneDrive, { now: Date.UTC(2026, 10, 16, 15) }, (host, options) => openSync(host, { ...options, places: () => foundPlaces({ platform: 'darwin', home, env: {} }) }))
    await mac.open()
    try {
      mac.cloud.fault = 'hung'
      const look = mac.sync!.look()
      expect(mac.sync!.look(), 'asked again meanwhile').toBe(look)
      expect(await look).toMatchObject({ on: false, places: [], looking: true })
      // He presses Allow.
      mac.cloud.fault = null
      for (const release of mac.cloud.release.splice(0)) release()
      const found = await mac.sync!.look()
      expect(found.places).toEqual([{ id: 'onedrive', name: 'OneDrive', path: oneDrive, holds: null }])
      expect(found.looking).toBe(undefined)
    } finally {
      mac.cloud.fault = null
      await mac.close()
      mac.gone()
    }
  })
})

describe('the words', () => {
  it('put in for the first time: what to do on the other, and that it takes a while', () => {
    const at = (name: string): string[] => syncWords({ on: true, place: { name, path: '/x' }, places: [], peers: [], working: null, trouble: null }, 0)
    expect(at('OneDrive')).toEqual(['Your notes are in OneDrive now. On your other computer: gear, Sync computers, Use OneDrive.', "The first time, OneDrive needs a few minutes to carry them over. Its icon shows when it's done."])
    expect(at('My share')).toHaveLength(1)
  })

  const state = (more: Partial<SyncState>): SyncState => ({ place: { id: 'onedrive', name: 'OneDrive', path: '/x' }, places: [], peers: [], working: null, trouble: null, ...more }) as unknown as SyncState
  it('while it is still looking, it does not say how it stands', () => {
    expect(syncWords(state({ checking: true }), 0)).toEqual(['Looking in OneDrive…'])
    expect(syncWords(state({ checking: true, peers: [{ id: 'm', name: 'Mac', lastTakenAt: null }] }), 0)).toEqual(['Looking in OneDrive for what is new…'])
    expect(syncWords(state({ unsent: true, peers: [{ id: 'm', name: 'Mac', lastTakenAt: null }] }), 0)).toEqual(['What you just wrote goes to OneDrive in a moment.'])
  })
})
