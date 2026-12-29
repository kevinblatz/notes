/** One of his computers, for the tests of the sync: a real library, the engine, and the app around it played by hand. */
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { IMAGE_NODE } from '@shared/content'
import { changedDay, dayRows } from '@shared/qDays'
import { isDayKey, isPageKey, type PageStore } from '@shared/pageStore'
import type { RichDoc, RichNode } from '@shared/types'
import type { Entry } from '@shared/trades/types'
import type { ItemKey, SyncApplied, SyncPage } from '@shared/sync/types'
import type { Sync, SyncHost, SyncOptions } from '../../../src/main/sync/api'
import { Library } from '../../../src/main/store/library'
import type { NoteRecord } from '../../../src/main/store/db'
import { disk, unwatch, watch, type Watched } from './guard'

export type OpenSync = (host: SyncHost, options: SyncOptions) => Sync | Promise<Sync>

export const MEMORY = 'tn.q.coach.1'
export const LESSONS = 'tn.q.study.v2'
/** Made again by each window by itself. */
export const SIGHTS = 'tn.q.behavior.seen.1'

export const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** Q's memory with another added to it, as the window does it (state/pageStore.ts `takePageStore`). */
export function addPage(here: PageStore, page: PageStore): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  const parse = <T>(raw: string | undefined, none: T): T => (raw === undefined ? none : (JSON.parse(raw) as T))
  for (const [key, value] of Object.entries(page)) {
    if (isDayKey(key)) out[key] = changedDay(here[key], { put: dayRows(value).filter((row) => !dayRows(here[key]).some((own) => own.id === row.id)), drop: [] })
    else if (key === MEMORY) {
      const mine = parse<{ facts: Array<{ id: string }> }>(here[key], { facts: [] })
      const theirs = parse<{ facts: Array<{ id: string }> }>(value, { facts: [] })
      out[key] = JSON.stringify({ ...theirs, ...mine, facts: [...mine.facts, ...theirs.facts.filter((fact) => !mine.facts.some((own) => own.id === fact.id))] })
    } else if (key === LESSONS) {
      const mine = parse<{ done?: string[]; notes?: Record<string, string> }>(here[key], {})
      const theirs = parse<{ done?: string[]; notes?: Record<string, string> }>(value, {})
      out[key] = JSON.stringify({ done: [...new Set([...(mine.done ?? []), ...(theirs.done ?? [])])], notes: { ...theirs.notes, ...mine.notes } })
    } else if (here[key] === undefined) out[key] = value
  }
  return out
}

const sorted = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(sorted) : value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)])) : value
export const canonical = (value: unknown): string => JSON.stringify(sorted(value))

export class Computer {
  library!: Library
  sync: Sync | null = null
  cloud: Watched
  /** Its clock beside the true time. */
  skew = 0
  /** The version of the app that is on it. */
  app = '1.1.1'
  /** How many times he is in the middle of something when he is asked. */
  busy = 0
  leave = new Set<ItemKey>()
  /** The window does not take Q's memory just now. */
  shy = 0
  /** Whatever was thrown at him. */
  thrown: string[] = []
  applied: SyncApplied[] = []
  linked = false
  /** Once, right after the window has said that nothing is under way. */
  settled: (() => void) | null = null
  /** What Q had when the window last said that nothing is under way. */
  private told: PageStore = {}
  private life = 0
  private readonly shas = new Map<string, string>()

  constructor(
    readonly name: string,
    readonly platform: NodeJS.Platform,
    public dir: string,
    readonly cloudDir: string,
    private readonly clock: { now: number },
    private readonly openSync: OpenSync
  ) {
    this.cloud = watch(cloudDir)
  }

  now(): number {
    return this.clock.now + this.skew
  }

  async open(): Promise<void> {
    const life = ++this.life
    const alive = (): boolean => this.life === life
    if (this.cloud.dead) {
      const { fault } = this.cloud
      unwatch(this.cloud)
      this.cloud = watch(this.cloudDir)
      this.cloud.fault = fault
    }
    const library = (this.library = new Library(this.dir, { now: () => this.now() }))
    this.sync = await this.openSync(
      {
        library,
        appVersion: this.app,
        platform: this.platform,
        now: () => this.now(),
        settle: async () => {
          await Promise.resolve()
          if (!alive()) return null
          if (this.busy > 0) {
            this.busy--
            return null
          }
          this.told = library.getPageStore()
          const then = this.settled
          this.settled = null
          if (then) setImmediate(() => alive() && then())
          return { leave: this.leave }
        },
        applied: (what) => void this.applied.push(what),
        takePage: async ({ mode, page, gone }: Omit<SyncPage, 'token'>) => {
          await Promise.resolve()
          if (!alive()) return false
          if (this.shy > 0) {
            this.shy--
            return false
          }
          for (const key of [...Object.keys(page), ...gone]) if (!isPageKey(key)) this.thrown.push(`the window was given a key that is not its own: ${key}`)
          // He told Q something since: not now.
          const now = library.getPageStore()
          if ([...Object.keys(page), ...gone].some((key) => now[key] !== this.told[key])) return false
          const changes: Record<string, string | null> = mode === 'replace' ? { ...page, ...Object.fromEntries(gone.map((key) => [key, null])) } : addPage(library.getPageStore(), page)
          // It writes the memory its own way: what is only its own stays.
          const mine = library.getPageStore()[MEMORY]
          if (mode === 'replace' && page[MEMORY] !== undefined && mine !== undefined) changes[MEMORY] = JSON.stringify({ ...(JSON.parse(mine) as object), facts: (JSON.parse(page[MEMORY]) as { facts: unknown }).facts })
          library.savePageStore(changes, { at: this.now() })
          this.told = library.getPageStore()
          return true
        },
        changed: () => undefined
      },
      { stateFile: join(this.dir, 'sync.db'), places: () => Promise.resolve([{ id: 'onedrive', name: 'OneDrive', path: this.cloudDir }]) }
    )
  }

