/** The parts of the sync engine by themselves: names of versions, a state on the disk, the cloud folders. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { countersIn, headOf, keepHere, packState, type StateHead, type StateItem, stateName, unpackState } from '../../../src/main/sync/folder'
import { foundPlaces } from '../../../src/main/sync/places'
import { knows, short, verdict } from '../../../src/main/sync/versions'
import { cleanupTempDirs, tempDir } from '../helpers'

afterEach(cleanupTempDirs)

describe('names of versions', () => {
  it('a later one of a run has the earlier ones in it, and never the other way round', () => {
    expect(knows({ v: 'aa.7', seen: [] }, 'aa.3')).toBe(true)
    expect(knows({ v: 'aa.3', seen: [] }, 'aa.7')).toBe(false)
    expect(knows({ v: 'aa.7', seen: ['bb.4'] }, 'bb.4')).toBe(true)
    expect(knows({ v: 'aa.7', seen: ['bb.4'] }, 'bb.5')).toBe(false)
    expect(knows({ v: 'aa.7', seen: ['bb.4'] }, 'cc.1')).toBe(false)
  })

  it('of each run the last is enough, however long a note has been written in', () => {
    const names = Array.from({ length: 5000 }, (_, n) => `${n % 2 ? 'aa' : 'bb'}.${n}`)
    expect(short(names, 'cc.1').sort()).toEqual(['aa.4999', 'bb.4998'])
    expect(short(Array.from({ length: 5000 }, (_, n) => `run${n}.1`), 'cc.1').length).toBeLessThanOrEqual(200)
  })

  it('the one made from the other wins, and two made apart are a clash', () => {
    const mark = (v: string, h: string, seen: string[] = []): { v: string; h: string; at: number; seen: string[] } => ({ v, h, at: 1, seen })
    expect(verdict(undefined, mark('aa.1', 'x'))).toBe('take')
    expect(verdict(mark('aa.1', 'x'), mark('bb.2', 'y', ['aa.1']))).toBe('take')
    expect(verdict(mark('bb.2', 'y', ['aa.4']), mark('aa.3', 'x'))).toBe('keep')
    expect(verdict(mark('bb.2', 'y', ['aa.1']), mark('aa.3', 'x', ['aa.1']))).toBe('clash')
    expect(verdict(mark('bb.2', 'x'), mark('aa.3', 'x'))).toBe('same')
  })
})

const HEAD: StateHead = { format: 1, computer: 'cccccccccccc', counter: 12, name: 'Mac', app: '1.1.0', at: 1_790_000_000_000, took: { dddddddddddd: 4 }, was: [] }
const item = (id: string, value: unknown): StateItem => ({ key: `note/${id}`, v: 'aa.2', h: 'hash', at: 5, seen: ['bb.1'], gone: false, binned: false, bases: [{ v: 'aa.1', h: 'old', at: 4, seen: [], of: 'dddddddddddd' }], value: JSON.stringify(value), baseValues: '[{"text":"before"}]' })
async function* each(items: StateItem[]): AsyncGenerator<StateItem> {
  await Promise.resolve()
  yield* items
}

describe('a state on the disk', () => {
  const items = [item('one', { text: 'a line\nand another \u2028 “ü” 📈' }), item('two', { text: 'x'.repeat(400_000) })]

  it('comes back as it was, and is one JSON document', async () => {
    const bytes = await packState(HEAD, ['ab'.repeat(32)], each(items))
    expect(await unpackState(bytes)).toEqual({ is: 'whole', head: HEAD, pictures: ['ab'.repeat(32)], items })
    expect(await headOf(bytes.subarray(0, 4096))).toEqual(HEAD)
    expect(Object.keys(JSON.parse(gunzipSync(bytes).toString()) as object)).toContain('sha256')
    expect((await unpackState(await packState(HEAD, [], each([])))).is).toBe('whole')
  })

  it('cut short anywhere, with a byte changed, or of something else: it is not taken for one', async () => {
    const bytes = await packState(HEAD, [], each([items[0]!]))
    for (let cut = 0; cut < bytes.length; cut += 7) expect((await unpackState(bytes.subarray(0, cut))).is, `cut at ${cut}`).toBe('damaged')
    const text = gunzipSync(bytes).toString()
    expect((await unpackState(gzipSync(text.replace('a line', 'a lime')))).is).toBe('damaged')
    expect((await unpackState(gzipSync(`${text}\n`))).is).toBe('damaged')
    for (const other of ['', '{}', 'null', 'hello\nyou\n', '[1,2,3]']) expect((await unpackState(gzipSync(other))).is).toBe('damaged')
    expect((await unpackState(Buffer.alloc(0))).is).toBe('damaged')
  })

  it('of a newer app: it says so, also when it is written another way', async () => {
    expect((await unpackState(await packState({ ...HEAD, format: 2 }, [], each(items)))).is).toBe('newer')
    expect((await unpackState(gzipSync('{"format":3,"anything":"else"}'))).is).toBe('newer')
  })

  it('its name says which it is; doubles of a cloud and other files are not states', () => {
    expect(stateName(12)).toBe('state-0000000012.tnsync')
    expect(countersIn(['state-0000000012.tnsync', 'state-0000000003.tnsync', 'state-0000000013-DESKTOP.tnsync', 'state-0000000014 (1).tnsync', 'state-0000000015.tnsync.tmp', '.DS_Store', 'desktop.ini']).here).toEqual(expect.arrayContaining([3, 12]))
    expect(countersIn(['state-0000000013-DESKTOP.tnsync', 'state-0000000014 (1).tnsync', 'state-0000000015.tnsync.tmp']).here).toEqual([])
  })
})

describe('the cloud folders of a computer', () => {
  const home = (dirs: string[]): string => {
    // As the engine names it: Windows also has a short name for a folder (RUNNER~1).
    const dir = realpathSync.native(tempDir())
    for (const one of dirs) mkdirSync(join(dir, one), { recursive: true })
    return dir
  }

  it('Windows: OneDrive by what Windows says, once, and Dropbox where it is set to be', async () => {
    const dir = home(['OneDrive', 'OneDrive - Work', 'AppData/Local/Dropbox', 'Elsewhere/Dropbox'])
    writeFileSync(join(dir, 'AppData/Local/Dropbox/info.json'), JSON.stringify({ personal: { path: join(dir, 'Elsewhere/Dropbox') } }))
    const env = { OneDriveConsumer: join(dir, 'OneDrive'), OneDrive: join(dir, 'OneDrive'), OneDriveCommercial: join(dir, 'OneDrive - Work'), LOCALAPPDATA: join(dir, 'AppData/Local') }
    expect(await foundPlaces({ platform: 'win32', home: dir, env })).toEqual([
      { id: 'onedrive', name: 'OneDrive', path: join(dir, 'OneDrive') },
      { id: 'dropbox', name: 'Dropbox', path: join(dir, 'Elsewhere/Dropbox') }
    ])
  })

  it('the Mac: OneDrive, iCloud Drive and Google Drive where a Mac keeps them', async () => {
    const dir = home(['Library/CloudStorage/OneDrive-Personal', 'Library/CloudStorage/GoogleDrive-someone/My Drive', 'Library/Mobile Documents/com~apple~CloudDocs'])
    expect((await foundPlaces({ platform: 'darwin', home: dir, env: {} })).map(({ id, path }) => [id, path.slice(dir.length).replaceAll('\\', '/')])).toEqual([
      ['onedrive', '/Library/CloudStorage/OneDrive-Personal'],
      ['icloud', '/Library/Mobile Documents/com~apple~CloudDocs'],
      ['google', '/Library/CloudStorage/GoogleDrive-someone/My Drive']
    ])
  })

  it.runIf(process.platform === 'win32')('Windows is told to keep our folder on this disk, and all that is in it', async () => {
    const dir = home(['Trading Notes Sync/computers/abcdef12'])
    const file = join(dir, 'Trading Notes Sync', 'computers', 'abcdef12', 'state-0000000001.tnsync')
    writeFileSync(file, 'x')
    await keepHere(join(dir, 'Trading Notes Sync'))
    for (const path of [join(dir, 'Trading Notes Sync'), join(dir, 'Trading Notes Sync', 'computers'), file]) expect(execFileSync('attrib.exe', [path], { encoding: 'utf8' }).split(':')[0]).toContain('P')
  })

  it('none there: none found', async () => {
    expect(await foundPlaces({ platform: 'win32', home: home([]), env: { OneDrive: '/nowhere/OneDrive' } })).toEqual([])
    expect(await foundPlaces({ platform: 'darwin', home: home([]), env: {} })).toEqual([])
  })
})
