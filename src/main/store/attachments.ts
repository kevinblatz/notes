/**
 * Managed image files. Every screenshot a note uses is copied into the app's own
 * attachments folder, so notes keep their images when the original file moves or is deleted.
 * The full-resolution original is always kept; a smaller preview sits beside it.
 *
 * In a folder of their own (attachments-small) lie the small copies that cards and tiles show
 * (shared/smallPicture.ts). They are only a convenience, made again from the picture whenever one is
 * missing: no backup holds them, and an older version does not know of them.
 */
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { open, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AttachmentRow } from './db'
import { renameRetrying } from './rename'

export const MAX_IMAGE_BYTES = 40 * 1024 * 1024
export const MAX_PREVIEW_BYTES = 8 * 1024 * 1024
/** 720 × 720 pixels as they are, four bytes each: no small copy is larger. */
export const MAX_SMALL_BYTES = 720 * 720 * 4

export interface ImageKind {
  mime: string
  ext: string
}

/** Identify an image by its leading bytes. The file name and any declared type are ignored. */
export function sniffImage(bytes: Uint8Array): ImageKind | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return { mime: 'image/png', ext: '.png' }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: 'image/jpeg', ext: '.jpg' }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return { mime: 'image/webp', ext: '.webp' }
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a')) return { mime: 'image/gif', ext: '.gif' }
  return null
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let out = ''
  for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i]!)
  return out
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export class AttachmentError extends Error {}

export interface StoreImageInput {
  bytes: Uint8Array
  name: string | null
  width: number | null
  height: number | null
  preview: { bytes: Uint8Array; width: number; height: number } | null
  /** Reuse a specific ID (backup import). */
  id?: string
  createdAt?: number
}

export class AttachmentStore {
  readonly smallDir: string

  constructor(public readonly dir: string) {
    mkdirSync(dir, { recursive: true })
    this.smallDir = `${dir}-small`
  }

  /** Write the original (and preview, if given) and return the record to insert. */
  store(input: StoreImageInput): AttachmentRow {
    if (input.bytes.byteLength === 0) throw new AttachmentError('The image is empty.')
    if (input.bytes.byteLength > MAX_IMAGE_BYTES) {
      throw new AttachmentError(`The image is larger than ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB.`)
    }
    const kind = sniffImage(input.bytes)
    if (!kind) throw new AttachmentError('Only PNG, JPEG, WebP and GIF images can be added.')

    const id = input.id ?? randomUUID()
    // Of what was stored under this ID before, if anything was.
    this.removeSmall(id)
    const fileName = `${id}${kind.ext}`
    this.writeAtomic(fileName, input.bytes)

    let previewName: string | null = null
    if (input.preview && input.preview.bytes.byteLength > 0 && input.preview.bytes.byteLength <= MAX_PREVIEW_BYTES) {
      const previewKind = sniffImage(input.preview.bytes)
      if (previewKind) {
        previewName = `${id}.preview${previewKind.ext}`
        this.writeAtomic(previewName, input.preview.bytes)
      }
    }

    return {
      id,
      fileName,
      previewName,
      originalName: cleanName(input.name),
      mime: kind.mime,
      byteSize: input.bytes.byteLength,
      width: positiveInt(input.width),
      height: positiveInt(input.height),
      sha256: sha256Hex(input.bytes),
      createdAt: input.createdAt ?? Date.now()
    }
  }

  /** `store` for a picture of another computer, whose bytes are known to be what they should: nothing waits for the disk. */
  async bring(input: StoreImageInput & { id: string; sha256: string; createdAt: number }): Promise<AttachmentRow | null> {
    const kind = sniffImage(input.bytes)
    if (!kind || input.bytes.byteLength > MAX_IMAGE_BYTES) return null
    this.removeSmall(input.id)
    const fileName = `${input.id}${kind.ext}`
    await this.writeSoftly(fileName, input.bytes)
    const previewKind = input.preview && input.preview.bytes.byteLength <= MAX_PREVIEW_BYTES ? sniffImage(input.preview.bytes) : null
    const previewName = previewKind ? `${input.id}.preview${previewKind.ext}` : null
    if (previewName) await this.writeSoftly(previewName, input.preview!.bytes)
    return {
      id: input.id, fileName, previewName, originalName: cleanName(input.name), mime: kind.mime, byteSize: input.bytes.byteLength,
      width: positiveInt(input.width), height: positiveInt(input.height), sha256: input.sha256, createdAt: input.createdAt
    }
  }

  private async writeSoftly(fileName: string, bytes: Uint8Array): Promise<void> {
    const target = join(this.dir, fileName)
    const temp = `${target}.${process.pid}.tmp`
    const file = await open(temp, 'w')
    try {
      await file.writeFile(bytes)
      await file.sync()
    } finally {
      await file.close()
    }
    renameRetrying(temp, target)
  }

