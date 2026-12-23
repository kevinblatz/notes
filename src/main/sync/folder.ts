/**
 * The cloud folder both computers can see (docs/SYNC.md). It is somebody else's: every call into it
 * is async and has a time limit, because opening a file that is "online-only" downloads it, and with
 * the cloud off that fails or never comes back. A call that hangs keeps one of Node's four file
 * threads although nobody waits for it any more, and with four of them gone nothing of the app could
 * be saved. So two calls at most run at a time, and none is made while one is hanging.
 */
import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { constants, createGunzip, createGzip, gunzip } from 'node:zlib'
import { mkdir, open, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import type { ItemKey } from '@shared/sync/types'
import type { Based } from './versions'

export const ROOT = 'Trading Notes Sync'
/** Raised when an older app could not read what is written; it then says "Update Trading Notes". */
export const STATE_FORMAT = 1

const SHORT_MS = 8_000
/** A whole file may have to be downloaded first. */
const LONG_MS = 60_000
const AT_ONCE = 2
const MOST_STATE_BYTES = 512 * 1024 * 1024

const README = `Trading Notes keeps your computers the same through this folder. Please leave it as it is: the app writes and tidies everything in here by itself. To stop, open Trading Notes and choose gear, Sync computers, Stop syncing on this computer. Deleting this folder deletes none of your notes.\n`

export class CloudAway extends Error {}
export class TooSlow extends CloudAway {}

const codeOf = (error: unknown): string => String((error as { code?: unknown } | null)?.code ?? '')
export const isGone = (error: unknown): boolean => codeOf(error) === 'ENOENT'
export const isFull = (error: unknown): boolean => ['ENOSPC', 'EDQUOT'].includes(codeOf(error))
export const isRefused = (error: unknown): boolean => ['EPERM', 'EACCES'].includes(codeOf(error))
const isHeld = (error: unknown): boolean => ['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(error))

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** One for the whole app: the threads are too. */
let running = 0
let hanging = 0
/** A call has not come back: the cloud is off, or the Mac is asking him whether the app may use the folder. */
export const isHanging = (): boolean => hanging > 0
const queue: Array<() => void> = []
/** Whoever waits for the hanging one. */
const back: Array<() => void> = []

/** `work` with a time limit. What comes back after it is dropped. */
export async function limited<T>(work: () => Promise<T>, ms = SHORT_MS): Promise<T> {
  // It may be coming back at this very moment: it is given a little time.
  if (hanging > 0) {
    let timer: NodeJS.Timeout | undefined
    await Promise.race([new Promise<void>((resolve) => back.push(resolve)), new Promise<void>((resolve) => (timer = setTimeout(resolve, 200)))])
    clearTimeout(timer)
  }
  if (hanging > 0) throw new TooSlow('The folder still has not answered.')
  while (running >= AT_ONCE) await new Promise<void>((resolve) => queue.push(resolve))
  if (hanging > 0) {
    queue.shift()?.()
    throw new TooSlow('The folder still has not answered.')
  }
  running++
  const call = work()
  let late = false
  let timer: NodeJS.Timeout | undefined
  const over = (): void => {
    running--
    if (late && --hanging === 0) for (const resolve of back.splice(0)) resolve()
    queue.shift()?.()
  }
  call.then(over, over)
  try {
    return await Promise.race([
      call,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          late = true
          hanging++
          // Whoever waits for a turn is told now.
          for (const next of queue.splice(0)) next()
          reject(new TooSlow('The folder did not answer in time.'))
        }, ms)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

const STATE = /^state-(\d{10})\.tnsync$/
/** What `write` calls a file until it is whole. */
const TEMP = /\.[a-f0-9]{8}\.tmp$/
const COMPUTER = /^[a-z0-9]{8,40}$/
/** macOS puts these in place of a file it has not downloaded, or has taken off the disk. */
const PLACEHOLDER = /^\.(.+)\.icloud$/

export const stateName = (counter: number): string => `state-${String(counter).padStart(10, '0')}.tnsync`

/** The numbers of the whole-state files among these, the newest first; `away`: the ones that are only named here. */
export function countersIn(names: readonly string[]): { here: number[]; away: number[] } {
  const numbers = (list: string[]): number[] => list.flatMap((name) => (STATE.test(name) ? [Number(STATE.exec(name)![1])] : [])).sort((a, b) => b - a)
  return { here: numbers([...names]), away: numbers(names.flatMap((name) => PLACEHOLDER.exec(name)?.[1] ?? [])) }
}

export class CloudFolder {
  readonly root: string
  /** States of ours that did not let themselves be written over in time: they are left alone. */
  private readonly stuck = new Set<string>()

  /** `path`: the folder he chose, or the one of ours in it. */
  constructor(private readonly path: string) {
    this.root = basename(path) === ROOT ? path : join(path, ROOT)
  }

  /** His folder has to be there: a drive that is not connected is never made up. Ours is made in it. */
  async prepare(): Promise<void> {
    if (this.root !== this.path) await limited(() => stat(this.path))
    for (const dir of [this.root, this.at('computers'), this.at('pictures')]) await limited(() => mkdir(dir).catch((error) => (codeOf(error) === 'EEXIST' ? undefined : Promise.reject(error))))
    const names = await this.list()
    if (!names.includes('Read me.txt')) await this.write('', 'Read me.txt', Buffer.from(README))
  }

  at(...parts: string[]): string {
    return join(this.root, ...parts)
  }

  /** The names in a folder of ours; none when it is not there. */
  async list(...parts: string[]): Promise<string[]> {
    try {
      return await limited(() => readdir(this.at(...parts)))
    } catch (error) {
      if (isGone(error)) return []
      throw error
    }
  }

  async computers(): Promise<string[]> {
    return (await this.list('computers')).filter((name) => COMPUTER.test(name))
  }

  /** Size and time: whether a file is still what it was. Null when it is not there. */
  async stampOf(...parts: string[]): Promise<{ size: number; stamp: string } | null> {
    try {
      const { size, mtimeMs } = await limited(() => stat(this.at(...parts)))
      return { size, stamp: `${size}.${mtimeMs}` }
    } catch (error) {
      if (isGone(error)) return null
      throw error
    }
  }

  async read(...parts: string[]): Promise<Buffer> {
    const stop = new AbortController()
    try {
      return await limited(() => readFile(this.at(...parts), { signal: stop.signal }), LONG_MS)
    } catch (error) {
      stop.abort()
      throw error
    }
  }

  /** The first bytes of a file. */
  async readStart(bytes: number, ...parts: string[]): Promise<Buffer> {
    return limited(async () => {
      const file = await open(this.at(...parts), 'r')
      try {
        const { buffer, bytesRead } = await file.read(Buffer.alloc(bytes), 0, bytes, 0)
        return buffer.subarray(0, bytesRead)
      } finally {
        await file.close()
      }
    }, LONG_MS)
  }

  /** Beside its place first, then renamed: nobody ever sees half a file under its real name. OneDrive leaves `.tmp` files alone. */
  async write(dir: string, name: string, bytes: Uint8Array): Promise<void> {
    if (dir !== '') await limited(() => mkdir(this.at(dir), { recursive: false }).catch((error) => (codeOf(error) === 'EEXIST' ? undefined : Promise.reject(error))))
    const temp = this.at(dir, `${name}.${randomBytes(4).toString('hex')}.tmp`)
    try {
      await limited(async () => {
        const file = await open(temp, 'wx')
        try {
          await file.writeFile(bytes)
          await file.sync()
        } finally {
          await file.close()
        }
      }, LONG_MS)
      await this.rename(dir, temp, name)
    } catch (error) {
      if (!(error instanceof TooSlow)) await limited(() => rm(temp, { force: true })).catch(() => undefined)
      throw error
    }
  }

  /** The cloud's own program holds a file for a moment while it carries it. */
  private async rename(dir: string, from: string, name: string): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await limited(() => rename(from, this.at(dir, name)))
      } catch (error) {
        if (attempt >= 10 || !isHeld(error)) throw error
        await wait(100)
      }
    }
  }

  /**
   * A new file made out of an old one of ours: other bytes, then the new name. What is deleted lies in
   * the cloud's own bin for a month and takes room there, of the 5 GB a free OneDrive has: a day of
   * writing would leave 90 MB in it. Of a file that changes it keeps the last 25 at most. Under its old
   * name nobody reads it any more, and one that is cut short or has the wrong name is not taken for a
   * whole one.
   * False: it is held just now, or OneDrive took it off this disk and is not running, or something else
   * is the matter with this one file: a new one is written then, and what is in the old one is nothing.
   */
  async writeOver(dir: string, old: string, name: string, bytes: Uint8Array): Promise<boolean> {
    if (this.stuck.has(old) || !(await this.stampOf(dir, old))) return false
    try {
      await limited(async () => {
        const file = await open(this.at(dir, old), 'w')
        try {
          await file.writeFile(bytes)
          await file.sync()
        } finally {
          await file.close()
        }
      }, LONG_MS)
      await this.rename(dir, this.at(dir, old), name)
      return true
    } catch (error) {
      if (error instanceof TooSlow) this.stuck.add(old)
      if (error instanceof TooSlow || isFull(error)) throw error
      return false
    }
  }

  /** Half-written files of a round that was cut short. In our own folder nobody else writes; elsewhere only old ones are surely nobody's. */
  async sweep(computer: string): Promise<void> {
    for (const parts of [['computers', computer], ['pictures']]) {
      for (const name of await this.list(...parts)) {
        if (!TEMP.test(name)) continue
        const found = parts.length === 2 ? null : await limited(() => stat(this.at(...parts, name))).catch(() => null)
        if (parts.length === 2 || (found && Date.now() - found.mtimeMs > 24 * 60 * 60 * 1000)) await this.remove(...parts, name)
      }
    }
  }

  async remove(...parts: string[]): Promise<void> {
    await limited(() => rm(this.at(...parts), { force: true })).catch(() => undefined)
  }

  /** iCloud has it and this Mac does not: ask for it. It comes when it comes. */
  fetch(...parts: string[]): void {
    if (process.platform !== 'darwin') return
    execFile('/usr/bin/brctl', ['download', this.at(...parts)], { timeout: SHORT_MS }, () => undefined)
  }
}

/**
 * Windows: OneDrive brings what is in our folder to this disk by itself, as with "Always keep on this
 * device". Otherwise a file from the other computer comes down only when the app reads it: Windows then
 * says that an app downloads files and offers to block it, and without internet it cannot be read.
 */
export async function keepHere(root: string): Promise<void> {
  if (process.platform !== 'win32') return
  const attrib = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'attrib.exe')
  for (const what of [[root], [join(root, '*'), '/S', '/D']]) await new Promise<void>((resolve) => execFile(attrib, ['+P', '-U', ...what], { timeout: LONG_MS, windowsHide: true }, () => resolve()))
}

