/**
 * What has to be true after a day, for the tests of the sync. It knows only what he did on which
 * computer, and what that computer showed when he did it: nothing of how the engine works.
 *
 * Every paragraph starts with a name of its own (p12) and every word he writes is one of a kind
 * (w13). Where only one computer changed something, the outcome is known to the letter. Where two
 * changed the same thing without knowing of each other it is `loose`: then his words must still be
 * somewhere, live or in Trash.
 */
import { IMAGE_NODE } from '@shared/content'
import { dayRows } from '@shared/qDays'
import { isDayKey } from '@shared/pageStore'
import { orderKeys } from '@shared/trades/import'
import type { Entry } from '@shared/trades/types'
import type { NoteRecord } from '../../../src/main/store/db'
import type { RichNode } from '@shared/types'
import { canonical, type Computer, LESSONS, MEMORY } from './computer'

export const wordsIn = (text: string): string[] => text.match(/\b[pw]\d+\b/g) ?? []

export interface Block {
  name: string
  text: string
}
export function blocksOf(c: Computer, note: NoteRecord): Block[] {
  const say = (node: RichNode): string =>
    node.type === IMAGE_NODE ? `${String(node.attrs?.caption ?? '')} [${c.picture(node.attrs?.attachmentId).slice(0, 10)}]` : (node.text ?? '') + (node.content ?? []).map(say).join(' ')
  return (note.content.content ?? []).flatMap((node) => {
    const text = `${node.type}: ${say(node)}`
    const name = /\bp\d+\b/.exec(text)?.[0]
    return name ? [{ name, text }] : []
  })
}

interface Known {
  note: string
  /** As it was last written anywhere; null: he took it out. */
  latest: string | null
  loose: boolean
  movedBy: Set<string>
  touchedBy: Set<string>
}

type Deed = 'write' | 'trash' | 'restore' | 'purge'

export const entryKey = (entry: Entry): string => {
  if (entry.data.kind === 'day') return `day ${entry.data.day}`
  const keys = orderKeys(entry.data)
  return keys.length > 0 ? `order ${keys.sort()[0]}` : entry.id
}
const NO_FILE = '"attachmentId":"NO FILE"'
const withoutPictures = (print: string): string => print.replace(/"attachmentId":"[^"]*"/g, NO_FILE)

/** A note's print, its blocks in no order. */
function inAnyOrder(print: string): string {
  if (print === '') return ''
  const note = JSON.parse(print) as { content: { content?: unknown[] } }
  return JSON.stringify({ ...note, content: (note.content.content ?? []).map((block) => JSON.stringify(block)).sort() })
}
const entryWords = (entry: Entry): string[] =>
  wordsIn([entry.data.rawText, entry.data.review.lesson, entry.data.label ?? '', entry.data.dayNotes?.morning ?? '', ...(entry.data.dayNotes?.writeUps ?? []).map((item) => item.text)].join(' '))

/** The line with more words after it. "w30" is another word than "w3". */
const goesOn = (text: string, longer: string): boolean => longer === text || longer.startsWith(`${text} `)

/** What Q keeps under a key, as things with a name each. */
function rowsOf(key: string, value: string | undefined): Map<string, string> {
  if (value === undefined) return new Map()
  if (isDayKey(key)) return new Map(dayRows(value).map((row) => [row.id, canonical(row)]))
  if (key === MEMORY) return new Map((JSON.parse(value) as { facts: Array<{ id: string; text: string }> }).facts.map((fact) => [fact.id, fact.text]))
  if (key === LESSONS) return new Map(Object.entries((JSON.parse(value) as { notes: Record<string, string> }).notes))
  return new Map([['all', value]])
}