  private writeAtomic(fileName: string, bytes: Uint8Array): void {
    const target = join(this.dir, fileName)
    const temp = `${target}.${process.pid}.tmp`
    writeFileSync(temp, bytes, { flush: true })
    renameRetrying(temp, target)
  }

  /** Absolute path of a stored file. `fileName` always comes from a database row, never from user input. */
  pathOf(fileName: string): string {
    if (fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) throw new AttachmentError('Invalid attachment file name.')
    return join(this.dir, fileName)
  }

  originalPath(row: AttachmentRow): string {
    return this.pathOf(row.fileName)
  }

  /** The preview if one exists on disk, otherwise the original. */
  previewPath(row: AttachmentRow): string {
    if (row.previewName) {
      const preview = this.pathOf(row.previewName)
      if (existsSync(preview)) return preview
    }
    return this.pathOf(row.fileName)
  }

  /** The small copy, or null while there is none. */
  smallPath(row: AttachmentRow): string | null {
    const path = join(this.smallDir, `${row.id}.webp`)
    return existsSync(path) ? path : null
  }

  /** Keep a small copy the window made of a picture. A moving picture has none: it would stand still. */
  keepSmall(row: AttachmentRow, bytes: Uint8Array): boolean {
    if (row.mime === 'image/gif' || bytes.byteLength > MAX_SMALL_BYTES || sniffImage(bytes)?.ext !== '.webp') return false
    mkdirSync(this.smallDir, { recursive: true })
    const target = join(this.smallDir, `${row.id}.webp`)
    const temp = `${target}.${process.pid}.tmp`
    writeFileSync(temp, bytes)
    renameRetrying(temp, target)
    return true
  }

  private removeSmall(id: string): void {
    rmSync(join(this.smallDir, `${id}.webp`), { force: true })
  }

  /** Small copies of pictures that have no record any more, and leftovers of cut-off writes. */
  sweepSmall(known: ReadonlySet<string>): void {
    if (!existsSync(this.smallDir)) return
    for (const name of readdirSync(this.smallDir)) {
      const id = /^([A-Za-z0-9_-]{8,64})\.webp(\.\d+\.tmp)?$/.exec(name)
      if (!id || (!id[2] && known.has(id[1]!))) continue
      try {
        rmSync(join(this.smallDir, name), { force: true })
      } catch {
        // Held by another program: it goes at a later start.
      }
    }
  }

  hasOriginal(row: AttachmentRow): boolean {
    return existsSync(this.pathOf(row.fileName))
  }

  /**
   * Whether the picture on the disk is the one that was stored. After a power cut the file can be
   * there and be empty, or be full of zeros at its full size. 'changed': something else than was
   * stored that still opens as a picture, as far as its first bytes say.
   */
  async check(row: AttachmentRow): Promise<{ is: 'whole' } | { is: 'missing' } | { is: 'changed'; byteSize: number; sha256: string }> {
    let bytes: Buffer
    try {
      bytes = await readFile(this.pathOf(row.fileName))
    } catch {
      return { is: 'missing' }
    }
    const sha256 = sha256Hex(bytes)
    if (sha256 === row.sha256) return { is: 'whole' }
    return sniffImage(bytes) && bytes.length <= MAX_IMAGE_BYTES ? { is: 'changed', byteSize: bytes.length, sha256 } : { is: 'missing' }
  }

  remove(row: AttachmentRow): void {
    rmSync(this.pathOf(row.fileName), { force: true })
    if (row.previewName) rmSync(this.pathOf(row.previewName), { force: true })
    this.removeSmall(row.id)
  }

  /** Every picture file in the folder. Anything not named as this app names them is not ours. */
  fileNames(): string[] {
    return readdirSync(this.dir).filter((name) => /^[A-Za-z0-9_-]{8,64}(\.preview)?\.(png|jpg|webp|gif)$/.test(name))
  }

  /** False when it could not go now. */
  removeFile(fileName: string): boolean {
    try {
      rmSync(this.pathOf(fileName), { force: true })
      return true
    } catch {
      return false
    }
  }

  /** Delete leftovers of writes that were interrupted (crash or power loss mid-copy). */
  sweepTempFiles(): number {
    let removed = 0
    for (const name of readdirSync(this.dir)) {
      if (!name.endsWith('.tmp')) continue
      try {
        // Leave very fresh temp files alone in case another write is in progress.
        if (Date.now() - statSync(join(this.dir, name)).mtimeMs < 60_000) continue
        rmSync(join(this.dir, name), { force: true })
        removed++
      } catch {
        // Ignore: a file we cannot remove now will be retried next start.
      }
    }
    return removed
  }
}

function cleanName(name: string | null): string | null {
  if (typeof name !== 'string') return null
  const base = name.replace(/^.*[\\/]/, '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200)
  return base.length > 0 ? base : null
}

function positiveInt(value: number | null): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 100000 ? Math.round(value) : null
}