// ------------------------------------------------------------------ a whole state

/** The first line of a state. */
export interface StateHead {
  format: number
  computer: string
  counter: number
  /** "PC" or "Mac". */
  name: string
  app: string
  at: number
  /** Of each other computer, the newest state that was taken in whole. */
  took: Record<string, number>
  /** Names this computer had before (a copied or restored profile gets a new one), and until when. */
  was: Array<{ id: string; at: number }>
  /** Pictures that are damaged in the folder: whoever has them whole writes them again. */
  bad?: string[]
}

/** One item of it: its mark, and its value and base as text, read only when they are needed. */
export interface StateItem {
  key: ItemKey
  v: string
  h: string
  at: number
  seen: string[]
  gone: boolean
  binned: boolean
  bases: Based[]
  value: string | null
  /** The values of the bases, a list; null in it for one that says what the item says. */
  baseValues: string | null
  /** The computer whose state it came in with; not in the file. */
  from?: string
}

export type ReadState = { is: 'whole'; head: StateHead; pictures: string[]; items: StateItem[] } | { is: 'newer' } | { is: 'damaged' }

/**
 * One JSON document, broken into lines so that it is written and read a piece at a time and the app
 * never stands still for it: the head without its closing brace; `,"pictures":[…]`; `,"items":[`;
 * three lines for each item (`[mark`, `,value`, `,bases]`, a comma before all but the first); `]`;
 * and the checksum of every byte before it. JSON itself never holds a raw line break.
 */
