/** A note changed on two computers (shared/sync/mergeNote.ts): the plain cases by hand, then seeded random notes for what must always hold. Made-up words only. */
import { describe, expect, test } from 'vitest'
import { IMAGE_NODE, isBlank, sanitizeDoc } from '@shared/content'
import { setsOf } from '@shared/pictureWords'
import { canon } from '@shared/sync/canon'
import { mergeNote } from '@shared/sync/mergeNote'
import type { RichDoc, RichNode } from '@shared/types'
import type { NoteValue, PictureRef } from '@shared/sync/values'
import { within } from '../pace'

const T = Date.UTC(2026, 11, 17, 15, 0)
const MINUTE = 60_000

const para = (text: string, at?: number, edited?: number): RichNode => ({
  type: 'paragraph',
  ...(at === undefined ? {} : { attrs: { writtenAt: at, ...(edited === undefined ? {} : { editedAt: edited }) } }),
  ...(text === '' ? {} : { content: [{ type: 'text', text }] })
})
const picture = (name: string, caption = '', at?: number): RichNode => ({ type: IMAGE_NODE, attrs: { attachmentId: `pict-${name}`, width: 100, caption, naturalWidth: 800, naturalHeight: 600, ...(at === undefined ? {} : { writtenAt: at }) } })
const list = (...items: string[]): RichNode => ({ type: 'bulletList', content: items.map((text) => ({ type: 'listItem', content: [para(text)] })) })

/** `P1` a picture, `P1:words` with a caption, `_` an empty line, `# H` a heading, `- x|y` a list, else a line. */
const block = (line: string): RichNode => {
  const found = /^P(\w+)(?::(.*))?$/.exec(line)
  if (found) return picture(`000${found[1]}`, found[2] ?? '')
  if (line === '_') return para('')
  if (line.startsWith('# ')) return { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: line.slice(2) }] }
  if (line.startsWith('- ')) return list(...line.slice(2).split('|'))
  return para(line)
}
const docOf = (lines: string[]): RichDoc => ({ type: 'doc', content: lines.map(block) })
const refs = (doc: RichDoc): Record<string, PictureRef> => {
  const out: Record<string, PictureRef> = {}
  const walk = (nodes: RichNode[] = []): void =>
    nodes.forEach((node) => {
      if (node.type === IMAGE_NODE) out[String(node.attrs!.attachmentId)] = { sha256: `sha-${String(node.attrs!.attachmentId)}`, preview: null, mime: 'image/png', byteSize: 1, originalName: null, width: null, height: null, createdAt: 1 }
      walk(node.content)
    })
  walk(doc.content)
  return out
}
const note = (content: RichDoc, more: Partial<NoteValue> = {}): NoteValue => ({ kind: 'note', title: null, content, tags: [], createdAt: T, deletedAt: null, trashOrigin: null, extra: {}, pictures: refs(content), ...more })

const textOf = (node: RichNode): string => node.text ?? (node.content ?? []).map(textOf).join('')
const lineOf = (node: RichNode): string => {
  if (node.type === IMAGE_NODE) return `P${String(node.attrs!.attachmentId).replace(/pict-|aaaa|000/g, '')}${node.attrs!.caption ? `:${String(node.attrs!.caption)}` : ''}`
  if (node.type === 'heading') return `# ${textOf(node)}`
  if (node.type === 'bulletList') return `- ${node.content!.map(textOf).join('|')}`
  return textOf(node) || '_'
}
const linesOf = (doc: RichDoc): string[] => (doc.content ?? []).map(lineOf)

/** Both ways round, and laid beside both sides again: what comes out must be the same every time. */
function merge(base: NoteValue | null, here: NoteValue, theirs: NoteValue, hereAt = 1, theirsAt = 2): NoteValue {
  const { value } = mergeNote({ base, here, hereAt, theirs, theirsAt })
  expect(canon(mergeNote({ base, here: theirs, hereAt: theirsAt, theirs: here, theirsAt: hereAt }).value)).toBe(canon(value))
  return value
}
/** The lines of here (older) and theirs (later) put together. */
const lines = (base: string[] | null, here: string[], theirs: string[]): string[] => linesOf(merge(base && note(docOf(base)), note(docOf(here)), note(docOf(theirs))).content)

