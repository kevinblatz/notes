/**
 * Days of his on two and three computers, made from a number: the same number tells the same day
 * again. A day that goes wrong is made as short as it can be and still go wrong, and told in words.
 */
import { join } from 'node:path'
import { flattenOrder, placementOf } from '@shared/layout'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import { dayOfWriting, SESSION_LOG_FIELD } from '@shared/sessionLog'
import type { Entry, EntryData } from '@shared/trades/types'
import type { RichNode } from '@shared/types'
import { dayKeyOf, dayRows } from '@shared/qDays'
import type { NoteRecord } from '../../../src/main/store/db'
import { makePng, tempDir } from '../helpers'
import { madeDay } from '../made-candles'
import { Cloud, FAIR, type Weather } from './cloud'
import { canonical, Computer, LESSONS, MEMORY, type OpenSync, sha } from './computer'
import { dice, disk, type Fault, seedIds } from './guard'
import { blocksOf, Truth, wordsIn } from './truth'

/** Monday morning in New York, 2026-11-16. */
export const MONDAY = Date.UTC(2026, 10, 16, 14, 0)
const DAY = 86_400_000

export class World {
  readonly clock = { now: MONDAY }
  readonly cloud = new Cloud()
  readonly computers: Computer[] = []
  readonly truth = new Truth()
  readonly story: string[] = []
  weather: Weather = { brings: 0.4, odd: 0.3 }
  /** Told after every round of an evening, when somebody asks. */
  seen: ((what: string) => void) | null = null
  private n = 0
  private readonly copies = new Map<Computer, { path: string; story: number }>()

  constructor(private readonly openSync: OpenSync) {}

  word(kind: 'p' | 'w' = 'w'): string {
    return `${kind}${++this.n}`
  }

  say(c: Computer | null, what: string): void {
    this.story.push(`${this.story.length + 1}. ${c ? `${c.name} ` : ''}${what}`)
  }

  async add(name: string, platform: NodeJS.Platform, from?: string, cloudFirst = false): Promise<Computer> {
    const dir = join(tempDir(`tn-${name.toLowerCase()}-`), 'library')
    if (from) disk.cpSync(from, dir, { recursive: true })
    else disk.mkdirSync(dir)
    const cloudDir = tempDir(`tn-${name.toLowerCase()}-cloud-`)
    this.cloud.join(cloudDir, cloudFirst)
    const c = new Computer(name, platform, dir, cloudDir, this.clock, this.openSync)
    await c.open()
    this.computers.push(c)
    return c
  }

  async end(): Promise<void> {
    for (const c of this.computers) {
      await c.close().catch(() => undefined)
      c.gone()
    }
  }

  // ---- what he does

  paragraph(c: Computer, text: string, kind = 0): RichNode {
    const line = (words: string): RichNode => ({ type: 'paragraph', attrs: { writtenAt: c.now() }, content: [{ type: 'text', text: words }] })
    if (kind === 1) return { type: 'bulletList', content: [{ type: 'listItem', content: [line(text)] }] }
    if (kind === 2) return { type: 'heading', attrs: { level: 2, writtenAt: c.now() }, content: [{ type: 'text', text }] }
    return line(text)
  }

  picture(c: Computer, roll: () => number): string {
    const rgb: [number, number, number] = [Math.floor(roll() * 256), Math.floor(roll() * 256), Math.floor(roll() * 256)]
    const small = roll() < 0.5 ? { bytes: makePng(2, 2, rgb), width: 2, height: 2 } : null
    return c.library.importImage({ bytes: makePng(6, 4, rgb), name: 'chart.png', width: 6, height: 4, preview: small }).id
  }

  newNote(c: Computer, roll: () => number, text = `${this.word('p')} ${this.word()} ${this.word()}`): string {
    const id = `note-${String(this.n).padStart(6, '0')}`
    const rows = c.library.db.getLayout().rows
    this.truth.note(c, id, 'write', () =>
      c.library.createNote({ id, title: roll() < 0.5 ? `title ${this.word()}`.replace(' w', ' t') : null, content: { type: 'doc', content: [this.paragraph(c, text)] }, tags: [], placement: roll() < 0.3 && rows.length > 0 ? { kind: 'slot', rowId: rows[0]!.id, index: 1 } : { kind: 'row', index: Math.floor(roll() * (rows.length + 1)) } })
    )
    this.say(c, `makes ${id}: "${text}"`)
    return id
  }

