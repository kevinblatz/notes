/** The kept candles are in every copy of his notes: a backup, the daily copy, the notes put back after damage; and an older version of the app opens the file all the same. Everything here is made up. */
import { closeSync, createWriteStream, openSync, readFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pipeline } from 'node:stream/promises'
import { afterEach, describe, expect, it } from 'vitest'
import yauzl from 'yauzl'
import yazl from 'yazl'
import { ctMoment } from '@shared/bias/clock'
import type { ImportMode } from '@shared/types'
import { BackupReader, exportBackup, importBackup } from '../../src/main/store/backup'
import { dailyCopyAtStart } from '../../src/main/store/dailyCopy'
import { Library } from '../../src/main/store/library'
import { finishRecovery, prepareRecovery } from '../../src/main/store/recover'
import { listCopies, notesDamage, prepareProfile } from '../../src/main/store/upgradeCopy'
import { cleanupTempDirs, tempDir, text } from './helpers'
import { madeDay } from './made-candles'
import { runOlderVersion, runThisVersion, seedProfile } from './upgrade-seed'

const opened: Array<{ close: () => void }> = []
const keep = <T extends { close: () => void }>(thing: T): T => (opened.push(thing), thing)
afterEach(() => {
  for (const thing of opened.splice(0)) thing.close()
  cleanupTempDirs()
})

const NOW = ctMoment('2026-12-14', 8 * 60)
const open = (): Library => keep(new Library(tempDir()))
const days = (lib: Library): string[] => lib.db.candles.all().map((day) => `${day.day} ${day.symbol} ${day.minutes}`)

async function backup(lib: Library): Promise<string> {
  const file = join(tempDir(), 'made.tnbackup')
  await exportBackup(lib, file, '1.0.0')
  return file
}
async function bring(lib: Library, file: string, mode: ImportMode): Promise<void> {
  const reader = await BackupReader.open(file)
  try {
    await importBackup(lib, reader, mode, { appVersion: '1.0.0' })
  } finally {
    reader.close()
  }
}

/** The archive's data, and the archive written again with it after `change`. */
async function withData(file: string, change?: (data: Record<string, unknown>) => void): Promise<Record<string, unknown>> {
  const files = await new Promise<Map<string, Buffer>>((done, fail) => {
    const got = new Map<string, Buffer>()
    yauzl.open(file, { lazyEntries: true }, (error, zip) => {
      if (error) return fail(error)
      zip.on('entry', (entry: yauzl.Entry) =>
        zip.openReadStream(entry, (_error, stream) => {
          const parts: Buffer[] = []
          stream!.on('data', (part: Buffer) => parts.push(part)).on('end', () => {
            got.set(entry.fileName, Buffer.concat(parts))
            zip.readEntry()
          })
        })
      )
      zip.on('end', () => done(got))
      zip.readEntry()
    })
  })
  const data = JSON.parse(files.get('data.json')!.toString('utf8')) as Record<string, unknown>
  if (!change) return data
  change(data)
  const out = new yazl.ZipFile()
  for (const [name, bytes] of files) out.addBuffer(name === 'data.json' ? Buffer.from(JSON.stringify(data)) : bytes, name)
  out.end()
  await pipeline(out.outputStream, createWriteStream(file))
  return data
}