export class Truth {
  /** What each thing said after the last change anywhere: a computer that changes it and shows something else did not know. */
  private latest = new Map<string, string>()
  private mixed = new Set<string>()
  private deeds = new Map<string, Set<Deed>>()
  /** Who changed a note today. */
  private hands = new Map<string, Set<string>>()
  private blocks = new Map<string, Known>()
  /** How often a line was there when the day began. */
  private times = new Map<string, number>()
  /** Words that may be gone: he took them out, or threw away the note they were in. */
  private mayGo = new Set<string>()
  /** Every word that is somewhere, and where he wrote it. */
  private written = new Map<string, string>()
  /** Words that are gone, and stay so. */
  private gone = new Set<string>()
  private titles = new Map<string, Set<string>>()
  private tags = new Map<string, Set<string>>()
  private pins = new Map<string, { on: boolean; by: Set<string> }>()
  private rows = new Map<string, { value: string | null; loose: boolean }>()
  private accounts = new Set<string>()
  /** Today a computer came in whose past the others do not know, or notes went back in time. */
  private strange = false
  /** Today notes went back in time on one of them. */
  private wentBack = false

  note(c: Computer, id: string, deed: Deed, how: () => void): void {
    const key = `note/${id}`
    const get = (): NoteRecord | null => c.library.db.getNote(id)
    const before = get()
    this.saw(key, c.printNote(before))
    this.unsure(key)
    how()
    const after = get()
    this.latest.set(key, c.printNote(after))
    ;(this.deeds.get(key) ?? this.deeds.set(key, new Set()).get(key)!).add(deed)
    ;(this.hands.get(key) ?? this.hands.set(key, new Set()).get(key)!).add(c.name)
    this.compareNote(c, id, before, after)
    // Its pin goes with it.
    if (after === null) this.pins.get(id)?.by.add('nobody')
  }

  /** A note the app made by itself: its id is known only once it is there. */
  made(c: Computer, id: string): void {
    const key = `note/${id}`
    const after = c.library.db.getNote(id)
    this.saw(key, '')
    this.unsure(key)
    this.latest.set(key, c.printNote(after))
    ;(this.deeds.get(key) ?? this.deeds.set(key, new Set()).get(key)!).add('write')
    this.compareNote(c, id, null, after)
  }

  private saw(key: string, shows: string): void {
    if (this.latest.has(key) && this.latest.get(key) !== shows) this.mixed.add(key)
  }

  /** He moved a line, maybe past one that says nothing of its own. */
  moved(c: Computer, name: string): void {
    const known = this.blocks.get(name)
    known?.movedBy.add(c.name)
    if (known && this.strange) known.loose = true
  }

  /** While a computer is there whose past is not known, a change is not told from how it was. */
  private unsure(key: string): void {
    if (!this.strange || !this.latest.has(key)) return
    this.mixed.add(key)
    ;(this.deeds.get(key) ?? this.deeds.set(key, new Set()).get(key)!).add('restore')
  }

