/**
 * His PC and his Mac through a cloud folder, lived through: a few days written down for each point
 * of how it works (docs/SYNC.md), and days made from a number (days.ts).
 *
 *   SYNC_SEEDS=200     so many days made from numbers, and not the usual few
 *   SYNC_SEED=1234     the first number; with SYNC_SEEDS=1 that day alone
 *   SYNC_PLANS=folder  every day that goes wrong is kept there, as short as it got
 *   SYNC_PLAN=file     one of those again, and what each computer has after every step; a folder: all of them
 */
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import { cleanupTempDirs } from '../helpers'
import { madeDay } from '../made-candles'
import { FAIR } from './cloud'
import { type Computer, LESSONS, MEMORY, type OpenSync } from './computer'
import { live, type Plan, planOf, shortest, World } from './days'
import { dice, disk, seedIds } from './guard'
import { wordsIn } from './truth'

vi.mock('node:fs', async (real) => (await import('./guard')).guardedFs(await real()))
vi.mock('node:fs/promises', async (real) => (await import('./guard')).guardedPromises(await real()))
vi.mock('node:crypto', async (real) => (await import('./guard')).guardedCrypto(await real()))
afterEach(cleanupTempDirs)

const ENGINE = '../../../src/main/sync/engine'
const { openSync } = (await import(/* @vite-ignore */ `${ENGINE}.ts`)) as { openSync: OpenSync }
const none = (): number => 0.5
const SECOND = 1000

interface Two {
  world: World
  pc: Computer
  mac: Computer
  /** Everything goes both ways. */
  same(): Promise<void>
}

/** Two computers that are the same already, the PC with three notes of four lines and a trade. */
async function two(how: (two: Two) => Promise<void>, { linked = true } = {}): Promise<void> {
  seedIds(77)
  const world = new World(openSync)
  world.weather = FAIR
  const pc = await world.add('PC', 'win32')
  const mac = await world.add('Mac', 'darwin')
  const same = async (): Promise<void> => expect(await world.evening(), world.story.join('\n')).toEqual([])
  try {
    for (const id of ['note-aaaaaa', 'note-bbbbbb', 'note-cccccc']) {
      const lines = Array.from({ length: 4 }, () => `${world.word('p')} ${world.word()}`)
      world.truth.note(pc, id, 'write', () =>
        pc.library.createNote({ id, title: null, content: { type: 'doc', content: lines.map((line) => world.paragraph(pc, line)) }, tags: [], placement: { kind: 'row', index: 99 } })
      )
    }
    world.newEntry(pc, 'entry-aaaaaa', world.trade({ rawText: world.word(), entryMin: 600 }, pc))
    if (linked) await same()
    await how({ world, pc, mac, same })
    expect(pc.thrown.concat(mac.thrown)).toEqual([])
  } finally {
    await world.end()
    seedIds(null)
  }
}
const [A, B, C] = ['note-aaaaaa', 'note-bbbbbb', 'note-cccccc']
const text = (c: Computer, id: string): string => c.library.db.getNote(id)?.plainText ?? ''
const count = (all: string, part: string): number => all.split(part).length - 1
const files = (world: World, c: Computer): string[] => world.cloud.files(c.cloudDir)
const states = (world: World, c: Computer): string[] => files(world, c).filter((file) => file.endsWith('.tnsync'))
const rounds = async (world: World, c: Computer, n: number, apart = 10 * SECOND): Promise<void> => {
  for (; n > 0; n--) {
    world.clock.now += apart
    await c.tick('quiet')
  }
}

