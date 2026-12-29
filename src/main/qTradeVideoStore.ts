import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, existsSync, lstatSync } from 'node:fs'
import { lstat, open, realpath, type FileHandle } from 'node:fs/promises'
import { basename, extname, isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Readable } from 'node:stream'
import { MAX_TRADE_VIDEOS, type TradeVideo } from '@shared/qTradeVideo'
import type { VideoLink } from './store/backup'

export class VideoError extends Error {}
export const videoExtensions = ['mp4', 'm4v', 'mov', 'webm', 'mkv']
const unavailable = () => new VideoError('The linked video is missing, changed or unavailable.')
const invalid = () => new VideoError('Choose a local MP4, MOV, M4V, WebM or MKV video.')
const chunkSize = 128 * 1024

export interface VideoOwner {
  id: string
  createdAt: number
}
interface ClipRow {
  id: string
  file: string
  bytes: number
  signature: string
}
const info = ({ id, file, bytes }: ClipRow): TradeVideo => ({
  id,
  bytes,
  name: basename(file)
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
    .slice(0, 255)
})

function local(file: string): boolean {
  if (!isAbsolute(file) || file.startsWith('//') || file.startsWith('\\') || file.length > 32767) return false
  return process.platform !== 'win32' || (/^[A-Z]:[\\/]/i.test(file) && !file.slice(2).includes(':'))
}

/** Recognize common containers with a bounded header read. Chromium checks the codecs. */
function videoType(file: string, header: Buffer): string {
  const extension = extname(file).slice(1).toLowerCase()
  if (!videoExtensions.includes(extension)) throw invalid()
  if (extension === 'webm' || extension === 'mkv') {
    if (header.readUInt32BE(0) !== 0x1a45dfa3) throw invalid()
    if (header.includes('webm')) return 'video/webm'
    if (header.includes('matroska')) return 'video/x-matroska'
  } else if (header.toString('ascii', 4, 8) === 'ftyp' && header.readUInt32BE(0) >= 12) {
    const brand = header.toString('ascii', 8, 12)
    if (/^(?:isom|iso[0-9a-z]|mp4[12v]|avc1|av01|hvc1|hev1|M4V |qt  |dash|MSNV|XAVC|3gp.)$/i.test(brand)) return 'video/mp4'
  }
  throw invalid()
}

async function inspect(file: string) {
  if (!local(file) || !(await lstat(file)).isFile()) throw invalid()
  const path = await realpath(file)
  if (!local(path)) throw invalid()
  const handle = await open(path, 'r')
  try {
    const stat = await handle.stat({ bigint: true })
    const bytes = Number(stat.size)
    if (!stat.isFile() || !Number.isSafeInteger(bytes) || bytes < 32) throw invalid()
    const header = Buffer.alloc(Math.min(4096, bytes))
    if ((await handle.read(header, 0, header.length, 0)).bytesRead !== header.length) throw unavailable()
    const type = videoType(path, header)
    // The same selected file must still be here on each seek. Never read a
    // different file simply because it replaced the original at this path.
    const signature = createHash('sha256')
      .update([stat.dev, stat.ino, stat.size, stat.mtimeNs].join(':'))
      .update(header)
      .digest('hex')
    return { handle, file: path, bytes, signature, type }
  } catch (error) {
    await handle.close()
    throw error
  }
}

/**
 * A private sidecar outside the library. Paths never enter journal saves, exported backups, or IPC.
 * Only the copy a Replace makes by itself of what was here names them, so that putting it back
 * brings the links back too.
 */
export class TradeVideoStore {
  private database?: DatabaseSync
  readonly path: string
  constructor(profile: string) {
    this.path = join(profile, 'trade-videos.sqlite')
  }

  private db(): DatabaseSync {
    if (this.database) return this.database
    if (existsSync(this.path) && !lstatSync(this.path).isFile()) throw unavailable()
    const db = new DatabaseSync(this.path)
    try {
      if (process.platform !== 'win32') chmodSync(this.path, 0o600)
      db.exec(`
        PRAGMA secure_delete = ON;
        CREATE TABLE IF NOT EXISTS links(
          id TEXT PRIMARY KEY, owner TEXT NOT NULL, created INTEGER NOT NULL,
          file TEXT NOT NULL, bytes INTEGER NOT NULL, signature TEXT NOT NULL,
          UNIQUE(owner, created, file)
        ) STRICT;
      `)
      this.database = db
      return db
    } catch (error) {
      db.close()
      throw error
    }
  }

