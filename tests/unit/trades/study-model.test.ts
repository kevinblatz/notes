/**
 * Study and compare as plain functions (trades/study/model.ts): the doors' lists, what the player
 * holds back until the reveal, and compare's "In common" / "Only here", which must be similar.ts's
 * own facts in words (never a score of their own).
 */
import { describe, expect, it } from 'vitest'
import { readerContext } from '@shared/trades/reader/context'
import { readEntry } from '@shared/trades/reader/read'
import { similarity } from '@shared/trades/similar'
import type { EntryData, Shot, ShotRole } from '@shared/trades/types'
import { captionsBeforeReveal, compareFacts, contextOf, doorsOf, howItWent, pairedPictures, picturesOf, sentencesIn, shelfCover, starredOf, titleOf, unansweredRules, wordsOf } from '../../../src/renderer/src/trades/study/model'
import { entry, filed, journal, LOGGED, money, NY, rules, TODAY } from './fixtures'

const shot = (id: string, role: ShotRole): Shot => ({ id, attachmentId: `att-${id}`, role, caption: '', width: null, height: null })
const review = (patch: Partial<EntryData['review']> = {}): EntryData['review'] => ({ lookedAt: null, takeAgain: null, model: false, lesson: '', ...patch })

describe('the doors', () => {
  it('walk oldest first whatever order the rows come in, and split by looked at and starred', () => {
    const a = entry('a', { day: '2026-11-20', rawText: 'long off the low', review: review({ lookedAt: 1 }) })
    const b = entry('b', { day: '2026-11-18', shots: [shot('s', 'entry')], review: review({ model: true }) })
    const c = entry('c', { day: '2026-11-25', rawText: 'short', review: review({ lookedAt: 2, model: true }) })
    const doors = doorsOf([c, a, b], NY)
    expect(doors.replay).toEqual(['b', 'a', 'c'])
    expect(doors.unseen).toEqual(['b'])
    expect(doors.model).toEqual(['b', 'c'])
  })

  it('are empty over no rows', () => {
    expect(doorsOf([], NY)).toEqual({ replay: [], unseen: [], model: [], bare: 0 })
  })

  it('leave out a trade with nothing but its numbers, and count it; one he marked as an example stays', () => {
    const told = entry('told', { day: '2026-11-16', rawText: 'swept the low, then long' })
    const pictured = entry('pictured', { day: '2026-11-17', shots: [shot('p', 'entry')] })
    const bare = entry('bare', { day: '2026-11-18', rawText: '  ' })
    const drawn = entry('drawn', { day: '2026-11-19' })
    const example = entry('example', { day: '2026-11-20', review: review({ model: true }) })
    const rows = [told, pictured, bare, drawn, example]
    expect(doorsOf(rows, NY, (item) => item.id === 'drawn')).toEqual({ replay: ['told', 'pictured', 'drawn'], unseen: ['told', 'pictured', 'drawn'], model: ['example'], bare: 2 })
    expect(doorsOf(rows, NY)).toMatchObject({ replay: ['told', 'pictured'], bare: 3 })
  })
})

describe('the starred shelf', () => {
  it('holds every starred trade, newest star first; never a draft, a day record or one from Trash', () => {
    const old = entry('old', { day: '2026-11-18', starredAt: 1_000 })
    const fresh = entry('fresh', { day: '2026-11-10', starredAt: 3_000 })
    const middle = entry('middle', { day: '2026-11-25', starredAt: 2_000 })
    const plain = entry('plain', { day: '2026-11-26' })
    const unstarred = entry('unstarred', { starredAt: null })
    const draft = entry('draft', { draft: true, starredAt: 9_000 })
    const record = entry('record', { kind: 'day', starredAt: 9_000 })
    const gone = entry('gone', { starredAt: 9_000 }, { deletedAt: 5 })
    expect(starredOf([old, plain, fresh, unstarred, draft, record, gone, middle], NY).map((each) => each.id)).toEqual(['fresh', 'middle', 'old'])
    expect(starredOf([plain], NY)).toEqual([])
  })

  it('two starred in the same instant: the later trade first', () => {
    const early = entry('early', { day: '2026-11-20', entryMin: 9 * 60 + 35, starredAt: 5_000 })
    const late = entry('late', { day: '2026-11-20', entryMin: 10 * 60 + 5, starredAt: 5_000 })
    expect(starredOf([early, late], NY).map((each) => each.id)).toEqual(['late', 'early'])
  })

  it('a tile leads with the entry picture, else the first; a trade without pictures has none', () => {
    expect(shelfCover({ shots: [shot('h', 'htf'), shot('e', 'entry'), shot('a', 'after')] })?.id).toBe('e')
    expect(shelfCover({ shots: [shot('b', 'before'), shot('a', 'after')] })?.id).toBe('b')
    expect(shelfCover({ shots: [] })).toBeNull()
  })
})

