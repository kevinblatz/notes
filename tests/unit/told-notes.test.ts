/**
 * What Q reads of his trading out of his notes (q/notes/told.ts, tellDay.ts), with the window's own stores and the
 * reader in this window, as there is no other here. Every note, trade and price is made up.
 */
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { edgesOf, markOf, NOT_MISSED_EDGES, NOT_MISSED_KEY, saidOf, sentencesOf, setNotMissed, type NotMissed } from '@shared/notMissed'
import { setQ } from '@shared/qSwitch'
import { quickNoteLine } from '@shared/sessionLog'
import { mergeNote } from '@shared/sync/mergeNote'
import type { DayKey, Entry } from '@shared/trades/types'
import type { Note, RichNode, SaveNoteInput } from '@shared/types'
import type { Told } from '../../src/renderer/src/q/notes/told'
import { NotesDb } from '../../src/main/store/db'
import { at, chicago } from './ask-made'
import { on, took } from './findings-made'
import { cleanupTempDirs, tempDir, text } from './helpers'
import { within } from './pace'
import { JOURNAL, noteOf, NOTES, NOW, OFF, TODAY } from './tells-made'
import { account, entry } from './trades/fixtures'

const saved: SaveNoteInput[] = []
vi.stubGlobal('window', {
  addEventListener: () => undefined,
  tn: {
    saveNote: async (input: SaveNoteInput) => {
      saved.push(input)
      const { getState } = await import('../../src/renderer/src/state/store')
      const was = getState().notes[input.id]!
      return { ok: true, note: { ...was, revision: was.revision + 1 } }
    }
  }
})
vi.mock('../../src/renderer/src/lib/spelling', async () => ({ loadSpelling: async () => (await vi.importActual<typeof import('./ask-made')>('./ask-made')).speller }))

const { getState, setState, useStore } = await import('../../src/renderer/src/state/store')
const { useTrades } = await import('../../src/renderer/src/trades/store')
const { countLine, countTold, toldAside, toldBetween, toldIn, toldReady } = await import('../../src/renderer/src/q/notes/told')
const { letGoNow } = await import('../../src/renderer/src/q/ask/letGo')
const { dayItems } = await import('../../src/renderer/src/q/notes/dayNotes')

const DAY: DayKey = '2026-12-10'
const show = (...notes: Note[]): void => setState({ notes: Object.fromEntries(notes.map((note) => [note.id, note])) })
const journal = (...entries: Entry[]): void =>
  useTrades.setState({ loaded: true, entries: Object.fromEntries(entries.map((one) => [one.id, one])), config: { ...chicago(), accounts: [account('one'), account('two', { kind: 'funded' })] } } as never)
const told = async () => {
  await toldReady(true)
  return toldBetween('', '2027-01-01')
}
/** What he said of a sentence, as it is kept. */
const said = (at: number, words: string, not: boolean, more: Partial<NotMissed> = {}): NotMissed => ({ key: markOf(at, words), not, at: NOW, edges: edgesOf(words), ...more })
/** "missed long 9:40 said": one of them on a line. */
const lineOf = ({ kind, entry: { data }, timeFrom, known }: Awaited<ReturnType<typeof told>>[number]): string =>
  [kind, data.direction, data.entryMin === null ? null : `${Math.floor(data.entryMin / 60)}:${String(data.entryMin % 60).padStart(2, '0')}`, timeFrom, known && `is ${known}`].filter(Boolean).join(' ')

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW)
  saved.length = 0
  journal()
  show()
})
afterEach(() => {
  vi.restoreAllMocks()
  cleanupTempDirs()
})