describe('the first link', () => {
  it('brings everything of the PC to an empty Mac: notes, pictures, trades, days, Q, the board and the pins', () =>
    two(
      async ({ world, pc, mac, same }) => {
        const roll = dice(5)
        for (let n = 0; n < 60; n++) world.act(pc, roll)
        pc.library.db.candles.keep('2026-11-13', 'MES=F', madeDay('2026-11-13'), pc.now())
        await same()
        expect(mac.library.listLive().length).toBe(pc.library.listLive().length)
        expect(mac.library.db.candles.all()).toHaveLength(1)
      },
      { linked: false }
    ))

  it('of a big journal is quick, and never more than two calls into the cloud at once', () =>
    two(
      async ({ world, pc, mac, same }) => {
        const roll = dice(6)
        pc.library.db.transaction(() => {
          for (let n = 0; n < 400; n++) {
            const id = world.newNote(pc, roll, `${world.word('p')} ${'words of an ordinary note '.repeat(40)} ${world.word()}`)
            if (n % 8 === 0) world.edit(pc, id, () => 0.85)
          }
          for (let n = 0; n < 200; n++) world.newEntry(pc, `entry-big-${n}`, world.trade({ rawText: `${world.word()} long`, entryMin: n + 300, resultPoints: n * 25 }, pc))
        })
        const from = Date.now()
        await same()
        expect(mac.library.listLive()).toHaveLength(403)
        expect(Date.now() - from).toBeLessThan(15_000)
      },
      { linked: false }
    ))

  it('of a Mac with notes of its own keeps a whole backup first, and then both have all', () =>
    two(
      async ({ world, mac, pc, same }) => {
        world.newNote(mac, none)
        world.newEntry(mac, 'entry-mac-aa', world.trade({ rawText: world.word(), entryMin: 700 }, mac))
        await same()
        expect(pc.library.listLive()).toHaveLength(4)
        const kept = disk.existsSync(mac.library.backupDir) ? disk.readdirSync(mac.library.backupDir) : []
        expect(kept.filter((name) => name.startsWith('before-sync-'))).toHaveLength(1)
      },
      { linked: false }
    ))

  it('of a Mac made from an older backup of the PC, written on since: each line once, none lost', async () => {
    seedIds(78)
    const world = new World(openSync)
    world.weather = FAIR
    try {
      const pc = await world.add('PC', 'win32')
      const note = world.newNote(pc, none, 'p900 w900')
      for (let n = 0; n < 5; n++) world.add2(pc, note, 99)
      world.newEntry(pc, 'entry-aaaaaa', world.trade({ rawText: world.word(), entryMin: 600 }, pc))
      const mac = await world.restored(pc, 'Mac')
      for (let n = 0; n < 4; n++) world.add2(pc, note, 99)
      world.extend(pc, note, 'p900')
      world.add2(mac, note, 1)
      world.add2(mac, note, 99)
      const own = world.newNote(mac, none)
      await pc.link()
      await mac.link()
      world.truth.stranger(mac, world.computers)
      expect(await world.evening(), world.story.join('\n')).toEqual([])
      expect(text(pc, note).split(/\bp\d+/)).toHaveLength(13)
      expect(text(pc, own)).not.toBe('')
    } finally {
      await world.end()
      seedIds(null)
    }
  })

  it('finds the PC’s notes in the cloud folder and says whose they are', () =>
    two(
      async ({ world, pc, mac }) => {
        await pc.link()
        await rounds(world, pc, 6)
        world.cloud.step(FAIR, none)
        const { on, places } = await mac.sync!.look()
        expect({ on, places: places.map(({ name, holds }) => ({ name, holds })) }).toEqual({ on: false, places: [{ name: 'OneDrive', holds: 'PC' }] })
        expect((await pc.sync!.look()).on).toBe(true)
      },
      { linked: false }
    ))
})

