import { createHash, randomUUID, type Hash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import {
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  statfs,
  unlink,
  writeFile,
  type FileHandle
} from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { ReplayInfo, ReplaySegment } from '@shared/qReplay'

// The journal and its backups never contain recordings. Each file is an
// independently playable WebM, registered only after its stream is closed.
// Its final name is the durable index. No manifest rebuild or giant JSON
// rewrite per segment, and an abrupt shutdown leaves earlier files intact.
const MiB = 2 ** 20
export const MIN_FREE_BYTES = 1024 * MiB
export const MAX_SEGMENT_BYTES = 128 * MiB
export const MAX_CHUNK_BYTES = 16 * MiB
export const MAX_SPAN_MS = 180_000
const MAX_CLOCK_DRIFT_MS = 30_000
const VIDEO = new Map([
  ['video/webm', 'webm'],
  ['video/webm;codecs=vp8', 'vp8'],
  ['video/webm;codecs=vp9', 'vp9'],
  ['video/webm;codecs=h264', 'h264']
])
const UUID = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'
const pattern = new RegExp('^q-(' + UUID + ')-(\\d{13})-(webm|vp8|vp9|h264)-(partial|(?:\\d{13})-[a-f0-9]{32})\\.webm$')
const marker = '.q-replay-storage-v1'
const markerText = 'Trading Notes · Q silent video segments\n'
export class ReplayError extends Error {}
const unavailable = () => new ReplayError('Recording folder unavailable. Reconnect the drive or choose a different folder.')
const interrupted = () => new ReplayError('Recording stopped unexpectedly. Check the chart window and free space.')
const missing = () => new ReplayError('This segment is missing, damaged or no longer in the active folder.')
const full = () => new ReplayError('Recording paused. Keep at least 1 GiB free and check your recording storage limit.')

interface Stored {
  file: string
  meta: ReplaySegment
  digest: string | null
  modified: number
}
interface Pending {
  id: string
  start: number
  end: number
  bytes: number
  mime: string
  file: string
  handle: FileHandle
  hash: Hash
}
const media = (file: string) => pattern.exec(file)
const isMissing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT'
function checkedClock(at: number): boolean {
  return Number.isSafeInteger(at) && Math.abs(Date.now() - at) < MAX_CLOCK_DRIFT_MS
}
function digest(hash: Hash) {
  return hash.digest('hex').slice(0, 32)
}
async function space(folder: string) {
  const fs = await statfs(folder)
  const available = fs.bavail * fs.bsize
  if (!Number.isFinite(available) || available < 0) throw unavailable()
  return available
}
async function regular(path: string) {
  const stat = await lstat(path)
  if (!stat.isFile() || stat.nlink !== 1) throw missing()
  return stat
}
// Compare like-for-like paths. In particular, Windows TEMP and profile paths
// can have a short (8.3) spelling while a folder picked by the user uses
// the expanded name. Resolve the library itself as it may be on a junction.
async function outsideLibrary(profile: string, parent: string): Promise<string> {
  const base = await realpath(parent)
  if (!isAbsolute(base) || base.startsWith('\\\\')) throw unavailable()
  const root = join(await realpath(profile), 'library')
  const library = await realpath(root).catch((error) => {
    if (isMissing(error)) return root
    throw unavailable()
  })
  for (const path of new Set([root, library])) {
    const inside = relative(path, base)
    if (!inside || (!isAbsolute(inside) && inside !== '..' && !inside.startsWith('..' + sep))) {
      throw new ReplayError('Choose a folder outside the Trading Notes library.')
    }
  }
  return base
}
async function validDirectory(folder: string) {
  if (!(await lstat(folder)).isDirectory()) throw unavailable()
  const file = join(folder, marker)
  if ((await regular(file)).size !== Buffer.byteLength(markerText) || (await readFile(file, 'utf8')) !== markerText)
    throw unavailable()
}
async function prepare(folder: string) {
  // Never adopt a preexisting, unrelated directory, including a symlink.
  try {
    await mkdir(folder, { mode: 0o700 })
    await writeFile(join(folder, marker), markerText, { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw unavailable()
  }
  await validDirectory(folder)
}
async function inspect(folder: string, name: string): Promise<Stored | null> {
  const match = media(name)
  if (!match) return null
  const file = join(folder, name)
  const info = await regular(file)
  if (info.size < 4 || info.size > MAX_SEGMENT_BYTES) return null
  const id = match[1]!
  const start = Number(match[2])
  const mime = Array.from(VIDEO).find((item) => item[1] === match[3])![0]
  const [at, hash] = match[4]!.split('-')
  const recovered = at === 'partial'
  const end = recovered ? Math.max(start + 1, Math.min(Math.round(info.mtimeMs), start + MAX_SPAN_MS)) : Number(at)
  if (!Number.isSafeInteger(end) || end <= start || end - start > MAX_SPAN_MS) return null
  return { file, meta: { id, start, end, mime, recovered, bytes: info.size }, modified: info.mtimeMs, digest: hash ?? null }
}
async function checkIdentity(item: Stored) {
  const info = await regular(item.file)
  if (info.size !== item.meta.bytes || info.mtimeMs !== item.modified) throw missing()
}
async function scan(folder: string) {
  const names = (await readdir(folder)).filter((name) => media(name))
  const files = new Map<string, Stored>()
  // Cap simultaneous filesystem requests even for a multi-year archive.
  for (let i = 0; i < names.length; i += 32) {
    const items = await Promise.all(
      names.slice(i, i + 32).map(async (name) =>
        inspect(folder, name).catch((error) => {
          if (isMissing(error) || error instanceof ReplayError) return null
          throw error
        })
      )
    )
    for (const item of items) if (item) files.set(item.meta.id, item)
  }
  return files
}

export class ReplayStore {
  private folder = ''
  private files = new Map<string, Stored>()
  private pending?: Pending
  private savedBytes = 0
  private limit = 50 * 1024 * MiB
  private readonly config: string
  private readonly defaultFolder: string
  constructor(private readonly profile: string) {
    this.config = join(profile, 'q-replay-location.json')
    this.defaultFolder = join(profile, 'Q Replays')
  }
  get active() {
    return !!this.pending
  }
  private operation: Promise<void> = Promise.resolve()
  private get used() {
    return this.savedBytes + (this.pending?.bytes ?? 0)
  }
  // IPC callers can overlap. The begin/append/finish/cleanup transitions are
  // always applied in invocation order, even under filesystem backpressure.
  queue<T>(run: () => Promise<T>): Promise<T> {
    const next = this.operation.then(run)
    this.operation = next.then(
      () => {},
      () => {}
    )
    return next
  }
  private async openFolder(folder: string, create: boolean) {
    await outsideLibrary(this.profile, dirname(folder))
    if (create) await prepare(folder)
    else await validDirectory(folder)
    const files = await scan(folder)
    this.folder = folder
    this.files = files
    this.savedBytes = Array.from(files.values()).reduce((sum, row) => sum + row.meta.bytes, 0)
  }
  private async ready() {
    if (!this.folder) {
      let folder = this.defaultFolder
      let first = false
      try {
        const stat = await regular(this.config)
        if (stat.size > 16384) throw unavailable()
        const data = JSON.parse(await readFile(this.config, 'utf8')) as { folder: unknown }
        if (
          typeof data.folder !== 'string' ||
          !isAbsolute(data.folder) ||
          !data.folder.endsWith(sep + 'Q Replays') ||
          data.folder.startsWith('\\\\')
        )
          throw unavailable()
        folder = data.folder
      } catch (error) {
        if (!isMissing(error)) throw unavailable()
        first = true
      }
      await this.openFolder(folder, first)
    } else await validDirectory(this.folder)
    return this.folder
  }
  async choose(parent: string | null) {
    if (this.active) throw new ReplayError('Stop recording before switching folders.')
    let folder = this.defaultFolder
    if (parent !== null) {
      if (!isAbsolute(parent) || parent.startsWith('\\\\')) throw unavailable()
      const base = await outsideLibrary(this.profile, parent)
      // Both selecting the drive and selecting its existing Q Replays folder
      // reopen that archive. Never silently nest a fresh one inside it.
      folder = base.endsWith(sep + 'Q Replays') ? base : join(base, 'Q Replays')
    }
    await prepare(folder)
    const temp = this.config + '.' + randomUUID() + '.tmp'
    await writeFile(temp, JSON.stringify({ folder }), { mode: 0o600, flag: 'wx' })
    try {
      await rename(temp, this.config)
    } finally {
      await unlink(temp).catch(() => {})
    }
    this.folder = ''
    await this.ready()
  }
  async info(selectedId: string | null): Promise<ReplayInfo> {
    const folder = await this.ready()
    return {
      folder,
      usedBytes: this.used,
      freeBytes: await space(folder),
      selectedId,
      segments: Array.from(this.files.values(), (v) => ({ ...v.meta })).sort((a, b) => a.start - b.start)
    }
  }
  async arm(limit = 50 * 1024 * MiB) {
    await this.ready()
    if (!Number.isSafeInteger(limit) || limit < 256 * MiB || limit > 64 * 1024 * 1024 * MiB)
      throw new ReplayError('Choose a recording limit between 256 MiB and 64 TiB.')
    if (this.active) throw new ReplayError('Close the current segment before starting another stream.')
    this.limit = limit
    await this.reserve(1)
  }
  private async reserve(bytes: number) {
    if (this.used + bytes > this.limit || (await space(this.folder)) < MIN_FREE_BYTES + bytes) throw full()
  }
  async begin(start: number, mime: string) {
    await this.ready()
    mime = mime.toLowerCase().replace(/\s/g, '')
    const code = VIDEO.get(mime)
    if (!code || !checkedClock(start) || this.active) throw interrupted()
    await this.reserve(1)
    const id = randomUUID()
    const file = join(this.folder, `q-${id}-${start}-${code}-partial.webm`)
    const handle = await open(file, 'wx', 0o600)
    this.pending = { id, start, end: start, bytes: 0, mime, file, handle, hash: createHash('sha256') }
    return id
  }
  async append(id: string, bytes: ArrayBuffer, end: number) {
    const p = this.pending
    if (!p || p.id !== id || !checkedClock(end) || end < p.end || end - p.start > MAX_SPAN_MS) throw interrupted()
    if (
      !(bytes instanceof ArrayBuffer) ||
      !bytes.byteLength ||
      bytes.byteLength > MAX_CHUNK_BYTES ||
      bytes.byteLength + p.bytes > MAX_SEGMENT_BYTES
    ) {
      throw new ReplayError('This video chunk is too large. Try a smaller recording resolution or bitrate.')
    }
    const data = Buffer.from(bytes)
    if (!p.bytes && (data.length < 4 || data.readUInt32BE(0) !== 0x1a45dfa3))
      throw new ReplayError('The encoder did not produce WebM video.')
    await this.ready()
    await this.reserve(data.byteLength)
    await p.handle.writeFile(data)
    p.hash.update(data)
    p.bytes += data.byteLength
    p.end = end
  }
  async finish(id: string, end: number) {
    const p = this.pending
    if (!p || p.id !== id) throw interrupted()
    if (!checkedClock(end) || end <= p.start || end - p.start > MAX_SPAN_MS) throw interrupted()
    await this.close(Math.max(end, p.end))
  }
  async recover() {
    await this.close(null)
  }
  private async close(end: number | null) {
    const p = this.pending
    if (!p) return
    this.pending = undefined
    try {
      if (p.bytes) await p.handle.sync()
    } finally {
      await p.handle.close()
    }
    await validDirectory(this.folder)
    if (!p.bytes) {
      await unlink(p.file)
      return
    }
    const stat = await regular(p.file)
    let file = p.file
    if (end !== null && stat.size === p.bytes) {
      file = p.file.replace(/partial\.webm$/, end + '-' + digest(p.hash) + '.webm')
      await rename(p.file, file)
    }
    const item = await inspect(this.folder, file.slice(this.folder.length + 1))
    if (!item) throw interrupted()
    this.files.set(p.id, item)
    this.savedBytes += item.meta.bytes
  }
  private async lookup(id: string) {
    await this.ready()
    const row = this.files.get(id)
    if (!row) throw missing()
    // Moved or deleted by hand since the folder was read: the same words as for a damaged one.
    await checkIdentity(row).catch((error) => {
      throw isMissing(error) ? missing() : error
    })
    return row
  }
  async read(id: string): Promise<ArrayBuffer> {
    const row = await this.lookup(id)
    const data = await readFile(row.file)
    if (
      data.byteLength !== row.meta.bytes ||
      data.readUInt32BE(0) !== 0x1a45dfa3 ||
      (row.digest && digest(createHash('sha256').update(data)) !== row.digest)
    )
      throw missing()
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
  }
  async verify(ids: string[]) {
    // Run outside the writer queue. Slow drives should never stall capture.
    if (!ids.length) return false
    try {
      const folder = await this.ready()
      for (const id of new Set(ids)) {
        const row = await this.lookup(id)
        if (!row.digest || row.meta.recovered) return false
        const hash = createHash('sha256')
        for await (const chunk of createReadStream(row.file)) hash.update(chunk)
        if (folder !== this.folder || this.files.get(id) !== row || digest(hash) !== row.digest) return false
      }
      return true
    } catch {
      return false
    }
  }
  async purge(ids: string[]) {
    await this.ready()
    let removed = 0
    for (const id of new Set(ids)) {
      const row = this.files.get(id)
      if (!row) continue
      try {
        await checkIdentity(row)
        await unlink(row.file)
        removed++
      } catch (error) {
        if (!isMissing(error)) throw missing()
      }
      this.files.delete(id)
      this.savedBytes -= row.meta.bytes
    }
    return removed
  }
}
