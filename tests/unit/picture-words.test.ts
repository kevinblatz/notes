/**
 * Which words of a note stand with which picture (shared/pictureWords.ts): the rule as a table of its
 * hard cases, the same rule read another way over random notes, the items a list of a note is made
 * of, one picture's set by itself and as one caption, and Organize, which carries nothing over the edge of a picture's words. Made-up words only.
 */
import { describe, expect, test } from 'vitest'
import { IMAGE_NODE, withoutTimes } from '@shared/content'
import { entriesOf } from '@shared/noteEntries'
import { organizeNote } from '@shared/organize'
import { captionWith, itemsOf, keptUnder, kindsOf, setOfPicture, setsOf, writesUnder } from '@shared/pictureWords'
import { logParagraph, quickNoteLine, snapshotCaption } from '@shared/sessionLog'
import { Speller } from '@shared/spelling'
import type { RichDoc, RichNode } from '@shared/types'
import { appDictionary } from './wordLists'

const MINUTE = 60_000
const T = Date.UTC(2026, 11, 17, 15, 0)

const p = (text: string, at: number | null = T): RichNode => ({ type: 'paragraph', ...(at === null || !text ? {} : { attrs: { writtenAt: at } }), ...(text ? { content: [{ type: 'text', text }] } : {}) })
const pic = (n: number, caption = '', at = T): RichNode => ({ type: IMAGE_NODE, attrs: { attachmentId: `pict-0000-1111-${2000 + n}`, width: 100, caption, naturalWidth: 1600, naturalHeight: 860, writtenAt: at } })
const drawn = (n: number): RichNode => ({ type: IMAGE_NODE, attrs: { ...pic(n).attrs, drawing: 2 } })
const heading = (text: string): RichNode => ({ type: 'heading', attrs: { level: 2, writtenAt: T }, content: [{ type: 'text', text }] })
const rule: RichNode = { type: 'horizontalRule' }
const quote = (...content: RichNode[]): RichNode => ({ type: 'blockquote', content })
const list = (type: 'bulletList' | 'orderedList' | 'taskList', ...items: RichNode[][]): RichNode => ({ type, content: items.map((content) => ({ type: type === 'taskList' ? 'taskItem' : 'listItem', content })) })
const code = (text: string): RichNode => ({ type: 'codeBlock', content: [{ type: 'text', text }] })
const br: RichNode = { type: 'hardBreak' }
const doc = (...content: RichNode[]): RichDoc => ({ type: 'doc', content })

const words = (node: RichNode): string => (node.type === IMAGE_NODE ? `P${Number(String(node.attrs?.attachmentId).slice(-3))}` : (node.text ?? '') + (node.content ?? []).map(words).join(''))
/** "P1+P2: a / b | P3: -": the pictures and the words of each set. */
const read = (d: RichDoc): string => {
  const said = (i: number): string => words(d.content![i]!)
  return setsOf(d).map((set) => `${set.pictures.map(said).join('+')}: ${set.words.map(said).join(' / ') || '-'}`).join(' | ')
}
const lines = (n: number): string[] => Array.from({ length: n }, (_, i) => `line ${i}`)

