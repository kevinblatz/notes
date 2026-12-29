import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { link, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { MAX_CHUNK_BYTES, ReplayStore } from '../../src/main/qReplayStore'

const disk = vi.hoisted(() => ({ available: 25 * 2 ** 30 }))
vi.mock('node:fs/promises', async (actual) => ({
  ...(await actual<typeof import('node:fs/promises')>()),
  statfs: async () => ({ bsize: 4096, bavail: disk.available / 4096 })
}))

let root: string
let store: ReplayStore
const fake = () => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x77, 0x65, 0x62, 0x6d]).buffer
async function record() {
  const now = Date.now()
  const id = await store.begin(now, 'video/webm;codecs=vp8')
  await store.append(id, fake(), now + 100)
  await store.finish(id, now + 250)
  return id
}
async function onlyClip() {
  const info = await store.info(null)
  const names = (await readdir(info.folder)).filter((n) => n.endsWith('.webm'))
  expect(names).toHaveLength(1)
  return join(info.folder, names[0]!)
}

beforeEach(async () => {
  disk.available = 25 * 2 ** 30
  root = await mkdtemp(join(tmpdir(), 'q-replay-'))
  store = new ReplayStore(root)
  await store.arm()
})
afterEach(async () => {
  await store.recover()
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
})