export async function packState(head: StateHead, pictures: readonly string[], items: AsyncIterable<StateItem>): Promise<Buffer> {
  const zip = createGzip({ level: 6 })
  const out: Buffer[] = []
  zip.on('data', (chunk: Buffer) => out.push(chunk))
  const done = new Promise<void>((resolve, reject) => zip.once('end', resolve).once('error', reject))
  done.catch(() => undefined)
  const hash = createHash('sha256')
  let text = ''
  const put = async (line: string, last = false): Promise<void> => {
    text += `${line}\n`
    if (!last && text.length < 128 * 1024) return
    const bytes = Buffer.from(text)
    text = ''
    hash.update(bytes)
    if (!zip.write(bytes)) await new Promise<void>((resolve) => zip.once('drain', resolve))
  }
  await put(JSON.stringify(head).slice(0, -1))
  await put(`,"pictures":${JSON.stringify(pictures)}`)
  await put(',"items":[')
  let first = true
  for await (const { value, baseValues, from: _from, ...mark } of items) {
    await put(`${first ? '' : ','}[${JSON.stringify(mark)}\n,${value ?? 'null'}\n,${baseValues ?? 'null'}]`)
    first = false
  }
  await put(']', true)
  zip.end(`,"sha256":"${hash.digest('hex')}"}`)
  await done
  return Buffer.concat(out)
}

const KEY = /^(?:note|entry|config|board|pins|page|candles)\/[^\n]{1,200}$/
const VERSION = /^[A-Za-z0-9]{1,40}\.\d{1,15}$/
const isText = (value: unknown): value is string => typeof value === 'string'
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 8.64e15