describe('writing on both', () => {
  it('in one note between two rounds: every line of both, once, in its place', () =>
    two(async ({ world, pc, mac, same }) => {
      world.add2(pc, A!, 0)
      world.add2(pc, A!, 3)
      world.extend(pc, A!, 'p1')
      world.add2(mac, A!, 99)
      world.extend(mac, A!, 'p7')
      world.extend(mac, A!, 'p3')
      await same()
    }))

  it('on lines beside each other: neither is doubled', () =>
    two(async ({ world, pc, mac, same }) => {
      world.extend(pc, A!, 'p3')
      world.extend(mac, A!, 'p5')
      await same()
      expect(count(text(mac, A!), 'p3 ')).toBe(1)
    }))

  it('in the same line: both stand', () =>
    two(async ({ world, pc, mac, same }) => {
      const [one, other] = [world.extend(pc, A!, 'p3'), world.extend(mac, A!, 'p3')]
      await same()
      expect(wordsIn(text(mac, A!))).toEqual(expect.arrayContaining([one, other]))
    }))

  it('in today’s log, made on both before they met: one log with the words of both', () =>
    two(async ({ world, pc, mac, same }) => {
      const [here, there] = [world.log(pc), world.log(mac)]
      world.add2(pc, here, 99)
      world.add2(mac, there, 99)
      await same()
      const logs = mac.library.listLive().filter((note) => note.extra.sessionLog)
      expect(logs).toHaveLength(1)
      world.add2(pc, world.log(pc), 99)
      world.add2(mac, world.log(mac), 99)
      await same()
      const days = mac.library.listLive().flatMap((note) => note.extra.sessionLog ?? [])
      expect(days).toHaveLength(2)
      expect(new Set(days).size).toBe(2)
    }))

  it('in two logs of one day with ids of their own, from before: one log with the words of both', () =>
    two(async ({ world, pc, mac, same }) => {
      const words: string[] = []
      for (const [c, id] of [[pc, 'zlog-of-pc'], [mac, 'alog-of-mac']] as const) {
        c.library.db.createNote({ id, title: 'Session log', content: { type: 'doc', content: [world.paragraph(c, `${world.word('p')} ${world.word()}`)] }, tags: [], placement: { kind: 'row', index: 0 } }, { sessionLog: '2026-11-13' })
        world.truth.made(c, id)
        words.push(...wordsIn(text(c, id)))
      }
      await same()
      const logs = pc.library.listLive().filter((note) => note.extra.sessionLog)
      expect(logs.map((note) => note.id)).toEqual(['alog-of-mac'])
      expect(wordsIn(logs[0]!.plainText).sort()).toEqual(words.sort())
    }))

  it('while the other throws the note away: it lives on', () =>
    two(async ({ world, pc, mac, same }) => {
      const word = world.extend(pc, A!, 'p3')
      world.truth.note(mac, A!, 'trash', () => void mac.library.trashNote(A!))
      await same()
      expect(text(mac, A!)).toContain(word)
    }))

  it('while the other deletes the note for good: it lives on', () =>
    two(async ({ world, pc, mac, same }) => {
      const word = world.extend(pc, A!, 'p3')
      world.truth.note(mac, A!, 'trash', () => void mac.library.trashNote(A!))
      world.truth.note(mac, A!, 'purge', () => void mac.library.purge([A!]))
      await same()
      expect(mac.library.listLive().find((note) => note.id === A)?.plainText).toContain(word)
    }))

  it('on one trade: the other field of each, and of the same field both are kept', () =>
    two(async ({ world, pc, mac, same }) => {
      const id = 'entry-aaaaaa'
      const lesson = world.word()
      const [one, other] = [world.word(), world.word()]
      world.saveEntry(pc, id, (data) => ({ review: { ...data.review, lesson } }), 'adds a lesson')
      world.saveEntry(mac, id, () => ({ starredAt: 1_790_000_000_000 }), 'puts a star')
      await same()
      const { data } = mac.library.db.getEntry(id)!
      expect([data.review.lesson, data.starredAt]).toEqual([lesson, 1_790_000_000_000])
      expect(mac.library.db.listTrashedEntries()).toHaveLength(0)
      world.saveEntry(pc, id, (now) => ({ rawText: `${now.rawText} ${one}` }), `adds ${one}`)
      world.saveEntry(mac, id, (now) => ({ rawText: `${now.rawText} ${other}` }), `adds ${other}`)
      await same()
      expect(mac.library.loadJournal().entries).toHaveLength(1)
    }))

  it('the page of one day on both: one page with the words of both', () =>
    two(async ({ world, pc, mac, same }) => {
      const words = [pc, mac].map((c) => {
        const word = world.word()
        world.newEntry(c, `page-of-${c.name.toLowerCase()}`, sanitizeEntryData({ kind: 'day', day: '2026-11-17', loggedAt: c.now(), dayNotes: { morning: `${word} the plan`, writeUps: [{ id: `up-${word}`, at: c.now(), text: `${word} after` }] } } as never, c.now()))
        return word
      })
      await same()
      const pages = mac.library.loadJournal().entries.filter((entry) => entry.data.kind === 'day')
      expect(pages).toHaveLength(1)
      for (const word of words) expect([count(pages[0]!.data.dayNotes!.morning, word), pages[0]!.data.dayNotes!.writeUps.filter((item) => item.text.includes(word)).length]).toEqual([1, 1])
    }))

  it('the same file brought in on both: each trade counts once, with his words from both', () =>
    two(async ({ world, pc, mac, same }) => {
      const words = [world.word(), world.word()]
      for (const [n, c] of [pc, mac].entries()) for (let nth = 0; nth < 3; nth++) world.newEntry(c, `import-${n}-${nth}x`, world.imported(c, nth, nth === 1 ? words[n] : ''))
      await same()
      const { entries } = mac.library.loadJournal()
      expect(entries.filter((entry) => entry.data.imported)).toHaveLength(3)
      const all = mac.library.db.listAllEntries().map((entry) => entry.data.rawText).join(' ')
      for (const word of words) expect(all).toContain(word)
    }))

  it('accounts on both, and the board on one: all of them', () =>
    two(async ({ world, pc, mac, same }) => {
      for (const c of [pc, mac]) {
        const config = c.library.getJournalConfig()
        c.library.saveJournalConfig({ ...config, accounts: [...config.accounts, { id: `acct-${c.name}`, name: c.name, firm: 'Sim', kind: 'sim', sizeCents: null, color: 'blue', archived: false }] })
        world.truth.account(`acct-${c.name}`)
      }
      const rows = pc.library.db.getLayout().rows
      pc.library.saveLayout({ rows: [rows[2], rows[0], rows[1]] })
      mac.library.setPins([C, A])
      await same()
      expect(mac.library.db.getLayout().rows.map((row) => row.notes)).toEqual([[C], [A], [B]])
      expect(pc.library.db.getPins()).toEqual([C, A])
      pc.library.setPins([C, A, B])
      mac.library.setPins([A])
      await same()
      expect([...mac.library.db.getPins()].sort()).toEqual([A, B])
    }))

  it('Q’s memory: what both told it stays, what he took away on one stays away', () =>
    two(async ({ world, pc, mac, same }) => {
      const memory = (c: Computer): Array<{ id: string }> => (JSON.parse(c.library.getPageStore()[MEMORY] ?? '{"facts":[]}') as { facts: Array<{ id: string }> }).facts
      const tell = (c: Computer, facts: unknown[]): void => c.library.savePageStore({ [MEMORY]: JSON.stringify({ v: 1, facts, lines: [] }) }, { at: c.now() })
      const fact = (id: string): unknown => ({ id, text: `${id} is a rule`, at: 1, kind: 'Rule' })
      tell(pc, [fact('one'), fact('two')])
      await same()
      expect(memory(mac).map(({ id }) => id)).toEqual(['one', 'two'])
      tell(mac, [fact('two')])
      world.truth.row(mac, MEMORY, 'one', null)
      await same()
      expect(memory(pc).map(({ id }) => id)).toEqual(['two'])
      tell(pc, [fact('two'), fact('three')])
      tell(mac, [fact('two'), fact('four')])
      mac.library.savePageStore({ [LESSONS]: '{"done":["a"],"notes":{"a":"mine"}}' }, { at: mac.now() })
      await same()
      expect(memory(pc).map(({ id }) => id).sort()).toEqual(['four', 'three', 'two'])
      expect(pc.library.getPageStore()[LESSONS]).toContain('mine')
    }))
})