describe('Silent local recording storage', () => {
  it('orders concurrent chunks, closes independently, checks digests and survives cold start', async () => {
    const now = Date.now()
    const id = await store.queue(() => store.begin(now, 'video/webm; codecs=VP9'))
    const tail = new Uint8Array([6, 4, 1]).buffer
    await Promise.all([
      store.queue(() => store.append(id, fake(), now + 10)),
      store.queue(() => store.append(id, tail, now + 20)),
      store.queue(() => store.finish(id, now + 35))
    ])
    const two = await record()
    const opened = new ReplayStore(root)
    const info = await opened.info(null)
    expect(info.usedBytes).toBe(fake().byteLength * 2 + 3)
    expect(info.segments.find((x) => x.id === id)).toEqual({
      id,
      start: now,
      end: now + 35,
      bytes: 12,
      mime: 'video/webm;codecs=vp9',
      recovered: false
    })
    expect(await opened.verify([id, two])).toBe(true)
    expect(new Uint8Array(await opened.read(id))).toEqual(new Uint8Array([...new Uint8Array(fake()), 6, 4, 1]))
    expect(await opened.purge([two, two, '../not-a-file'])).toBe(1)
    expect(await opened.purge([two])).toBe(0)
    expect(await opened.verify([id])).toBe(true)
  })
  it('recovers an interrupted file without labeling it verified or deleting a pending segment', async () => {
    const now = Date.now() - 500
    const id = await store.begin(now, 'video/webm')
    await store.append(id, fake(), now + 450)
    expect(await store.purge([id])).toBe(0)
    expect((await store.info(null)).segments).toEqual([])
    await store.recover()
    const opened = new ReplayStore(root)
    expect((await opened.info(null)).segments).toMatchObject([{ id, recovered: true, start: now }])
    expect(await opened.verify([id])).toBe(false)
    expect(await opened.read(id)).toEqual(fake())
    await store.begin(now, 'video/webm')
    await store.recover()
    expect((await store.info(null)).segments).toHaveLength(1)
  })
  it('never grants access to paths or unrelated side files by id', async () => {
    const folder = (await store.info(null)).folder
    const file = join(folder, 'external.webm')
    await writeFile(file, new Uint8Array(fake()))
    const stranger = new ReplayStore(root)
    for (const path of [file, '../external.webm', 'external', '..', randomUUID()]) {
      await expect(stranger.read(path)).rejects.toThrow()
      expect(await stranger.purge([path])).toBe(0)
    }
    expect(await readFile(file)).toEqual(Buffer.from(fake()))
  })
  it('refuses tampered or multiply linked video files and survives a corrupt side file', async () => {
    const id = await record()
    const file = await onlyClip()
    const copy = Buffer.from(fake())
    copy[5] = 37
    await writeFile(file, copy)
    const reopened = new ReplayStore(root)
    expect(await reopened.verify([id])).toBe(false)
    await expect(reopened.read(id)).rejects.toThrow()
    await link(file, join(root, 'external.webm'))
    await expect(reopened.purge([id])).rejects.toThrow()
    expect((await new ReplayStore(root).info(null)).segments).toEqual([])
    expect(await readFile(file)).toEqual(copy)
  })
  it('says that a file moved away or deleted by hand is missing, and reads it again once it is back', async () => {
    const id = await record()
    const file = await onlyClip()
    await rename(file, file + '.away')
    await expect(store.read(id)).rejects.toThrow('This segment is missing, damaged or no longer in the active folder.')
    expect(await store.verify([id])).toBe(false)
    await rename(file + '.away', file)
    expect(new Uint8Array(await store.read(id))).toEqual(new Uint8Array(fake()))
    // Deleting one that is gone already deletes nothing, and it leaves the list.
    await rm(file)
    expect(await store.purge([id])).toBe(0)
    expect((await store.info(null)).segments).toEqual([])
  })
  it('does not adopt arbitrary folders or follow a symlink into a library', async () => {
    const parent = join(root, 'other')
    const library = join(root, 'library')
    await mkdir(parent)
    await mkdir(library)
    await expect(store.choose(library)).rejects.toThrow(/outside/)
    await symlink(library, join(parent, 'Q Replays'), process.platform === 'win32' ? 'junction' : 'dir')
    await expect(store.choose(parent)).rejects.toThrow()
    expect(await readdir(library)).toEqual([])
    await expect(store.choose('relative')).rejects.toThrow()
    await expect(store.choose('\\\\server\\path')).rejects.toThrow()
  })
  it('keeps the library separate when the profile is opened by an alternate path', async () => {
    const dir = process.platform === 'win32' ? 'junction' : 'dir'
    const actual = join(root, 'profile-long-name')
    const alias = join(root, 'profile-alias')
    const nested = join(actual, 'library', 'photos')
    await mkdir(nested, { recursive: true })
    await symlink(actual, alias, dir)
    const viaAlias = new ReplayStore(alias)
    await expect(viaAlias.choose(nested)).rejects.toThrow(/outside/)
    await expect(viaAlias.choose(join(alias, 'library'))).rejects.toThrow(/outside/)
    expect(await readdir(nested)).toEqual([])
    const archive = join(actual, 'library-archive')
    await mkdir(archive)
    await viaAlias.choose(archive)
    expect((await viaAlias.info(null)).segments).toEqual([])
    await writeFile(join(actual, 'q-replay-location.json'), JSON.stringify({ folder: join(nested, 'Q Replays') }))
    await expect(new ReplayStore(alias).arm()).rejects.toThrow(/outside/)
  })
  it('remembers an alternate drive without moving footage or falling back silently when offline', async () => {
    const first = await record()
    const parent = join(root, 'external')
    await mkdir(parent)
    await store.choose(parent)
    const next = await record()
    await store.choose(join(parent, 'Q Replays'))
    const current = new ReplayStore(root)
    expect((await current.info(null)).segments.map((s) => s.id)).toEqual([next])
    await rm(parent, { recursive: true })
    const offline = new ReplayStore(root)
    await expect(offline.arm()).rejects.toThrow()
    await offline.choose(null)
    expect((await offline.info(null)).segments.map((s) => s.id)).toEqual([first])
  })
  it('fails safely on low disk, stale timestamps, invalid codecs, oversized chunks and missing headers', async () => {
    const now = Date.now()
    await expect(store.arm(2)).rejects.toThrow()
    await expect(store.begin(now - 86400000, 'video/webm')).rejects.toThrow()
    await expect(store.begin(now, 'audio/webm')).rejects.toThrow()
    const id = await store.begin(now, 'video/webm')
    await expect(store.choose(null)).rejects.toThrow()
    await expect(store.begin(now, 'video/webm')).rejects.toThrow()
    await expect(store.append(id, new ArrayBuffer(80), now)).rejects.toThrow(/WebM/)
    await expect(store.append(id, new ArrayBuffer(MAX_CHUNK_BYTES + 1), now)).rejects.toThrow(/large/)
    await expect(store.append('random', fake(), now)).rejects.toThrow()
    await expect(store.append(id, fake(), now - 1000)).rejects.toThrow()
    disk.available = 2 ** 30
    await expect(store.append(id, fake(), now)).rejects.toThrow(/free/)
    await store.recover()
    await expect(store.arm()).rejects.toThrow(/free/)
    expect((await store.info(null)).segments).toEqual([])
  })
})
