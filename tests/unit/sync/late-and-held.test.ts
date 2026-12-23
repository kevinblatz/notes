/** Two computers: a file of the folder that cannot be opened or renamed, pictures that come late or never, and since when the other computer has not taken in what he wrote. */
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IMAGE_NODE } from '@shared/content'
import { syncWords } from '../../../src/renderer/src/components/syncWords'
import { cleanupTempDirs, makePng, tempDir } from '../helpers'
import type { Computer } from './computer'
import { MINUTE, two } from './loss-made'

/** The code a call fails with, by its name and what it is given; null: it does not. */
const fail = vi.hoisted(() => ({ on: null as null | ((name: string, args: unknown[]) => string | null) }))
vi.mock('node:fs', async (real) => (await import('./guard')).guardedFs(await real()))
vi.mock('node:fs/promises', async (real) => {
  const all: Record<string, unknown> = { ...(await import('./guard')).guardedPromises(await real<object>()) }
  const failing = (name: string, value: (...args: unknown[]) => unknown) => async (...args: unknown[]) => {
    const code = fail.on?.(name, args)
    if (code) throw Object.assign(new Error(`${code}: ${name} '${String(args[0])}'`), { code, syscall: name })
    return value(...args)
  }
  return Object.fromEntries(Object.entries(all).map(([name, value]) => [name, typeof value === 'function' ? failing(name, value as (...args: unknown[]) => unknown) : value]))
})
afterEach(() => {
  fail.on = null
  cleanupTempDirs()
})

const HOUR = 60 * MINUTE
const says = (c: Computer, now: number): string => syncWords(c.sync!.state(), now).join(' ')
const text = (c: Computer, id: string): string => c.library.db.getNote(id)?.plainText ?? ''
const pictures = (c: Computer): string => join(c.cloudDir, 'Trading Notes Sync', 'pictures')
const computers = (c: Computer): string => join(c.cloudDir, 'Trading Notes Sync', 'computers')
/** The states this computer has in the folder, the oldest first. */
function statesOf(c: Computer): string[] {
  const { computer } = JSON.parse(readFileSync(join(c.dir, 'sync-place.json'), 'utf8')) as { computer: string }
  return readdirSync(join(computers(c), computer)).filter((name) => name.endsWith('.tnsync')).sort().map((name) => join(computers(c), computer, name))
}
let shade = 1
const withCharts = (...ids: string[]) => ({
  type: 'doc' as const,
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'with a chart' }] }, ...ids.map((id) => ({ type: IMAGE_NODE, attrs: { attachmentId: id, width: 100, naturalWidth: 8, naturalHeight: 8 } })), { type: 'paragraph' }]
})
function chartIn(c: Computer, note: string): string {
  const { id } = c.library.importImage({ bytes: makePng(8, 8, [9, shade++, 9]), name: 'chart.png', width: 8, height: 8, preview: null })
  c.library.createNote({ id: note, title: null, content: withCharts(id), tags: [], placement: { kind: 'row', index: 0 } })
  return id
}
const empty = (dir: string): void => readdirSync(dir).forEach((name) => rmSync(join(dir, name)))