describe('what the player shows before the reveal', () => {
  it('shows the HTF, before and entry pictures first and keeps exit and after, in role order', () => {
    const { first, later } = picturesOf({ shots: [shot('1', 'after'), shot('2', 'entry'), shot('3', 'htf'), shot('4', 'exit'), shot('5', 'before')] })
    expect(first.map((each) => each.role)).toEqual(['htf', 'before', 'entry'])
    expect(later.map((each) => each.role)).toEqual(['exit', 'after'])
  })

  it('with a write-up: What I saw and Why I took it first, the rest after', () => {
    const writeUp = {
      tidy: '',
      wordsFixed: 0,
      sections: [
        { heading: 'saw' as const, sentences: ['SSL got swept.'] },
        { heading: 'why' as const, sentences: ['Bias was bullish.'] },
        { heading: 'happened' as const, sentences: ['Hit TP for +2R.'] },
        { heading: 'felt' as const, sentences: ['Felt calm.'] },
        { heading: 'also' as const, sentences: ['Think it was a Silver Bullet.'] }
      ]
    }
    const { first, later } = wordsOf({ rawText: 'x', writeUp })
    expect(first.map((part) => part.label)).toEqual(['What I saw', 'Why I took it'])
    expect(later.map((part) => part.label)).toEqual(['What happened', 'How I felt', 'Also'])
  })

  it('without a write-up: the result sentence waits for the reveal, and no sentence is lost or changed', () => {
    const raw = 'silver bullet long on es after ssl got swept at the 10 oclock low. 1m fvg entry. hit tp for +2.2r on both evals, up $440'
    const { first, later } = wordsOf({ rawText: raw, writeUp: null })
    const shown = first.map((part) => part.text).join(' ')
    const kept = later.map((part) => part.text).join(' ')
    expect(shown).toContain('ssl got swept')
    expect(shown).not.toContain('+2.2r')
    expect(kept).toContain('+2.2r')
    expect([...sentencesIn(shown), ...sentencesIn(kept)].sort()).toEqual(sentencesIn(raw).sort())
  })

  it('holds back a sentence in which the reader finds a result, even one the write-up would show', () => {
    const context = readerContext(journal(), [], LOGGED, null)
    const fields = (sentence: string): string[] => readEntry(sentence, context).suggestions.map((suggestion) => suggestion.field)
    const raw = 'first two were losers bc i kept shorting into the 15m bullish ob. third one i flipped long and it paid. net -80 each on the evals'
    const shown = wordsOf({ rawText: raw, writeUp: null }, fields).first.map((part) => part.text).join(' ')
    expect(shown).not.toMatch(/losers|-80/)
    const writeUp = { tidy: '', wordsFixed: 0, sections: [{ heading: 'saw' as const, sentences: ['SSL swept into the 5m FVG.', 'Net +480 on the evals.'] }] }
    const split = wordsOf({ rawText: 'x', writeUp }, fields)
    expect(split.first).toEqual([{ heading: 'saw', label: 'What I saw', text: 'SSL swept into the 5m FVG.' }])
    expect(split.later).toEqual([{ heading: 'saw', label: 'What I saw', text: 'Net +480 on the evals.' }])
  })

  it('holds back a picture caption that tells how it went, and keeps the others', () => {
    const context = readerContext(journal(), [], LOGGED, null)
    const fields = (sentence: string): string[] => readEntry(sentence, context).suggestions.map((suggestion) => suggestion.field)
    const shots = [{ ...shot('1', 'entry'), caption: 'hit tp for +2r' }, { ...shot('2', 'before'), caption: 'ssl swept into the 5m fvg' }]
    const shown = captionsBeforeReveal(shots, fields)
    expect(shown.map((each) => each.caption)).toEqual(['', 'ssl swept into the 5m fvg'])
    expect(shots[0]!.caption).toBe('hit tp for +2r')
  })

  it('cuts sentences after . ! ? and at line breaks', () => {
    expect(sentencesIn('one. two!  three?\nfour')).toEqual(['one.', 'two!', 'three?', 'four'])
    expect(sentencesIn('')).toEqual([])
  })

  it('names the context without the result', () => {
    const config = journal()
    const data = entry('e', {
      day: '2026-11-19',
      instrument: 'NQ',
      direction: 'short',
      entryMin: 9 * 60 + 55,
      timeframes: [{ id: '5m' }],
      setup: 'judas',
      confluences: [{ id: 'sweep', tf: null }, { id: 'fvg', tf: '5m' }],
      r: 400
    }).data
    const parts = contextOf(data, config, TODAY)
    expect(parts[0]).toBe('Thu Nov 19')
    expect(parts).toContain('NQ')
    expect(parts).toContain('Short')
    expect(parts).toContain('NY AM')
    expect(parts.join(' ')).toMatch(/FVG 5m/)
    expect(parts.join(' ')).not.toMatch(/4R|\+/)
    expect(titleOf(data, config, TODAY)).toMatch(/^Thu Nov 19 · NQ short · /)
  })

  it('asks only the rules he left unanswered', () => {
    expect(unansweredRules({ rules: rules('followed', null, 'broken', null, 'na') })).toEqual(['rule-2', 'rule-4'])
  })
})