describe('what he throws away', () => {
  it('is in Trash on the other, comes back when he takes it out there, and is gone when he deletes it for good', () =>
    two(async ({ world, pc, mac, same }) => {
      world.truth.note(pc, A!, 'trash', () => void pc.library.trashNote(A!))
      world.truth.entry(pc, 'entry-aaaaaa', 'trash', () => void pc.library.trashEntry('entry-aaaaaa'))
      await same()
      expect(mac.library.listTrash().map((item) => item.id).sort()).toEqual(['entry-aaaaaa', A])
      world.truth.note(mac, A!, 'restore', () => void mac.library.restoreNote(A!))
      await same()
      expect(pc.library.listLive()).toHaveLength(3)
      world.truth.note(mac, A!, 'trash', () => void mac.library.trashNote(A!))
      world.truth.note(mac, A!, 'purge', () => void mac.library.purge([A!]))
      await same()
      expect(pc.library.db.getNote(A!)).toBeNull()
      await pc.close()
      await pc.open()
      await same()
      expect(pc.library.db.getNote(A!)).toBeNull()
    }))

  it('a note that is only gone, not thrown away, goes to Trash on the other and is never deleted', () =>
    two(async ({ world, pc, mac, same }) => {
      world.keepCopy(pc)
      const id = world.newNote(pc, none)
      const words = text(pc, id)
      await same()
      await world.putBack(pc)
      await same()
      expect(mac.library.db.getNote(id)?.deletedAt).toEqual(expect.any(Number))
      expect(text(mac, id)).toBe(words)
    }))

  it('more than twenty at once: a whole backup first', () =>
    two(async ({ world, pc, mac, same }) => {
      const ids = Array.from({ length: 25 }, () => world.newNote(pc, none))
      await same()
      for (const id of ids) world.truth.note(pc, id, 'trash', () => void pc.library.trashNote(id))
      await same()
      expect(disk.readdirSync(mac.library.backupDir).filter((name) => name.startsWith('before-sync-')).length).toBeGreaterThan(0)
    }))

  it('the sync folder itself: nothing here is thrown away for it, and it is made again', () =>
    two(async ({ world, pc, mac, same }) => {
      disk.rmSync(join(pc.cloudDir, 'Trading Notes Sync'), { recursive: true })
      world.cloud.step(FAIR, none)
      world.add2(mac, B!, 1)
      await same()
      expect(pc.library.listLive()).toHaveLength(3)
      expect(states(world, pc).length).toBeGreaterThan(1)
    }))
})

