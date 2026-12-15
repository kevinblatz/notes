import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { MAX_TRADE_VIDEOS } from '@shared/qTradeVideo'
import { TradeVideoStore, VideoError } from '../../src/main/qTradeVideoStore'

const trade = { id: 'video-test-a', createdAt: 771 }
const other = { id: 'video-test-b', createdAt: 772 }
const content = Buffer.concat([Buffer.from('000000186674797069736f6d', 'hex'), Buffer.alloc(5000, 42)])
let profile: string
let store: TradeVideoStore
let file: string
beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), 'q-video-'))
  store = new TradeVideoStore(profile)
  file = join(profile, 'Chart.mp4')
  await writeFile(file, content)
})
afterEach(async () => {
  store.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 5 })
})

async function load(id: string, range?: string, method = 'GET') {
  const request = new Request('tn-trade-video://local/example', { method, headers: range ? { range } : {} })
  return store.stream(trade, id, request, request.signal, () => {})
}

describe('Private trade video links', () => {
  it('keeps links after a restart and isolates IDs, reused trade IDs and file paths', async () => {
    const selected = await store.link(trade, file)
    expect(selected).toEqual({ id: expect.any(String), name: 'Chart.mp4', bytes: content.length })
    store.close()
    store = new TradeVideoStore(profile)
    expect(store.list(trade)).toEqual([selected])
    expect(store.list(other)).toEqual([])
    expect(store.list({ ...trade, createdAt: trade.createdAt + 1 })).toEqual([])
    expect(() => store.unlink(other, selected.id)).toThrow(VideoError)
    await expect(store.check(other, selected.id)).rejects.toThrow(VideoError)
    await expect(store.link(trade, file)).rejects.toThrow('already linked')
    await expect(store.link(other, file, selected.id)).rejects.toThrow(VideoError)
    const second = await store.link(other, file)
    store.unlink(trade, selected.id)
    expect(store.list(other)).toEqual([second])
    expect(await readFile(file)).toEqual(content)
    await expect(store.check(trade, selected.id)).rejects.toThrow(VideoError)
  })

  it('limits each trade independently while allowing replacements at capacity', async () => {
    for (let i = 0; i < MAX_TRADE_VIDEOS; i++) {
      const recording = join(profile, 'file-' + i + '.mp4')
      await writeFile(recording, Buffer.concat([content, Buffer.from([i])]))
      await store.link(trade, recording)
    }
    await expect(store.link(trade, file)).rejects.toThrow('Unlink')
    const first = store.list(trade)[0]!
    const linked = await store.link(trade, file, first.id)
    expect(store.list(trade)).toHaveLength(MAX_TRADE_VIDEOS)
    expect(store.list(trade)[0]).toEqual(linked)
    expect(await store.link(other, file)).toMatchObject({ name: 'Chart.mp4' })
  })

  it('forgets only permanently purged trade references and retains all original files', async () => {
    await store.link(trade, file)
    const keep = await store.link(other, file)
    store.forgetPurged([trade.id], () => true)
    expect(store.list(trade)).toHaveLength(1)
    store.forgetPurged([trade.id], () => false)
    expect(store.list(trade)).toHaveLength(0)
    expect(store.list(other)).toEqual([keep])
    store.forgetPurged('all', () => false)
    expect(store.list(other)).toHaveLength(0)
    expect(await readFile(file)).toEqual(content)
  })

  it('moves every link of a said-only trade to the trade from the file, once each, and refuses past the limit with nothing changed', async () => {
    const said = { id: 'video-test-said', createdAt: 773 }
    const recording = join(profile, 'second.mp4')
    await writeFile(recording, Buffer.concat([content, Buffer.from([1])]))
    const first = await store.link(said, file)
    const second = await store.link(said, recording)
    // The trade from the file already has the first video: it is not linked twice.
    const held = await store.link(trade, file)
    expect(store.move(said, trade).sort()).toEqual([first.id, second.id].sort())
    expect(store.list(said)).toEqual([])
    const byName = (items: { name: string }[]) => [...items].sort((a, b) => a.name.localeCompare(b.name))
    expect(byName(store.list(trade))).toEqual([held, second])
    expect(store.move(said, trade)).toEqual([])
    expect(store.move(trade, trade)).toEqual([])
    // Past the limit: refused, and every link stays where it was.
    for (let i = 0; i < MAX_TRADE_VIDEOS - 1; i++) {
      const extra = join(profile, 'full-' + i + '.mp4')
      await writeFile(extra, Buffer.concat([content, Buffer.from([2, i])]))
      await store.link(other, extra)
    }
    expect(() => store.move(trade, other)).toThrow(VideoError)
    expect(byName(store.list(trade))).toEqual([held, second])
    expect(store.list(other)).toHaveLength(MAX_TRADE_VIDEOS - 1)
    expect(await readFile(file)).toEqual(content)
  })

  it('keeps the previous link through failed replacement and requires explicit relinking after a move', async () => {
    const first = await store.link(trade, file)
    const moved = join(profile, 'renamed.mp4')
    await rename(file, moved)
    await expect(store.check(trade, first.id)).rejects.toThrow('missing')
    await expect(store.link(trade, moved, first.id, () => false)).rejects.toThrow(VideoError)
    expect(store.list(trade)).toEqual([first])
    const restored = await store.link(trade, moved, first.id)
    expect(restored.id).not.toBe(first.id)
    expect(store.list(trade)).toEqual([restored])
    const changed = Buffer.from(content)
    changed[123] = 7
    await writeFile(moved, changed)
    await expect(load(restored.id)).rejects.toThrow('changed')
    expect(await readFile(moved)).toEqual(changed)
  })

  it('rejects renamed text, directories, remote paths and files outside the supported containers', async () => {
    for (const path of [profile, 'relative.mp4', '//host/share/file.mov', '\\\\host\\share\\file.mov']) {
      await expect(store.link(trade, path)).rejects.toThrow(VideoError)
    }
    const unsupported = join(profile, 'hidden.txt')
    await writeFile(unsupported, content)
    await expect(store.link(trade, unsupported)).rejects.toThrow(VideoError)
    await writeFile(file, 'words'.repeat(300))
    await expect(store.link(trade, file)).rejects.toThrow(VideoError)
    expect(store.list(trade)).toEqual([])
  })

  it.skipIf(process.platform === 'win32')('rejects a symbolic link selected in place of a video', async () => {
    const link = join(profile, 'elsewhere.mp4')
    await symlink(file, link)
    await expect(store.link(trade, link)).rejects.toThrow(VideoError)
  })

  it('supports metadata, byte seeking and suffix ranges without leaking original filenames', async () => {
    const { id } = await store.link(trade, file)
    const head = await load(id, undefined, 'HEAD')
    expect(head.headers.get('content-type')).toBe('video/mp4')
    expect(head.headers.get('content-length')).toBe(String(content.length))
    expect(head.headers.get('accept-ranges')).toBe('bytes')
    expect(head.headers.get('cache-control')).toContain('no-store')
    expect(head.body).toBeNull()
    const full = await load(id)
    expect(full.status).toBe(200)
    expect(Buffer.from(await full.arrayBuffer())).toEqual(content)
    for (const [range, start, end] of [
      ['bytes=0-11', 0, 11],
      ['bytes=-9', content.length - 9, content.length - 1],
      ['bytes=4000-', 4000, content.length - 1],
      ['bytes=5000-9999', 5000, content.length - 1]
    ] as const) {
      const part = await load(id, range)
      expect(part.status).toBe(206)
      expect(part.headers.get('content-range')).toBe(`bytes ${start}-${end}/${content.length}`)
      expect(Buffer.from(await part.arrayBuffer())).toEqual(content.subarray(start, end + 1))
    }
    for (const range of ['bytes=40-30', 'bytes=-0', 'bytes=-', 'bytes=0-3,5-6', 'bytes=5012-', 'bytes=9999999999999999-']) {
      expect((await load(id, range)).status).toBe(416)
    }
    expect((await load(id, undefined, 'POST')).status).toBe(405)
  })

  it('seeks to the end of large files with only the selected bytes in memory', async () => {
    // Exercise 64-bit offsets on sparse filesystems. Windows may allocate the full size.
    const size = (process.platform === 'win32' ? 2 ** 22 : 2 ** 32) + 777
    await truncate(file, size)
    const { id } = await store.link(trade, file)
    const last = await load(id, 'bytes=-8')
    expect(last.status).toBe(206)
    expect(last.headers.get('content-range')).toBe(`bytes ${size - 8}-${size - 1}/${size}`)
    expect((await last.arrayBuffer()).byteLength).toBe(8)
    const stream = await load(id)
    const reader = stream.body!.getReader()
    expect((await reader.read()).value?.length).toBeLessThanOrEqual(128 * 1024)
    await reader.cancel()
  })
})