describe('lines', () => {
  test('what only one side changed is taken', () => {
    expect(lines(['one', 'two', 'three'], ['one here', 'two', 'three'], ['one', 'two', 'three there', 'four'])).toEqual(['one here', 'two', 'three there', 'four'])
    expect(lines(['one', 'two', 'three'], ['one', 'three'], ['one', 'two', 'three', 'four'])).toEqual(['one', 'three', 'four'])
  })
  test('neighbours changed on each side keep their order', () => {
    expect(lines(['one a', 'two b'], ['one a', 'two b here'], ['one a there', 'two b'])).toEqual(['one a there', 'two b here'])
  })
  test('both added at the end: the older first', () => {
    expect(lines(['one'], ['one', 'here'], ['one', 'there'])).toEqual(['one', 'here', 'there'])
  })
  test('both added the same: once', () => {
    expect(lines(['one'], ['one', 'same', 'here'], ['one', 'same'])).toEqual(['one', 'same', 'here'])
  })
  test('both changed one line: both stand, the older first', () => {
    expect(lines(['long from the low'], ['long from the low at open'], ['short from the low'])).toEqual(['long from the low at open', 'short from the low'])
  })
  test('a line made longer is one line', () => {
    expect(lines(['long'], ['long from'], ['long from the low'])).toEqual(['long from the low'])
    expect(lines(null, ['swept the low'], ['swept the low, then long'])).toEqual(['swept the low, then long'])
  })
  test('deleted there and changed here lives; deleted there and left alone here is gone', () => {
    expect(lines(['one', 'two'], ['one', 'two more'], ['one'])).toEqual(['one', 'two more'])
    expect(lines(['one', 'two', 'three'], ['one', 'three', 'x'], ['one', 'two', 'three', 'y'])).toEqual(['one', 'three', 'x', 'y'])
  })
  test('a line moved on both sides, or moved here and changed there, stands once', () => {
    expect(lines(['x move', 'one', 'two'], ['one', 'x move', 'two'], ['one', 'two', 'x move'])).toEqual(['one', 'two', 'x move'])
    expect(lines(['x move', 'one', 'two'], ['one', 'two', 'x move'], ['x move now', 'one', 'two'])).toEqual(['x move now', 'one', 'two'])
  })
  test('two histories of one restored backup', () => {
    expect(lines(null, ['one', 'two', 'pc'], ['one', 'two', 'mac', 'more'])).toEqual(['one', 'two', 'pc', 'mac', 'more'])
    expect(lines(null, ['one', 'two'], ['one', 'two', 'three'])).toEqual(['one', 'two', 'three'])
  })
  test('empty notes', () => {
    expect(lines(['one'], ['_'], ['_', '_'])).toEqual(['_'])
    expect(lines(null, ['_'], ['one'])).toEqual(['one'])
    expect(merge(note(docOf(['x'])), note({ type: 'doc' }), note(docOf(['_']))).content).toEqual(docOf(['_']))
  })
  test('items of one list go into that list', () => {
    expect(lines(['- a|b'], ['- a|b|here'], ['- a|there|b'])).toEqual(['- a|there|b|here'])
    expect(lines(null, ['- a|b|here'], ['- a|b|there'])).toEqual(['- a|b|here|there'])
    expect(lines(['- a|b'], ['- a'], ['- b'])).toEqual(['_'])
  })
})

