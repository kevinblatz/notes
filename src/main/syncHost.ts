/**
 * The app around the sync engine (sync/engine.ts): its rounds, and what it asks of the window.
 * Nothing of his changes while he is in the middle of something: the window says so (`settle`),
 * and here a backup being written or put in place, an open file dialog and Quit.
 */
import { basename, dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { ipcMain, type IpcMainEvent } from 'electron'
import { z } from 'zod'
import { IPC } from '@shared/ipc'
import type { ItemKey, SyncPage, SyncPlace, SyncState } from '@shared/sync/types'
import type { Sync, SyncHost, SyncOptions } from './sync/api'
import { CloudFolder, keepHere } from './sync/folder'
import type { Library } from './store/library'
import type { WindowManager } from './windowManager'

/** How often he may at most wait for a look at the folder. */
const ROUND_MS = 10_000
/** How long the window may take to store what he is typing. */
const SETTLE_MS = 6000
/** Q's memory goes in piece by piece; a long chat takes a moment. */
const PAGE_MS = 20_000
/** The folder the engine makes in the cloud folder: picked itself, the one around it is meant. */
const OURS = 'Trading Notes Sync'

const zSettled = z.object({ token: z.string().max(64), busy: z.boolean(), leave: z.array(z.string().max(200)).max(10_000) })
const zPaged = z.object({ token: z.string().max(64), ok: z.boolean() })

export interface SyncContext {
  library: Library
  windows: WindowManager
  appVersion: string
  isTest: boolean
  now: () => number
  /** A backup is being put in place, a file dialog is open, or the app is ending. */
  busy: () => boolean
  open: (host: SyncHost, options: SyncOptions) => Sync
  failed: (what: string, error: unknown) => void
}

export interface SyncRunner extends Omit<Sync, 'close' | 'tick'> {
  /** A round now, unless one is running: then after it. */
  round: (send?: 'quiet' | 'now') => Promise<void>
  /** Resolves once no round is running, after `ms` at the latest. */
  idle: (ms: number) => Promise<void>
  /** At quit; never takes longer than `ms`. */
  close: (ms: number) => Promise<void>
  /** The folder he picked, and what to call it. */
  picked: (path: string) => { folder: string; name: string }
}

/** The found places as a test names them: `OneDrive=/a/folder`, one a line. */
const testPlaces = (): Array<Omit<SyncPlace, 'holds'>> =>
  (process.env.TRADING_NOTES_SYNC_PLACES ?? '').split('\n').flatMap((line) => {
    const at = line.indexOf('=')
    return at < 1 ? [] : [{ id: line.slice(0, at).toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: line.slice(0, at), path: line.slice(at + 1) }]
  })

const within = (work: Promise<unknown>, ms: number): Promise<void> => {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([work.then(() => undefined, () => undefined), new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]).finally(() => clearTimeout(timer))
}

export function startSync(context: SyncContext): SyncRunner {
  const { library, windows, isTest } = context
  let closed = false

  const answers = new Map<string, (value: unknown) => void>()
  /** Ask the window something; null when it does not answer in time. */
  const ask = <T>(ms: number, send: (token: string) => void): Promise<T | null> => {
    const win = windows.window
    if (!win || win.webContents.isDestroyed() || win.webContents.isLoading() || win.webContents.isCrashed()) return Promise.resolve(null)
    const token = randomUUID()
    return new Promise((resolve) => {
      const end = (value: T | null): void => {
        clearTimeout(timer)
        answers.delete(token)
        resolve(value)
      }
      const timer = setTimeout(() => end(null), ms)
      answers.set(token, (value) => end(value as T))
      send(token)
    })
  }
  const fromApp = (event: IpcMainEvent): boolean => {
    const frame = event.senderFrame
    return !!frame && frame === event.sender.mainFrame && event.sender === windows.window?.webContents && windows.isTrustedFrameUrl(frame.url)
  }
  const answer = <T extends { token: string }>(channel: string, shape: z.ZodType<T>): void => {
    ipcMain.on(channel, (event, payload: unknown) => {
      const parsed = fromApp(event) ? shape.safeParse(payload) : null
      if (parsed?.success) answers.get(parsed.data.token)?.(parsed.data)
    })
  }
  answer(IPC.syncSettled, zSettled)
  answer(IPC.syncPaged, zPaged)

  const sync = context.open(
    {
      library,
      appVersion: context.appVersion,
      platform: process.platform,
      now: context.now,
      settle: async () => {
        if (closed || context.busy()) return null
        const said = await ask<z.infer<typeof zSettled>>(SETTLE_MS, (token) => windows.send('sync-settle', { token }))
        return !said || said.busy || closed || context.busy() ? null : { leave: new Set(said.leave as ItemKey[]) }
      },
      applied: (what) => windows.send('sync-applied', what),
      takePage: async (page: Omit<SyncPage, 'token'>) => {
        if (closed || context.busy()) return false
        return (await ask<z.infer<typeof zPaged>>(PAGE_MS, (token) => windows.send('sync-page', { ...page, token })))?.ok ?? false
      },
      changed: (state: SyncState) => windows.send('sync-state', state)
    },
    // A test never looks at the cloud folders of the machine it runs on.
    { stateFile: join(library.dataDir, 'sync.db'), ...(isTest ? { places: () => Promise.resolve(testPlaces()) } : {}) }
  )

  let running: Promise<void> | null = null
  let again: 'quiet' | 'now' | null = null
  /** The folder that Windows was told to keep on this disk. */
  let kept: string | null = null
  const round = (send: 'quiet' | 'now' = 'quiet'): Promise<void> => {
    if (closed || !sync.state().on) return Promise.resolve()
    if (running) {
      again = send === 'now' ? 'now' : (again ?? send)
      return running
    }
    running = (async () => {
      for (let next: typeof again = send; next && !closed; next = again) {
        again = null
        try {
          await sync.tick(next)
          const { place, trouble } = sync.state()
          if (place && !trouble && kept !== place.path && !isTest) {
            kept = place.path
            void keepHere(new CloudFolder(place.path).root)
          }
        } catch (error) {
          context.failed('sync', error)
        }
      }
    })().finally(() => (running = null))
    return running
  }

  // Tests go round faster, and send without waiting for a pause.
  const every = isTest ? Number(process.env.TRADING_NOTES_SYNC_EVERY) || 0 : ROUND_MS
  const timer = every > 0 ? setInterval(() => void round(isTest ? 'now' : 'quiet'), every) : null

  return {
    state: () => sync.state(),
    look: () => {
      // He looks whether all is over there: what he has just written goes now.
      void round('now')
      return sync.look()
    },
    start: async (folder, name) => {
      const state = await sync.start(folder, name)
      void round('now')
      return state
    },
    stop: () => sync.stop(),
    round,
    idle: (ms) => within(running ?? Promise.resolve(), ms),
    close: async (ms) => {
      if (closed) return
      closed = true
      if (timer) clearInterval(timer)
      await within(sync.close(ms), ms + 200)
    },
    picked: (path) => {
      const folder = basename(path) === OURS ? dirname(path) : path
      return { folder, name: sync.state().places.find((place) => place.path === folder)?.name ?? (basename(folder) || folder) }
    }
  }
}