  close() {
    this.database?.close()
    this.database = undefined
  }

  private rows(owner: VideoOwner): ClipRow[] {
    if (!this.database && !existsSync(this.path)) return []
    return this.db()
      .prepare('SELECT id, file, bytes, signature FROM links WHERE owner = ? AND created = ? ORDER BY rowid LIMIT ?')
      .all(owner.id, owner.createdAt, MAX_TRADE_VIDEOS) as unknown as ClipRow[]
  }

  list(owner: VideoOwner): TradeVideo[] {
    return this.rows(owner).map(info)
  }

  /** Called only on a path returned by the native file picker. Relinking is one atomic update. */
  async link(
    owner: VideoOwner,
    file: string,
    replaceId?: string,
    stillCurrent: () => boolean = () => true
  ): Promise<TradeVideo> {
    const chosen = await inspect(file)
    await chosen.handle.close()
    if (!stillCurrent()) throw unavailable()
    const rows = this.rows(owner)
    if (replaceId && !rows.some((row) => row.id === replaceId)) throw unavailable()
    if (!replaceId && rows.length >= MAX_TRADE_VIDEOS) throw new VideoError('Unlink a video before adding another.')
    if (rows.some((row) => row.id !== replaceId && (row.file === chosen.file || row.signature === chosen.signature)))
      throw new VideoError('This video is already linked to this trade.')
    const { bytes, signature } = chosen
    const id = randomUUID()
    const args = [id, chosen.file, bytes, signature, owner.id, owner.createdAt]
    if (replaceId)
      this.db()
        .prepare('UPDATE links SET id = ?, file = ?, bytes = ?, signature = ? WHERE owner = ? AND created = ? AND id = ?')
        .run(...args, replaceId)
    else
      this.db()
        .prepare('INSERT INTO links (id, file, bytes, signature, owner, created) VALUES (?,?,?,?,?,?)')
        .run(...args)
    return info({ id, file: chosen.file, bytes, signature })
  }