describe('times', () => {
  const at = (...nodes: RichNode[]): NoteValue => note({ type: 'doc', content: nodes })
  test('the same words have the earlier time', () => {
    expect(merge(null, at(para('one', T)), at(para('one', T + MINUTE))).content.content).toEqual([para('one', T)])
    expect(merge(null, at(para('one')), at(para('one', T + MINUTE))).content.content).toEqual([para('one', T + MINUTE)])
  })
  test('lines of a day written on both in turn stand in the order they were written', () => {
    const [one, two, three] = [para('one', T), para('two', T + MINUTE), para('three', T + 2 * MINUTE)]
    expect(merge(at(), at(one, three), at(two)).content.content).toEqual([one, two, three])
  })
  test('without a common version: the line he changed later is that line', () => {
    const [was, now] = [para('long at the low', T), para('short at the low', T, T + 60 * MINUTE)]
    expect(merge(null, at(was), at(now)).content.content).toEqual([now])
    expect(merge(null, at(now), at(was)).content.content).toEqual([now])
  })
  test('two lines written at two times are two lines', () => {
    expect(merge(null, at(para('long', T)), at(para('long again', T + MINUTE))).content.content).toHaveLength(2)
  })
})

describe('pictures and their words', () => {
  test('nothing lands between a picture and its words', () => {
    expect(lines(['P1'], ['P1', 'its words'], ['P1', 'P2', 'other words'])).toEqual(['P1', 'its words', 'P2', 'other words'])
    expect(lines(['P1', '_', 'after'], ['P1', '_', 'its words', '_', 'after'], ['P1', '_', 'after', 'P2'])).toEqual(['P1', '_', 'its words', '_', 'after', 'P2'])
  })
  test('a picture put above a line stays above it', () => {
    expect(lines(['# top', 'its words'], ['# top', 'P1', 'its words'], ['# top', 'new', 'its words'])).toEqual(['# top', 'new', 'P1', 'its words'])
  })
  test('words that stood alone do not become a picture’s', () => {
    expect(lines(['one'], ['one', 'P1'], ['one', 'alone'])).toEqual(['one', 'P1', '_', '_', 'alone'])
    expect(lines(['one'], ['one', 'P1', 'words'], ['one', 'alone'])).toEqual(['one', 'P1', 'words', '_', 'alone'])
    expect(lines(['one'], ['one', 'P1'], ['one', 'P2', 'its words'])).toEqual(['one', 'P1', '_', 'P2', 'its words'])
  })
  test('the same words under two pictures are two', () => {
    expect(lines(null, ['P1', 'long'], ['P2', 'long'])).toEqual(['P1', 'long', 'P2', 'long'])
  })
  test('a list whose lines were written in one moment is one, whatever picture each put above it', () => {
    const timed = (at: number): RichNode => ({ type: 'bulletList', content: [{ type: 'listItem', content: [para('out early', at)] }] })
    const above = (name: string, before: string, at: number): NoteValue => note({ type: 'doc', content: [para(before), picture(name), timed(at)] })
    const lists = (value: NoteValue): number => value.content.content!.filter((node) => node.type === 'bulletList').length
    expect(lists(merge(null, above('0001', 'one', T), above('0002', 'two', T)))).toBe(1)
    expect(lists(merge(null, above('0001', 'one', T), above('0002', 'two', T + MINUTE)))).toBe(2)
  })
  test('one picture has both captions', () => {
    expect(lines(['P1:a'], ['P1:a here'], ['P1:a there'])).toEqual(['P1:a here · a there'])
    expect(lines(['P1'], ['P1:here'], ['P1'])).toEqual(['P1:here'])
  })
  test('a picture deleted there stays when words were written under it here', () => {
    expect(lines(['one', 'P1'], ['one', 'P1', 'new words'], ['one', 'x'])).toEqual(['one', 'P1', 'new words', '_', 'x'])
  })
  test('a picture moved on both stands once, with the words of both', () => {
    expect(lines(['P1', '_', '# a', '# b'], ['# a', 'P1', 'here', '# b'], ['# a', '# b', 'P1', 'there'])).toEqual(['# a', '# b', 'P1', 'there', 'here'])
  })
})