describe('its oldest state in the folder, which the next one is written over', () => {
  it.each([
    ['OneDrive took it off this disk and is not running', 'open', 'UNKNOWN'],
    ['another program holds its name', 'rename', 'EBUSY']
  ])('%s: what he writes goes over all the same', { timeout: 60_000 }, (_what, call, code) =>
    two(() => undefined, async ({ pc, mac, rounds, write }) => {
      for (let n = 0; n < 4; n++) {
        write(pc, 'note-1-here', `line ${n} again`)
        await rounds(2)
      }
      const oldest = statesOf(pc)[0]!
      fail.on = (name, args) => (name === call && args[1] !== 'r' && args[0] === oldest ? code : null)
      write(pc, 'note-3-here', 'line 3', 'must go over')
      await rounds(8)
      expect([pc.sync!.state().trouble, text(mac, 'note-3-here')]).toEqual([null, expect.stringContaining('must go over')])
    }))

  it.each([['before it has its new name', 1], ['in the middle of the bytes', 0.4]])('the app is killed %s: nothing half is taken in, and it goes on after the next start', (_what, part) =>
    two(() => undefined, async ({ pc, mac, rounds, write }) => {
      for (let n = 0; n < 4; n++) {
        write(pc, 'note-1-here', `line ${n} again`)
        await rounds(2)
      }
      const oldest = statesOf(pc)[0]!
      const before = readFileSync(oldest)
      let dead = false
      fail.on = (name, args) => ((dead ||= name === 'rename' && args[0] === oldest) ? 'EIO' : null)
      write(pc, 'note-3-here', 'line 3', 'must go over')
      await pc.tick('now')
      await pc.close()
      const now = readFileSync(oldest)
      expect(now.equals(before)).toBe(false)
      if (part < 1) writeFileSync(oldest, now.subarray(0, Math.floor(now.length * part)))
      fail.on = null
      await mac.tick('now')
      expect(text(mac, 'note-3-here')).toBe('line 3')
      await pc.open()
      await rounds(5)
      expect(text(mac, 'note-3-here')).toContain('must go over')
      expect(mac.print()).toEqual(pc.print())
      expect(statesOf(pc).length).toBeLessThanOrEqual(3)
      expect(mac.sync!.state().peers).toHaveLength(1)
    }))
})

describe('since when what he wrote has not been taken in there', () => {
  it('he wrote on the Mac on Monday and writes on the PC on Thursday: nothing is late', () =>
    two(() => undefined, async ({ pc, mac, clock, rounds, write }) => {
      write(mac, 'note-1-here', 'line 1', 'on Monday')
      await rounds()
      expect(says(pc, clock.now)).toMatch(/^Same as/)
      clock.now += 72 * HOUR
      await rounds(2)
      write(pc, 'note-2-here', 'line 2', 'on Thursday')
      clock.now += 10_000
      await pc.tick('now')
      expect(says(pc, clock.now)).toContain('takes it in when Trading Notes is open there')
      expect(says(pc, clock.now)).not.toContain("hasn't reached")
    }))
})

