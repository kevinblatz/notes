/**
 * The exports waiting in Downloads: what the main process offers and lets the window read
 * (src/main/importFiles.ts), and the line's words and bookkeeping (trades/import/offers.ts).
 */
import { mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ImportFiles, MAX_IMPORT_FILE_BYTES, RECENT_MS } from '../../../src/main/importFiles'
import { agoText, fileKey, offersOf } from '../../../src/renderer/src/trades/import/offers'

const NOW = Date.UTC(2026, 10, 20, 22, 0, 0)
const EXPORT = readFileSync(resolve(__dirname, '../../fixtures/tradesyncer/leader-alone.csv'), 'utf8')
const dirs: string[] = []

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tn-downloads-'))
  dirs.push(dir)
  return dir
}

/** A file changed `agoMs` before NOW. */
function put(dir: string, name: string, text: string, agoMs = 60_000): string {
  const path = join(dir, name)
  writeFileSync(path, text)
  utimesSync(path, (NOW - agoMs) / 1000, (NOW - agoMs) / 1000)
  return path
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('the Downloads scan', () => {
  it('offers only .csv exports of the last two days, newest first, and never a path', () => {
    const dir = folder()
    put(dir, 'orders_history_1.csv', EXPORT, 2 * 60_000)
    put(dir, 'orders_history_2.CSV', EXPORT, 60 * 60_000)
    put(dir, 'old.csv', EXPORT, RECENT_MS + 60_000)
    put(dir, 'bank.csv', 'date,amount\n2026-11-20,12.00\n')
    put(dir, 'orders_history_1.txt', EXPORT)
    put(dir, 'empty.csv', '')
    const files = new ImportFiles(() => dir, () => NOW)
    const listed = files.list()
    expect(listed.map((file) => file.name)).toEqual(['orders_history_1.csv', 'orders_history_2.CSV'])
    expect(listed[0]).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), name: 'orders_history_1.csv', size: Buffer.byteLength(EXPORT), modifiedAt: NOW - 2 * 60_000 })
    expect(JSON.stringify(listed)).not.toContain(dir)
  })

  it('reads a file by the id it gave, and nothing else', () => {
    const dir = folder()
    put(dir, 'orders_history_1.csv', EXPORT)
    put(dir, 'secret.csv', 'not,an,export\n')
    const files = new ImportFiles(() => dir, () => NOW)
    const [offer] = files.list()
    expect(files.read(offer!.id)).toEqual({ name: 'orders_history_1.csv', text: EXPORT })
    expect(files.read('00000000-0000-0000-0000-000000000000')).toBeNull()
    expect(files.read(join(dir, 'secret.csv'))).toBeNull()
    expect(files.read('../secret.csv')).toBeNull()
  })

  it('keeps a file’s id from one look to the next, and forgets a file that is gone or changed into something else', () => {
    const dir = folder()
    const path = put(dir, 'orders_history_1.csv', EXPORT)
    const files = new ImportFiles(() => dir, () => NOW)
    const first = files.list()[0]!
    expect(files.list()[0]!.id).toBe(first.id)
    // Replaced by something that is not an export, after the look: not read.
    writeFileSync(path, 'hello\n')
    expect(files.read(first.id)).toBeNull()
    rmSync(path)
    expect(files.read(first.id)).toBeNull()
    expect(files.list()).toEqual([])
    expect(files.read(first.id)).toBeNull()
  })

  it('does not follow a link out of the folder, skips a file over 20 MB, and offers nothing without a folder', () => {
    const dir = folder()
    const elsewhere = folder()
    const outside = put(elsewhere, 'outside.csv', EXPORT)
    symlinkSync(outside, join(dir, 'link.csv'))
    put(dir, 'huge.csv', `${EXPORT.split('\n')[0]}\n${'x'.repeat(MAX_IMPORT_FILE_BYTES)}`)
    expect(new ImportFiles(() => dir, () => NOW).list()).toEqual([])
    expect(new ImportFiles(() => null, () => NOW).list()).toEqual([])
    expect(new ImportFiles(() => join(dir, 'no-such-folder'), () => NOW).list()).toEqual([])
  })
})

describe('the Downloads line', () => {
  const file = (name: string, agoMs: number, size = 100) => ({ id: `id-${name}`, name, size, modifiedAt: NOW - agoMs })

  it('says when a file arrived as he would', () => {
    expect([10_000, 2 * 60_000, 59 * 60_000, 3 * 3_600_000, 30 * 3_600_000, 50 * 3_600_000, -5000].map(agoText)).toEqual(['just now', '2 min ago', '59 min ago', '3 h ago', 'yesterday', '2 days ago', 'just now'])
  })

  it('does not offer a file again once it is remembered by name, size and time', () => {
    const a = file('orders_history_1.csv', 120_000)
    const b = file('orders_history_1.csv', 60_000)
    expect(fileKey(a)).toBe(`orders_history_1.csv|100|${NOW - 120_000}`)
    expect(offersOf([a, b], [fileKey(a)])).toEqual([b])
    expect(offersOf([a, b], [])).toEqual([a, b])
  })
})