describe('what a note tells', () => {
  it('three weeks of paragraphs: each setup let go and each trade once, in his order', async () => {
    show(...NOTES, OFF)
    journal(...JOURNAL)
    expect((await told()).map((one) => `${one.entry.data.day.slice(8)} ${lineOf(one)}`)).toEqual([
      '01 missed long written', '02 taken long 9:12 said is t1', '03 missed short 10:05 said', '07 missed long 9:40 said', '08 missed short written', '09 missed long 9:50 said is p1',
      '10 missed long 9:45 said', '14 missed long written', '16 missed short written', '17 taken short 9:20 said', '17 missed long 10:15 said'
    ])
  })

  it('one told on over two lines is one, with its reason, and a friend’s and one of no side are read as they are said', async () => {
    show(noteOf('n-told-on', DAY, [['9:40', 'missed the short at 9:22 again man'], ['9:41', 'same setup as always, asia high sweep. froze'], ['9:50', 'jake took the long at 9:46 and got paid'], ['10:25', 'missed a trade at 10:20']]))
    const read = await told()
    expect(read.map(lineOf)).toEqual(['missed short 9:22 said', 'missed 10:20 said'])
    expect(read[0]!.why).toBe('froze')
    expect(read[0]!.at.map(({ words }) => words)).toEqual(['missed the short at 9:22 again man', 'same setup as always, asia high sweep. froze'])
  })
  it('why he let it go and how far it went come along with what is told: from its own words, from words further down, and from the sentence right behind it', async () => {
    show(
      noteOf('n-reasons', DAY, [
        ['9:10', 'missed the long at 9:05, was busy, it ran 22 points'],
        ['9:45', 'missed the short at 9:41. stop was too big'],
        ['10:20', 'missed the long at 10:15 off the 5m gap'],
        ['11:30', 'the 10:15 long went 35 points in the end, froze on it']
      ])
    )
    expect((await told()).map((one) => [lineOf(one), one.why, one.ran])).toEqual([
      ['missed long 9:05 said', 'away', 2200],
      ['missed short 9:41 said', 'choice', null],
      ['missed long 10:15 said', 'froze', 3500]
    ])
  })
  it('how a trade he wrote of ended comes along, said by a word, by its points or by its money, and nothing where it is not told', async () => {
    show(
      noteOf('n-ends', DAY, [
        ['8:50', 'took the long at 8:41, stopped for 8 points'],
        ['9:10', 'took the short at 9:05, up 10 points then be'],
        ['9:45', 'took the long at 9:40, made 300'],
        ['10:20', 'took the short at 10:15 off the 5m gap']
      ])
    )
    expect((await told()).map((one) => [lineOf(one), one.entry.data.outcome])).toEqual([
      ['taken long 8:41 said', 'loss'],
      ['taken short 9:05 said', 'breakeven'],
      ['taken long 9:40 said', 'win'],
      ['taken short 10:15 said', null]
    ])
  })
  it('two in one breath each point at their own words', async () => {
    show(noteOf('n-two-sides', DAY, [['11:40', 'took a long at 9:05 and a short at 9:40, both lost']]))
    expect((await told()).map((one) => `${lineOf(one)}: ${one.at.map(({ words }) => words).join(' | ')}`)).toEqual(['taken long 9:05 said: took a long at 9:05 both lost', 'taken short 9:40 said: and a short at 9:40,'])
  })

  it('a note whose name cannot be read stops nothing: the others are told, and the window hears of every change', async () => {
    const LINE = 'missed a long at 9:12, it swept the london low and ran 30 points'
    const note = noteOf('reads-well-01', DAY, [['9:40', LINE]])
    show(note)
    expect(await told()).toHaveLength(1)
    let heard = 0
    const off = useStore.subscribe(() => void heard++)
    const odd: Note = { ...noteOf('cannot-tell-1', DAY, [['9:50', LINE]]), extra: {}, title: { slice: () => { throw new Error('made up') } } as never }
    show(note, odd)
    show(note, odd, noteOf('reads-well-02', DAY, [['10:40', 'missed the short at 10:31 off the high too']]))
    expect(heard).toBe(2)
    expect((await told()).map(lineOf)).toEqual(['missed long 9:12 said', 'missed short 10:31 said'])
    off()
  })

  it('a plan and talk of the market are neither', async () => {
    show(noteOf('only-a-plan', DAY, [['8:10', 'if we sweep the london low i want a long back into the range'], ['9:50', 'price is just chopping around the midnight open']]))
    expect(await told()).toEqual([])
  })

  it('is of the day its lines are written on, the same lines as that day has beside its box', async () => {
    show(noteOf('two-days-001', DAY, [['9:40', 'missed the long off the london low sweep']]))
    const late = getState().notes['two-days-001']!
    const more: RichNode = { type: 'paragraph', attrs: { writtenAt: at('2026-12-11', '9:41') }, content: [{ type: 'text', text: 'missed the short off the pdh sweep' }] }
    show({ ...late, revision: 2, content: { type: 'doc', content: [...late.content.content!, more] } })
    const all = await told()
    expect(all.map(({ entry }) => entry.data.day)).toEqual(['2026-12-10', '2026-12-11'])
    for (const day of ['2026-12-10', '2026-12-11']) {
      const beside = dayItems(day, []).map((item) => item.at)
      for (const one of all.filter(({ entry }) => entry.data.day === day)) expect(beside).toEqual(expect.arrayContaining(one.at.map(({ ref }) => ref.at)))
    }
  })

  it('has a written time only when he wrote it live, by itself, from 7 to 3', async () => {
    show(
      noteOf('written-live', '2026-12-08', [['9:34', 'missed the long off the london low sweep']]),
      // (An evening is told of the day behind it, by the date on the computer: days apart, so they stay three on any clock.)
      noteOf('written-late', '2026-12-11', [['20:15', 'missed the long off the london low sweep']]),
      noteOf('pasted-in-01', '2026-12-14', [['9:34', 'missed the long off the london low sweep'], ['9:34', 'slow open today']])
    )
    expect((await told()).map(lineOf)).toEqual(['missed long written', 'missed long', 'missed long'])
  })

  it('a replay and a sim are none of it', async () => {
    show(noteOf('replay-notes', DAY, [['9:40', 'replay session. missed the long off the london low sweep, it went 60 points']]))
    expect(await told()).toEqual([])
  })

  it('one the journal has is known, and counted once; a trade kept on both calendars is one', async () => {
    show(noteOf('in-both-0001', DAY, [['9:20', 'took the long at 9:12 off the 1m breaker and it paid'], ['9:58', 'missed a long at 9:50 off the london low sweep']]))
    journal(
      took('one-of-two', DAY, 552, [on('one', 6000), on('two', 6000, { book: 'funded' })], { direction: 'long' }),
      entry('let-go', { day: DAY, missed: true, entryMin: 590, instrument: 'MES', direction: 'long', rawText: 'missed the long at 9:50 off the london low sweep' })
    )
    expect((await told()).map(lineOf)).toEqual(['taken long 9:12 said is one-of-two', 'missed long 9:50 said is let-go'])
    expect(letGoNow().map(({ id }) => id)).toEqual(['let-go'])
  })

  // needs the reader of 1.1.1
  it('one setup told three times is one', async () => {
    show(noteOf('three-times1', DAY, [['9:40', 'missed the long off the london low sweep'], ['10:30', 'still mad i missed that long off the london low sweep'], ['14:10', 'the long i missed off the london low sweep went 40 points']]))
    const missed = (await told()).filter(({ kind }) => kind === 'missed')
    expect(missed).toHaveLength(1)
    expect(missed[0]!.at.length).toBeGreaterThan(1)
  })

  it('is of the line that says it was let go, and not of what led up to it; told again later, of the first one', async () => {
    let n = 0
    const where = async (...lines: Array<[string, string]>): Promise<string[][]> => {
      show(noteOf(`where-it-says${n++}`, DAY, lines))
      return (await told()).map((one) => one.at.map(({ ref }) => new Date(ref.at).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit', hour12: false })))
    }
    expect(await where(['8:20', 'overnight we ran the asia high, looking to see if london low gets taken'], ['9:34', 'missed the long off the london low sweep. i was scared and it went 30 points'])).toEqual([['09:34', '08:20']])
    expect((await told())[0]).toMatchObject({ timeFrom: 'written' })
    expect(await where(['8:36', 'london low taken'], ['8:41', 'gap at 5078, thats a long'], ['8:47', 'tapped. didnt click'], ['8:55', 'went to 5099 without me'])).toEqual([['08:47', '08:36', '08:41', '08:55']])
    expect(await where(['9:34', 'missed the long at 9:31 off the london low sweep'], ['11:00', 'that long i missed ran 40 points in the end'], ['15:20', 'recap: missed one long, hesitated, ran 40'])).toEqual([['09:34', '11:00', '15:20']])
    // What he did hours after it is not why he let it go; that he was on the phone is.
    expect(await where(['9:41', 'missed the short off the 5m fvg'], ['11:40', 'went for lunch'])).toEqual([['09:41', '11:40']])
    expect((await told())[0]!.why).toBeNull()
    expect(await where(['9:41', 'missed the short off the 5m fvg'], ['9:50', 'was on the phone'])).toEqual([['09:41', '09:50']])
    expect((await told())[0]!.why).toBe('away')
  })

  it.each([
    ['missed trades:', '9:05 long off the london low sweep, 30 points', '9:40 short off the 5m fvg'],
    ['missed 2 trades today', '9:05 long off the london low sweep', '9:40 short off the 5m fvg'],
    ['Setups I let go', '1. long 9:05, swept low, 30pts', '2. short 9:40, 5m gap, 20pts'],
    ['what i missed', 'london low sweep long 9:05', '5m fvg short 9:40']
  ])('a list under a heading, each line a paragraph of its own: %s', async (heading, first, second) => {
    show(noteOf(`list-${heading.replace(/\W+/g, '-')}`, DAY, [['15:10', heading], ['15:11', first], ['15:12', second], ['15:14', 'tomorrow i want to be up by 7']]))
    const all = await told()
    expect(all.map(lineOf)).toEqual(['missed long 9:05 said', 'missed short 9:40 said'])
    expect(all.map((one) => one.at.map(({ words }) => words))).toEqual([[first], [second]])
  })

  it('what he took and what he missed, one list under the other', async () => {
    show(noteOf('both-lists-1', DAY, [['15:10', 'Took:'], ['15:11', '9:05 long, breaker, +12'], ['15:12', '9:40 short -6'], ['15:13', 'Missed:'], ['15:14', '10:15 long off the london low sweep']]))
    expect((await told()).map(lineOf)).toEqual(['taken long 9:05 said', 'taken short 9:40 said', 'missed long 10:15 said'])
  })

  it('never reaches the journal', async () => {
    show(...NOTES)
    journal(...JOURNAL)
    const before = useTrades.getState().entries
    for (const one of await told()) {
      expect(one.id).toMatch(/^note:/)
      if (one.known === null) expect(one.entry.data).toMatchObject({ legs: [], rules: [] })
    }
    expect(letGoNow()).toHaveLength(9)
    expect(useTrades.getState().entries).toBe(before)
    expect(saved).toEqual([])
  })
})

describe('the q switch', () => {
  const words = noteOf('has-one-0001', DAY, [['9:40', 'missed the long off the london low sweep']])
  it('off, or in the Trash, takes what it told with it at once, before anything is read again', async () => {
    show(words)
    expect(await told()).toHaveLength(1)
    show({ ...words, revision: 2, extra: setQ(words, false, NOW) })
    expect(toldBetween('', TODAY)).toEqual([])
    expect(toldIn(words.id)).toBeNull()
    expect(letGoNow()).toEqual([])
    show({ ...words, revision: 2, deletedAt: NOW })
    expect(toldBetween('', TODAY)).toEqual([])
  })
})

describe('as many as he says in one go', () => {
  const LINE = 'missed two longs today. froze on both'
  it('are each one of its own, with the time of neither, and one row for the hand', async () => {
    // Through vi.importActual: the node project has no JSX, so its type check does not follow the view.
    const { rowsOf, toldLine, whatWords } = await vi.importActual<{ rowsOf: (told: readonly Told[]) => Told[][]; toldLine: (told: readonly Told[]) => string; whatWords: (told: Told, more?: readonly Told[]) => string }>('../../src/renderer/src/q/notes/SeenBefore')
    const note = noteOf('two-in-one-go', DAY, [['9:50', LINE], ['10:20', 'missed the short at 10:15 too']])
    show(note)
    const all = await told()
    expect(all.map(lineOf)).toEqual(['missed long', 'missed long', 'missed short 10:15 said'])
    expect(new Set(all.map(({ id }) => id)).size).toBe(3)
    const rows = rowsOf(all)
    expect(rows.map(([one, ...more]) => whatWords(one!, more))).toEqual(['2 missed longs', 'Missed short, 10:15 AM'])
    expect(toldLine(rows[0]!)).toBe('q counted 2 missed longs here')
    // "Not missed trades" is said of his words, and so of both.
    await countTold(rows[0]![0]!, false)
    expect(saved).toHaveLength(1)
    expect(toldBetween('', TODAY).map(lineOf)).toEqual(['missed short 10:15 said'])
    expect(rowsOf(toldAside(note.id)).map((row) => row.length)).toEqual([2])
    await countTold(toldAside(note.id)[0]!, true)
    expect(toldBetween('', TODAY).map(lineOf)).toEqual(all.map(lineOf))
  })
})

describe('what he says of them all, and of the next one', () => {
  let notes = 0
  const tells = async (...lines: ReadonlyArray<readonly [string, string]>): Promise<string[]> => {
    show(noteOf(`whose-words-${++notes}`, DAY, lines))
    return (await told()).map((one) => [lineOf(one), one.why, one.at.map(({ words }) => words).join(' | ')].filter(Boolean).join(': '))
  }
  it('the reason right behind a number is theirs, on its own line too, and not of the one he tells after them', async () => {
    const short = 'nice short at 10:55, too scared'
    expect((await tells(['9:50', 'missed two longs today. froze on both'], ['11:05', short])).slice(0, 2)).toEqual(Array(2).fill('missed long: froze: missed two longs today. froze on both'))
    expect((await tells(['9:50', 'missed two longs today. froze on both'], ['11:05', short]))[2]).toMatch(/^missed short 10:55 said: .*nice short at 10:55, too scared$/)
    expect(await tells(['9:50', 'missed two longs today'], ['9:55', 'froze'], ['11:05', 'missed the short at 10:55'])).toEqual([...Array(2).fill('missed long: froze: missed two longs today | froze'), 'missed short 10:55 said: missed the short at 10:55'])
  })
  it('the number and what he took of them are one line of words', async () => {
    expect(await tells(['12:05', '4 setups today, took 1'])).toEqual(Array(3).fill('missed: 4 setups today, took 1'))
  })
  it('those he names one by one after the number are them, each with its side and its time', async () => {
    expect(await tells(['15:10', 'missed both of my setups. pdh sweep short at 8:45, gap long at 10:10'])).toEqual(['missed short 8:45 said: missed both of my setups. pdh sweep short at 8:45,', 'missed long 10:10 said: gap long at 10:10'])
    expect(await tells(['15:10', 'missed 3 setups today. asia low sweep long at 8:35, then the breaker short at 9:50'])).toHaveLength(3)
  })
  it('"missed both" gives no reason, and never one of his choosing', async () => {
    expect(await tells(['15:10', 'missed both setups i had marked last night'])).toEqual(Array(2).fill('missed: missed both setups i had marked last night'))
    expect(await tells(['15:10', 'skipped both setups i had marked last night'])).toEqual(Array(2).fill('missed: choice: skipped both setups i had marked last night'))
  })
  it('one he should have taken at another time is no part of the one he took before it', async () => {
    expect((await tells(['10:10', 'took 2 trades today. won the first, lost the second'], ['10:15', 'shouldve taken the third one at 10:05, it was the cleanest'])).at(-1)).toBe('missed 10:05 said: shouldve taken the third one at 10:05, it was the cleanest')
  })
  it('his calls that were right on a day he took none', async () => {
    expect(await tells(['13:00', '3 of my 4 calls were right today and i didnt take a single one'])).toHaveLength(3)
    expect(await tells(['13:00', 'both my calls played out today and i didnt take either'])).toHaveLength(2)
    expect(await tells(['13:00', 'had 2 calls with my broker today, both were good'])).toEqual([])
  })
  it('no one is missed at two times', async () => {
    expect(await tells(['10:05', 'missed a trade at 9:40'], ['10:40', 'missed longs at 9:05 and 10:15'])).toEqual([
      'missed 9:40 said: missed a trade at 9:40', 'missed long 9:05 said: missed longs at 9:05', 'missed long 10:15 said: and 10:15'
    ])
  })
})

describe('"Not a missed trade"', () => {
  const LINE = 'missed the long off the london low sweep. it went 30 points'
  const plain = noteOf('not-a-missed', DAY, [['9:40', LINE]])
  const setNote = (note: Note): void => show(note)

  it('is in no count, is kept with the note, and comes back', async () => {
    setNote(plain)
    const [one] = await told()
    await countTold(one!, false)
    expect(saved).toEqual([{ id: plain.id, expectedRevision: 1, notMissed: said(at(DAY, '9:40'), LINE, true) }])
    expect(toldBetween('', TODAY)).toEqual([])
    expect(letGoNow()).toEqual([])
    const [aside] = toldAside(plain.id)
    expect(aside!.id).toBe(one!.id)
    await countTold(aside!, true)
    expect(toldBetween('', TODAY).map(({ id }) => id)).toEqual([one!.id])
  })

  it('is found again when a line is added above it or more is said after it; words made into something else are asked of anew', async () => {
    const extra = setNotMissed(plain.extra, said(at(DAY, '9:40'), LINE, true))
    const above = noteOf(plain.id, DAY, [['8:10', 'looking at the asia range first'], ['9:40', LINE], ['10:05', 'quiet now']], extra)
    setNote({ ...above, revision: 5 })
    expect(await told()).toEqual([])
    setNote({ ...noteOf(plain.id, DAY, [['9:40', 'missed the short off the pdh sweep']], extra), revision: 6 })
    expect((await told()).map(lineOf)).toEqual(['missed short written'])
  })

  it('is no edit in the notes file: his words, their time and the rest of extra stay', () => {
    let clock = 1000
    const db = new NotesDb(join(tempDir(), 'n.db'), { now: () => clock })
    db.createNote({ id: 'note-00000001', title: 'Session log · Thu 10 Dec', content: text(LINE), tags: [], placement: { kind: 'row', index: 9999 } }, { sessionLog: DAY })
    clock = 5000
    const none = said(1000, LINE, true, { at: 5000 })
    expect(none.key).toMatch(NOT_MISSED_KEY)
    expect(none.edges).toMatch(NOT_MISSED_EDGES)
    const first = db.saveNote({ id: 'note-00000001', expectedRevision: 1, q: { on: true, at: 1 }, notMissed: none })
    expect(first.ok && first.note).toMatchObject({ updatedAt: 1000, plainText: LINE, extra: { sessionLog: DAY, q: { on: true, at: 1 }, [none.key]: { not: true, at: 5000, edges: none.edges } } })
    // Words saved after it, as 1.1.0 saves them, leave it there.
    const next = db.saveNote({ id: 'note-00000001', expectedRevision: 2, content: text('something else') })
    expect(next.ok && saidOf(next.note.extra, [{ at: 1000, words: LINE }])).toEqual([none])
    db.close()
  })

  it('one said on each computer: both stay when the notes are put together, beside the switch', () => {
    const [here, there] = [said(1, 'missed the long', true, { at: 5 }), said(2, 'missed the short', true, { at: 6 })]
    const value = { kind: 'note' as const, title: null, content: text(LINE), tags: [], createdAt: 1, deletedAt: null, trashOrigin: null, extra: { q: { on: true, at: 1 } }, pictures: {} }
    const a = { ...value, extra: setNotMissed(value.extra, here) }
    const b = { ...value, extra: setNotMissed(value.extra, there) }
    const both = JSON.stringify(mergeNote({ base: value, here: a, hereAt: 5, theirs: b, theirsAt: 6 }))
    expect(both).toContain(here.key)
    expect(both).toContain(there.key)
  })
})

describe('"Count as a missed trade"', () => {
  /** Nothing in it says that he let one go. */
  const STORY = '9:12 and me? staring at it with my hand on the mouse'
  const plain = noteOf('a-story-0001', DAY, [['8:20', 'looking at the asia range first'], ['9:13', STORY]])
  /** A right-click on the sentence of his line that starts with `words`. */
  const point = async (note: Note, clock: string, line: string, words = line) => {
    const counted = await countLine(note.id, at(DAY, clock), line, line.indexOf(words))
    return counted === 'dateless' ? null : counted
  }

  it('a sentence q sees none in is counted on his word, kept with the note, and taken back', async () => {
    show(plain)
    expect(await told()).toEqual([])
    const counted = await point(plain, '9:13', STORY)
    expect(counted).toMatchObject({ had: false, told: { kind: 'missed', known: null } })
    expect(saved).toEqual([{ id: plain.id, expectedRevision: 1, notMissed: said(at(DAY, '9:13'), STORY, false, { mine: true }) }])
    expect((await told()).map(lineOf)).toEqual(['missed 9:12 said'])
    expect(letGoNow()).toHaveLength(1)
    // Pointed at once more it is not counted twice.
    expect((await point(plain, '9:13', STORY))!.had).toBe(true)
    expect(letGoNow()).toHaveLength(1)
    await countTold(counted!.told, false)
    expect(await told()).toEqual([])
    expect(toldAside(plain.id)).toEqual([])
    await point(plain, '9:13', STORY)
    expect(await told()).toHaveLength(1)
  })

  it('what he says of it there is read: the side, the time, how far it went; the words before and after it are not', async () => {
    const LINE = 'took the long at 8:40 and it paid. choppy after that. 10:20 the same short again off the 5m gap, up 30 without me'
    const note = noteOf('two-in-a-row', DAY, [['11:15', LINE]])
    show(note)
    await point(note, '11:15', LINE, '10:20')
    const all = await told()
    expect(all.map(lineOf)).toEqual(['taken long 8:40 said', 'missed short 10:20 said'])
    expect(all[1]).toMatchObject({ ran: 3000, at: [{ words: '10:20 the same short again off the 5m gap, up 30 without me' }] })
  })

  it('words q read as a trade he took are none any more', async () => {
    const LINE = 'took the short at 9:05 off the 5m fvg and it paid'
    const note = noteOf('was-no-trade', DAY, [['9:30', LINE]])
    show(note)
    expect((await told()).map(lineOf)).toEqual(['taken short 9:05 said'])
    await point(note, '9:30', LINE)
    expect((await told()).map(lineOf)).toEqual(['missed short 9:05 said'])
  })

  it('one q counts already is told so, and nothing is kept', async () => {
    const LINE = 'missed the long off the london low sweep. it went 30 points'
    const note = noteOf('has-it-0001', DAY, [['9:40', LINE]])
    show(note)
    expect(await point(note, '9:40', LINE, 'it went 30 points')).toMatchObject({ had: true })
    expect(saved).toEqual([])
  })

  it('is found again when a line is added above it or more is said after it, and not in other words', async () => {
    const extra = setNotMissed(plain.extra, said(at(DAY, '9:13'), STORY, false, { mine: true }))
    show({ ...noteOf(plain.id, DAY, [['8:10', 'nothing yet'], ['8:20', 'looking at the asia range first'], ['9:13', `${STORY}. 40 points by ten`]], extra), revision: 5 })
    expect(await told()).toHaveLength(1)
    show({ ...noteOf(plain.id, DAY, [['9:13', 'quiet now']], extra), revision: 6 })
    expect(await told()).toEqual([])
  })

  it('a quick note’s own clock is no part of it, nor is the number of a list', async () => {
    const LINE = quickNoteLine(at(DAY, '9:13'), 'and me? staring at it')
    const quick = noteOf('quick-note-1', DAY, [['9:13', LINE]])
    show(quick)
    expect(await point(quick, '9:13', LINE)).toMatchObject({ had: false })
    expect((await told()).map(lineOf)).toEqual(['missed written'])

    const list = noteOf('a-list-0001', DAY, [['9:13', 'and me? staring at it']])
    const item: RichNode = { type: 'orderedList', content: [{ type: 'listItem', content: list.content.content! }] }
    show({ ...list, content: { type: 'doc', content: [item] } })
    expect(await told()).toEqual([])
    expect(await point(list, '9:13', 'and me? staring at it')).toMatchObject({ had: false })
    expect(await told()).toHaveLength(1)
  })

  it('a line with no time kept is counted on its log’s day; where no day is known, he is told so and nothing is kept', async () => {
    const old = noteOf('old-note-001', DAY, [['9:13', 'and me? staring at it']])
    const bare: Note = { ...old, content: { type: 'doc', content: old.content.content!.map(({ attrs: _attrs, ...node }) => node) } }
    show(bare)
    expect(await countLine(bare.id, null, 'and me? staring at it', 0)).toBe('dateless')
    expect(saved).toEqual([])
    show({ ...bare, revision: 2, extra: { ...bare.extra, sessionLog: DAY } })
    expect(await countLine(bare.id, null, 'and me? staring at it', 0)).toMatchObject({ had: false })
    expect((await told()).map(lineOf)).toEqual(['missed'])
  })

  it('is kept in the notes file as it was said', () => {
    const db = new NotesDb(join(tempDir(), 'n.db'), { now: () => 1000 })
    db.createNote({ id: 'note-00000001', title: null, content: text(STORY), tags: [], placement: { kind: 'row', index: 9999 } })
    const mine = said(at(DAY, '9:13'), STORY, false, { at: 5, mine: true })
    const first = db.saveNote({ id: 'note-00000001', expectedRevision: 1, notMissed: mine })
    expect(first.ok && saidOf(first.note.extra, [{ at: at(DAY, '9:13'), words: STORY }], true)).toEqual([mine])
    db.close()
  })

  it('stays counted when he writes on in that sentence or mends a word of it', async () => {
    const LINE = 'me staring at the 9:12 with my hand on the mosue'
    const note = noteOf('writes-on-01', DAY, [['9:13', LINE]])
    show(note)
    await point(note, '9:13', LINE)
    const now = (words: string): void => show({ ...getState().notes[note.id]!, revision: 9 + words.length, content: noteOf('x', DAY, [['9:13', words]]).content })
    for (const words of [`${LINE} ran 40`, LINE.replace('mosue', 'mouse'), `sick. ${LINE.replace('me staring', 'starring')}`, `${LINE}. ran 40`]) {
      now(words)
      expect((await told()).map(lineOf), words).toHaveLength(1)
    }
    now(`${LINE} ran 40`)
    expect((await told())[0]).toMatchObject({ ran: 4000 })
    // Not a missed trade: that stays said too.
    await countTold((await told())[0]!, false)
    expect(await told()).toEqual([])
    now(`${LINE} ran 40 points without me`)
    expect(await told()).toEqual([])
    now('quiet now')
    expect(await told()).toEqual([])
  })

  it('a trade read out of that line was none, whichever of its sentences he points at', async () => {
    const LINE = 'the setup was there. long at 9:12 off the fvg. i just sat there. ran 40 points'
    for (const words of ['the setup', 'long at', 'i just', 'ran 40']) {
      const note = noteOf(`which-one-${words.length}`, DAY, [['11:40', LINE]])
      show(note)
      await point(note, '11:40', LINE, words)
      expect((await told()).map(lineOf), words).toEqual(['missed long 9:12 said'])
      expect((await told())[0], words).toMatchObject({ ran: 4000 })
    }
  })

  it('one that is plainly another of the day stays one: told on another line, or in the journal', async () => {
    const LINE = 'watched the 9:40 long go, ran 30'
    const [first, second]: [[string, string], [string, string]] = [['9:45', 'missed the long at 9:40 off the london low sweep'], ['10:20', LINE]]
    const note = noteOf('told-twice01', DAY, [first, second])
    show(note)
    expect(await point(note, '10:20', LINE)).toMatchObject({ had: true, told: { ran: 3000 } })
    expect((await told()).map(lineOf)).toEqual(['missed long 9:40 said'])
    expect(letGoNow()).toHaveLength(1)

    journal(entry('let-go', { day: DAY, missed: true, entryMin: 580, instrument: 'MES', direction: 'long', rawText: 'missed the long at 9:40 off the london low sweep' }))
    for (const words of [LINE, '9:40 and me? staring at it', 'the london low sweep, hand on the mouse']) {
      const own = noteOf(`in-the-day-${words.length}`, DAY, [['10:20', words]])
      show(own)
      await point(own, '10:20', words)
      expect((await told()).map(lineOf), words).toEqual(['missed long 9:40 said is let-go'])
      expect(letGoNow().map(({ id }) => id), words).toEqual(['let-go'])
    }
    // Another time is another one, and so is one nothing ties to it.
    for (const words of ['10:05 and me? staring at it', 'me with my hand on the mouse again']) {
      const own = noteOf(`one-more-${words.length}`, DAY, [['10:20', words]])
      show(own)
      expect(await point(own, '10:20', words), words).toMatchObject({ had: false })
      expect(letGoNow(), words).toHaveLength(2)
    }
  })

  it('one he said was none is counted again by it', async () => {
    const LINE = 'Took the short at 9:05 and it paid, then missed the long at 9:40.'
    const note = noteOf('none-then-01', DAY, [['9:50', LINE]])
    show(note)
    const count = async () => (await told()).filter(({ kind }) => kind === 'missed').length
    expect(await count()).toBe(1)
    await countTold((await told()).find(({ kind }) => kind === 'missed')!, false)
    expect(await count()).toBe(0)
    expect(await point(note, '9:50', LINE)).toMatchObject({ had: false })
    expect(await count()).toBe(1)
  })

  it('pasted at once, two lines that end alike: the one he clicked', async () => {
    const [ONE, TWO] = ['first one was the 9:12 long, staring at it.', 'then the 11:20 short. staring at it.']
    const note = noteOf('pasted-at-01', DAY, [['20:15', ONE!], ['20:15', TWO!]])
    show(note)
    const before = (await told()).length
    const counted = await point(note, '20:15', TWO!, 'staring')
    expect(lineOf(counted!.told)).toBe('missed short 11:20 said')
    expect(before).toBeLessThan(3)
  })

  it('sentences are cut as the keys take them', () => {
    const cut = (words: string): string[] => sentencesOf(words).map(({ start, end }) => words.slice(start, end))
    expect(cut(' 9:12 and me? staring at it.  up 7.25 since\nand gone')).toEqual(['9:12 and me?', 'staring at it.', 'up 7.25 since', 'and gone'])
    expect(cut('')).toEqual([])
    expect(cut('one line')).toEqual(['one line'])
  })
})

const dayOf = (note: Note): DayKey => new Date(note.createdAt).toISOString().slice(0, 10)
describe('worked out in the background', () => {
  it('a year of notes, day after day in short pieces, and only the changed day again', async () => {
    const year: Note[] = []
    for (let d = 0; year.length < 250; d++) {
      const day = new Date(Date.UTC(2026, 0, 2 + d)).toISOString().slice(0, 10)
      if ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) continue
      year.push(
        noteOf(`year-note-${String(d).padStart(4, '0')}`, day, [
          ['8:20', `day ${d}. overnight we ran the asia high and came back into the range, looking to see if london low gets taken first`],
          ['9:34', 'missed the long off the london low sweep. i was scared to take it. it went 30 points without me'],
          ['10:40', 'price is just sitting in the middle now, nothing to do until the afternoon'],
          ['12:30', 'always wait for the 5m to close before i do anything']
        ])
      )
    }
    show(...year)
    let from = performance.now()
    expect(await told()).toHaveLength(250)
    const all = performance.now() - from
    // Generous: beside the window it holds nothing up. What it took goes on the report.
    expect(all).toBeLessThan(within(20_000))
    const kept = new Set(toldBetween('', TODAY).map(({ entry }) => entry))
    const changed = { ...year[200]!, revision: 2, content: noteOf('x', dayOf(year[200]!), [['9:40', 'missed the short off the pdh sweep']]).content }
    show(...year.map((note, i) => (i === 200 ? changed : note)))
    from = performance.now()
    const after = await told()
    expect(performance.now() - from).toBeLessThan(within(2000))
    expect(after.filter(({ entry }) => !kept.has(entry))).toHaveLength(1)
    if (process.env.TELL_TIME) (await import('node:fs')).writeFileSync(process.env.TELL_TIME, `a year (250 days, 1000 paragraphs): ${Math.round(all)} ms; one day changed: ${Math.round(performance.now() - from)} ms\n`)
  }, 120_000)
})
