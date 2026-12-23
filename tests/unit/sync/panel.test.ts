/** What the panel says is what is so (components/syncWords.ts, engine.ts `state`). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SyncState } from '@shared/sync/types'
import { syncWords } from '../../../src/renderer/src/components/syncWords'
import { cleanupTempDirs } from '../helpers'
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
})

describe('the words', () => {
  const state = (more: Partial<SyncState>): SyncState => ({ place: { id: 'onedrive', name: 'OneDrive', path: '/x' }, places: [], peers: [], working: null, trouble: null, ...more }) as unknown as SyncState
  it('while it is still looking, it does not say how it stands', () => {
    expect(syncWords(state({ checking: true }), 0)).toEqual(['Looking in OneDrive…'])
    expect(syncWords(state({ checking: true, peers: [{ id: 'm', name: 'Mac', lastTakenAt: null }] }), 0)).toEqual(['Looking in OneDrive for what is new…'])
    expect(syncWords(state({ unsent: true, peers: [{ id: 'm', name: 'Mac', lastTakenAt: null }] }), 0)).toEqual(['What you just wrote goes to OneDrive in a moment.'])
  })
})