  private compareNote(c: Computer, id: string, before: NoteRecord | null, after: NoteRecord | null, back = false): void {
    const was = before ? blocksOf(c, before) : []
    const is = after ? blocksOf(c, after) : []
    const key = `note/${id}`
    if (after?.title) (this.titles.get(key) ?? this.titles.set(key, new Set([before?.title ?? ''])).get(key)!).add(after.title)
    for (const tag of before?.tags ?? []) if (!after?.tags.includes(tag)) this.tags.get(key)?.delete(tag)
    if (after) for (const tag of after.tags) if (!before?.tags.includes(tag)) (this.tags.get(key) ?? this.tags.set(key, new Set()).get(key)!).add(tag)
    if (after === null) {
      for (const block of was) {
        const known = this.blocks.get(block.name)
        if (known) known.loose = true
        for (const word of wordsIn(block.text)) this.mayGo.add(word)
      }
      // What he took out before that went with the note: another's version may still have it.
      for (const known of this.blocks.values()) if (known.note === id && known.latest === null) known.loose = true
      return
    }
    const still = new Set(is.flatMap((block) => wordsIn(block.text)))
    for (const word of was.flatMap((block) => wordsIn(block.text))) if (!still.has(word)) this.mayGo.add(word)
    for (const block of is) {
      const old = was.find((item) => item.name === block.name)
      const known = this.blocks.get(block.name)
      if (!known) this.blocks.set(block.name, { note: id, latest: block.text, loose: back, movedBy: new Set(), touchedBy: new Set([c.name]) })
      else if (old?.text !== block.text) {
        if (back || known.latest !== (old?.text ?? null) || (this.strange && !(old && goesOn(old.text, block.text)))) known.loose = true
        known.latest = block.text
        known.touchedBy.add(c.name)
      }
      for (const word of wordsIn(block.text)) this.written.set(word, `${id} on ${c.name}`)
    }
    for (const block of was) {
      if (is.some((item) => item.name === block.name)) continue
      const known = this.blocks.get(block.name)
      if (known) {
        // A picture goes with the words under it: he may have written some there on the other computer.
        if (back || known.latest !== block.text || this.strange || block.text.startsWith(IMAGE_NODE)) known.loose = true
        known.latest = null
        known.touchedBy.add(c.name)
      }
    }
    // Moved past each other: which of them moved is nobody's to say.
    const order = is.filter((item) => was.some((old) => old.name === item.name)).map((item) => item.name)
    const first = was.filter((item) => order.includes(item.name)).map((item) => item.name)
    const from = order.findIndex((name, at) => name !== first[at])
    if (from < 0) return
    const to = order.findLastIndex((name, at) => name !== first[at])
    for (const name of order.slice(from, to + 1)) {
      const known = this.blocks.get(name)
      known?.movedBy.add(c.name)
      if (known && (back || this.strange)) known.loose = true
    }
  }

  entry(c: Computer, id: string, deed: Deed, how: () => void): void {
    const get = (): Entry | null => c.library.db.getEntry(id)
    const before = get()
    const twin = before === null || before.deletedAt === null ? undefined : c.library.db.listLiveEntries().find((one) => entryKey(one) === entryKey(before))
    how()
    const after = get()
    if (twin && before) {
      // The other half of one that was made twice: its trade is on the live one.
      for (const word of entryWords(before)) if (!entryWords(twin).includes(word)) this.mayGo.add(word)
      return
    }
    const key = `entry/${entryKey((after ?? before)!)}`
    this.saw(key, c.printEntry(before))
    this.unsure(key)
    this.latest.set(key, c.printEntry(after))
    ;(this.deeds.get(key) ?? this.deeds.set(key, new Set()).get(key)!).add(deed)
    const now = after ? entryWords(after) : []
    for (const word of now) this.written.set(word, `a trade on ${c.name}`)
    if (before) for (const word of entryWords(before)) if (!now.includes(word)) this.mayGo.add(word)
  }

  pin(c: Computer, id: string, on: boolean): void {
    const known = this.pins.get(id)
    this.pins.set(id, { on, by: new Set([...(known?.by ?? []), c.name, ...(this.wentBack ? ['the past'] : [])]) })
  }

  account(id: string): void {
    this.accounts.add(id)
  }

  /** A line of Q's was added, or taken out (null). */
  row(c: Computer, key: string, name: string, value: string | null): void {
    const at = `${key} ${name}`
    const known = this.rows.get(at)
    if (value === null) for (const word of wordsIn(known?.value ?? '')) this.mayGo.add(word)
    this.rows.set(at, { value, loose: value === null && (this.strange || (known?.loose ?? false)) })
    for (const word of wordsIn(value ?? '')) this.written.set(word, `Q's ${key} on ${c.name}`)
  }