describe('whose words are whose', () => {
  const cases: Array<[string, RichDoc, string]> = [
    ['the lines under a chart are its words, the one above is not', doc(p('above'), pic(1), p('a'), p('b')), 'P1: a / b'],
    ['two charts with nothing between them share the words', doc(pic(1), pic(2), p('a')), 'P1+P2: a'],
    ['an empty line between two charts keeps them apart', doc(pic(1), p(''), pic(2), p('a')), 'P1: - | P2: a'],
    ['one empty line under a chart is the place for its words', doc(pic(1), p(''), p('a')), 'P1: a'],
    ['two are not', doc(pic(1), p(''), p(''), p('a')), 'P1: -'],
    ['an empty line after the words ends them', doc(pic(1), p('a'), p(''), p('b')), 'P1: a'],
    ['also when an empty line came first', doc(pic(1), p(''), p('a'), p(''), p('b')), 'P1: a'],
    ['a line typed at night straight under them belongs to them', doc(pic(1), p('a'), p('b', T + 12 * 60 * MINUTE)), 'P1: a / b'],
    ['a line from before times were kept does too', doc(pic(1), p('a', null)), 'P1: a'],
    ['a marked copy goes with the chart it was made of', doc(pic(1), drawn(2), p('a')), 'P1+P2: a'],
    ['a drawing is a chart too', doc(drawn(1), p('a')), 'P1: a'],
    ['a caption he typed changes nothing', doc(pic(1, 'the five minute'), p('a')), 'P1: a'],
    ['a clock he typed himself does not end them', doc(pic(1), p('9:41 swept it'), p('09:41 - and again')), 'P1: 9:41 swept it / 09:41 - and again'],
    ['a hundred lines are all its words', doc(pic(1), ...lines(100).map((line) => p(line))), `P1: ${lines(100).join(' / ')}`],
    ['lists, checklists, quotes and code are words', doc(pic(1), list('bulletList', [p('x')]), list('taskList', [p('y')]), quote(p('q')), code('z')), 'P1: x / y / q / z'],
    ['an empty bullet is his list', doc(pic(1), list('bulletList', [p('')]), p('a')), 'P1:  / a'],
    ['a heading ends them', doc(pic(1), p('a'), heading('H'), p('b')), 'P1: a'],
    ['a line across ends them', doc(pic(1), p('a'), rule, p('b')), 'P1: a'],
    ['a quote with a chart inside stands alone', doc(pic(1), p('a'), quote(p('said'), pic(9), p('inside')), p('b')), 'P1: a'],
    ['a list with a chart inside stands alone', doc(pic(1), p('a'), list('orderedList', [p('one'), pic(9)]), p('b')), 'P1: a'],
    ['a line of spaces is an empty line', doc(pic(1), p('a'), p('   '), p('b')), 'P1: a'],
    ['a line of characters without a width is an empty line', doc(pic(1), p('a'), p('\u200B\uFEFF'), p('b')), 'P1: a'],
    ['a line with only a line break is an empty line', doc(pic(1), p('a'), { type: 'paragraph', content: [br] }, p('b')), 'P1: a'],
    ['a line the app wrote in the log ends them', doc(pic(1), p('a'), p('09:41:07 — in on the retest'), p('b')), 'P1: a'],
    ['a snapshot of the log never joins the chart above it', doc(pic(1), pic(2, '09:42:00 · ES1! 1,234.25'), p('a')), 'P1: - | P2: a'],
    ['nor one whose window said no price', doc(pic(1), pic(2, '09:42:00'), p('a')), 'P1: - | P2: a'],
    ['a chart he pastes right under a snapshot joins it', doc(pic(1, '09:42:00 · ES1! 1,234.25'), pic(2), p('a')), 'P1+P2: a'],
    ['a kind of block this version does not know is words', doc(pic(1), { type: 'somethingNew', content: [{ type: 'text', text: 'new' }] }, p('a')), 'P1: new / a'],
    ['a note without a chart has no sets', doc(p('a'), p(''), list('bulletList', [p('b')])), ''],
    ['nor has an empty one', { type: 'doc' }, '']
  ]
  test.each(cases)('%s', (_name, d, want) => {
    expect(read(d)).toBe(want)
  })
})

test('the lines and pictures the app puts in a log are known by what writes them', () => {
  const at = new Date(2026, 10, 25, 9, 53, 10).getTime()
  const d = doc(logParagraph(quickNoteLine(at, 'out at the high'), at), pic(1, snapshotCaption(at, null)), pic(2, snapshotCaption(at, 'ES1! 1,234.25 ▲ +0.35% Unnamed - Google Chrome')), p('9:41 swept it'), p('10:32 - typed'), pic(3, '9:41 the five minute'))
  expect(kindsOf(d)).toEqual(['alone', 'snapshot', 'snapshot', 'words', 'words', 'picture'])
})

describe('the items of a note', () => {
  test('pictures with their words are one item, and so is each line that stands with none', () => {
    const d = doc(p('above'), pic(1), p('a'), list('bulletList', [p('b')], [p('c')]), p(''), p('loose'), pic(2), pic(3), p('d'), p('09:41:07 — in'), quote(p('said'), pic(4)))
    const entries = entriesOf(d)
    const items = itemsOf(d, entries)
    expect(items.map((item) => `${item.pictures.map((one) => `P${Number(one.attachmentId!.slice(-3))}`).join('+') || '-'}: ${item.words.map((one) => one.text).join(' / ') || '-'}`)).toEqual([
      '-: above',
      'P1: a / b / c',
      '-: loose',
      'P2+P3: d',
      '-: 09:41:07 — in',
      '-: said',
      'P4: -'
    ])
    // The entries themselves: each with its own time, untouched.
    expect(items.flatMap((item) => [...item.pictures, ...item.words])).toEqual(entries)
  })

  test('where the end of a note is still his last picture’s', () => {
    const kept = (...blocks: RichNode[]): number => keptUnder(kindsOf(doc(...blocks)))
    expect(kept(pic(1), p(''))).toBe(2)
    expect(kept(pic(1), p(''), p(''))).toBe(2)
    expect(kept(p('above'), pic(1), p('a'), p('b'), p(''))).toBe(4)
    expect(kept(pic(1), p('a'), p(''), p('loose'), p(''))).toBe(2)
    expect(kept(pic(1), p(''), pic(2, '09:42:00'), p(''))).toBe(0)
    expect(kept(p('a'), p(''))).toBe(0)
    expect(kept()).toBe(0)
  })
})