describe('what stands around the writing', () => {
  const plain = docOf(['x'])
  test('title, tags, Trash, the q switch', () => {
    const base = note(plain, { title: 'Plan', tags: ['Rules', 'Old'], extra: { q: { on: true, at: 5 }, own: 1 } })
    const here = note(plain, { title: 'Plan for the week', tags: ['Rules', 'Old', 'Here'], extra: { q: { on: false, at: 9 }, own: 1 }, deletedAt: 50 })
    const theirs = note(plain, { title: 'Plan', tags: ['rules', 'There'], extra: { q: { on: true, at: 7 }, own: 2 } })
    const value = merge(base, here, theirs)
    expect(value.title).toBe('Plan for the week')
    expect(value.tags).toEqual(['rules', 'Here', 'There'])
    expect(value.extra).toEqual({ q: { on: false, at: 9 }, own: 2 })
    expect(value.deletedAt).toBeNull()
  })
  test('in Trash on both', () => {
    expect(merge(null, note(plain, { deletedAt: 5, trashOrigin: { rowIndex: 1 } }), note(plain, { deletedAt: 3, trashOrigin: { rowIndex: 2 } }))).toMatchObject({ deletedAt: 5, trashOrigin: { rowIndex: 1 } })
  })
  test('a title cleared there and changed here stays', () => {
    expect(merge(note(plain, { title: 'A' }), note(plain, { title: 'B' }), note(plain)).title).toBe('B')
  })
})

// ---------------------------------------------------------------- what must always hold

/** The same numbers for the same seed (mulberry32). */
function dice(seed: number): { (below: number): number } {
  let state = seed >>> 0
  return (below) => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % below
  }
}

interface World {
  roll(below: number): number
  stamps: boolean
  next: number
  clock: number
}
/** Words nobody has used before, so every one can be followed. */
const words = (world: World, count: number): string => Array.from({ length: count }, () => `w${(world.next++).toString(36)}z`).join(' ')
const now = (world: World): number | undefined => (world.stamps ? (world.clock += 1000 * (1 + world.roll(100))) : undefined)

function newBlocks(world: World): RichNode[] {
  const kind = world.roll(12)
  if (kind < 5) return [para(words(world, 1 + world.roll(6)), now(world))]
  if (kind < 6) return [para('')]
  if (kind < 7) return [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: words(world, 2) }] }]
  if (kind < 8) return [list(...Array.from({ length: 1 + world.roll(3) }, () => words(world, 1 + world.roll(3))))]
  const found = [picture(`r${world.next++}aaaa`, world.roll(3) === 0 ? words(world, 2) : '', now(world))]
  if (world.roll(4) === 0) found.push(picture(`r${world.next++}aaaa`))
  if (world.roll(3) === 0) found.push(para(''))
  for (let more = world.roll(3); more > 0; more--) found.push(para(words(world, 1 + world.roll(4)), now(world)))
  if (world.roll(2) === 0) found.push(para(''))
  return found
}

const withText = (node: RichNode, text: string): RichNode => ({ ...node, content: [{ type: 'text', text }] })
function changed(world: World, node: RichNode): RichNode {
  if (node.type === IMAGE_NODE) return { ...node, attrs: { ...node.attrs, caption: `${String(node.attrs!.caption)} ${words(world, 1)}`.trim() } }
  if (node.type === 'bulletList') {
    const items = [...node.content!]
    const at = world.roll(items.length)
    const kind = world.roll(3)
    if (kind === 0) items.splice(at, 0, ...list(words(world, 2)).content!)
    else if (kind === 1 && items.length > 1) items.splice(at, 1)
    else items[at] = { ...items[at]!, content: [changed(world, items[at]!.content![0]!)] }
    return { ...node, content: items }
  }
  const has = textOf(node).split(' ').filter(Boolean)
  const kind = world.roll(4)
  if (has.length === 0 || kind < 2) return withText(node, [...has, words(world, 1 + world.roll(2))].join(' '))
  if (kind === 2) return withText(node, [words(world, 1), ...has].join(' '))
  has[world.roll(has.length)] = words(world, 1)
  return withText(node, has.join(' '))
}