  /** Notes went back in time on this computer: like any change of his, of everything that says something else now. */
  back(c: Computer, before: Record<string, NoteRecord | Entry>, prints: Record<string, string>): void {
    this.strange = true
    this.wentBack = true
    const now = c.print()
    // Back to nothing at all looks like a lost notes file, and that comes back from the folder.
    const empty = !Object.keys(now).some((key) => key.startsWith('note/') || key.startsWith('entry/'))
    for (const key of new Set([...Object.keys(prints), ...Object.keys(now)])) {
      if (prints[key] === now[key]) continue
      const id = key.slice(key.indexOf('/') + 1)
      if (key.startsWith('note/')) {
        this.saw(key, prints[key] ?? '')
        if (empty) this.mixed.add(key)
        this.latest.set(key, now[key] ?? '')
        const after = c.library.db.getNote(id)
        ;(this.deeds.get(key) ?? this.deeds.set(key, new Set()).get(key)!).add('restore')
        this.compareNote(c, id, (before[key] as NoteRecord | undefined) ?? null, after, true)
        // What he had taken out here and not sent goes back in time too.
        for (const known of this.blocks.values()) if (known.note === id && known.latest === null) known.loose = true
      } else if (key.startsWith('entry/')) {
        const old = before[key] as Entry | undefined
        const after = c.library.db.getEntry(id)
        const name = `entry/${entryKey((after ?? old)!)}`
        this.mixed.add(name)
        this.latest.set(name, now[key] ?? '')
        ;(this.deeds.get(name) ?? this.deeds.set(name, new Set()).get(name)!).add('restore')
        for (const word of old ? entryWords(old) : []) this.mayGo.add(word)
        for (const word of after ? entryWords(after) : []) this.gone.delete(word)
      }
    }
    for (const row of this.rows.values()) {
      row.loose = true
      for (const word of wordsIn(row.value ?? '')) this.mayGo.add(word)
    }
    for (const pin of this.pins.values()) pin.by.add('the past')
    this.forgive(c)
  }

  /** A copy of a whole computer joins: what neither has sent yet has no beginning both know. */
  copied(): void {
    this.strange = true
  }

  /** Words of this computer that the others had let go of may come back with it. */
  private forgive(c: Computer): void {
    for (const note of c.library.db.listAll()) for (const block of blocksOf(c, note)) for (const word of wordsIn(block.text)) this.gone.delete(word)
    for (const entry of c.library.db.listAllEntries()) for (const word of entryWords(entry)) this.gone.delete(word)
  }

  /**
   * A computer that was made from an older backup of another joins, with what he wrote on it since.
   * What the two say differently of one thing has no known beginning: what only one has may have
   * been taken out on the other or never been there, so it stays.
   */
  stranger(c: Computer, others: readonly Computer[]): void {
    this.strange = true
    this.forgive(c)
    const differs = (key: string): void => {
      this.mixed.add(key)
      ;(this.deeds.get(key) ?? this.deeds.set(key, new Set()).get(key)!).add('restore')
    }
    for (const other of others) {
      if (other === c) continue
      for (const note of c.library.db.listAll()) {
        const its = other.library.db.getNote(note.id)
        const key = `note/${note.id}`
        if (c.printNote(note) === other.printNote(its) && this.latest.get(key) === c.printNote(note)) continue
        differs(key)
        const titles = this.titles.get(key) ?? this.titles.set(key, new Set()).get(key)!
        for (const title of [note.title, its?.title]) if (title) titles.add(title)
        const [here, there] = [blocksOf(c, note), its ? blocksOf(other, its) : []]
        for (const { name, text } of here) {
          const twin = there.find((block) => block.name === name)
          const known = this.blocks.get(name)
          if (!known) this.blocks.set(name, { note: note.id, latest: text, loose: true, movedBy: new Set(), touchedBy: new Set() })
          else if (twin && !goesOn(text, twin.text) && !goesOn(twin.text, text)) known.loose = true
        }
        for (const known of this.blocks.values()) if (known.note === note.id && (known.latest === null || known.movedBy.size > 0)) known.loose = true
      }
      for (const entry of c.library.db.listAllEntries()) if (c.printEntry(entry) !== other.printEntry(other.library.db.getEntry(entry.id)) || this.latest.get(`entry/${entryKey(entry)}`) !== c.printEntry(entry)) differs(`entry/${entryKey(entry)}`)
      // Deleted for good here before they met: nobody can tell that from never having had it.
      for (const note of other.library.db.listAll()) if (!c.library.db.getNote(note.id)) differs(`note/${note.id}`)
      for (const entry of other.library.db.listAllEntries()) if (!c.library.db.getEntry(entry.id)) differs(`entry/${entryKey(entry)}`)
    }
    for (const row of this.rows.values()) if (row.value === null) row.loose = true
    for (const pin of this.pins.values()) pin.by.add('the past')
  }

