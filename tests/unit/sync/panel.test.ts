/** What the panel says is what is so (components/syncWords.ts, engine.ts `state`). */
import { mkdirSync, realpathSync } from 'node:fs'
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

  it('OneDrive is off on the PC: after a day both say since when, and where to look', () =>
    two(() => undefined, async ({ pc, mac, clock, rounds, write }) => {
      await rounds()
      const wrote = clock.now
      // What he writes on the PC stays in its folder: the Mac's rounds see nothing new.
      write(pc, 'note-1-here', 'line 1', 'never gets there')
      for (let n = 0; n < 8; n++) {
        clock.now += 10_000
        await pc.tick()
      }
      const says = (c: typeof pc): string => syncWords(c.sync!.state(), clock.now).join(' ')
      expect(pc.sync!.state().behindSince).toBeGreaterThan(wrote)
      expect(says(pc)).toContain('takes it in when Trading Notes is open there')
      expect(says(mac)).toContain('Same as your PC.')
      clock.now += 25 * 60 * 60 * 1000
      expect(says(pc)).toContain("hasn't reached your Mac. Was Trading Notes open there?")
      expect(says(mac)).toContain('Same as your PC as of ')
      expect(says(mac)).toContain('Did you write there since?')
      await rounds()
      for (const c of [pc, mac]) expect(says(c)).toContain('Same as your')
      expect(pc.sync!.state().behindSince).toBe(undefined)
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

  it('a Mac he did not let in still offers OneDrive, so that it can say where to allow it', async () => {
    // The whole name of it: on Windows the temporary folder may come with a short one (RUNNER~1), and the app names the real one.
    const home = realpathSync.native(tempDir())
    const oneDrive = join(home, 'Library', 'CloudStorage', 'OneDrive-Personal')
    mkdirSync(oneDrive, { recursive: true })
    const mac = new Computer('Mac', 'darwin', tempDir(), oneDrive, { now: Date.UTC(2026, 10, 16, 15) }, (host, options) => openSync(host, { ...options, places: () => foundPlaces({ platform: 'darwin', home, env: {} }) }))
    await mac.open()
    try {
      mac.cloud.fault = 'refused'
      expect((await mac.sync!.look()).places).toEqual([{ id: 'onedrive', name: 'OneDrive', path: oneDrive, holds: null }])
    } finally {
      mac.cloud.fault = null
      await mac.close()
      mac.gone()
    }
  })

  it('while the Mac still asks him about the folder it is being looked for, not missing', { timeout: 20_000 }, async () => {
    const home = realpathSync.native(tempDir())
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
    expect(at('OneDrive')).toEqual(['Your notes are in OneDrive now. On your other computer: gear, Sync computers, Bring them here.', "The first time, OneDrive needs a few minutes to carry them over. Its icon shows when it's done."])
    expect(at('My share')).toHaveLength(1)
  })

  const state = (more: Partial<SyncState>): SyncState => ({ place: { id: 'onedrive', name: 'OneDrive', path: '/x' }, places: [], peers: [], working: null, trouble: null, ...more }) as unknown as SyncState
  it('while it is still looking, it does not say how it stands', () => {
    expect(syncWords(state({ checking: true }), 0)).toEqual(['Looking in OneDrive…'])
    expect(syncWords(state({ checking: true, peers: [{ id: 'm', name: 'Mac', lastTakenAt: null }] }), 0)).toEqual(['Looking in OneDrive for what is new…'])
    expect(syncWords(state({ unsent: true, peers: [{ id: 'm', name: 'Mac', lastTakenAt: null }] }), 0)).toEqual(['What you just wrote goes to OneDrive in a moment.'])
  })

  const DAY = 24 * 60 * 60 * 1000
  const monday = new Date(2026, 11, 14, 14, 41).getTime()
  const pc = { id: 'p', name: 'PC', lastTakenAt: monday, wroteAt: monday }
  it('pictures that are still coming are named, and are no reason to say that he should pause or that all is the same', () => {
    for (const waiting of [undefined, true as const]) {
      expect(syncWords(state({ waiting, pictures: 1200, peers: [pc] }), monday)[0]).toBe('1,200 pictures are still on their way through OneDrive. They show up by themselves.')
      expect(syncWords(state({ waiting, pictures: 1, peers: [pc] }), monday)[0]).toBe('1 picture is still on its way through OneDrive. It shows up by itself.')
    }
  })

  it('nothing from the other for a day: as of when it is the same, and where to look', () => {
    expect(syncWords(state({ peers: [pc] }), monday + DAY)[0]).toBe('Same as your PC.')
    expect(syncWords(state({ peers: [pc] }), monday + DAY + 1)).toEqual(['Same as your PC as of Mon, Dec 14, 2:41 PM.', 'Did you write there since? Then look at the OneDrive icon there: it may be paused, full or signed out.'])
    expect(syncWords(state({ place: { name: 'My share', path: '/x' }, peers: [pc] }), monday + 2 * DAY)[1]).toBe('Did you write there since? Then check there that My share can be reached.')
  })

  it('what he wrote has not been taken in for a day: where to look', () => {
    const behind = { ...pc, name: 'Mac', behind: true as const, lastTakenAt: null }
    expect(syncWords(state({ behindSince: monday, peers: [behind] }), monday + DAY)).toEqual(['What you wrote is in OneDrive. Your Mac takes it in when Trading Notes is open there.'])
    expect(syncWords(state({ behindSince: monday, peers: [behind] }), monday + DAY + 1)).toEqual(["What you wrote since Mon, Dec 14, 2:41 PM hasn't reached your Mac.", 'Was Trading Notes open there? Then look at the OneDrive icon on both computers: it may be paused, full or signed out.'])
  })
})