/** Numbers that are the same in every run. */
function dice(seed: number): (n: number) => number {
  let state = seed
  return (n) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return Math.floor((state / 0x80000000) * n)
  }
}

test('random notes: a line is with at most one set of pictures, the order stays, no word is dropped, and no clock plays a part', () => {
  let made = 0
  const at = (roll: (n: number) => number): number => T + roll(2000) * MINUTE
  /** Each kind of block, with the letter the rule below reads it as. */
  const blocks: Array<[string, (roll: (n: number) => number) => RichNode]> = [
    ['P', (roll) => pic(++made % 900, '', at(roll))],
    ['P', () => drawn(++made % 900)],
    ['P', (roll) => pic(++made % 900, `caption ${made}`, at(roll))],
    ['S', (roll) => pic(++made % 900, '09:42:00 · ES1! 1,234.25', at(roll))],
    ['W', (roll) => p(`line ${++made}`, at(roll))],
    ['W', () => p(`line ${++made}`, null)],
    ['W', (roll) => ({ type: 'paragraph', attrs: { writtenAt: at(roll) }, content: [{ type: 'text', text: `line ${++made}` }, br, { type: 'text', text: 'and more' }] })],
    ['W', () => list('bulletList', [p(`item ${++made}`)], [p(`item ${++made}`), list('taskList', [p(`item ${++made}`)])])],
    ['W', () => quote(p(`quote ${++made}`), p(''))],
    ['W', () => code(`code ${++made}`)],
    ['E', () => p('')],
    ['E', () => p('', null)],
    ['E', () => p('  \u200B')],
    ['A', () => heading(`heading ${++made}`)],
    ['A', () => rule],
    ['A', () => p(`09:41:07 — log ${++made}`)],
    ['A', () => quote(p(`quote ${++made}`), pic(++made % 900), p(`quote ${++made}`))],
    ['A', () => list('bulletList', [p(`item ${++made}`), pic(++made % 900)])]
  ]
  let sets = 0
  let shared = 0
  for (let run = 0; run < 3000; run++) {
    const roll = dice(run + 1)
    const picked = Array.from({ length: roll(22) }, () => blocks[roll(blocks.length)]!)
    const letters = picked.map(([letter]) => letter).join('')
    const d = doc(...picked.map(([, make]) => make(roll)))
    const found = setsOf(d)
    // The rule said another way: a picture, those right under it, one empty line, and the words that follow.
    expect(found.map((set) => [set.pictures[0], set.pictures.length, set.words.length, set.end]), letters).toEqual([...letters.matchAll(/[PS]P*E?(W*)/g)].map((match) => [match.index, /^[PS]P*/.exec(match[0])![0].length, match[1]!.length, match.index + match[0].length]))
    // Every number once, going up: no line is with two sets, and none stands above its picture.
    const numbers = found.flatMap((set) => [...set.pictures, ...set.words])
    expect(numbers, letters).toEqual([...new Set(numbers)].sort((a, b) => a - b))
    // Every entry of the note is in the items once, in its order, with all its words and its time.
    const entries = entriesOf(d)
    const items = itemsOf(d, entries)
    expect(items.flatMap((item) => [...item.pictures, ...item.words]), letters).toEqual(entries)
    expect(items.every((item) => item.pictures.length > 0 || item.words.length === 1), letters).toBe(true)
    // The same without any time.
    expect(setsOf(withoutTimes(d)), letters).toEqual(found)
    sets += found.length
    shared += found.filter((set) => set.pictures.length > 1 && set.words.length > 0).length
  }
  // It must have met what it is for.
  expect(sets).toBeGreaterThan(4000)
  expect(shared).toBeGreaterThan(300)
})