  /** Whole paragraphs, as he sees them. */
  save(c: Computer, id: string, change: (blocks: RichNode[], note: NoteRecord) => RichNode[], more: { title?: string; tags?: string[] } = {}): void {
    const note = c.library.db.getNote(id)!
    this.truth.note(c, id, 'write', () => {
      const saved = c.library.saveNote({ id, expectedRevision: note.revision, content: { type: 'doc', content: change(structuredClone(note.content.content ?? []), note) }, ...more })
      if (!saved.ok) throw new Error(`the test could not save ${id}: ${saved.reason}`)
    })
  }

  add2(c: Computer, id: string, at: number, kind = 0, text = `${this.word('p')} ${this.word()}`): string {
    this.save(c, id, (blocks) => blocks.toSpliced(Math.min(at, blocks.length), 0, this.paragraph(c, text, kind)))
    this.say(c, `writes "${text}" in ${id} as line ${at + 1}`)
    return text
  }

  /** Words at the end of a line. */
  extend(c: Computer, id: string, name: string): string {
    const word = this.word()
    this.save(c, id, (blocks) => blocks.map((block) => (JSON.stringify(block).includes(`"${name} `) || JSON.stringify(block).includes(`"${name}"`) ? this.lastText(block, (text) => `${text} ${word}`) : block)))
    this.say(c, `adds "${word}" to the line ${name} of ${id}`)
    return word
  }

  private lastText(node: RichNode, how: (text: string) => string): RichNode {
    if (node.text !== undefined) return { ...node, text: how(node.text) }
    if (typeof node.attrs?.caption === 'string') return { ...node, attrs: { ...node.attrs, caption: how(node.attrs.caption) } }
    const content = node.content ?? []
    return { ...node, content: content.map((child, index) => (index === content.length - 1 ? this.lastText(child, how) : child)) }
  }

  private lineAt(c: Computer, id: string, roll: () => number): string | null {
    const lines = blocksOf(c, c.library.db.getNote(id)!)
    return lines[Math.floor(roll() * lines.length)]?.name ?? null
  }

  private holds = (block: RichNode, name: string): boolean => wordsIn(JSON.stringify(block)).includes(name)

  edit(c: Computer, id: string, roll: () => number): void {
    const note = c.library.db.getNote(id)!
    const size = note.content.content?.length ?? 0
    const kind = roll()
    const name = this.lineAt(c, id, roll)
    if (kind < 0.35 || name === null) this.add2(c, id, Math.floor(roll() * (size + 1)), roll() < 0.2 ? 1 : roll() < 0.1 ? 2 : 0)
    else if (kind < 0.55) this.extend(c, id, name)
    else if (kind < 0.65) {
      const word = this.word()
      this.save(c, id, (blocks) => blocks.map((block) => (this.holds(block, name) ? this.lastText(block, (text) => text.replace(/ w\d+( *)$/, ` ${word}$1`)) : block)))
      this.say(c, `changes the last word of the line ${name} of ${id} to "${word}"`)
    } else if (kind < 0.74) {
      this.save(c, id, (blocks) => blocks.filter((block) => !this.holds(block, name)))
      this.say(c, `takes the line ${name} out of ${id}`)
    } else if (kind < 0.8 && size > 1) {
      const to = Math.floor(roll() * size)
      this.save(c, id, (blocks) => {
        const block = blocks.find((one) => this.holds(one, name))!
        return blocks.filter((one) => one !== block).toSpliced(to, 0, block)
      })
      this.truth.moved(c, name)
      this.say(c, `moves the line ${name} of ${id} to line ${to + 1}`)
    } else if (kind < 0.9) {
      const attachmentId = this.picture(c, roll)
      const text = `${this.word('p')} ${this.word()}`
      const at = Math.floor(roll() * (size + 1))
      this.save(c, id, (blocks) => blocks.toSpliced(at, 0, { type: 'noteImage', attrs: { attachmentId, width: 100, caption: text, naturalWidth: 6, naturalHeight: 4 } }))
      this.say(c, `puts a picture "${text}" in ${id} as line ${at + 1}`)
    } else if (kind < 0.94) {
      // Lines that say the same, and empty ones: nothing tells them apart but their place.
      const at = Math.floor(roll() * (size + 1))
      this.save(c, id, (blocks) => blocks.toSpliced(at, 0, roll() < 0.5 ? { type: 'paragraph' } : { type: 'paragraph', content: [{ type: 'text', text: 'took it' }] }))
      this.say(c, `puts an empty line or "took it" in ${id} as line ${at + 1}`)
    } else if (kind < 0.97) {
      const title = `title ${this.word()}`.replace(' w', ' t')
      this.save(c, id, (blocks) => blocks, { title })
      this.say(c, `calls ${id} "${title}"`)
    } else if (note.tags.length < 10) {
      const tag = this.word().replace('w', 'g')
      this.save(c, id, (blocks) => blocks, { tags: [...note.tags, tag] })
      this.say(c, `gives ${id} the tag ${tag}`)
    }
  }