describe('while he works', () => {
  it('nothing changes in the note he is typing in, and nothing at all while he is in the middle of something', () =>
    two(async ({ world, pc, mac, same }) => {
      const word = world.extend(pc, A!, 'p1')
      const other = world.extend(pc, B!, 'p9')
      await rounds(world, pc, 6)
      world.cloud.step(FAIR, none)
      mac.busy = 1
      await mac.tick('quiet')
      expect(text(mac, B!)).not.toContain(other)
      mac.leave = new Set([`note/${A!}` as const])
      await rounds(world, mac, 2)
      expect(text(mac, A!)).not.toContain(word)
      expect(text(mac, B!)).toContain(other)
      world.extend(mac, A!, 'p7')
      mac.leave.clear()
      await same()
    }))

  it('a note that is written over goes up in revision and leaves its earlier version', () =>
    two(async ({ world, pc, mac, same }) => {
      const before = { revision: mac.library.db.getNote(A!)!.revision, versions: mac.library.noteVersions(A!).length }
      world.save(pc, A!, (blocks) => blocks.slice(1))
      await same()
      expect(mac.library.db.getNote(A!)!.revision).toBeGreaterThan(before.revision)
      expect(mac.library.noteVersions(A!).length).toBeGreaterThan(before.versions)
    }))

  it('it sends once he has paused, not at every word, and does not wait for ever', () =>
    two(async ({ world, pc, same }) => {
      const newest = (): string => states(world, pc).sort().join()
      const before = newest()
      world.clock.now += 60 * SECOND
      await pc.tick('quiet')
      expect(newest()).toBe(before)
      world.add2(pc, A!, 1)
      await pc.tick('quiet')
      world.clock.now += 3 * SECOND
      await pc.tick('quiet')
      expect(newest()).toBe(before)
      world.clock.now += 10 * SECOND
      await pc.tick('quiet')
      const paused = newest()
      expect(paused).not.toBe(before)
      for (let n = 0; n < 14; n++) {
        world.add2(pc, A!, 1)
        world.clock.now += 5 * SECOND
        await pc.tick('quiet')
      }
      expect(newest()).not.toBe(paused)
      await same()
    }))

  it('two that rest say nothing for an hour, and each keeps its newest three', () =>
    two(async ({ world, pc, mac, same }) => {
      for (let n = 0; n < 6; n++) {
        world.add2(pc, A!, 1)
        await same()
      }
      const before = JSON.stringify([files(world, pc), files(world, mac)])
      const heard = [pc.applied.length, mac.applied.length]
      for (let n = 0; n < 60; n++) {
        for (const c of [pc, mac]) c.fuss()
        await rounds(world, pc, 1, 30 * SECOND)
        await rounds(world, mac, 1, 30 * SECOND)
        world.cloud.step(FAIR, none)
      }
      expect(JSON.stringify([files(world, pc), files(world, mac)])).toBe(before)
      expect([pc.applied.length, mac.applied.length]).toEqual(heard)
      const each = new Map<string, number>()
      for (const file of states(world, pc)) each.set(file.split('/').at(-2)!, (each.get(file.split('/').at(-2)!) ?? 0) + 1)
      expect([...each.values()].every((n) => n <= 3)).toBe(true)
      // More than three were written on each, and none was deleted: that would fill the cloud's own bin.
      expect(states(world, pc).filter((file) => Number(/state-(\d+)/.exec(file)![1]) > 5).length).toBeGreaterThan(1)
      expect([pc, mac].flatMap((one) => one.cloud.removed).filter((path) => path.endsWith('.tnsync'))).toEqual([])
    }))

  it('a state the cloud’s own program holds just now is left alone: the next one is a file of its own', () =>
    two(async ({ world, pc, same }) => {
      for (let n = 0; n < 5; n++) {
        world.add2(pc, A!, 1)
        await same()
      }
      pc.cloud.removed.length = 0
      pc.cloud.holds = /\.tnsync$/
      world.add2(pc, B!, 1)
      await same()
      expect(pc.sync!.state().trouble).toBeNull()
      expect(pc.cloud.removed.filter((path) => path.endsWith('.tnsync')).length).toBeGreaterThan(0)
    }))

  it('it says "Same as your Mac" with when, and stopping deletes nothing', () =>
    two(async ({ world, pc, mac, same }) => {
      world.add2(mac, A!, 1)
      await same()
      const state = pc.sync!.state()
      expect({ on: state.on, place: state.place?.name, peers: state.peers.map((peer) => peer.name) }).toEqual({ on: true, place: 'OneDrive', peers: ['Mac'] })
      expect(state.peers[0]!.lastTakenAt).toEqual(expect.any(Number))
      const before = files(world, mac)
      const words = pc.print()
      expect((await pc.sync!.stop()).on).toBe(false)
      world.add2(mac, A!, 1)
      await rounds(world, mac, 6)
      world.cloud.step(FAIR, none)
      await rounds(world, pc, 3)
      expect(pc.print()).toEqual(words)
      expect(files(world, mac).length).toBeGreaterThanOrEqual(before.length)
      await pc.close()
      await pc.open()
      expect(pc.sync!.state().on).toBe(false)
      await pc.link()
      await same()
    }))
})