test('one picture of a note by itself: its set, counted as the note counts its pictures, those inside a quote or a list too', () => {
  const d = doc(p('above'), pic(1), p('a'), quote(p('said'), pic(2), pic(3)), pic(4), pic(5), p(''), p('b'), p('c'), list('bulletList', [pic(6)]), pic(1))
  const of = (nth: number): string | null => {
    const set = setOfPicture(d, nth)
    return set && `${set.pictures.map(words).join('+')}: ${set.words.map(words).join(' / ') || '-'}`
  }
  expect([0, 1, 2, 3, 4, 5, 6].map(of)).toEqual(['P1: a', 'P2: -', 'P3: -', 'P4+P5: b / c', 'P4+P5: b / c', 'P6: -', 'P1: -'])
  expect([of(-1), of(7), setOfPicture(doc(), 0)]).toEqual([null, null, null])
})

test('its caption and its words as one caption: whole lines, each item and each part of a broken line by itself, none cut in two', () => {
  expect(captionWith('  the sweep ', [p('swept the low,\n  waiting'), list('taskList', [p('bigger chart')], [p('waited for the close')]), { type: 'paragraph', content: [{ type: 'text', text: 'long' }, br, { type: 'text', text: 'off the gap' }] }], 200)).toBe(
    'the sweep · swept the low, · waiting · bigger chart · waited for the close · long · off the gap'
  )
  expect(captionWith('', [], 200)).toBe('')
  expect(captionWith('', [p('one'), p(''), p('two')], 200)).toBe('one · two')
  expect(captionWith('', [p('one'), p('two'), p('three')], 9)).toBe('one …')
  expect(captionWith('', [p('one'), p('two'), p('three')], 11)).toBe('one · two …')
  expect(captionWith('', [p('a line longer than all of it')], 10)).toBe('a line l …')
  expect(captionWith('', lines(400).map((line) => p(line)), 2000).length).toBeLessThanOrEqual(2000)
})

test('Organize carries no sentence out of a picture’s words and none into them, and regroups the rest as before', () => {
  const speller = new Speller(appDictionary())
  const after = (...blocks: RichNode[]): string => {
    const once = organizeNote({ doc: doc(...blocks), title: null }, speller).doc
    // Organize twice is Organize once.
    expect(organizeNote({ doc: once, title: null }, speller).changed).toBe(false)
    return (once.content ?? []).map((node) => words(node) || '_').join(' / ')
  }
  const swept = p('price swept the low.')
  const aside = p('ugh my neighbor is drilling again.')
  const gap = p('anyway the displacement left a FVG on the 5 minute')
  // Without a picture the aside moves out of the way of the thought that came back.
  expect(after(swept, aside, gap)).toBe('Price swept the low. / Anyway the displacement left a FVG on the 5 minute. / Ugh my neighbor is drilling again.')
  // Out of the picture's words into the loose text, and into them from there: neither.
  expect(after(pic(1), swept, aside, p(''), gap)).toBe('P1 / Price swept the low. / Ugh my neighbor is drilling again. / _ / Anyway the displacement left a FVG on the 5 minute.')
  expect(after(pic(1), swept, p(''), aside, gap)).toBe('P1 / Price swept the low. / _ / Ugh my neighbor is drilling again. / Anyway the displacement left a FVG on the 5 minute.')
  // Among one picture's own words, and in the loose text after them, it does as before.
  expect(after(pic(1), p(''), swept, aside, gap, p(''), p('water'))).toBe('P1 / _ / Price swept the low. / Anyway the displacement left a FVG on the 5 minute. / Ugh my neighbor is drilling again. / _ / Water')
  expect(after(pic(1), p('long here'), p(''), swept, aside, gap)).toBe('P1 / Long here / _ / Price swept the low. / Anyway the displacement left a FVG on the 5 minute. / Ugh my neighbor is drilling again.')
})

test('where he writes on under a picture: after its words, on the empty line kept for them, or right under it', () => {
  const at = (nth: number, ...content: RichNode[]): number | null => writesUnder(doc(...content), nth)
  expect(at(0, p('plan'), pic(1), p('a'), p('b'), p(''), p('c'))).toBe(3)
  expect(at(1, pic(1), p('a'), pic(2), p(''))).toBe(3)
  expect(at(0, pic(1), pic(2), p('a'))).toBe(2)
  // With no words under either: under the first right there, under the last on the line kept for it.
  expect([at(0, pic(1), pic(2), p('')), at(1, pic(1), pic(2), p(''))]).toEqual([0, 2])
  expect(at(1, pic(1), quote(p('said'), pic(2)))).toBe(1)
  expect([at(1, pic(1)), at(-1, pic(1)), at(0)]).toEqual([null, null, null])
})