  log(c: Computer): string {
    const key = dayOfWriting(c.now())
    const has = c.library.db.findLiveByExtra(SESSION_LOG_FIELD, key)
    if (has) return has.id
    const { note } = c.library.ensureSessionLog(c.now(), 'en-US')
    this.truth.made(c, note.id)
    this.say(c, `makes the log of ${key}: ${note.id}`)
    return note.id
  }

  trade(over: Partial<EntryData>, c: Computer): EntryData {
    const base: Partial<EntryData> = { kind: 'trade', day: dayOfWriting(c.now()), loggedAt: c.now(), instrument: 'MES', direction: 'long', entryPrice: 690000, exitPrice: 691000, contracts: 1 }
    return sanitizeEntryData({ ...base, ...over } as Partial<EntryData>, c.now())
  }

  imported(c: Computer, nth: number, words = ''): EntryData {
    const tIn = MONDAY + nth * 1_860_000
    const account = 'SIM-000000-01'
    return this.trade(
      {
        day: dayOfWriting(tIn),
        rawText: words,
        entryMin: 540 + nth,
        entryPrice: 690000 + nth * 100,
        legs: [{ id: 'leg-1', accountId: null, unnamed: null, contracts: 1, instrument: null, status: 'taken', netCents: 5000 + nth, netFrom: 'file', feesCents: null }],
        imported: { source: 'tradesyncer', at: c.now(), contract: 'MESZ6', tIn, tOut: tIn + 300_000, trades: [{ account, key: `${account}|MES|long|${new Date(tIn).toISOString().slice(0, 19)}Z` }] }
      },
      c
    )
  }

  newEntry(c: Computer, id: string, data: EntryData): void {
    this.truth.entry(c, id, 'write', () => void c.library.createEntry({ id, data }))
    this.say(c, `logs ${id}${data.imported ? ' from the file' : ''} (${data.kind}, ${data.day}) "${data.rawText}${data.dayNotes?.morning ?? ''}"`)
  }

  saveEntry(c: Computer, id: string, change: (data: EntryData) => Partial<EntryData>, what: string): void {
    const entry = c.library.db.getEntry(id)!
    this.truth.entry(c, id, 'write', () => {
      const saved = c.library.saveEntry({ id, expectedRevision: entry.revision, data: { ...entry.data, ...change(entry.data) } })
      if (saved.status !== 'ok') throw new Error(`the test could not save ${id}: ${saved.status}`)
    })
    this.say(c, `${what} on ${id}`)
  }

  journal(c: Computer, roll: () => number): void {
    const live = c.library.loadJournal().entries.filter((entry) => !entry.data.draft)
    const kind = roll()
    const some = live[Math.floor(roll() * live.length)]
    if (kind < 0.25 || !some) this.newEntry(c, `entry-${this.word()}`.padEnd(10, 'x'), this.trade({ rawText: `${this.word()} long from the low`, entryMin: 500 + this.n, resultPoints: this.n * 25 }, c))
    else if (kind < 0.4) {
      const nth = Math.floor(roll() * 6)
      const data = this.imported(c, nth, roll() < 0.5 ? this.word() : '')
      const keys = data.imported!.trades[0]!.key
      const has = c.library.db.listAllEntries().some((entry) => entry.data.imported?.trades.some((one) => one.key === keys))
      if (!has) this.newEntry(c, `import-${c.name.toLowerCase()}-${this.word()}`, data)
    } else if (kind < 0.55) this.dayPage(c, roll)
    else if (kind < 0.75) {
      const word = this.word()
      if (some.data.kind === 'day') this.dayPage(c, roll)
      else this.saveEntry(c, some.id, (data) => ({ rawText: `${data.rawText} ${word}`.trim() }), `adds "${word}"`)
    } else if (kind < 0.85) this.saveEntry(c, some.id, (data) => ({ review: { ...data.review, lesson: `${data.review.lesson} ${this.word()}`.trim() } }), 'adds a lesson')
    else if (kind < 0.9) this.saveEntry(c, some.id, () => ({ starredAt: c.now() }), 'puts a star')
    else if (kind < 0.93) {
      const attachmentId = this.picture(c, roll)
      this.saveEntry(c, some.id, (data) => ({ shots: [...data.shots, { id: `shot-${this.word()}`, attachmentId, role: some.data.kind === 'day' ? 'morning' : 'entry', caption: '', width: 6, height: 4 }] }), 'puts a picture')
    } else {
      this.truth.entry(c, some.id, 'trash', () => void c.library.trashEntry(some.id))
      this.say(c, `throws away ${some.id}`)
    }
  }