describe('pictures that are not here', () => {
  it('still on their way when the app is started again: they are not lost, and it is not all the same', () =>
    two(() => undefined, async ({ pc, mac, clock }) => {
      const id = chartIn(pc, 'note-chart-here')
      await pc.tick('now')
      // OneDrive carries them last.
      const aside = tempDir()
      const names = readdirSync(pictures(pc))
      for (const name of names) renameSync(join(pictures(pc), name), join(aside, name))
      const minutes = async (count: number): Promise<void> => {
        for (let n = 0; n < count; n++) {
          clock.now += MINUTE
          await mac.tick('now')
        }
      }
      const coming = '1 picture is still on its way through OneDrive. It shows up by itself.'
      await minutes(6)
      expect(text(mac, 'note-chart-here')).toContain('with a chart')
      expect(says(mac, clock.now)).toContain(coming)
      await mac.close()
      await mac.open()
      await minutes(3)
      expect(says(mac, clock.now)).toContain(coming)
      for (const name of names) renameSync(join(aside, name), join(pictures(pc), name))
      await minutes(2)
      expect(mac.picture(id)).toBe(pc.picture(id))
      expect(says(mac, clock.now)).toMatch(/^Same as/)
    }))

  it('one that never came: whenever another one comes the panel does not wait for it again', () =>
    two(() => undefined, async ({ pc, mac, clock, rounds }) => {
      chartIn(pc, 'note-chart-lost')
      await pc.tick('now')
      empty(pictures(pc))
      // Nobody has it whole any more.
      const files = pc.library.attachments.dir
      empty(files)
      for (let n = 0; n < 5; n++) {
        clock.now += MINUTE
        await mac.tick('now')
      }
      expect(says(mac, clock.now)).toContain('1 picture is still on its way')
      clock.now += 3 * HOUR
      await rounds(4)
      expect(says(mac, clock.now)).toMatch(/^Same as/)
      for (const [at, note] of ['note-chart-new', 'note-chart-next'].entries()) {
        const id = chartIn(pc, note)
        await rounds(3)
        expect(mac.picture(id)).toBe(pc.picture(id))
        expect(says(mac, clock.now), `after ${at + 1}`).toMatch(/^Same as/)
        clock.now += 20 * MINUTE
      }
    }))

  it('they come after more than an hour, one by one: from the first on the others are on their way again', () =>
    two(() => undefined, async ({ pc, mac, clock }) => {
      const ids = ['note-chart-1', 'note-chart-2', 'note-chart-3'].map((note) => chartIn(pc, note))
      await pc.tick('now')
      const aside = tempDir()
      const names = readdirSync(pictures(pc))
      for (const name of names) renameSync(join(pictures(pc), name), join(aside, name))
      const minutes = async (count: number): Promise<void> => {
        for (let n = 0; n < count; n++) {
          clock.now += MINUTE
          await mac.tick('now')
        }
      }
      await minutes(5)
      expect(mac.sync!.state().pictures).toBe(3)
      clock.now += 2 * HOUR
      await minutes(1)
      expect(mac.sync!.state().pictures).toBe(undefined)
      renameSync(join(aside, names[0]!), join(pictures(pc), names[0]!))
      await minutes(1)
      expect(mac.sync!.state().pictures).toBe(2)
      for (const name of names.slice(1)) renameSync(join(aside, name), join(pictures(pc), name))
      await minutes(2)
      expect(mac.sync!.state().pictures).toBe(undefined)
      for (const id of ids) expect(mac.picture(id)).toBe(pc.picture(id))
    }))

  it('one damaged in the folder whose file here is held just when it is asked for (a virus scanner): it is written again the next time', () =>
    two(() => undefined, async ({ pc, mac, clock, rounds, write }) => {
      const id = chartIn(pc, 'note-chart-here')
      await pc.tick('now')
      for (const name of readdirSync(pictures(pc))) writeFileSync(join(pictures(pc), name), readFileSync(join(pictures(pc), name)).subarray(0, 20))
      let held = 0
      fail.on = (name, args) => (name === 'readFile' && String(args[0]).startsWith(pc.library.attachments.dir) && String(args[0]).includes(id) && ++held ? 'EBUSY' : null)
      await rounds(3)
      expect(held).toBeGreaterThan(0)
      fail.on = null
      for (let n = 0; n < 5; n++) {
        write(mac, 'note-1-here', `on the Mac ${n}`)
        write(pc, 'note-2-here', `on the PC ${n}`)
        await rounds(3)
      }
      clock.now += HOUR
      await rounds(3)
      expect(mac.picture(id)).toBe(pc.picture(id))
    }))

  it('the record and the file of one are gone here, another is beside it: each comes back once, with its own bytes', () =>
    two(() => undefined, async ({ pc, mac, rounds }) => {
      const ids = ['note-chart-here', 'note-chart-two'].map((note) => chartIn(pc, note))
      await rounds(4)
      const was = ids.map((id) => pc.picture(id))
      pc.library.db.deleteAttachment(ids[0]!)
      for (const name of readdirSync(pc.library.attachments.dir).filter((one) => one.startsWith(ids[0]!))) rmSync(join(pc.library.attachments.dir, name))
      const note = pc.library.db.getNote('note-chart-here')!
      pc.library.saveNote({ id: note.id, expectedRevision: note.revision, content: withCharts(...ids) })
      pc.lookAgain()
      await rounds(5)
      for (const c of [pc, mac]) expect(ids.map((id) => c.picture(id))).toEqual(was)
      expect(pc.library.db.listAttachments().filter((row) => row.id === ids[0])).toHaveLength(1)
      for (const key of ['note-chart-here', 'note-chart-two']) {
        pc.library.trashNote(key)
        pc.library.purge([key])
      }
      await rounds(5)
      for (const c of [pc, mac]) expect([c.library.db.listAttachments(), c.library.db.getNote('note-chart-here')]).toEqual([[], null])
    }))
})