  /** Everything that is wrong now that all of them are quiet and `c` stands for all. */
  check(c: Computer): string[] {
    const wrong: string[] = []
    const { db } = c.library
    const notes = db.listAll()
    const live = notes.filter((note) => note.deletedAt === null)
    const at = new Map<string, Array<Block & { note: string; live: boolean; index: number }>>()
    for (const note of notes) blocksOf(c, note).forEach((block, index) => (at.get(block.name) ?? at.set(block.name, []).get(block.name)!).push({ ...block, note: note.id, live: note.deletedAt === null, index }))

    // Two logs of one day become one, so what was in either may be in the other.
    const logs = new Map<string, string[]>()
    for (const [key, print] of [...this.latest, ...notes.map((note) => [`note/${note.id}`, c.printNote(note)] as const)]) {
      const day = key.startsWith('note/') && print !== '' ? (JSON.parse(print) as { extra: { sessionLog?: string } }).extra.sessionLog : undefined
      if (day) logs.set(day, [...new Set([...(logs.get(day) ?? []), key])])
    }
    const oneOfMore = new Set([...logs.values()].filter((keys) => keys.length > 1).flat())

    for (const [key, latest] of this.latest) {
      if (!key.startsWith('note/')) continue
      const id = key.slice(5)
      const note = db.getNote(id)
      const deeds = this.deeds.get(key)
      // Thrown away and taken out again on one says what it said before, and is a deed of his all the same.
      if ((this.hands.get(key)?.size ?? 0) > 1 && deeds?.has('trash') && deeds.has('restore')) this.mixed.add(key)
      const mixed = this.mixed.has(key)
      if (oneOfMore.has(key)) continue
      if (!mixed) {
        // Deleted for good on one: in Trash on both is as good, when the program was killed on the way.
        if (latest === '' && note && note.deletedAt !== null) continue
        // One moved a line while the other wrote beside it and took that out again: all of it, in either order.
        if ((this.hands.get(key)?.size ?? 0) > 1 && inAnyOrder(c.printNote(note)) === inAnyOrder(latest)) continue
        // Notes put back without a picture that was deleted since: the cloud may still have had it.
        if (latest.includes(NO_FILE) && withoutPictures(c.printNote(note)) === withoutPictures(latest)) continue
        // Thrown away on one while the other wrote in it and took that out again: it lives, as after any writing there. Nothing is lost.
        if (note?.deletedAt === null && (this.hands.get(key)?.size ?? 0) > 1 && deeds?.has('trash') && deeds.has('write') && latest !== '' && c.printNote({ ...note, deletedAt: 1 }) === latest) continue
        if (c.printNote(note) !== latest) wrong.push(`note ${id}: only one computer changed it, and it is not as he left it: ${note ? c.printNote(note) : 'GONE'} instead of ${latest || 'GONE'}`)
        continue
      }
      const kinds = [...(deeds ?? [])]
      if (kinds.length > 0 && kinds.every((deed) => deed === 'write') && note?.deletedAt !== null) wrong.push(`note ${id}: nobody threw it away, and it is ${note ? 'in Trash' : 'gone'}`)
      if (kinds.length > 0 && kinds.every((deed) => deed === 'trash' || deed === 'purge') && note?.deletedAt === null) wrong.push(`note ${id}: every computer threw it away, and it is back`)
      if (note?.title && this.titles.has(key) && !this.titles.get(key)!.has(note.title)) wrong.push(`note ${id}: the title "${note.title}" was never given to it by one of them`)
      if (note && note.deletedAt === null) for (const tag of this.tags.get(key) ?? []) if (!note.tags.includes(tag)) wrong.push(`note ${id}: the tag ${tag} is gone`)
    }

    for (const [name, known] of this.blocks) {
      const found = at.get(name) ?? []
      const alive = found.filter((block) => block.live)
      const key = `note/${known.note}`
      const free = oneOfMore.has(key) || (this.mixed.has(key) && [...(this.deeds.get(key) ?? [])].some((deed) => deed !== 'write'))
      // What stood twice and was changed by each of them may stand that often: more is a line that breeds.
      if (alive.length > Math.max(4, (this.times.get(name) ?? 1) * known.touchedBy.size)) wrong.push(`${name} is there ${alive.length} times`)
      if (known.loose || (known.movedBy.size > 0 && known.touchedBy.size > 0 && this.mixed.has(key))) continue
      if (!this.mixed.has(key) && !oneOfMore.has(key)) continue
      if (known.latest === null) {
        if (alive.length > 0) wrong.push(`${name} was taken out, and is back: "${alive[0]!.text}"`)
        continue
      }
      // Two logs of a day became one, and the line was in both: how it was in either may stand.
      if (alive.length === 2 && oneOfMore.has(key) && alive.some((block) => block.text === known.latest)) continue
      if (alive.length > 1) wrong.push(`${name} is there ${alive.length} times: ${alive.map((block) => `"${block.text}"`).join(', ')}`)
      const there = alive[0] ?? (free ? found.find((block) => block.text === known.latest) : undefined)
      if (!there) wrong.push(`${name} is gone${found.length > 0 ? ' into Trash' : ''}: "${known.latest}" of note ${known.note}`)
      else if (there.text !== known.latest) wrong.push(`${name} says "${there.text}" and not "${known.latest}"`)
    }

    const entries = db.listAllEntries().filter((entry) => !entry.data.draft)
    const groups = new Map<string, Entry[]>()
    for (const entry of entries) if (entry.deletedAt === null) groups.set(entryKey(entry), [...(groups.get(entryKey(entry)) ?? []), entry])
    for (const [key, twice] of groups) if (twice.length > 1) wrong.push(`${key} counts ${twice.length} times: ${twice.map((entry) => entry.id).join(', ')}`)
    const names = new Map<string, number>()
    for (const [, [entry]] of groups) for (const word of new Set(entryWords(entry!))) names.set(word, (names.get(word) ?? 0) + 1)
    for (const [word, times] of names) if (times > 1) wrong.push(`the words ${word} are on ${times} trades`)
    for (const [key, latest] of this.latest) {
      if (!key.startsWith('entry/')) continue
      const entry = groups.get(key.slice(6))?.[0]
      const kinds = [...(this.deeds.get(key) ?? [])]
      if (this.mixed.has(key)) {
        if (kinds.length > 0 && kinds.every((deed) => deed === 'write') && !entry) wrong.push(`${key}: nobody threw it away, and it is not in the journal`)
        if (kinds.length > 0 && kinds.every((deed) => deed === 'trash' || deed === 'purge') && entry) wrong.push(`${key}: every computer threw it away, and it is back`)
        continue
      }
      const same = entries.filter((one) => entryKey(one) === key.slice(6)).map((one) => c.printEntry(one))
      if (latest === '' ? entry !== undefined : !same.includes(latest)) wrong.push(`${key}: only one computer changed it, and it is not as he left it: ${same.join(' and ') || 'GONE'} instead of ${latest || 'GONE'}`)
    }

    const page = c.page()
    for (const [place, { value, loose }] of this.rows) {
      const [key, name] = place.split(' ') as [string, string]
      const now = rowsOf(key, page[key]).get(name)
      if (loose || (value === null ? now === undefined : now === value)) continue
      wrong.push(value === null ? `${place} was taken out of what Q keeps, and is back` : `Q does not have ${place} any more, or not as it was: ${now ?? 'GONE'} instead of ${value}`)
    }

    const held = db.getJournalConfig().accounts.map((account) => account.id)
    for (const id of this.accounts) if (held.filter((one) => one === id).length !== 1 && !this.strange) wrong.push(`the account ${id} is there ${held.filter((one) => one === id).length} times`)

    const pinned = db.getPins()
    for (const [id, { on, by }] of this.pins) if (by.size === 1 && !this.deeds.get(`note/${id}`)?.has('purge') && db.getNote(id)?.deletedAt === null && pinned.includes(id) !== on) wrong.push(`note ${id} is ${on ? 'not pinned any more' : 'pinned again'}`)
    const board = db.getLayout().rows.flatMap((row) => row.notes)
    if (board.length !== live.length || new Set(board).size !== board.length) wrong.push(`the board shows ${board.length} notes of ${live.length}`)

    const anywhere = new Set([
      ...notes.flatMap((note) => blocksOf(c, note).flatMap((block) => wordsIn(block.text))),
      ...entries.flatMap(entryWords),
      ...Object.values(page).flatMap(wordsIn)
    ])
    for (const [word, where] of this.written) if (!anywhere.has(word) && !this.mayGo.has(word)) wrong.push(`${word} is nowhere any more (${where})`)
    for (const note of live) for (const block of blocksOf(c, note)) for (const word of wordsIn(block.text)) if (this.gone.has(word)) wrong.push(`${word} was gone since an earlier day, and is back in note ${note.id}`)
    for (const note of notes) if (/NO PICTURE|NO FILE/.test(c.printNote(note))) wrong.push(`note ${note.id} is without its picture on ${c.name}`)
    for (const entry of entries) if (/NO PICTURE|NO FILE/.test(c.printEntry(entry))) wrong.push(`${entry.id} is without its picture on ${c.name}`)
    return wrong
  }

