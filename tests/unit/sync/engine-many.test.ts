/** Years of notes and trades: a round with nothing new costs almost nothing, and the app never stands still. */
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { join } from 'node:path'
import { mkdirSync, readdirSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import { openSync } from '../../../src/main/sync/engine'
import { cleanupTempDirs, tempDir } from '../helpers'
import { Computer } from './computer'
import { within } from '../pace'

afterEach(cleanupTempDirs)

const MANY = 3000
const MINUTE = 60_000

function fill(c: Computer, now: number): void {
  const { db } = c.library
  db.transaction(() => {
    for (let n = 0; n < MANY; n++) {
      const at = now - n * 60 * MINUTE
      const content = Array.from({ length: 12 }, (_, line) => ({ type: 'paragraph', attrs: { writtenAt: at }, content: [{ type: 'text', text: `note ${n} line ${line}: swept the low and went, nothing before ten` }] }))
      db.putNote({ id: `note-${n}-many`, kind: 'note', title: null, content: { type: 'doc', content }, tags: [], createdAt: at, updatedAt: at, deletedAt: null, extra: {}, revision: 1 } as never)
      db.putEntry({ id: `entry-${n}-many`, data: sanitizeEntryData({ kind: 'trade', day: '2026-11-16', loggedAt: at, instrument: 'MES', direction: 'long', entryPrice: 690000, exitPrice: 691000, contracts: 1, rawText: `trade ${n}` } as never, at), createdAt: at, updatedAt: at, deletedAt: null, revision: 1 } as never)
    }
    db.saveLayout({ rows: Array.from({ length: MANY }, (_, n) => ({ id: `row-${n}`, notes: [`note-${n}-many`] })) } as never)
  })
}

/** How long the longest stretch was in which nothing else could happen. */
async function longest(work: () => Promise<unknown>): Promise<{ longest: number; took: number }> {
  const delay = monitorEventLoopDelay({ resolution: 1 })
  delay.enable()
  await new Promise((resolve) => setTimeout(resolve, 20))
  delay.reset()
  const from = performance.now()
  await work()
  const took = performance.now() - from
  await new Promise((resolve) => setTimeout(resolve, 5))
  delay.disable()
  return { longest: delay.max / 1e6, took }
}

describe('3,000 notes and 3,000 trades', () => {
  it('go over in pieces, and then a round is next to nothing', { timeout: 120_000 }, async () => {
    const clock = { now: Date.UTC(2026, 10, 16, 15) }
    const cloudDir = join(tempDir(), 'OneDrive')
    mkdirSync(cloudDir)
    const [pc, mac] = [new Computer('PC', 'win32', tempDir(), cloudDir, clock, openSync), new Computer('Mac', 'darwin', tempDir(), cloudDir, clock, openSync)]
    await pc.open()
    fill(pc, clock.now)
    const told: Record<string, { longest: number; took: number }> = {}
    const round = async (c: Computer, what: string): Promise<void> => {
      clock.now += MINUTE
      told[what] = await longest(() => c.tick('now'))
    }
    await mac.open()
    told.start = await longest(() => pc.link())
    await round(pc, 'send')
    await mac.link()
    await round(mac, 'take')
    for (let n = 0; n < 4; n++) for (const c of [pc, mac]) await round(c, 'settle')
    expect(mac.library.listLive()).toHaveLength(MANY)
    expect(mac.library.loadJournal().entries).toHaveLength(MANY)
    const files = (): string[] => readdirSync(cloudDir, { recursive: true }).map(String).sort()
    const then = files()
    const quiet: number[] = []
    for (let n = 0; n < 10; n++) {
      await round(pc, 'quiet')
      quiet.push(told.quiet!.took)
      await round(mac, 'quiet')
    }
    expect(files()).toEqual(then)
    const note = pc.library.db.getNote('note-7-many')!
    pc.library.saveNote({ id: note.id, expectedRevision: note.revision, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'changed' }] }] } })
    await round(pc, 'send one')
    await round(mac, 'take one')
    expect(JSON.stringify(mac.library.db.getNote('note-7-many')!.content)).toContain('changed')
    // Measured: 0.5 ms for a round with nothing new, 40 ms the longest stretch for one changed note.
    // The bounds leave room for a machine that has other things to do.
    expect(quiet.sort((a, b) => a - b)[5]).toBeLessThan(within(20))
    for (const what of ['send one', 'take one']) expect(told[what]!.longest, what).toBeLessThan(within(250))
    expect(told.take!.longest).toBeLessThan(within(1000))
    await pc.close()
    await mac.close()
    pc.gone()
    mac.gone()
    expect(pc.thrown.concat(mac.thrown)).toEqual([])
  })
})