  /**
   * Every video linked to one trade, linked to another instead (a said-only entry linked by hand
   * to the trade his file brought), in one transaction. A video that trade already has is not
   * linked twice: its second link goes. Refused, with nothing changed, when the trade would then
   * hold more than MAX_TRADE_VIDEOS. Returns the ids of the links that moved or went.
   */
  move(from: VideoOwner, to: VideoOwner): string[] {
    if (!this.database && !existsSync(this.path)) return []
    if (from.id === to.id && from.createdAt === to.createdAt) return []
    const db = this.db()
    const all = (owner: VideoOwner) =>
      db.prepare('SELECT id, file, bytes, signature FROM links WHERE owner = ? AND created = ? ORDER BY rowid').all(owner.id, owner.createdAt) as unknown as ClipRow[]
    const theirs = all(from)
    if (!theirs.length) return []
    const mine = all(to)
    const twice = (row: ClipRow) => mine.some((held) => held.file === row.file || held.signature === row.signature)
    const moving = theirs.filter((row) => !twice(row))
    if (mine.length + moving.length > MAX_TRADE_VIDEOS)
      throw new VideoError(`That trade would have more than ${MAX_TRADE_VIDEOS} videos. Unlink some first.`)
    const relink = db.prepare('UPDATE links SET owner = ?, created = ? WHERE id = ? AND owner = ? AND created = ?')
    const drop = db.prepare('DELETE FROM links WHERE id = ? AND owner = ? AND created = ?')
    db.exec('BEGIN')
    try {
      for (const row of theirs) {
        if (moving.includes(row)) relink.run(to.id, to.createdAt, row.id, from.id, from.createdAt)
        else drop.run(row.id, from.id, from.createdAt)
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return theirs.map((row) => row.id)
  }

  unlink(owner: VideoOwner, id: string) {
    const result = this.db()
      .prepare('DELETE FROM links WHERE owner = ? AND created = ? AND id = ?')
      .run(owner.id, owner.createdAt, id)
    if (result.changes !== 1) throw unavailable()
  }

  links(): VideoLink[] {
    if (!this.database && !existsSync(this.path)) return []
    return this.db().prepare('SELECT owner, created, file, bytes, signature FROM links ORDER BY rowid').all() as unknown as VideoLink[]
  }

  /** Links from such a copy: only for trades that are here, none twice, and none more than a trade may have. What a file is, is checked when it is played. */
  putBack(links: readonly VideoLink[], exists: (owner: VideoOwner) => boolean) {
    const wanted = links.filter((link) => local(link.file) && exists({ id: link.owner, createdAt: link.created }))
    if (!wanted.length) return
    const insert = this.db().prepare('INSERT INTO links (id, file, bytes, signature, owner, created) VALUES (?,?,?,?,?,?)')
    for (const { owner, created, file, bytes, signature } of wanted) {
      const held = this.rows({ id: owner, createdAt: created })
      if (held.length >= MAX_TRADE_VIDEOS || held.some((row) => row.file === file || row.signature === signature)) continue
      insert.run(randomUUID(), file, bytes, signature, owner, created)
    }
  }

  /** Forget only links whose journal entry was actually purged. Trash is recoverable. */
  forgetPurged(ids: string[] | 'all', exists: (owner: VideoOwner) => boolean) {
    if (!this.database && !existsSync(this.path)) return
    const db = this.db()
    const selected = ids === 'all' ? null : new Set(ids)
    const owners = db
      .prepare('SELECT DISTINCT owner AS id, created AS createdAt FROM links')
      .all() as unknown as VideoOwner[]
    const discard = db.prepare('DELETE FROM links WHERE owner = ? AND created = ?')
    db.exec('BEGIN')
    try {
      for (const owner of owners) {
        if ((!selected || selected.has(owner.id)) && !exists(owner)) discard.run(owner.id, owner.createdAt)
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  private async openClip(owner: VideoOwner, id: string) {
    const row = this.rows(owner).find((item) => item.id === id)
    if (!row) throw unavailable()
    const video = await inspect(row.file).catch(() => {
      throw unavailable()
    })
    if (video.signature !== row.signature || video.bytes !== row.bytes || video.file !== row.file) {
      await video.handle.close()
      throw unavailable()
    }
    return video
  }

  async check(owner: VideoOwner, id: string) {
    const video = await this.openClip(owner, id)
    await video.handle.close()
  }

  async stream(owner: VideoOwner, id: string, request: Request, signal: AbortSignal, onEnd: () => void): Promise<Response> {
    let handle: FileHandle | undefined
    let streaming = false
    try {
      if (!['HEAD', 'GET'].includes(request.method)) return new Response(null, { status: 405 })
      const video = await this.openClip(owner, id)
      handle = video.handle
      signal.throwIfAborted()
      const range = request.headers.get('range')
      const part = byteRange(range, video.bytes)
      if (!part) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + video.bytes } })
      const { start, end } = part
      const headers = new Headers({
        'Content-Type': video.type,
        'Content-Length': String(end - start + 1),
        'Cache-Control': 'private, no-store',
        'Accept-Ranges': 'bytes',
        'X-Content-Type-Options': 'nosniff'
      })
      if (range) headers.set('Content-Range', `bytes ${start}-${end}/${video.bytes}`)
      const init = { status: range ? 206 : 200, headers }
      if (request.method === 'HEAD') return new Response(null, init)
      const reader = handle.createReadStream({ start, end, autoClose: true, highWaterMark: chunkSize, signal })
      reader.once('close', onEnd)
      // Bound the web stream in bytes, not in chunks. A multi-hour recording
      // never becomes a Blob or an IPC payload.
      const body = Readable.toWeb(reader, {
        strategy: { highWaterMark: chunkSize, size: (chunk: Uint8Array) => chunk.byteLength }
      })
      const response = new Response(body as unknown as NonNullable<ConstructorParameters<typeof Response>[0]>, init)
      streaming = true
      return response
    } finally {
      if (!streaming) {
        onEnd()
        await handle?.close()
      }
    }
  }
}

function byteRange(header: string | null, bytes: number) {
  if (header === null) return { start: 0, end: bytes - 1 }
  const match = /^bytes=(\d{0,16})-(\d{0,16})$/i.exec(header)
  if (!match || (!match[1] && !match[2])) return null
  const left = Number(match[1]),
    right = Number(match[2])
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) return null
  const start = match[1] ? left : Math.max(0, bytes - right)
  const end = match[1] && match[2] ? Math.min(right, bytes - 1) : bytes - 1
  return start <= end ? { start, end } : null
}