  /** The next day begins with what they all have now. */
  settle(c: Computer): void {
    const { db } = c.library
    const notes = db.listAll()
    const entries = db.listAllEntries().filter((entry) => !entry.data.draft)
    this.latest = new Map(notes.map((note) => [`note/${note.id}`, c.printNote(note)]))
    for (const entry of [...entries].sort((a, b) => Number(a.deletedAt === null) - Number(b.deletedAt === null))) this.latest.set(`entry/${entryKey(entry)}`, c.printEntry(entry))
    this.mixed.clear()
    this.deeds.clear()
    this.hands.clear()
    this.titles.clear()
    this.tags.clear()
    this.blocks.clear()
    this.times.clear()
    this.pins.clear()
    const twins = new Set<string>()
    for (const note of notes)
      for (const { name, text } of blocksOf(c, note)) {
        if (this.blocks.has(name)) twins.add(name)
        this.times.set(name, (this.times.get(name) ?? 0) + 1)
        this.blocks.set(name, { note: note.id, latest: text, loose: false, movedBy: new Set(), touchedBy: new Set() })
      }
    for (const name of twins) this.blocks.get(name)!.loose = true
    const page = c.page()
    this.rows.clear()
    for (const [key, value] of Object.entries(page)) for (const [name, row] of rowsOf(key, value)) this.rows.set(`${key} ${name}`, { value: row, loose: false })
    this.accounts = new Set(db.getJournalConfig().accounts.map((account) => account.id))
    const here = new Set([...notes.flatMap((note) => blocksOf(c, note).flatMap((block) => wordsIn(block.text))), ...entries.flatMap(entryWords), ...Object.values(page).flatMap(wordsIn)])
    for (const word of this.written.keys()) {
      if (here.has(word)) this.gone.delete(word)
      else {
        this.gone.add(word)
        this.written.delete(word)
      }
    }
    this.mayGo.clear()
    this.strange = false
    this.wentBack = false
  }
}