  dayPage(c: Computer, roll: () => number): void {
    const day = dayOfWriting(c.now())
    const has = c.library.loadJournal().entries.find((entry) => entry.data.kind === 'day' && entry.data.day === day)
    const word = this.word()
    const writeUp = { id: `write-${word}`, at: c.now(), text: `${word} after the close` }
    if (!has) this.newEntry(c, `page-${c.name.toLowerCase()}-${word}`, sanitizeEntryData({ kind: 'day', day, loggedAt: c.now(), dayNotes: roll() < 0.5 ? { morning: `${word} the plan`, writeUps: [] } : { morning: '', writeUps: [writeUp] } } as unknown as Partial<EntryData>, c.now()))
    else if (roll() < 0.5) this.saveEntry(c, has.id, (data) => ({ dayNotes: { morning: `${data.dayNotes?.morning ?? ''} ${word}`.trim(), writeUps: data.dayNotes?.writeUps ?? [] } }), `adds "${word}" to the plan of ${day}`)
    else this.saveEntry(c, has.id, (data) => ({ dayNotes: { morning: data.dayNotes?.morning ?? '', writeUps: [...(data.dayNotes?.writeUps ?? []), writeUp] } }), `writes up ${day}: "${word}"`)
  }

  q(c: Computer, roll: () => number): void {
    const { library } = c
    const page = library.getPageStore()
    const kind = roll()
    if (kind < 0.5) {
      const key = dayKeyOf('chat', c.now())
      const rows = dayRows(page[key])
      if (rows.length > 3 && roll() < 0.15) {
        const { id } = rows[Math.floor(roll() * rows.length)]!
        library.savePageStore({}, { at: c.now(), days: { [key]: { put: [], drop: [id] } } })
        this.truth.row(c, key, id, null)
        return this.say(c, `takes the line ${id} out of Q's chat`)
      }
      const line = { id: `line-${this.word()}`, thread: 'q', who: 'You', text: `${this.word()} said to Q`, at: c.now() }
      library.savePageStore({}, { at: c.now(), days: { [key]: { put: [line], drop: [] } } })
      this.truth.row(c, key, line.id, canonical(line))
      return this.say(c, `says "${line.text}" to Q`)
    }
    if (kind < 0.8) {
      const memory = JSON.parse(page[MEMORY] ?? '{"v":1,"facts":[],"lines":[]}') as { facts: Array<{ id: string; text: string; at: number; kind: string }> }
      const out = memory.facts.length > 2 && roll() < 0.3 ? memory.facts[Math.floor(roll() * memory.facts.length)]! : null
      const fact = { id: `fact-${this.word()}`, text: `${this.word()} never after two losses`, at: c.now(), kind: 'Rule' }
      memory.facts = out ? memory.facts.filter((one) => one !== out) : [...memory.facts, fact]
      library.savePageStore({ [MEMORY]: JSON.stringify(memory) }, { at: c.now() })
      this.truth.row(c, MEMORY, (out ?? fact).id, out ? null : fact.text)
      return this.say(c, out ? `takes the rule ${out.id} away from Q` : `tells Q the rule ${fact.id}: "${fact.text}"`)
    }
    const lessons = JSON.parse(page[LESSONS] ?? '{"done":[],"notes":{}}') as { done: string[]; notes: Record<string, string> }
    const name = `lesson-${this.word()}`
    lessons.notes[name] = `${this.word()} from the lesson`
    library.savePageStore({ [LESSONS]: JSON.stringify(lessons) }, { at: c.now() })
    this.truth.row(c, LESSONS, name, lessons.notes[name]!)
    this.say(c, `writes a note on ${name}`)
  }

