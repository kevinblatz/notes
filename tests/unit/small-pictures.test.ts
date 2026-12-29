/**
 * The small copies of his pictures: when a card or a tile shows one (src/shared/smallPicture.ts), and
 * where they lie, who gets them and when they go (src/main/store/attachments.ts, src/main/protocol.ts).
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_FONT_SIZE } from '@shared/content'
import { CARD_PICTURE, copyFor } from '@shared/smallPicture'
import { handleAttachmentRequests } from '../../src/main/protocol'
import { MAX_SMALL_BYTES } from '../../src/main/store/attachments'
import { Library } from '../../src/main/store/library'
import { cleanupTempDirs, makePng, tempDir } from './helpers'

const electron = vi.hoisted(() => ({ answer: null as null | ((request: { url: string }) => Promise<Response>) }))
vi.mock('electron', () => ({ protocol: { handle: (_scheme: string, answer: typeof electron.answer) => (electron.answer = answer), registerSchemesAsPrivileged: () => undefined } }))

describe('which copy a place shows', () => {
  const chart = { width: 1920, height: 1080 }

  it('the small one as long as it has every pixel the screen shows', () => {
    // A card with text of 17 pixels: the picture is 171 high and 304 wide.
    const card = { across: Infinity, down: 17 * CARD_PICTURE }
    for (const ratio of [1, 1.25, 1.5, 2]) expect(copyFor(chart, card, ratio), `at ${ratio}`).toBe('small')
    expect(copyFor(chart, card, 2.5)).toBe('preview')
    // The largest text there is.
    expect(copyFor(chart, { across: Infinity, down: MAX_FONT_SIZE * CARD_PICTURE }, 1)).toBe('preview')
    // Not compact: as wide as the card, and nothing says how wide that is.
    expect(copyFor(chart, { across: Infinity, down: Infinity }, 1)).toBe('preview')
  })

  it('a tile the picture fills and is cut by needs more of it than one it lies in whole', () => {
    // 400 x 300: whole it is 400 wide, filling it is 533 wide.
    expect(copyFor(chart, { across: 400, down: 300 }, 1.75)).toBe('small')
    expect(copyFor(chart, { across: 400, down: 300, cover: true }, 1.75)).toBe('preview')
    expect(copyFor(chart, { across: 400, down: 300, cover: true }, 1.25)).toBe('small')
  })

  it('a picture that is no larger itself, and one of unknown size that may show more', () => {
    expect(copyFor({ width: 720, height: 400 }, { across: 58, down: 38, cover: true }, 1)).toBe('preview')
    expect(copyFor({}, { across: 320, down: 200 }, 2)).toBe('small')
    expect(copyFor({}, { across: 320, down: 200 }, 2.5)).toBe('preview')
    // One of his notes' pictures in the strip under a trade, and a tile as large as the small copy.
    expect(copyFor({ width: null, height: null }, { across: 58, down: 38, cover: true }, 2)).toBe('small')
    expect(copyFor({ width: null, height: null }, { across: 454, down: 284, cover: true }, 1)).toBe('preview')
  })
})

describe('where the small copies lie', () => {
  let lib: Library
  const webp = (size = 40): Uint8Array => new Uint8Array(Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.alloc(size - 16, 7)]))
  const picture = () => lib.getAttachment(lib.importImage({ bytes: makePng(8, 6, [1, 2, 3]), name: 'made-up.png', width: 8, height: 6, preview: { bytes: makePng(4, 3, [1, 2, 3]), width: 4, height: 3 } }).id)!
  const small = (): string[] => {
    try {
      return readdirSync(join(lib.dataDir, 'attachments-small')).sort()
    } catch {
      return []
    }
  }
  const ask = async (id: string, variant: string): Promise<{ type: string | null; size: number; kept: string | null }> => {
    const answer = await electron.answer!({ url: `tn-attachment://file/${id}?v=${variant}` })
    return { type: answer.headers.get('content-type'), size: (await answer.arrayBuffer()).byteLength, kept: answer.headers.get('cache-control') }
  }

  beforeEach(() => {
    lib = new Library(join(tempDir(), 'library'))
    handleAttachmentRequests(lib)
  })
  afterEach(() => {
    lib.close()
    cleanupTempDirs()
  })

  it('beside the pictures and not among them, so an older version and a backup see what they always saw', () => {
    const row = picture()
    const before = readdirSync(lib.attachments.dir).sort()
    expect(lib.attachments.keepSmall(row, webp())).toBe(true)
    expect(small()).toEqual([`${row.id}.webp`])
    expect(readdirSync(lib.attachments.dir).sort()).toEqual(before)
    expect(lib.attachments.fileNames().sort()).toEqual(before)
    expect(lib.getAttachment(row.id)).toEqual(row)
  })

  it('a card is given the preview until there is one, and does not keep that as the small one', async () => {
    const row = picture()
    const preview = await ask(row.id, 'preview')
    expect(await ask(row.id, 'small')).toEqual({ ...preview, kept: 'no-store' })
    expect(preview.kept).toContain('immutable')
    lib.attachments.keepSmall(row, webp(64))
    expect(await ask(row.id, 'small')).toEqual({ type: 'image/webp', size: 64, kept: preview.kept })
    expect(await ask(row.id, 'preview')).toEqual(preview)
    expect((await ask(row.id, 'full')).size).toBe(row.byteSize)
  })

  it('takes nothing but a small WebP, and none of a picture that moves', () => {
    const row = picture()
    expect(lib.attachments.keepSmall(row, makePng(4, 3, [1, 2, 3]))).toBe(false)
    expect(lib.attachments.keepSmall(row, webp(MAX_SMALL_BYTES + 1))).toBe(false)
    expect(lib.attachments.keepSmall({ ...row, mime: 'image/gif' }, webp())).toBe(false)
    expect(small()).toEqual([])
  })

  it('goes with its picture, and when another file is put in the picture’s place', () => {
    const [gone, mended] = [picture(), picture()]
    for (const row of [gone, mended]) lib.attachments.keepSmall(row, webp())
    lib.attachments.remove(gone)
    expect(small()).toEqual([`${mended.id}.webp`])
    lib.attachments.store({ id: mended.id, bytes: makePng(9, 6, [3, 2, 1]), name: null, width: 9, height: 6, preview: null })
    expect(small()).toEqual([])
  })

  it('a start clears the ones whose picture an older version deleted, and what a power cut left', () => {
    const row = picture()
    // The folder is there from the first one on; a file of his in it is left alone.
    mkdirSync(lib.attachments.smallDir, { recursive: true })
    for (const name of ['0123456789ab-gone.webp', `${row.id}.webp`, `${row.id}.webp.77.tmp`, 'mine.txt']) writeFileSync(join(lib.attachments.smallDir, name), webp())
    lib.collectGarbage()
    expect(small()).toEqual([`${row.id}.webp`, 'mine.txt'].sort())
  })
})