function edited(world: World, doc: RichNode[], moves: boolean): RichNode[] {
  const nodes = [...doc]
  for (let left = 1 + world.roll(4); left > 0; left--) {
    const at = world.roll(nodes.length + 1)
    const kind = world.roll(moves ? 10 : 9)
    if (nodes.length === 0 || kind < 3) nodes.splice(at, 0, ...newBlocks(world))
    else if (kind < 5) nodes.push(...newBlocks(world))
    else if (kind < 7) nodes[at % nodes.length] = changed(world, nodes[at % nodes.length]!)
    else if (kind < 9) nodes.splice(at % nodes.length, 1 + world.roll(2))
    else nodes.splice(world.roll(nodes.length), 0, ...nodes.splice(at % nodes.length, 1))
  }
  return nodes.length > 0 ? nodes : [para('')]
}

const allWords = (nodes: RichNode[]): string[] => nodes.flatMap((node) => [...(node.text ?? '').split(' '), ...(node.type === IMAGE_NODE ? String(node.attrs!.caption).split(/ · | /) : []), ...allWords(node.content ?? [])]).filter(Boolean)
const allPictures = (nodes: RichNode[]): string[] => nodes.flatMap((node) => (node.type === IMAGE_NODE ? [String(node.attrs!.attachmentId)] : allPictures(node.content ?? [])))
/** Which pictures each word stands under. */
function under(doc: RichDoc): Map<string, string[]> {
  const found = new Map<string, string[]>()
  for (const { pictures, words: wordsUnder } of setsOf(doc)) {
    const ids = pictures.map((index) => String(doc.content![index]!.attrs!.attachmentId))
    for (const word of allWords(wordsUnder.map((index) => doc.content![index]!))) found.set(word, ids)
  }
  return found
}

function round(seed: number, moves: boolean): { base: NoteValue; here: NoteValue; theirs: NoteValue; hereAt: number; theirsAt: number } {
  const roll = dice(seed)
  const world: World = { roll, stamps: roll(2) === 0, next: 0, clock: T }
  const start: RichNode[] = []
  for (let left = roll(6); left > 0; left--) start.push(...newBlocks(world))
  const base = start.length > 0 ? start : [para('')]
  const of = (nodes: RichNode[]): NoteValue => note(sanitizeDoc({ type: 'doc', content: nodes }))
  return { base: of(base), here: of(edited(world, base, moves)), theirs: of(edited(world, base, moves)), hereAt: roll(3), theirsAt: roll(3) }
}

/** `ROUNDS=40000` looks further. */
const ROUNDS = Number(process.env.ROUNDS ?? 2500)