function readHead(line: string): StateHead | null {
  const head = JSON.parse(line) as Partial<StateHead> | null
  if (typeof head !== 'object' || head === null || !Number.isInteger(head.format) || !isText(head.computer) || !Number.isInteger(head.counter)) return null
  return {
    format: head.format!, computer: head.computer, counter: head.counter!, name: head.name === 'Mac' ? 'Mac' : 'PC', app: String(head.app ?? ''), at: isTime(head.at) ? head.at : 0,
    took: typeof head.took === 'object' && head.took !== null ? head.took : {}, was: Array.isArray(head.was) ? head.was.filter((one) => isText(one?.id) && isTime(one.at)) : [],
    ...(Array.isArray(head.bad) ? { bad: head.bad.filter((sha) => isText(sha) && /^[a-f0-9]{64}$/.test(sha)) } : {})
  }
}

/** One that nothing knows. */
const NO_BASE: Based = { v: '', h: '', at: 0, seen: [], of: '' }

function readItem(mark: string, value: string, baseValue: string): StateItem | null {
  const item = JSON.parse(mark.slice(mark.startsWith(',') ? 2 : 1)) as StateItem
  if (value[0] !== ',' || baseValue[0] !== ',' || !baseValue.endsWith(']') || !isText(item.key) || !KEY.test(item.key) || !VERSION.test(item.v) || !isText(item.h) || !isTime(item.at) || !Array.isArray(item.seen)) return null
  const names = (list: unknown[]): string[] => list.filter((name): name is string => isText(name) && VERSION.test(name))
  if (!Array.isArray(item.bases)) return null
  // Left where they stand, as their values are found by it.
  const bases = item.bases.map((base): Based => (base && isText(base.v) && VERSION.test(base.v) && isText(base.h) && isTime(base.at) && Array.isArray(base.seen) ? { v: base.v, h: base.h, at: base.at, seen: names(base.seen), of: String(base.of) } : NO_BASE))
  const said = (text: string): string | null => (text === 'null' ? null : text)
  return { ...item, at: Math.trunc(item.at), seen: names(item.seen), gone: item.gone === true, binned: item.binned === true, bases, value: said(value.slice(1)), baseValues: said(baseValue.slice(1, -1)) }
}

/** A state as it was written, or that it is not one: half arrived, damaged, or of a newer app. */
export async function unpackState(bytes: Buffer): Promise<ReadState> {
  const zip = createGunzip({ chunkSize: 128 * 1024 })
  const text = new StringDecoder('utf8')
  const hash = createHash('sha256')
  const items: StateItem[] = []
  let head: StateHead | null = null
  let pictures: string[] = []
  let ended = false
  let open: string[] = []
  let lines = 0
  let rest = ''
  let size = 0
  try {
    zip.end(bytes)
    for await (const chunk of zip as AsyncIterable<Buffer>) {
      size += chunk.length
      if (size > MOST_STATE_BYTES) return { is: 'damaged' }
      const parts = (rest + text.write(chunk)).split('\n')
      rest = parts.pop()!
      if (parts.length === 0) continue
      hash.update(parts.join('\n') + '\n')
      for (const line of parts) {
        lines++
        if (ended) return { is: 'damaged' }
        if (lines === 1) {
          head = readHead(`${line}}`)
          if (!head) return { is: 'damaged' }
          if (head.format > STATE_FORMAT) return { is: 'newer' }
        } else if (lines === 2) pictures = (JSON.parse(line.slice(line.indexOf('['))) as unknown[]).filter(isText)
        else if (lines === 3) continue
        else if (line === ']' && open.length === 0) ended = true
        else if (open.push(line) === 3) {
          const item = readItem(open[0]!, open[1]!, open[2]!)
          open = []
          if (!item) return { is: 'damaged' }
          items.push(item)
        }
      }
      await new Promise<void>((resolve) => setImmediate(resolve))
    }
    rest += text.end()
    // Of a newer version, which may write it another way altogether.
    if (lines === 0 && Number(/^\{"format":(\d+)/.exec(rest)?.[1]) > STATE_FORMAT) return { is: 'newer' }
    if (!head || !ended || rest !== `,"sha256":"${hash.digest('hex')}"}`) return { is: 'damaged' }
    return { is: 'whole', head, pictures, items }
  } catch {
    return { is: 'damaged' }
  } finally {
    zip.destroy()
  }
}

/** Whose a state is, from its first bytes. */
export async function headOf(start: Buffer): Promise<StateHead | null> {
  const text = await new Promise<string>((resolve) => gunzip(start, { finishFlush: constants.Z_SYNC_FLUSH }, (_error, out) => resolve(out?.toString('utf8') ?? '')))
  const end = text.indexOf('\n')
  try {
    return end < 0 ? null : readHead(`${text.slice(0, end)}}`)
  } catch {
    return null
  }
}
