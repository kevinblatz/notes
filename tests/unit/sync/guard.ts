/**
 * Between the engine and the disk, for the tests of the sync (vi.mock in the test files): the cloud
 * folder of a computer can be gone, full or held, every touch of it is counted, and one that would
 * freeze the app is written down. And ids come from the seed, so a day can be told again.
 */
import type * as Fs from 'node:fs'
import type * as Crypto from 'node:crypto'
import { resolve, sep } from 'node:path'

/** The disk itself: the false cloud and the tests use this one. */
export const disk = process.getBuiltinModule('node:fs')

/** `refused`: the Mac asked him whether the app may use the folder, and he said no. */
export type Fault = 'gone' | 'full' | 'held' | 'hung' | 'refused'

export interface Watched {
  root: string
  fault: Fault | null
  /** The program is not there any more: nothing it still had under way may reach the disk. */
  dead: boolean
  touches: number
  onTouch: ((touches: number) => void) | null
  /** Calls that would have stopped the whole app until the cloud answered. */
  froze: string[]
  /** Calls under way, and the most there ever were: each keeps one of the few file threads of the app. */
  open: number
  most: number
  /** Lets go of what hangs. */
  release: Array<() => void>
  /** What was deleted in it. */
  removed: string[]
  /** Files that cannot be opened for writing just now: the cloud's own program is at them. */
  holds: RegExp | null
  /** Files that are only names here and cannot be brought: Windows without internet. */
  absent: RegExp | null
}

const watched = new Set<Watched>()
export function watch(root: string): Watched {
  const one: Watched = { root: resolve(root), fault: null, dead: false, touches: 0, onTouch: null, froze: [], open: 0, most: 0, release: [], removed: [], holds: null, absent: null }
  watched.add(one)
  return one
}
export const unwatch = (one: Watched): void => void watched.delete(one)

const under = (value: unknown): Watched | null => {
  const path = typeof value === 'string' ? value : value instanceof URL ? value.pathname : null
  if (path === null) return null
  const full = resolve(path)
  for (const one of watched) if (full === one.root || full.startsWith(one.root + sep)) return one
  return null
}

const WRITES = new Set(['writeFile', 'appendFile', 'copyFile', 'mkdir', 'createWriteStream', 'cp'])
const trouble = (code: string, name: string, path: unknown): Error => Object.assign(new Error(`${code}: ${name} '${String(path)}'`), { code, syscall: name, path })

/** Throws what the cloud folder would, or nothing. */
function ask(name: string, args: unknown[]): void {
  const one = under(args[0]) ?? under(args[1])
  if (!one) return
  one.touches++
  one.onTouch?.(one.touches)
  if (one.dead) throw trouble('EIO', name, args[0])
  if (one.fault === 'gone') throw trouble('ENOENT', name, args[0])
  if (one.fault === 'refused') throw trouble('EPERM', name, args[0])
  const writes = WRITES.has(name) || (name === 'open' && typeof args[1] === 'string' && args[1] !== 'r')
  if (one.holds && name === 'open' && writes && one.holds.test(String(args[0]))) throw trouble('EBUSY', name, args[0])
  if (one.absent && name === 'readFile' && one.absent.test(String(args[0]))) throw trouble('UNKNOWN', 'read', args[0])
  if (one.fault === 'full' && writes) throw trouble('ENOSPC', name, args[0])
  if (one.fault === 'held' && one.touches % 3 === 0) throw trouble(one.touches % 2 === 0 ? 'EBUSY' : 'EPERM', name, args[0])
}

type Any = (...args: unknown[]) => unknown

export function guardedPromises<T extends object>(real: T): T {
  return Object.fromEntries(
    Object.entries(real).map(([name, value]) =>
      typeof value !== 'function'
        ? [name, value]
        : [
            name,
            async (...args: unknown[]) => {
              ask(name, args)
              const one = under(args[0]) ?? under(args[1])
              if (!one) return (value as Any)(...args)
              one.most = Math.max(one.most, ++one.open)
              if (['rm', 'unlink'].includes(name)) one.removed.push(String(args[0]))
              try {
                // OneDrive off: opening a file that is only a name there never comes back.
                if (one.fault === 'hung') await new Promise<void>((resolve) => one.release.push(resolve))
                return await (value as Any)(...args)
              } finally {
                one.open--
              }
            }
          ]
    )
  ) as T
}

export function guardedFs(real: typeof Fs): typeof Fs {
  const out: Record<string, unknown> = { ...real, promises: guardedPromises(real.promises) }
  for (const [name, value] of Object.entries(real)) {
    if (typeof value !== 'function' || !(name.endsWith('Sync') || name.startsWith('create'))) continue
    out[name] = (...args: unknown[]) => {
      if (name.endsWith('Sync')) (under(args[0]) ?? under(args[1]))?.froze.push(name)
      ask(name, args)
      return (value as Any)(...args)
    }
  }
  out.realpathSync = real.realpathSync
  return { ...out, default: out } as unknown as typeof Fs
}

// ---- ids out of the seed

let state = 0
let seeded = false
export function seedIds(seed: number | null): void {
  seeded = seed !== null
  state = seed ?? 0
}
export function dice(seed: number): () => number {
  let at = seed >>> 0
  return () => {
    at = (at + 0x6d2b79f5) >>> 0
    let t = Math.imul(at ^ (at >>> 15), 1 | at)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}
const someBytes = (count: number): Buffer => {
  const roll = dice(state++)
  return Buffer.from(Array.from({ length: count }, () => Math.floor(roll() * 256)))
}

export function guardedCrypto(real: typeof Crypto): typeof Crypto {
  const out = {
    ...real,
    randomBytes: (count: number, ...rest: unknown[]) => (seeded && rest.length === 0 ? someBytes(count) : (real.randomBytes as Any)(count, ...rest)),
    randomUUID: () => {
      if (!seeded) return real.randomUUID()
      const hex = someBytes(16).toString('hex')
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`
    }
  }
  return { ...out, default: out } as unknown as typeof Crypto
}