describe('the cloud folder', () => {
  it('gone, full or held: he works on, it says so, and everything goes over when it is back', () =>
    two(async ({ world, pc, same }) => {
      for (const [fault, says] of [['gone', 'unreachable'], ['full', 'full'], ['held', null]] as const) {
        pc.cloud.fault = fault
        world.cloud.away(pc.cloudDir, fault === 'gone')
        world.add2(pc, A!, 1)
        await rounds(world, pc, 8)
        if (says) expect([fault, pc.sync!.state().trouble]).toEqual([fault, says])
        expect(pc.sync!.state().on).toBe(true)
        await same()
        expect(pc.sync!.state().trouble).toBeNull()
      }
    }))

  it('files cut short, damaged, of someone else or under another name are left alone', () =>
    two(async ({ world, pc, mac, same }) => {
      world.add2(pc, A!, 1)
      await rounds(world, pc, 6)
      world.cloud.step(FAIR, none)
      const newest = states(world, mac).filter((file) => disk.readFileSync(join(mac.cloudDir, file)).length > 0)
      const words = mac.print()
      const folder = newest[0]!.slice(0, newest[0]!.lastIndexOf('/'))
      // Every one of them cut, and beside them what does not belong there.
      const whole = new Map(newest.map((file) => [file, disk.readFileSync(join(mac.cloudDir, file))]))
      for (const [file, bytes] of whole) disk.writeFileSync(join(mac.cloudDir, file), bytes.subarray(0, bytes.length >> 1))
      for (const [name, bytes] of [['state-0000009999.tnsync', Buffer.from('not one of ours')], ['state-0000009998.tnsync', gzipSync('{"hello":1}')], ['state-0000009997.tnsync', gzipSync('[]')], ['desktop.ini', Buffer.from('x')], ['.state-0000009996.tnsync.icloud', Buffer.from('x')], ['state-0000009995-HISMAC.tnsync', gzipSync('null')]] as const) disk.writeFileSync(join(mac.cloudDir, folder, name), bytes)
      disk.writeFileSync(join(mac.cloudDir, 'Trading Notes Sync', 'computers', 'a file.txt'), 'x')
      await mac.tick('quiet')
      expect(mac.print()).toEqual(words)
      for (const [file, bytes] of whole) disk.writeFileSync(join(mac.cloudDir, file), bytes)
      for (const file of files(world, mac).filter((one) => /999|\.icloud$|desktop|a file/.test(one))) disk.rmSync(join(mac.cloudDir, file))
      await same()
      expect(text(mac, A!)).toBe(text(pc, A!))
    }))

  it('a state of a newer version of the app: it is left alone and he is told to update', () =>
    two(async ({ world, pc, mac }) => {
      world.add2(pc, A!, 1)
      await rounds(world, pc, 6)
      world.cloud.step(FAIR, none)
      const words = text(mac, A!)
      for (const one of states(world, mac)) {
        const path = join(mac.cloudDir, one)
        const said = JSON.parse(gunzipSync(disk.readFileSync(path)).toString()) as Record<string, unknown>
        const key = Object.keys(said).find((name) => /format/i.test(name) && typeof said[name] === 'number')
        expect(key, 'a state says its format by number').toBeDefined()
        disk.writeFileSync(path, gzipSync(JSON.stringify({ ...said, [key!]: Number(said[key!]) + 1 })))
      }
      await rounds(world, mac, 2)
      expect(text(mac, A!)).toBe(words)
      expect(mac.sync!.state().trouble).toBe('older-app')
    }))

  it('a picture that comes late: its note waits, two minutes at most, and is mended', () =>
    two(async ({ world, pc, mac, same }) => {
      const id = world.newNote(pc, none)
      world.edit(pc, id, () => 0.85)
      const other = world.extend(pc, B!, 'p9')
      await rounds(world, pc, 6)
      world.cloud.step(FAIR, none)
      const pictures = files(world, mac).filter((file) => file.includes('/pictures/'))
      expect(pictures.length).toBeGreaterThan(0)
      const kept = pictures.map((file) => [join(mac.cloudDir, file), disk.readFileSync(join(mac.cloudDir, file))] as const)
      for (const [path] of kept) disk.rmSync(path)
      await rounds(world, mac, 3)
      expect(mac.library.db.getNote(id)).toBeNull()
      expect(text(mac, B!)).toContain(other)
      const coming = mac.sync!.state().pictures
      expect(coming).toBeGreaterThan(0)
      await rounds(world, mac, 14)
      expect(wordsIn(text(mac, id))).toEqual(wordsIn(text(pc, id)))
      expect(mac.sync!.state()).toMatchObject({ pictures: coming })
      expect(mac.sync!.state().waiting).toBe(undefined)
      // None for an hour: the other computer has lost them as well, and nothing is on its way. While it sleeps none can come.
      world.clock.now += 61 * 60 * SECOND
      await rounds(world, mac, 1)
      expect(mac.sync!.state()).toMatchObject({ pictures: coming })
      for (let minute = 0; minute < 31; minute++) {
        world.clock.now += 50 * SECOND
        await rounds(world, mac, 1)
      }
      expect(mac.sync!.state().pictures).toBe(undefined)
      for (const [path, bytes] of kept) disk.writeFileSync(path, bytes)
      await rounds(world, mac, 3)
      expect(mac.printNote(mac.library.db.getNote(id))).toBe(pc.printNote(pc.library.db.getNote(id)))
      expect(mac.sync!.state().pictures).toBe(undefined)
      await same()
    }))

  it('what the other wrote cannot be brought just now (no internet): his own words are in the folder all the same', () =>
    two(async ({ world, pc, mac, same }) => {
      world.add2(mac, A!, 1)
      await rounds(world, mac, 6)
      world.cloud.step(FAIR, none)
      pc.cloud.absent = /\.tnsync$/
      const mine = world.extend(pc, B!, 'p9')
      await rounds(world, pc, 6)
      expect(pc.sync!.state().trouble).toBe('unreachable')
      world.cloud.step(FAIR, none)
      await rounds(world, mac, 3)
      expect(text(mac, B!)).toContain(mine)
      pc.cloud.absent = null
      await same()
      expect(pc.sync!.state().trouble).toBeNull()
    }))

  it('hangs: the round ends, no more than two calls wait, and quitting is not held up', { timeout: 60_000 }, () =>
    two(async ({ world, pc, same }) => {
      world.add2(pc, A!, 1)
      pc.cloud.fault = 'hung'
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
      try {
        for (let n = 0; n < 4; n++) {
          world.clock.now += 60 * SECOND
          let ended = false
          void pc.tick('now').then(() => (ended = true))
          for (let waited = 0; !ended && waited < 600; waited++) {
            await vi.advanceTimersByTimeAsync(SECOND)
            await new Promise((resolve) => setImmediate(resolve))
          }
          expect(ended, 'the round ends within ten minutes').toBe(true)
        }
        expect(pc.cloud.most).toBeLessThanOrEqual(2)
        expect(pc.sync!.state().trouble).toBe('unreachable')
      } catch (error) {
        pc.cloud.fault = null
        for (const release of pc.cloud.release.splice(0)) release()
        throw error
      } finally {
        vi.useRealTimers()
      }
      const from = Date.now()
      await pc.close()
      expect(Date.now() - from).toBeLessThan(2500)
      pc.cloud.fault = null
      for (const release of pc.cloud.release.splice(0)) release()
      // The disk answers in its own time.
      await new Promise((resolve) => setTimeout(resolve, 100))
      await pc.open()
      await same()
    }))
})

