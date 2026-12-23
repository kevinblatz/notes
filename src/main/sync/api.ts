/** What the sync engine (engine.ts, `openSync`) needs from the app around it, and what it offers. */
import type { ItemKey, SyncApplied, SyncPage, SyncPlace, SyncState } from '@shared/sync/types'
import type { Library } from '../store/library'

/** The app around it (main/index.ts), or a test. */
export interface SyncHost {
  library: Library
  appVersion: string
  /** Says what this computer is called on the other one: "PC" or "Mac". */
  platform: NodeJS.Platform
  now(): number
  /**
   * The window stores what he is typing, Q's memory too, and says which items are left
   * alone this round (the note or trade he is typing in, the setup while it is open). Null: he is in the middle of
   * something, and nothing at all may change now.
   */
  settle(): Promise<{ leave: ReadonlySet<ItemKey> } | null>
  /** Something came in: the open window shows it. */
  applied(what: SyncApplied): void
  /** Q's memory goes in through the window, and is in notes.db when this resolves. False: not now. */
  takePage(page: Omit<SyncPage, 'token'>): Promise<boolean>
  /** What the panel shows has changed. */
  changed(state: SyncState): void
}

export interface SyncOptions {
  /** library/sync.db */
  stateFile: string
  /** The cloud folders of this computer; a test gives its own. */
  places?: () => Promise<Array<Omit<SyncPlace, 'holds'>>>
}

export interface Sync {
  state(): SyncState
  /** Look for cloud folders again: the panel was opened. */
  look(): Promise<SyncState>
  /** Go through this folder from now on, also after a restart. */
  start(folder: string, name: string): Promise<SyncState>
  /** Nothing is deleted, here or there. */
  stop(): Promise<SyncState>
  /** One round: look, take, send. Rounds never overlap. `quiet` sends once he has paused, `now` at once. */
  tick(send: 'quiet' | 'now'): Promise<void>
  /** At quit: what can still be sent within `ms`, and the files are closed. */
  close(ms: number): Promise<void>
}