  /** One thing he does on one computer. */
  act(c: Computer, roll: () => number): void {
    this.clock.now += 1000 + Math.floor(roll() * 20_000)
    const { library } = c
    const live = library.listLive()
    const some = live[Math.floor(roll() * live.length)]
    const kind = roll()
    if (!some || kind < 0.08) return void this.newNote(c, roll)
    if (kind < 0.46) return this.edit(c, some.id, roll)
    if (kind < 0.56) return void this.add2(c, this.log(c), 99)
    if (kind < 0.6) {
      this.truth.note(c, some.id, 'trash', () => void library.trashNote(some.id))
      return this.say(c, `throws away ${some.id}`)
    }
    const trash = library.db.listTrash()
    const binned = trash[Math.floor(roll() * trash.length)]
    if (kind < 0.63 && binned) {
      const there = new Set(live.flatMap((note) => blocksOf(c, library.db.getNote(note.id)!).map((block) => block.name)))
      if (blocksOf(c, binned).some((block) => there.has(block.name))) return
      this.truth.note(c, binned.id, 'restore', () => void library.restoreNote(binned.id))
      return this.say(c, `takes ${binned.id} out of Trash`)
    }
    if (kind < 0.66 && binned) {
      this.truth.note(c, binned.id, 'purge', () => void library.purge([binned.id]))
      return this.say(c, `deletes ${binned.id} for good`)
    }
    if (kind < 0.7) {
      const pins = library.db.getPins()
      const on = !pins.includes(some.id)
      library.setPins(on ? [...pins, some.id] : pins.filter((id) => id !== some.id))
      this.truth.pin(c, some.id, on)
      return this.say(c, `${on ? 'pins' : 'unpins'} ${some.id}`)
    }
    if (kind < 0.74) {
      const layout = library.db.getLayout()
      const order = flattenOrder(layout)
      const rows = layout.rows.toSorted(() => roll() - 0.5)
      library.saveLayout({ rows })
      return this.say(c, `moves notes on the board (${order.length}, first now ${rows[0]!.notes[0]!}, ${placementOf(layout, some.id)?.kind ?? ''})`)
    }
    if (kind < 0.9) return this.journal(c, roll)
    if (kind < 0.92) {
      const thrown = library.db.listTrashedEntries()[0]
      if (!thrown) return
      const spare = library.db.listLiveEntries().some((entry) => wordsIn(JSON.stringify(entry.data)).some((word) => wordsIn(JSON.stringify(thrown.data)).includes(word)))
      if (roll() < 0.5 || spare || thrown.data.kind === 'day' || thrown.data.imported) {
        this.truth.entry(c, thrown.id, 'purge', () => void library.purge([thrown.id]))
        return this.say(c, `deletes ${thrown.id} for good`)
      }
      this.truth.entry(c, thrown.id, 'restore', () => void library.restoreEntry(thrown.id))
      return this.say(c, `takes ${thrown.id} out of Trash`)
    }
    if (kind < 0.94) {
      const config = library.getJournalConfig()
      const id = `acct-${this.word()}`
      library.saveJournalConfig({ ...config, accounts: [...config.accounts, { id, name: `Account ${id}`, firm: 'Sim', kind: 'sim', sizeCents: null, color: 'blue', archived: false }] })
      this.truth.account(id)
      return this.say(c, `adds the account ${id}`)
    }
    this.q(c, roll)
  }

  // ---- what happens to the computers

  async round(c: Computer, roll: () => number, busy = false): Promise<void> {
    this.clock.now += 10_000
    const send = roll() < 0.3 ? 'now' : 'quiet'
    if (!busy) this.say(c, 'has a round')
    else {
      this.say(c, 'has a round, and meanwhile:')
      // At the nth touch of the cloud folder, or as soon as the window has said that nothing is under way.
      const when = Array.from({ length: 1 + Math.floor(roll() * 3) }, () => c.cloud.touches + 1 + Math.floor(roll() * 15))
      c.cloud.onTouch = (touches) => {
        if (!when.includes(touches)) return
        this.act(c, roll)
        if (roll() < 0.3) this.cloud.step(this.weather, roll)
      }
      if (roll() < 0.5) c.settled = () => this.act(c, roll)
    }
    await c.tick(send)
    c.cloud.onTouch = null
    c.settled = null
  }

  async restart(c: Computer): Promise<void> {
    await c.close()
    await c.open()
    this.say(c, 'closes the program and opens it again')
  }

  /**
   * The program is killed in a round: the moment his notes have what came in, or at the nth touch of
   * the cloud folder. All that is on the disk is of that one moment.
   */
  async crash(c: Computer, roll: () => number): Promise<void> {
    if (!c.linked || c.cloud.fault) return
    const photo = join(tempDir('tn-crash-'), 'library')
    if (roll() < 0.4) {
      // The disk as it is the moment his notes have something new, maybe the second or third time.
      let left = 1 + Math.floor(roll() * 3)
      let depth = 0
      let taken = false
      const { db } = c.library
      const real = db.transaction.bind(db)
      db.transaction = ((fn: () => unknown) => {
        depth++
        try {
          return real(fn)
        } finally {
          if (--depth === 0 && --left === 0) {
            taken = true
            c.photograph(photo)
          }
        }
      }) as typeof db.transaction
      // Nothing it says after that moment may reach the others.
      c.cloud.fault = 'full'
      await c.tick('now')
      if (!taken) c.photograph(photo)
      await c.die(photo)
      c.cloud.fault = null
      this.say(c, 'is killed the moment a round put things into its notes')
    } else {
      const last = c.cloud.touches + 1 + Math.floor(roll() * 25)
      let dying: Promise<void> | null = null
      c.cloud.onTouch = (touches) => {
        if (touches < last || dying) return
        c.photograph(photo)
        dying = c.die(photo)
      }
      await c.tick('now')
      c.cloud.onTouch = null
      if (!dying) {
        c.photograph(photo)
        dying = c.die(photo)
      }
      await dying
      this.say(c, 'is killed in the middle of a round')
    }
    await c.open()
  }