describe('a program that is killed, a profile that is copied', () => {
  it('killed between his notes and the record beside them: nothing doubles and nothing is lost', () =>
    two(async ({ world, pc, mac, same }) => {
      for (let n = 0; n < 4; n++) {
        world.extend(pc, A!, 'p1')
        world.add2(mac, A!, 99)
        world.newNote(pc, none)
        await rounds(world, pc, 6)
        world.cloud.step(FAIR, none)
        await world.crash(mac, () => 0.1)
        world.add2(mac, A!, 1)
        await same()
      }
    }))

  it('a whole profile copied to a third computer: it takes a name of its own, and all three are the same', () =>
    two(async ({ world, pc, mac, same }) => {
      await world.third(pc, true)
      const laptop = world.computers[2]!
      world.add2(laptop, A!, 1)
      world.add2(pc, A!, 3)
      world.extend(mac, A!, 'p1')
      await same()
      const folders = new Set(states(world, mac).map((file) => file.split('/').at(-2)))
      expect(folders.size).toBe(3)
      expect(laptop.sync!.state().peers.map((peer) => peer.name).sort()).toEqual(['Mac', 'other PC'])
    }))
})

describe('days made from a number', () => {
  const one = process.env.SYNC_PLAN
  const kept = !one ? [] : disk.statSync(one).isDirectory() ? disk.readdirSync(one).map((name) => join(one, name)) : [one]
  const steps = (world: World): string[] =>
    world.computers.map((c) => `      ${c.name}: ${c.library.db.listAll().map((note) => `${note.id}${note.deletedAt === null ? '' : ' (Trash)'} ${note.title ?? ''}[${note.plainText.replaceAll('\n', ' | ')}${note.captions}]`).join('; ')}; pins ${c.library.db.getAllPins().join()}; ${c.library.db.listAllEntries().map((entry) => `${entry.id}${entry.deletedAt === null ? '' : ' (Trash)'} "${entry.data.rawText}"`).join('; ')}`)
  it.each(kept)('again, step by step: %s', { timeout: 120_000 }, async (file) => {
    const { seed, plan } = JSON.parse(disk.readFileSync(file, 'utf8')) as { seed: number; plan: Plan }
    let told = 0
    let last: string[] = []
    const { wrong } = await live(plan, openSync, seed, (world, what) => {
      if (kept.length > 1) return
      const now = steps(world)
      const news = now.filter((line, n) => line !== last[n])
      if (what === '' || news.length > 0) console.log([...world.story.slice(told), ...(what && news.length > 0 ? [`      ${what}:`] : []), ...news].join('\n'))
      told = world.story.length
      last = now
    })
    expect(wrong.map((what) => what.slice(0, 500)).join('\n')).toBe('')
  })
  const many = one ? 0 : Number(process.env.SYNC_SEEDS ?? 24)
  const first = Number(process.env.SYNC_SEED ?? 1)
  const lanes = Math.min(4, many)
  for (let lane = 0; lane < lanes; lane++)
    it(`${lane + 1} of ${lanes}`, { timeout: 60_000 + many * 10_000 }, async () => {
      const bad: string[] = []
      for (let seed = first + lane; seed < first + many; seed += lanes) {
        const plan = planOf(seed)
        const { wrong } = await live(plan, openSync, seed)
        cleanupTempDirs()
        if (wrong.length === 0) continue
        const short = await shortest(plan, openSync, seed, Number(process.env.SYNC_SHORTEN_MS ?? 8000))
        cleanupTempDirs()
        if (process.env.SYNC_PLANS) disk.writeFileSync(join(process.env.SYNC_PLANS, `${seed}.json`), JSON.stringify({ seed, plan: short.plan }))
        const told = short.wrong.length > 0 ? short : { ...(await live(plan, openSync, seed)), plan }
        bad.push(`SEED ${seed} (${plan.start}), as short as it gets:\n  ${told.story.join('\n  ')}\n  WRONG: ${(told.wrong.length > 0 ? told.wrong : wrong).slice(0, 5).map((what) => what.slice(0, 500)).join('\n  WRONG: ')}`)
        if (bad.length >= Number(process.env.SYNC_STOP ?? 1)) break
      }
      expect(bad.join('\n\n')).toBe('')
    })
})