describe.each([
  ['written, changed and deleted', false, 1],
  ['and moved', true, 500_000]
])('random notes: %s', (_name, moves, first) => {
  test.each([['with the version both had', true], ['without it', false]])('%s', (_how, known) => {
    for (let seed = first; seed < first + ROUNDS; seed++) {
      const { base: common, here, theirs, hereAt, theirsAt } = round(seed, moves)
      const base = known ? common : null
      const value = merge(base, here, theirs, hereAt, theirsAt)
      const say = `seed ${seed}\nbase   ${JSON.stringify(linesOf(common.content))}\nhere ${hereAt} ${JSON.stringify(linesOf(here.content))}\ntheirs ${theirsAt} ${JSON.stringify(linesOf(theirs.content))}\n=> ${JSON.stringify(linesOf(value.content))}`

      // Laid beside either side again, it stays.
      for (const side of [here, theirs]) {
        const again = mergeNote({ base, here: value, hereAt: 9, theirs: side, theirsAt: 2 }).value
        expect(linesOf(again.content), `again, ${say}\n=> ${JSON.stringify(linesOf(again.content))} ${side === here ? 'here' : 'theirs'}`).toEqual(linesOf(value.content))
        expect(canon(again), say).toBe(canon(value))
      }
      // The app stores it as it is.
      expect(canon(sanitizeDoc(value.content)), say).toBe(canon(value.content))

      const got = allWords(value.content.content!)
      const has = new Set(got)
      const [ours, others] = [new Set(allWords(here.content.content!)), new Set(allWords(theirs.content.content!))]
      const was = new Set(base ? allWords(base.content.content!) : [])
      for (const word of [...ours, ...others]) {
        const deleted = was.has(word) && !(ours.has(word) && others.has(word))
        if (!deleted) expect(has.has(word), `${word} is lost, ${say}`).toBe(true)
      }
      for (const word of has) expect(ours.has(word) || others.has(word), say).toBe(true)

      // No picture twice, no line twice.
      const pictures = allPictures(value.content.content!)
      expect(new Set(pictures).size, `a picture twice, ${say}`).toBe(pictures.length)
      // A few words with no time, under two different pictures: nobody can tell, so they may stand under both.
      const unsure = (node: RichNode): boolean => !base && node.attrs?.writtenAt === undefined && allWords([node]).length < 4
      const whole = value.content.content!.filter((node) => node.type !== IMAGE_NODE && !isBlank(textOf(node)) && !unsure(node)).map(lineOf)
      expect(new Set(whole).size, `a line twice, ${say}`).toBe(whole.length)
      // What one side deleted and the other left alone does not come back.
      if (base) {
        const lineSet = (from: NoteValue): Set<string> => new Set(linesOf(from.content).filter((line) => line !== '_' && !line.startsWith('P')))
        const [inBase, inHere, inTheirs, inValue] = [base, here, theirs, value].map(lineSet) as [Set<string>, Set<string>, Set<string>, Set<string>]
        for (const line of inBase) if (inHere.has(line) !== inTheirs.has(line)) expect(inValue.has(line), `"${line}" is back, ${say}`).toBe(false)
      }

      // Words stay with their picture, and no others come to stand there.
      const [mine, other, all] = [under(here.content), under(theirs.content), under(value.content)]
      if (!moves) {
        /** Where the other side has the words this one stands with: a line follows its neighbours when that side put another picture over them. */
        const standsWith = (word: string, [side, words]: [typeof mine, Set<string>], [there, theirWords]: [typeof mine, Set<string>]): string[] | null => {
          const ids = side.get(word)
          if (!ids) return words.has(word) ? null : []
          const others = [...side].filter(([, found]) => found === ids).map(([each]) => each).filter((each) => theirWords.has(each))
          return others.every((each) => there.get(each)?.some((id) => ids.includes(id))) ? ids : null
        }
        for (const line of value.content.content!.map((node) => allWords([node]))) {
          const wanted = line.flatMap((word) => [standsWith(word, [mine, ours], [other, others]), standsWith(word, [other, others], [mine, ours])])
          for (const word of line) {
            if (!line.some((each) => mine.has(each) || other.has(each))) expect(all.get(word), `${word} came under a picture, ${say}`).toBeUndefined()
            else if (!wanted.includes(null)) {
              const there = wanted.flat().filter((id) => pictures.includes(id!))
              if (there.length > 0) expect(all.get(word)?.some((id) => there.includes(id)) ?? false, `${word} left its picture, ${say}`).toBe(true)
            }
          }
        }
      }
    }
  }, 600_000)
})

test('long notes that have little in common are quick', () => {
  const long = (name: string, count: number): NoteValue => note({ type: 'doc', content: Array.from({ length: count }, (_, index) => (index % 7 === 0 ? para(`both ${index}`) : para(`the market swept ${name} low number ${index} and went ${name}`, T + index * MINUTE))) })
  for (const count of [600, 3000]) {
    const start = performance.now()
    const value = merge(long('old', count), long('here', count), long('there', count))
    expect(performance.now() - start, `${count} lines, both ways round`).toBeLessThan(within(5000))
    expect(allWords(value.content.content!).filter((word) => word === 'here').length).toBe(allWords(long('here', count).content.content!).filter((word) => word === 'here').length)
  }
})