  keepCopy(c: Computer): void {
    const to = join(tempDir('tn-copy-'), 'notes.db')
    c.library.db.checkpoint()
    disk.copyFileSync(join(c.dir, 'notes.db'), to)
    disk.cpSync(c.library.attachments.dir, join(to, '..', 'attachments'), { recursive: true })
    this.copies.set(c, { path: to, story: this.story.length + 1 })
    this.say(c, 'keeps a copy of its notes')
  }

  async putBack(c: Computer): Promise<void> {
    const copy = this.copies.get(c)
    if (!copy) return
    const records: Record<string, NoteRecord | Entry> = {}
    for (const note of c.library.db.listAll()) records[`note/${note.id}`] = note
    for (const entry of c.library.db.listAllEntries()) records[`entry/${entry.id}`] = entry
    const prints = c.print()
    await c.close()
    for (const end of ['-wal', '-shm']) disk.rmSync(join(c.dir, `notes.db${end}`), { force: true })
    disk.copyFileSync(copy.path, join(c.dir, 'notes.db'))
    // Pictures are beside the notes. One that is still in the cloud has to come from there.
    const kept = join(copy.path, '..', 'attachments')
    const there = new Set(this.cloud.files(c.cloudDir).map((rel) => rel.slice(rel.lastIndexOf('/') + 1)))
    for (const name of disk.readdirSync(kept)) {
      const own = join(c.library.attachments.dir, name)
      if (!disk.existsSync(own) && !there.has(sha(disk.readFileSync(join(kept, name))))) disk.copyFileSync(join(kept, name), own)
    }
    c.lookAgain()
    await c.open()
    this.truth.back(c, records, prints)
    this.say(c, `has its notes put back as they were at ${copy.story}`)
  }

  /** The whole profile on another computer. */
  async third(from: Computer, first: boolean): Promise<void> {
    if (this.computers.length > 2) return
    await from.close()
    const c = await this.add('Laptop', 'win32', from.dir, first)
    c.linked = from.linked
    this.truth.copied()
    await from.open()
    this.say(from, `is copied whole to a third computer${first ? '' : ', whose cloud folder is still empty'}`)
  }

  /** `backup`: made from the older notes of `from`; what he writes on it since comes after. */
  async restored(from: Computer, name: string): Promise<Computer> {
    from.library.db.checkpoint()
    const to = join(tempDir('tn-backup-'), 'library')
    from.photograph(to)
    for (const end of ['', '-wal', '-shm']) disk.rmSync(join(to, `sync.db${end}`), { force: true })
    const c = await this.add(name, 'darwin', to)
    this.say(c, `is set up from a backup of ${from.name}`)
    return c
  }

  // ---- evening