describe('a backup', () => {
  it.each(['merge', 'replace'] as const)('has the kept days (%s): what is here stays, the fuller of two copies of a day wins', async (mode) => {
    const lib = open()
    lib.db.candles.keep('2026-12-08', 'MES=F', madeDay('2026-12-08'), 1)
    lib.db.candles.keep('2026-12-09', 'MESZ26.CME', madeDay('2026-12-09').slice(0, 700), 1)
    // Asked and not there: a note to the keeper, and no day.
    lib.db.candles.keep('2026-12-09', 'MES=F', [], 1)
    const file = await backup(lib)
    const other = open()
    other.db.candles.keep('2026-12-10', 'MES=F', madeDay('2026-12-10'), 1)
    other.db.candles.keep('2026-12-09', 'MESZ26.CME', madeDay('2026-12-09'), 1)
    await bring(other, file, mode)
    expect(days(other)).toEqual(['2026-12-08 MES=F 1380', '2026-12-09 MESZ26.CME 1380', '2026-12-10 MES=F 1380'])
    expect(other.db.candles.of('2026-12-08')[0]!.candles).toEqual(madeDay('2026-12-08'))
  })

  it('of before they were kept opens as ever, and leaves the days here alone', async () => {
    const lib = open()
    const file = await backup(lib)
    expect(Object.keys(await withData(file))).not.toContain('candles')
    lib.db.candles.keep('2026-12-08', 'MES=F', madeDay('2026-12-08'), 1)
    await bring(lib, file, 'replace')
    expect(days(lib)).toEqual(['2026-12-08 MES=F 1380'])
  })

  it('with a day in it that is not whole, or not that day’s, brings everything but that day', async () => {
    const lib = open()
    lib.createNote({ id: 'note-00000001', title: 'Plan', content: text('Plan'), tags: [], placement: { kind: 'row', index: 0 } })
    for (const day of ['2026-12-07', '2026-12-08', '2026-12-09']) lib.db.candles.keep(day, 'MES=F', madeDay(day), 1)
    const file = await backup(lib)
    await withData(file, (data) => {
      const candles = data.candles as Array<{ day: string; symbol: string; minutes: number; candles: string }>
      candles[0]!.candles = candles[0]!.candles.slice(0, 400)
      candles[1]!.day = '2026-12-04'
      candles.push({ ...candles[2]!, symbol: 'GC=F' }, { day: 'x', symbol: '', minutes: -1, candles: 'zzz' }, 7 as never)
    })
    const other = open()
    await bring(other, file, 'replace')
    expect(days(other)).toEqual(['2026-12-09 MES=F 1380'])
    expect(other.listLive()).toHaveLength(1)
  })
})

describe('the notes file', () => {
  it('keeps its number and an older version opens it, writes in it and leaves the days alone', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    runThisVersion(profile, '1.0.0', (library) => void library.db.candles.keep('2026-12-08', 'MES=F', madeDay('2026-12-08'), 1))
    const file = join(profile, 'library', 'notes.db')
    const db = new DatabaseSync(file)
    expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 2 })
    db.close()
    runOlderVersion(profile, (library) => library.createNote({ id: 'note-of-the-older1', title: 'Older', content: text('x'), tags: [], placement: { kind: 'row', index: 0 } }))
    runThisVersion(profile, '1.0.0', (library) => expect(days(library)).toEqual(['2026-12-08 MES=F 1380']))
  })

  it('the daily copy has them, and so have the notes put back after damage, with the days kept since', () => {
    const profile = tempDir()
    seedProfile(profile, '0.8.1')
    runThisVersion(profile, '1.0.0', (library) => {
      library.db.candles.keep('2026-12-08', 'MES=F', madeDay('2026-12-08'), 1)
      for (let n = 0; n < 30; n++) library.createNote({ id: `note-made-up-${n}`, title: `Made up ${n}`, content: text(`Words ${n} `.repeat(60)), tags: [], placement: { kind: 'row', index: 0 } })
    }, NOW)
    prepareProfile({ profile, version: '1.0.0', now: NOW })
    dailyCopyAtStart({ profile, version: '1.0.0', now: NOW })
    const copied = new DatabaseSync(join(listCopies(profile)[0]!.dir, 'library', 'notes.db'), { readOnly: true })
    expect(copied.prepare('SELECT day, minutes FROM day_candles').all()).toEqual([{ day: '2026-12-08', minutes: 1380 }])
    copied.close()

    runThisVersion(profile, '1.0.0', (library) => void library.db.candles.keep('2026-12-11', 'MES=F', madeDay('2026-12-11'), 2), NOW + 3_600_000)
    const file = join(profile, 'library', 'notes.db')
    const at = readFileSync(file).indexOf('Words 17 Words 17')
    const handle = openSync(file, 'r+')
    writeSync(handle, Buffer.alloc(4096, 0xa5), 0, 4096, Math.floor(at / 4096) * 4096)
    closeSync(handle)
    prepareRecovery(profile, notesDamage(profile)!)
    finishRecovery(profile, NOW)
    runThisVersion(profile, '1.0.0', (library) => {
      expect(days(library)).toEqual(['2026-12-08 MES=F 1380', '2026-12-11 MES=F 1380'])
      expect(library.db.candles.of('2026-12-11')[0]!.candles).toEqual(madeDay('2026-12-11'))
    }, NOW + 7_200_000)
  })
})