describe('how it went', () => {
  const config = journal()
  it('gives money with R beside it, or R alone when dollars are hidden, and the plan in ordinary words', () => {
    const data = filed(entry('w', { r: 200, legs: [money(48000)], rules: rules('followed', 'followed', 'broken', null) })).data
    const money$ = howItWent(data, config, { type: 'all' }, 'money')
    expect(money$).toMatchObject({ mark: 'up', figure: '+$480', r: '+2R', plan: 'plan 2 of 3' })
    const inR = howItWent(data, config, { type: 'all' }, 'r')
    expect(inR.figure).toBe('+2R')
    expect(inR.r).toBeNull()
    expect(JSON.stringify(inR)).not.toContain('$')
  })

  it('says so when there is no result, and something not taken has none of his', () => {
    expect(howItWent(entry('n').data, config, { type: 'all' }, 'money')).toMatchObject({ mark: 'none', figure: null, plan: null, words: 'No result logged' })
    expect(howItWent(entry('m', { missed: true, r: 300 }).data, config, { type: 'all' }, 'money')).toMatchObject({ figure: null, words: 'Didn’t take it' })
  })
})

describe('compare', () => {
  const config = journal()
  const left = entry('l', { setup: 'judas', entryMin: 9 * 60 + 55, confluences: [{ id: 'sweep', tf: null }, { id: 'fvg', tf: '5m' }, { id: 'mss', tf: '1m' }], instrument: 'NQ', direction: 'short', states: [{ id: 'calm', phase: 'during' }] })
  const right = entry('r', { setup: 'judas', entryMin: 10 * 60, confluences: [{ id: 'fvg', tf: '5m' }, { id: 'sweep', tf: null }, { id: 'smt', tf: null }], instrument: 'MNQ', direction: 'short', mistakes: [{ id: 'fomo-entry' }] })

  it('names in common exactly what similarity shares, and only here what one side alone has', () => {
    const facts = compareFacts(left, right, config)
    const shared = similarity(left, right, config).shared
    expect(facts.common).toHaveLength(shared.length)
    expect(facts.common).toContain('FVG 5m')
    expect(facts.common).toContain('NY AM')
    expect(facts.common).toContain('Short')
    expect(facts.onlyLeft.join(' ')).toMatch(/MSS/)
    expect(facts.onlyRight.join(' ')).toMatch(/SMT/)
    for (const word of facts.common) {
      expect(facts.onlyLeft).not.toContain(word)
      expect(facts.onlyRight).not.toContain(word)
    }
    // Words, never a score.
    expect([...facts.common, ...facts.onlyLeft, ...facts.onlyRight].join(' ')).not.toMatch(/%|\d\.\d/)
  })

  it('heavier facts first: the setup leads', () => {
    expect(compareFacts(left, right, config).common[0]).toBe(config.setups.find((item) => item.id === 'judas')?.name)
  })

  it('pairs pictures of the same role where both have one, else each side’s first', () => {
    const a = { shots: [shot('a1', 'htf'), shot('a2', 'before')] }
    const b = { shots: [shot('b1', 'before'), shot('b2', 'after')] }
    expect(pairedPictures(a, b)).toEqual({ left: a.shots[1], right: b.shots[0] })
    const c = { shots: [shot('c1', 'after')] }
    expect(pairedPictures(a, c)).toEqual({ left: a.shots[1], right: c.shots[0] })
    expect(pairedPictures({ shots: [] }, c)).toEqual({ left: null, right: c.shots[0] })
  })
})