  /** Everything arrives, and they have rounds until none of them has anything to say. */
  async evening(most = 16): Promise<string[]> {
    const wrong: string[] = []
    for (const c of this.computers) {
      c.busy = 0
      c.shy = 0
      c.leave.clear()
      c.cloud.fault = null
      this.cloud.away(c.cloudDir, false)
      if (!c.linked) {
        const empty = c.library.db.listAll().length === 0 && c.library.db.listAllEntries().length === 0
        await c.link()
        if (!empty && this.computers.indexOf(c) > 0) this.truth.stranger(c, this.computers)
      }
    }
    const shows = (): string => JSON.stringify(this.computers.map((c) => [c.print(), this.cloud.files(c.cloudDir)]))
    let last = ''
    let quiet = 0
    let rounds = 0
    const talk: string[] = []
    for (; quiet < 3 && rounds < most; rounds++) {
      this.clock.now += 50_000
      for (const c of this.computers) {
        // The window works some of its own things out again.
        c.fuss()
        await c.tick('quiet')
        this.seen?.(`in the evening, after a round of ${c.name}`)
        this.cloud.step(FAIR, () => 0)
        await new Promise((resolve) => setImmediate(resolve))
      }
      const now = shows()
      quiet = now === last && this.cloud.still ? quiet + 1 : 0
      if (now !== last && last !== '' && rounds > most - 3) talk.push(...differences(last, now))
      last = now
    }
    if (quiet < 3) wrong.push(`they still talk after ${rounds} rounds: ${talk.slice(0, 6).join('; ')}`)
    const [first, ...others] = this.computers as [Computer, ...Computer[]]
    const mine = first.print()
    for (const c of others) {
      const its = c.print()
      for (const key of new Set([...Object.keys(mine), ...Object.keys(its)])) if (mine[key] !== its[key]) wrong.push(`${key} is not the same: ${first.name} has ${near(mine[key], its[key])}, ${c.name} has ${near(its[key], mine[key])}`)
    }
    for (const c of this.computers) {
      wrong.push(...c.thrown.splice(0).map((what) => `${c.name} threw ${what}`))
      for (const name of new Set(c.cloud.froze.splice(0))) wrong.push(`${c.name} waits for the cloud with ${name}: the app would freeze`)
      if (c.cloud.most > 2) wrong.push(`${c.name} had ${c.cloud.most} calls into the cloud folder under way at once: hung ones would stop every file call of the app`)
      const { trouble, on } = c.sync!.state()
      if (!on || trouble) wrong.push(`${c.name} says ${JSON.stringify({ on, trouble })} when all is well`)
    }
    wrong.push(...this.truth.check(first))
    if (wrong.length === 0) this.truth.settle(first)
    this.say(null, `Evening: everything arrives (${rounds} rounds).`)
    this.clock.now += DAY - (this.clock.now - MONDAY) % DAY
    return wrong
  }
}

/** From a little before where it is not the other. */
function near(text: string | undefined, other: string | undefined): string {
  if (text === undefined) return 'NOTHING'
  if (other === undefined) return text.slice(0, 300)
  const at = [...text].findIndex((letter, n) => letter !== other[n])
  return `${at > 80 ? '…' : ''}${text.slice(Math.max(0, at - 80), at + 160)}`
}

function differences(before: string, after: string): string[] {
  const [a, b] = [before, after].map((raw) => JSON.parse(raw) as Array<[Record<string, string>, string[]]>) as [Array<[Record<string, string>, string[]]>, Array<[Record<string, string>, string[]]>]
  return a.flatMap(([print, files], n) => [
    ...Object.keys({ ...print, ...b[n]![0] }).filter((key) => print[key] !== b[n]![0][key]).map((key) => `${key} changes on computer ${n + 1}`),
    ...b[n]![1].filter((file) => !files.includes(file)).map((file) => `computer ${n + 1} has a new ${file}`)
  ])
}

// ---- days from a number

const DOINGS = ['act', 'round', 'busy round', 'cloud', 'restart', 'crash', 'typing', 'fault', 'shy', 'copy', 'put back', 'third', 'evening', 'link', 'candles'] as const
export interface Step {
  do: (typeof DOINGS)[number]
  who: number
  seed: number
}
export interface Plan {
  /** How the two begin: the other one empty, with notes of its own, or from an older backup of the first. */
  start: 'empty' | 'own' | 'backup'
  steps: Step[]
}

export function planOf(seed: number): Plan {
  const roll = dice(seed * 7919 + 1)
  const pick = <T>(of: readonly T[]): T => of[Math.floor(roll() * of.length)]!
  const steps: Step[] = []
  const step = (what: Step['do'], who = Math.floor(roll() * 3)): void => void steps.push({ do: what, who, seed: Math.floor(roll() * 2 ** 31) })
  const start = pick(['empty', 'empty', 'own', 'backup'] as const)
  for (let n = 3; n > 0; n--) step('act', 0)
  if (roll() < 0.3) step('copy', 0)
  if (start === 'backup' || start === 'own') for (let n = 6; n > 0; n--) step('act', n % 2)
  const rough = roll()
  for (let day = 0; day < 3; day++) {
    if (day === 0) for (const who of roll() < 0.5 ? [0, 1] : [1, 0]) step('link', who)
    for (let n = 14 + Math.floor(roll() * 14); n > 0; n--) {
      const kind = roll()
      if (kind < 0.56) step('act')
      else if (kind < 0.7) step('round')
      else if (kind < 0.77) step('busy round')
      else if (kind < 0.88 || roll() > rough) step('cloud')
      else step(pick(['restart', 'crash', 'crash', 'typing', 'fault', 'fault', 'shy', 'copy', 'put back', 'third', 'candles']))
    }
    step('evening')
  }
  return { start, steps }
}

