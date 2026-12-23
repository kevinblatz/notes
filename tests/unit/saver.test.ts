/**
 * Autosave (state/saver.ts), the class between his typing and the database. Every save here is
 * slow, late or refused as often as not, a tick on the board changes the note under it, and he
 * types on: whatever the order, nothing typed is lost, "Saved" is only said when it is true, and a
 * flush that answers yes has stored his last letter (Quit and the hotkeys rely on that).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RichDoc } from '@shared/types'

interface Stored { id: string; revision: number; content: RichDoc; title: string | null; tags: string[] }
type Sent = Omit<Stored, 'revision'> & { expectedRevision: number }

const server = vi.hoisted(() => ({ note: null as unknown, next: (): { ms: number; fail: boolean } => ({ ms: 0, fail: false }) }))
const held = (): Stored | null => server.note as Stored | null

vi.mock('../../src/renderer/src/lib/api', () => {
  const answer = <T>(work: () => T): Promise<T> =>
    new Promise((resolve, reject) => {
      const { ms, fail } = server.next()
      setTimeout(() => (fail ? reject(new Error('disk full')) : resolve(work())), ms)
    })
  return {
    api: {
      createNote: ({ id, content, title, tags }: Sent) => answer(() => ({ note: (server.note = { id, revision: 1, content, title, tags }), layout: null })),
      saveNote: ({ expectedRevision, content, title, tags }: Sent) =>
        answer(() => {
          const now = server.note as Stored
          if (now.revision !== expectedRevision) return { ok: false, reason: 'stale', current: now }
          return { ok: true, note: (server.note = { ...now, revision: now.revision + 1, content, title, tags }) }
        })
    }
  }
})

import { NoteSaver, type SaveState } from '../../src/renderer/src/state/saver'

const doc = (text: string): RichDoc => ({ type: 'doc', content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] }) as RichDoc
const stored = (): string => (held()?.content.content?.[0]?.content?.[0]?.text as string | undefined) ?? ''

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  server.note = null
  server.next = () => ({ ms: 5, fail: false })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** A note being written: `typed` is what is on the page, `state` what the page says about saving. */
function writing(): { type: (text: string) => void; saver: NoteSaver; typed: () => string; state: () => SaveState } {
  let typed = ''
  let state: SaveState = { kind: 'idle' }
  const saver = new NoteSaver({ id: 'n', existing: null, placement: null, read: () => ({ title: null, content: doc(typed), tags: [] }), onState: (next) => (state = next), onSaved: () => undefined })
  return {
    type: (text) => {
      typed += text
      saver.touch()
    },
    saver,
    typed: () => typed,
    state: () => state
  }
}

describe('autosave', () => {
  it('says that it is stored also when the note went off the screen before it was', async () => {
    const note = writing()
    note.type('typed just now')
    note.saver.dispose()
    expect(note.state().kind).toBe('pending')
    const flushed = note.saver.flush()
    await vi.advanceTimersByTimeAsync(1000)
    expect([await flushed, stored(), note.state().kind]).toEqual([true, 'typed just now', 'saved'])
  })

  it('writes while he types without a pause, at least every second and a half', async () => {
    const note = writing()
    for (let i = 0; i < 40; i++) {
      note.type('a')
      await vi.advanceTimersByTimeAsync(100)
    }
    // A letter every tenth of a second: at most the last second and a half is not on disk yet.
    expect(stored().length).toBeGreaterThanOrEqual(note.typed().length - 16)
    note.saver.dispose()
  })

  it('a flush while a save is on its way waits for the letters typed since', async () => {
    const note = writing()
    server.next = () => ({ ms: 400, fail: false })
    note.type('London high ')
    await vi.advanceTimersByTimeAsync(500)
    note.type('swept')
    const flushed = note.saver.flush()
    await vi.advanceTimersByTimeAsync(2000)
    expect(await flushed).toBe(true)
    expect(stored()).toBe('London high swept')
    note.saver.dispose()
  })

  it('a save that fails keeps his words, says so, and writes them once it can', async () => {
    const note = writing()
    server.next = () => ({ ms: 5, fail: true })
    note.type('stop under the low')
    await vi.advanceTimersByTimeAsync(3000)
    expect(note.state().kind).toBe('error')
    expect(await (async () => { const answer = note.saver.flush(); await vi.advanceTimersByTimeAsync(100); return answer })()).toBe(false)
    server.next = () => ({ ms: 5, fail: false })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(stored()).toBe('stop under the low')
    expect(note.state().kind).toBe('saved')
    note.saver.dispose()
  })

  it('whatever the order of slow saves, failures, flushes and ticks on the board, nothing typed is lost', async () => {
    for (let seed = 1; seed <= 800; seed++) {
      let n = seed
      const random = (): number => (n = (n * 1664525 + 1013904223) >>> 0) / 2 ** 32
      const failing = seed % 3 === 0 ? 0.35 : 0
      server.note = null
      server.next = () => ({ ms: Math.floor(random() * (random() < 0.2 ? 3000 : 60)), fail: random() < failing })
      const note = writing()
      const steps = 5 + Math.floor(random() * 40)
      for (let i = 0; i < steps; i++) {
        const what = random()
        if (what < 0.7) note.type(String.fromCharCode(97 + Math.floor(random() * 26)))
        else if (what < 0.78 && held()) server.note = { ...held()!, revision: held()!.revision + 1 } // a box ticked on its card
        else if (what < 0.84) {
          const before = note.typed()
          const answer = note.saver.flush()
          await vi.advanceTimersByTimeAsync(9000)
          if ((await answer) && before) expect(stored(), `seed ${seed}: a flush said yes`).toBe(before)
        }
        await vi.advanceTimersByTimeAsync(Math.floor(random() * 400))
      }
      server.next = () => ({ ms: 5, fail: false })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(stored(), `seed ${seed}`).toBe(note.typed())
      if (note.typed()) expect(note.state().kind, `seed ${seed}`).toBe('saved')
      note.saver.dispose()
    }
  })
})