  async link(): Promise<void> {
    await this.try('start', () => this.sync!.start(this.cloudDir, 'OneDrive'))
    this.linked = true
  }

  private async try(what: string, how: () => Promise<unknown>): Promise<void> {
    const life = this.life
    try {
      await how()
    } catch (error) {
      if (this.life === life && !this.cloud.dead) this.thrown.push(`${what}: ${error instanceof Error ? (error.stack ?? error.message).split('\n').slice(0, 4).join(' | ') : String(error)}`)
    }
  }

  tick(send: 'quiet' | 'now' = 'quiet'): Promise<void> {
    return this.try('tick', () => this.sync!.tick(send))
  }

  async close(): Promise<void> {
    await this.try('close', () => this.sync!.close(1500))
    this.sync = null
    this.library.close()
  }

  /** The power goes: what is on the disk at this moment is what there is at the next start. */
  photograph(to: string): void {
    disk.cpSync(this.dir, to, { recursive: true, filter: (path) => !/[\\/]backups([\\/]|$)/.test(path) && disk.existsSync(path) })
  }

  /** After `photograph`: nothing of this life reaches anything any more. */
  async die(photo: string): Promise<void> {
    this.life++
    this.cloud.dead = true
    await this.sync!.close(50).catch(() => undefined)
    this.sync = null
    this.library.close()
    this.dir = photo
    this.shas.clear()
  }

  gone(): void {
    unwatch(this.cloud)
  }

  // ---- what it says

  /** The files on the disk are not what they were. */
  lookAgain(): void {
    this.shas.clear()
  }

  /** Which picture an id stands for, read from the disk. */
  picture(id: unknown): string {
    const row = this.library.getAttachment(String(id))
    if (!row) return 'NO PICTURE'
    const known = this.shas.get(row.fileName)
    if (known) return known
    const path = join(this.library.attachments.dir, row.fileName)
    if (!disk.existsSync(path)) return 'NO FILE'
    const found = sha(disk.readFileSync(path))
    this.shas.set(row.fileName, found)
    return found
  }

  private content(node: RichNode | RichDoc): unknown {
    const attrs = 'attrs' in node && node.attrs ? (node.type === IMAGE_NODE ? { ...node.attrs, attachmentId: this.picture(node.attrs.attachmentId) } : node.attrs) : undefined
    return { ...node, attrs, content: node.content?.map((child) => this.content(child)) }
  }

  printNote(note: NoteRecord | null): string {
    if (!note) return ''
    return canonical({ kind: note.kind, title: note.title, content: this.content(note.content), tags: [...note.tags].sort(), createdAt: note.createdAt, extra: note.extra, trashed: note.deletedAt !== null })
  }

  printEntry(entry: Entry | null): string {
    if (!entry) return ''
    return canonical({ data: { ...entry.data, shots: entry.data.shots.map((shot) => ({ ...shot, attachmentId: this.picture(shot.attachmentId) })) }, createdAt: entry.createdAt, trashed: entry.deletedAt !== null })
  }

  /** What a window changes by itself, all day, on each computer another way: that is nobody else's. */
  fuss(): void {
    const memory = this.library.getPageStore()[MEMORY]
    const own: Record<string, string> = memory === undefined ? {} : { [MEMORY]: JSON.stringify({ ...(JSON.parse(memory) as object), reminders: [`${this.name} ${this.now()}`], thread: this.name }) }
    this.library.savePageStore({ [SIGHTS]: `{"${this.name}":${this.now()}}`, ...own }, { at: this.now() })
  }

  page(): PageStore {
    const { [SIGHTS]: _own, ...page } = this.library.getPageStore()
    return page
  }

  /** Everything that has to be the same on all of them, part by part. */
  print(): Record<string, string> {
    const { db } = this.library
    const { ui: _ui, importing, ...config } = db.getJournalConfig()
    const out: Record<string, string> = { config: canonical({ ...config, importing }) }
    for (const note of db.listAll()) out[`note/${note.id}`] = this.printNote(note)
    for (const entry of db.listAllEntries()) if (!entry.data.draft) out[`entry/${entry.id}`] = this.printEntry(entry)
    out.board = JSON.stringify(db.getLayout().rows.map((row) => row.notes))
    out.pins = JSON.stringify(db.getPins())
    for (const [key, value] of Object.entries(this.page())) out[`page/${key}`] = canonical(isDayKey(key) ? dayRows(value) : key === MEMORY ? (JSON.parse(value) as { facts: unknown }).facts : JSON.parse(value))
    for (const day of db.candles.all()) out[`candles/${day.day}|${day.symbol}`] = `${day.minutes} ${sha(day.bytes)}`
    return out
  }
}
