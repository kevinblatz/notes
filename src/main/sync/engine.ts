/** Stand-in until the engine (wip/sync-engine) is merged: finds the folders and stays off. */
import type { SyncState } from '@shared/sync/types'
import type { Sync, SyncHost, SyncOptions } from './api'

export function openSync(host: SyncHost, options: SyncOptions): Sync {
  let state: SyncState = { on: false, place: null, places: [], peers: [], working: null, trouble: null }
  const set = (next: Partial<SyncState>): SyncState => {
    state = { ...state, ...next }
    host.changed(state)
    return state
  }
  return {
    state: () => state,
    look: async () => set({ places: ((await options.places?.()) ?? []).map((place) => ({ ...place, holds: null })) }),
    start: async (path, name) => set({ on: true, place: { name, path } }),
    stop: async () => set({ on: false, place: null }),
    tick: () => Promise.resolve(),
    close: () => Promise.resolve()
  }
}
