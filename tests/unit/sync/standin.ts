/**
 * Not the engine: a small thing that copies whole states and lets the later change win, to try the
 * tests themselves on. It is right as long as one computer rests while the other works, and wrong in
 * the ways the tests are for. `fault` makes it wrong in one more way.
 */
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { isPageKey } from '@shared/pageStore'
import type { Entry } from '@shared/trades/types'
import type { NoteRecord } from '../../../src/main/store/db'
import { MEMORY, type OpenSync, SIGHTS } from './computer'

export type StandInFault = 'talks for ever' | 'doubles' | 'loses pictures' | 'throws' | 'brings back' | 'freezes' | 'cuts a word'

interface Item {
  h: string
  at: number
  value: unknown
}

export const standIn =
  (fault: StandInFault | null = null): OpenSync =>
  (host, { stateFile }) => {
    const { library } = host
    const { db } = library
    const file = stateFile.replace(/\.db$/, '.json')
    const kept = (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { id: randomUUID(), n: 0, sent: '', folder: null, items: {} }) as { id: string; n: number; sent: string; folder: string | null; items: Record<string, Item> }
    const picture = (id: string): unknown => {
      const row = db.getAttachment(id)
      return row && { ...row, bytes: readFileSync(join(library.attachments.dir, row.fileName)).toString('base64') }
    }
    const ids = (raw: string): string[] => [...raw.matchAll(/"attachmentId":"([^"]+)"/g)].map((match) => match[1]!)
    const look = (taken: Record<string, Item> = {}): void => {
      const now = new Map<string, unknown>()
      for (const { revision: _r, updatedAt: _u, ...note } of db.listAll()) now.set(`note/${note.id}`, { note, pictures: ids(JSON.stringify(note)).map(picture) })
      for (const { revision: _r, updatedAt: _u, ...entry } of db.listAllEntries()) now.set(`entry/${entry.id}`, { entry, pictures: ids(JSON.stringify(entry)).map(picture) })
      now.set('config/all', db.getJournalConfig())
      now.set('board/all', db.getLayout().rows.map((row) => row.notes))
      now.set('pins/all', db.getPins())
      for (const [key, value] of Object.entries(library.getPageStore())) if (key !== SIGHTS) now.set(`page/${key}`, key === MEMORY ? JSON.stringify({ facts: (JSON.parse(value) as { facts: unknown }).facts }) : value)
      for (const day of db.candles.all()) now.set(`candles/${day.day}|${day.symbol}`, { ...day, bytes: Buffer.from(day.bytes).toString('base64') })
      for (const key of Object.keys(kept.items)) if (!now.has(key)) now.set(key, null)
      for (const [key, value] of now) {
        const h = createHash('sha1').update(JSON.stringify(value)).digest('hex')
        if (kept.items[key]?.h !== h) kept.items[key] = { h, at: taken[key]?.at ?? (kept.items[key] || /^(note|entry|page|candles)/.test(key) || (key === 'config/all' ? db.getJournalConfig().accounts.length > 0 : JSON.stringify(value) !== '[]') ? host.now() : 1), value }
      }
    }
    const put = (key: string, value: unknown): void => {
      const [kind, id] = [key.slice(0, key.indexOf('/')), key.slice(key.indexOf('/') + 1)]
      for (const row of (value as { pictures?: Array<{ id: string; bytes: string; originalName: string; width: number; height: number } | null> } | null)?.pictures ?? [])
        if (row && !db.getAttachment(row.id) && fault !== 'loses pictures') library.importImage({ id: row.id, bytes: Buffer.from(row.bytes, 'base64'), name: row.originalName, width: row.width, height: row.height, preview: null })
      if (kind === 'note') {
        const here = db.getNote(id)
        if (here && here.deletedAt === null) db.trashNote(id)
        db.purgeNotes([id], new Set(ids(JSON.stringify(value))))
        if (value) {
          const { note } = structuredClone(value) as { note: NoteRecord }
          if (fault === 'doubles' && here) note.content.content!.push(note.content.content![0]!)
          db.insertImportedNote({ ...note, content: fault === 'cuts a word' ? (JSON.parse(JSON.stringify(note.content).replace(/ w\d+"/, '"')) as NoteRecord['content']) : note.content, deletedAt: fault === 'brings back' ? null : note.deletedAt, revision: 1, updatedAt: note.createdAt })
        }
      } else if (kind === 'entry') {
        if (db.getEntry(id)?.deletedAt === null) db.trashEntry(id)
        db.purgeEntries([id], new Set(ids(JSON.stringify(value))))
        if (value) db.insertImportedEntry({ ...(value as { entry: Entry }).entry, revision: 1, updatedAt: 1 })
      } else if (kind === 'config') db.replaceJournalConfig(value)
      else if (kind === 'page' && isPageKey(id)) library.savePageStore({ [id]: value as string | null })
      else if (kind === 'candles' && value) db.candles.bringIn([{ ...(value as { day: string; symbol: string; minutes: number }), bytes: Buffer.from((value as { bytes: string }).bytes, 'base64') }], 1)
    }
    let running: Promise<void> | null = null
    const round = async (): Promise<void> => {
      if (!kept.folder) return
      const all = join(kept.folder, 'Trading Notes Sync', 'computers')
      if (fault === 'freezes') existsSync(all)
      if (!(await host.settle())) return
      look()
      let theirs: Record<string, Item> = {}
      for (const id of await readdir(all).catch(() => [])) {
        if (id === kept.id) continue
        for (const name of (await readdir(join(all, id)).catch(() => [])).filter((one) => /^state-\d{10}\.tnsync$/.test(one)).sort().reverse()) {
          const state = await readFile(join(all, id, name)).then((bytes) => JSON.parse(gunzipSync(bytes).toString()) as Record<string, Item>).catch(() => null)
          if (!state) continue
          theirs = state
          break
        }
      }
      look()
      const take = Object.entries(theirs).filter(([key, item]) => !kept.items[key] || item.at > kept.items[key].at)
      if (take.length > 0) {
        if (fault === 'throws') throw new Error('not today')
        db.transaction(() => {
          for (const [key, item] of take) put(key, item.value)
          const last = (key: string): unknown => ({ ...kept.items, ...Object.fromEntries(take) })[key]?.value
          db.replaceLayout({ rows: (last('board/all') as string[][]).map((notes, n) => ({ id: `row-${n}-${notes[0]}`.slice(0, 60), notes })) })
          db.importPins(last('pins/all'))
        })
        look(Object.fromEntries(take))
        for (const [key, item] of take) if (kept.items[key]) kept.items[key].at = item.at
        host.applied({ notes: [], notesGone: [], board: true, pins: true, journal: true })
      }
      const says = JSON.stringify(kept.items)
      const mark = createHash('sha1').update(says).digest('hex')
      if (mark !== kept.sent || fault === 'talks for ever') {
        await mkdir(join(all, kept.id), { recursive: true })
        const name = join(all, kept.id, `state-${String(++kept.n).padStart(10, '0')}.tnsync`)
        await writeFile(`${name}.tmp`, gzipSync(says))
        await rename(`${name}.tmp`, name)
        kept.sent = mark
      }
      writeFileSync(file, JSON.stringify(kept))
    }
    const state = () => ({ on: kept.folder !== null, place: null, places: [], peers: [], working: null, trouble: null })
    return {
      state,
      look: () => Promise.resolve(state()),
      start: (folder) => {
        kept.folder = folder
        return Promise.resolve(state())
      },
      stop: () => Promise.resolve(state()),
      tick: async () => {
        await running
        running = round().catch((error: unknown) => {
          if (fault === 'throws') throw error
        })
        await running
      },
      close: async () => {
        await running
        writeFileSync(file, JSON.stringify(kept))
      }
    }
  }