export interface Told {
  wrong: string[]
  story: string[]
}

/** Lives through a plan; what was wrong at the first evening that was. */
export async function live(plan: Plan, openSync: OpenSync, seed: number, seen?: (world: World, what: string) => void): Promise<Told> {
  seedIds(seed)
  const world = new World(openSync)
  if (seen) world.seen = (what) => seen(world, what)
  let wrong: string[] = []
  try {
    const pc = await world.add('PC', 'win32')
    const first = dice(seed)
    pc.skew = Math.floor(first() * 60_000)
    if (plan.start === 'backup') for (let n = 0; n < 5; n++) world.act(pc, first)
    const mac = plan.start === 'backup' ? await world.restored(pc, 'Mac') : await world.add('Mac', 'darwin')
    mac.skew = -Math.floor(first() * 60_000)
    for (const { do: what, who, seed: number } of [...plan.steps, { do: 'evening', who: 0, seed: 0 } as Step]) {
      const roll = dice(number)
      const c = world.computers[who % world.computers.length]!
      if (what === 'evening') {
        wrong = await world.evening()
        if (wrong.length > 0) break
      } else if (what === 'act') {
        if (c.linked || plan.start !== 'empty' || c === pc) world.act(c, roll)
      } else if (what === 'link') {
        if (!c.linked) {
          await c.link()
          world.story.push(`${world.story.length + 1}. ${c.name} is linked`)
          if (c !== pc && plan.start !== 'empty') world.truth.stranger(c, world.computers)
        }
      } else if (what === 'round') await world.round(c, roll)
      else if (what === 'busy round') await world.round(c, roll, true)
      else if (what === 'cloud') world.cloud.step(world.weather, roll)
      else if (what === 'restart') await world.restart(c)
      else if (what === 'crash') await world.crash(c, roll)
      else if (what === 'typing') {
        c.busy = Math.floor(roll() * 3)
        const notes = c.library.listLive()
        c.leave = new Set(notes.filter(() => roll() < 0.4).map((note) => `note/${note.id}` as const))
        world.story.push(`${world.story.length + 1}. ${c.name} is typing in ${[...c.leave].join(', ')}`)
      } else if (what === 'fault') {
        const fault = c.cloud.fault ? null : (['gone', 'full', 'held'] as const satisfies readonly Fault[])[Math.floor(roll() * 3)]!
        c.cloud.fault = fault
        world.cloud.away(c.cloudDir, fault === 'gone')
        world.story.push(`${world.story.length + 1}. the cloud folder of ${c.name} is ${fault ?? 'well again'}`)
      } else if (what === 'shy') c.shy = 2
      else if (what === 'copy') world.keepCopy(c)
      else if (what === 'put back') {
        if (c.linked) await world.putBack(c)
      } else if (what === 'third') await world.third(c, roll() < 0.7)
      else if (what === 'candles') {
        const day = ['2026-11-12', '2026-11-13'][Math.floor(roll() * 2)]!
        const all = madeDay(day)
        c.library.db.candles.keep(day, 'MES=F', all.slice(0, all.length - Math.floor(roll() * 200)), c.now())
      }
      seen?.(world, '')
    }
  } catch (error) {
    wrong = [`THE TEST ITSELF: ${error instanceof Error ? error.stack : String(error)}`]
  } finally {
    await world.end().catch((error: unknown) => wrong.push(`closing: ${String(error)}`))
    seedIds(null)
  }
  return { wrong, story: world.story }
}

/** The shortest plan that still goes wrong, as far as `ms` allows. */
export async function shortest(plan: Plan, openSync: OpenSync, seed: number, ms: number): Promise<Told & { plan: Plan }> {
  const until = Date.now() + ms
  let best = { plan, ...(await live(plan, openSync, seed)) }
  // The same trouble: another one on the way would tell another story.
  const kind = (wrong: string[]): string => (wrong[0] ?? '').replace(/[a-z]*-?\d[\w-]*/g, '#').slice(0, 24)
  const first = kind(best.wrong)
  for (let size = Math.ceil(plan.steps.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
    for (let at = best.plan.steps.length - size; at > -size && Date.now() < until; at -= size) {
      const steps = best.plan.steps.toSpliced(Math.max(at, 0), Math.min(size, size + at))
      const told = await live({ ...best.plan, steps }, openSync, seed)
      if (told.wrong.length > 0 && kind(told.wrong) === first) best = { plan: { ...best.plan, steps }, ...told }
    }
  }
  return best
}
