/** Two computers on one plain folder, for the tests beside this file. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openSync } from '../../../src/main/sync/engine'
import { tempDir } from '../helpers'
import { Computer } from './computer'

export const MINUTE = 60_000
export const doc = (...lines: string[]) => ({ type: 'doc' as const, content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) })
export interface Pair {
  pc: Computer
  mac: Computer
  clock: { now: number }
  rounds: (count?: number) => Promise<void>
  write: (c: Computer, id: string, ...lines: string[]) => void
}

export async function two(before: (pair: Pair) => void | Promise<void>, how: (pair: Pair) => Promise<void>): Promise<void> {
  const clock = { now: Date.UTC(2026, 10, 16, 15) }
  const cloudDir = join(tempDir(), 'One Drive – Privé')
  mkdirSync(cloudDir)
  const pc = new Computer('PC', 'win32', tempDir(), cloudDir, clock, openSync)
  const mac = new Computer('Mac', 'darwin', tempDir(), cloudDir, clock, openSync)
  const rounds = async (count = 6): Promise<void> => {
    for (let n = 0; n < count; n++)
      for (const c of [pc, mac]) {
        clock.now += MINUTE
        await c.tick('now')
      }
  }
  const write = (c: Computer, id: string, ...lines: string[]): void => {
    clock.now += 1000
    const note = c.library.db.getNote(id)
    if (note) c.library.saveNote({ id, expectedRevision: note.revision, content: doc(...lines) })
    else c.library.createNote({ id, title: null, content: doc(...lines), tags: [], placement: { kind: 'row', index: 99 } })
  }
  const pair: Pair = { pc, mac, clock, rounds, write }
  try {
    await pc.open()
    await mac.open()
    for (let n = 0; n < 6; n++) write(pc, `note-${n}-here`, `line ${n}`)
    await before(pair)
    await pc.link()
    await rounds(1)
    await mac.link()
    await rounds()
    await how(pair)
  } finally {
    for (const c of [pc, mac]) {
      if (c.sync) await c.close().catch(() => undefined)
      c.gone()
    }
  }
}
