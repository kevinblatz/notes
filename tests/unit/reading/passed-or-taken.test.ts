/**
 * A setup he let go, or a trade he took: words that say the one in lines that tell the other, both in one line, and what a later
 * box, a file or Q makes of them (shared/reading/pass.ts, dayreader/read.ts). Every line here is invented.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { Entry, EntryData } from '@shared/trades/types'
import { prepareThought } from '../../../src/renderer/src/q/capture/thought'
import { planReading } from '../../../src/renderer/src/trades/box/reading'
import { boxes, journalConfig, lineOf, NOW, read, speller, withPass } from './doors'

/** What a box makes of the words, as doors.ts writes it: "took MES short in 7334 out 7326 won", "passed MES long in 7308". */
const kept = (text: string, door: 'day' | 'quick' = 'day'): string[] =>
  read(text, door).kept.filter((one) => one.as !== 'words').map((one) => lineOf(withPass(one)).replaceAll('?', ''))
const all = (lines: Record<string, string[]>, door: 'day' | 'quick' = 'day'): void => {
  for (const [text, wanted] of Object.entries(lines)) expect(kept(text, door), `${door}: ${text}`).toEqual(wanted)
}

describe('stood aside, and one trade', () => {
  it('a side with two prices is a trade, whatever stands before the comma', () => {
    all({
      'stayed out of lunch, one long 7308 to 7315': ['took MES long in 7308 out 7315 won'],
      'sat out asia, one short 7334 > 7326': ['took MES short in 7334 out 7326 won'],
      'sat out the opening drive, one long 7308 to 7315': ['took MES long in 7308 out 7315 won'],
      'stood aside for powell, one short 7334 > 7326': ['took MES short in 7334 out 7326 won'],
      'stood aside for powell, one short 7334 - 7326': ['took MES short in 7334 out 7326 won']
    })
    for (const text of ['stayed out of lunch, one long 7308 to 7315', 'stood aside for powell, one short 7334 > 7326']) expect(read(text, 'quick').kept[0]!.as, text).toBe('took')
  })
  it('the one he passed on is still that', () => {
    all({
      'passed on the 7334 short, one long 7308 to 7315': ['passed MES short in 7334', 'took MES long in 7308 out 7315 won'],
      'skipped a short 7334 to 7326': ['passed MES short in 7334']
    })
  })
  it('the file fills it', () => {
    expect(boxes(['stayed out of lunch, one long 7308 to 7315', 'file: L 7308 7315 12:40 12:52']).kept).toHaveLength(1)
  })
})

describe('words about the way out, or a regret, in a trade he took', () => {
  const TAKEN: Record<string, string[]> = {
    'short 7334 at 915. price never got back to my entry': ['took MES short in 7334 from 9:15'],
    'short 7334. couldnt pull the trigger on taking profit, gave it all back': ['took MES short in 7334'],
    'short 7334. couldnt click close, gave it all back': ['took MES short in 7334'],
    'chickened out of the 7334 short at 7331': ['took MES short in 7334 out 7331 won'],
    'chickened out of the 7334 short 2 pts in': ['took MES short in 7334'],
    'chickened out of the 7334 short after 4 pts, it went 18': ['took MES short in 7334'],
    'froze on the 7334 short, never moved my stop to be, gave it all back': ['took MES short in 7334'],
    '7334 short came within 3 ticks of target and left me hanging, be': ['took MES short in 7334'],
    '7334 short never got a chance': ['took MES short in 7334'],
    'short mes 7334 at 915 off the pdh sweep. my order to get out never filled, closed it 7329': ['took MES short in 7334 out 7329 from 9:15 won'],
    'short 7334 at 915. wish i never took it': ['took MES short in 7334 from 9:15'],
    'short 7334 at 915. wish i hadnt taken it': ['took MES short in 7334 from 9:15'],
    'froze on the 7334 short, stopped 7338': ['took MES short in 7334 out 7338 lost'],
    'froze on the 7334 short, shouldve cut it at 7336': ['took MES short in 7334']
  }
  it('stay a trade in the day box', () => all(TAKEN))
  it('and in the quick box', () => {
    for (const text of Object.keys(TAKEN)) expect(read(text, 'quick').kept[0]!.as, text).not.toBe('passed')
  })
  it('a ticket he closed, a shift that never came and one he had lined up are setups let go', () => {
    const lines = {
      'filled out a ticket for the 7331.25 short then closed the window': ['passed MES short in 7331.25'],
      'eyeing the 7334 short, the shift never came': ['passed MES short in 7334'],
      'lined up the 7334 short but got no confirmation': ['passed MES short in 7334'],
      // Told as taken, they are no way out of it.
      'filled out the ticket, short 7334 out 7326': ['took MES short in 7334 out 7326 won'],
      'lined up the 7334 short, no confirmation needed, out 7326': ['took MES short in 7334 out 7326 won']
    }
    all(lines)
    for (const [text, [line]] of Object.entries(lines)) expect(read(text, 'quick').kept[0]!.as, text).toBe(line!.startsWith('passed') ? 'passed' : 'took')
  })
  it('the same words of a setup he let go still say that', () => {
    all({
      'chickened out of the 7334 short': ['passed MES short in 7334'],
      'chickened out of the short at 7334': ['passed MES short in 7334'],
      'couldnt pull the trigger on the 7334 short': ['passed MES short in 7334'],
      'froze on the 7334 short, it went 18': ['passed MES short in 7334'],
      'wanted the 7334 short, never got a chance': ['passed MES short in 7334'],
      'froze on the 7334 short, shouldve taken it': ['passed MES short in 7334']
    })
  })
  it('on a trade of the file they are its words', () => {
    for (const text of ['almost passed on the 7334 short, glad i didnt', 'froze on the 7334 short, shouldve cut it at 7336', 'chickened out of the 7334 short at 7331']) {
      const { kept: lines, words } = boxes(['file: S 7334 7329 9:15 9:21', text])
      expect([lines.length, words[0]], text).toEqual([1, text])
    }
  })
  it('the file fills a trade he told with them', () => {
    expect(boxes(['quick: froze on the 7334 short at 9:15, shouldve cut it sooner', 'file: S 7334 7338 9:15 9:21']).entries.map((entry) => [!!entry.data.imported, entry.data.missed])).toEqual([[true, false]])
  })
})

describe('missed the first price, then took it', () => {
  it('is one trade, with nothing let go', () => {
    all({
      'no fill at 7334 so i market sold 7332.5, covered 7325': ['took MES short in 7332.5 out 7325 won'],
      'missed the 7308 tap but got the retest at 7306.5 long, 7313 out': ['took MES long in 7306.5 out 7313 won'],
      'missed the entry at 7334, chased it at 7330 short, stopped 7334': ['took MES short in 7330 out 7334 lost'],
      'froze on tap one of 7334, got short on tap two, out 7326': ['took MES short in 7334 out 7326 won']
    })
    // The quick box asks for the side of a sale, and takes no other price for its In.
    all({ 'no fill at 7334 so i market sold 7332.5, covered 7325': ['took MES in 7332.5 out 7325'] }, 'quick')
  })
  it('another setup, or one he names whole, is still let go', () => {
    all({
      'missed the 7334 short but shorted 7329, covered 7322': ['passed MES short in 7334', 'took MES short in 7329 out 7322 won'],
      'passed on the 7334 short, then shorted 7341, out 7333': ['passed MES short in 7334', 'took MES short in 7341 out 7333 won']
    })
  })
  it('told in the next box, it is no longer let go', () => {
    const { kept: lines, page } = boxes(['too nervous for the 7334 short', 'ok took it. 7333 out 7326'])
    expect(lines).toEqual(['took MES short in 7333 out 7326 won'])
    expect(page).toContain('too nervous for the 7334 short')
    // Two it could be: neither.
    expect(boxes(['too nervous for the 7334 short\n\npassed on the 7337 short', 'ok took it. 7335 out 7326']).entries.filter((entry) => entry.data.missed)).toHaveLength(2)
  })
})

describe('words of a trade the day has', () => {
  const FILE = 'file: L 7308 7315 8:41 8:48; S 7334 7338 9:20 9:26; S 7331 7322.5 10:05 10:12'
  it('go onto it, whatever way of letting go they sound like', () => {
    for (const [text, at] of [
      ['the 7334 short i got too in my head', 1],
      ['the 9:20 short i overthought', 1],
      ['the long i wasnt feeling it but it paid', 0],
      ['the long at 8:41, didnt trust it', 0],
      ['froze on the 7334 short, shouldve cut it at 7336', 1],
      ['the long i just sat there', 0],
      ['7308 long never came back to be, easy', 0],
      ['7334 short was too close to news', 1]
    ] as const) {
      const { words, entries } = boxes([FILE, text])
      expect([entries.length, words[at]], text).toEqual([3, text])
    }
  })
  it('each of several to its own', () => {
    expect(boxes([FILE, '7308 long never came back to be, easy. 7334 short was too close to news. 7331 short was a+']).words).toEqual(['7308 long never came back to be, easy.', '7334 short was too close to news.', '7331 short was a+'])
  })
  it('one he let go before he took it', () => {
    const { entries, words } = boxes(['file: S 7334 7327 9:12 9:18', 'froze on the 7334 short at 905, then got it on the retest at 912'])
    expect(entries.map((entry) => entry.data.missed)).toEqual([false])
    expect(words[0]).toContain('got it on the retest')
  })
  it('one he did not have is still let go', () => {
    expect(boxes([FILE, 'froze on the 7341 short at 11:10']).entries.filter((entry) => entry.data.missed)).toHaveLength(1)
    const { entries } = boxes(['file: S 7334 7327 9:12 9:18; S 7334 7338 9:50 9:56', 'first 7334 short great, second 7334 short dumb. passed on a third one'])
    expect(entries.filter((entry) => !entry.data.missed).map((entry) => entry.data.rawText)).toEqual(['first 7334 short great,', 'second 7334 short dumb.'])
  })
})

describe('more ways he lets one go', () => {
  it('make no trade', () => {
    const PASSED: Record<string, string[]> = {
      'said no to a 7334 short, no mss': ['passed MES short in 7334'],
      'turned down a 7308 long': ['passed MES long in 7308'],
      'the 7308 long hit target and i wasnt even in': ['passed MES long in 7308'],
      'wasnt brave enough for the 7334 short. it paid 14': ['passed MES short in 7334'],
      '7334 short. hesitated. gone.': ['passed MES short in 7334'],
      'typed in the 7334 short and backed out, dropped 12 right after': ['passed MES short in 7334'],
      'had 3 cons ready at 7308 long and just... no': ['passed MES long in 7308'],
      'i had the 7334 short drawn up and price tapped it and dumped 18, me sitting there like an idiot': ['passed MES short in 7334']
    }
    all(PASSED)
    for (const text of Object.keys(PASSED)) expect(read(text, 'quick').kept[0]!.as, text).not.toBe('took')
    all({
      'no long at 7308 for me, waiting on the shift': ['passed MES long in 7308'],
      'didnt feel right longing 7308 so i didnt': ['passed MES long in 7308'],
      'long 7308 out 7315. next one i froze, 7334 short, ran 16': ['took MES long in 7308 out 7315 won', 'passed MES short in 7334'],
      'wanted the 7334 short so bad but no mss. long 7308 later out 7313': ['passed MES short in 7334', 'took MES long in 7308 out 7313 won'],
      'short 7334 out 7327, long 7318 never triggered, short 7331 out 7322': ['took MES short in 7334 out 7327 won', 'passed MES long in 7318', 'took MES short in 7331 out 7322 won']
    })
    expect(kept('pulled my limit at 7308 cause of cpi. wouldve been +12 long').filter((line) => line.startsWith('took'))).toEqual([])
  })
  it('told of a market and a side with no “the”, and a trade when he got out of it', () => {
    const PASSED = { 'froze on nq short': ['passed NQ short'], 'froze on mes long at 7308': ['passed MES long in 7308'], 'chickened out on nq short': ['passed NQ short'] }
    all(PASSED)
    for (const text of Object.keys(PASSED)) expect(read(text, 'quick').kept[0]!.as, text).toBe('passed')
    all({ 'froze on mes long 7308 out 7315': ['took MES long in 7308 out 7315 won'], 'froze on mes short 7334, then took mes long 7308 out 7315': ['passed MES short in 7334', 'took MES long in 7308 out 7315 won'], 'hesitated on mes short 7334 but took it, out 7327': ['took MES short in 7334 out 7327 won'] })
  })
  it('no rule is broken by a setup he turned down', () => {
    expect(read('said no to a 7334 short, no sweep', 'day').kept[0]!.data.rules.filter((rule) => rule.answer !== null)).toEqual([])
    expect(read('said no to a 7334 short, no sweep', 'quick').kept[0]!.data.rules.filter((rule) => rule.answer !== null)).toEqual([])
  })
  it('a frozen computer is not him', () => {
    all({ '7308 long, my pc froze but i was in, out 7315': ['took MES long in 7308 out 7315 won'] })
    for (const door of ['quick', 'day'] as const) expect(read('7308 long, my platform froze', door).kept.flatMap((one) => [one.as === 'passed', ...one.states]), door).toEqual([false])
  })
})

describe('one let go and one taken in the same words', () => {
  it('each with its own', () => {
    all({
      '7308 long and 7334 short, only took the short, out 7326': ['passed MES long in 7308', 'took MES short in 7334 out 7326 won'],
      'was too late for the 7334 short so i took the 7308 long later, out 7313': ['passed MES short in 7334', 'took MES long in 7308 out 7313 won'],
      '7334 short no, 7308 long yes, out 7315': ['passed MES short in 7334', 'took MES long in 7308 out 7315 won'],
      'too scared at 7334 so i waited for 7340 and shorted there, out 7332': ['took MES short in 7340 out 7332 won'],
      'passed twice on the 7334 short then finally took it 7335, out 7327': ['took MES short in 7335 out 7327 won'],
      '7334 short passed. 7341 short froze': ['passed MES short in 7334', 'passed MES short in 7341'],
      '7334 short - passed\n7341 short - froze': ['passed MES short in 7334', 'passed MES short in 7341'],
      '7324 short - no\n7308 long - yes, out 7314': ['passed MES short in 7324', 'took MES long in 7308 out 7314 won'],
      '7324 short? no. 7308 long? yes. out 7314': ['took MES long in 7308 out 7314 won']
    })
    const list = kept('setups today:\n846 7308 long - took it +7\n910 7334 short - passed\n955 7341 short - froze')
    expect(list.map((line) => line.replace(/ (?:won|from).*$/, ''))).toEqual(['took MES long in 7308', 'passed MES short in 7334', 'passed MES short in 7341'])
  })
  it('the trade he was in goes on', () => {
    expect(kept('7308 long triggered but i was still in my mnq short from 26310, out 26271')).toContain('took MNQ short in 26310 out 26271 won')
  })
})

describe('taking a trade back', () => {
  it('in a later box, one he only told goes, and its words stay on the day', () => {
    for (const text of ['i didnt actually take the 915 short, that was replay', 'that short was a replay trade, ignore it', 'delete that, didnt happen', 'actually never got filled on that']) {
      const { entries, words, page } = boxes(['short 7334 at 915 out 7326', text, 'file: S 7333 7328 9:16 9:22'])
      expect(entries.filter((entry) => !entry.data.missed).map((entry) => [!!entry.data.imported, entry.data.rawText]), text).toEqual([[true, '']])
      expect([...words, page].join('\n'), text).toContain('short 7334 at 915 out 7326')
    }
  })
  it('never one from the file, and never one of two', () => {
    const file = boxes(['file: S 7334 7326 9:15 9:22', 'delete that, didnt happen'])
    expect(file.entries.map((entry) => [!!entry.data.imported, entry.data.missed])).toEqual([[true, false]])
    expect(boxes(['short 7334 at 915 out 7326\n\nlong 7308 at 1005 out 7315', 'delete that, didnt happen']).entries).toHaveLength(2)
  })
  const said = (...more: string[]): EntryData => {
    const config = defaultJournalConfig()
    let { data } = prepareThought('short mes off the pdh sweep at 9:15', NOW, config, speller)
    for (const text of more) data = prepareThought(text, NOW, config, speller, data).data
    return data
  }
  it('told to Q, it is no trade', () => {
    for (const text of ['was in replay', 'that was sim', 'that was my friends trade not mine', 'canceled it before it filled', 'order got rejected', 'it left without me', 'i froze and didnt click', 'chickened out', 'i was just watching', 'scratch that i passed', 'i didnt take it']) expect(said(text).missed, text).toBe(true)
  })
  it('what he says of the way out, or in regret, leaves it', () => {
    for (const text of ['my order to get out never filled', 'couldnt pull the trigger on closing it', 'it never got back to my entry', 'wish i never took it', 'overthinking this one', 'my buddy took it too']) expect(said(text).missed, text).toBe(false)
  })
  it('a thought in a trade is no setup let go', () => {
    const config = defaultJournalConfig()
    for (const text of ['overthinking this mes short', 'this mes short im so in my head']) {
      const { data } = prepareThought(text, NOW, config, speller)
      expect(data.missed, text).toBe(false)
      // Typed in the open trade: the import gives it that trade's fill.
      const entry: Entry = { id: 'thought', revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data }
      expect(boxes(['file: S 7334 7326 14:08 14:16'], [entry]).entries.map((one) => [one.id, !!one.data.imported, one.data.rawText]), text).toEqual([['thought', true, text]])
    }
  })
})

describe('a setup let go and its tags', () => {
  it('keep them when he adds to its words', () => {
    const config = journalConfig()
    for (const [text, tag] of [['passed on the 7308 long off the 5m fvg', 'fvg@5m'], ['didnt take the a+ short at 7334 off the 15m ob', 'ob@15m'], ['passed on the 7334 short off the 15m ob, smt with nq', 'ob@15m']] as const) {
      const [data] = read(text, 'day').kept.map((one) => one.data)
      const tagsOf = (one: EntryData): string[] => one.confluences.map((item) => (item.tf ? `${item.id}@${item.tf}` : item.id))
      expect(tagsOf(data!), text).toContain(tag)
      const next = planReading({ id: 'x', data: { ...data!, rawText: `${text}\nit ran 12 after` } }, config, [], speller, { newId: () => 'leg' }).data
      expect([next.missed, tagsOf(next)], text).toEqual([true, tagsOf(data!)])
    }
  })
  it('an order an older version made a trade is one setup let go when its words are placed again', () => {
    const entry = boxes(['long 7296']).entries[0]!
    const { kept } = boxes(['limit at 7296 never filled'], [{ ...entry, data: { ...entry.data, rawText: 'limit at 7296 never filled' } }])
    expect(kept).toHaveLength(1)
    // One the file holds is not joined by it: it is his trade.
    expect(boxes(['file: L 7296 7302 9:35 9:41', 'froze on another 7296 long at 1050']).kept).toHaveLength(2)
  })
  it('one made a trade by an older version, placed again with more words, is not there twice', () => {
    for (const text of ['froze on the 7334 short at 935, went 9 without me', 'the 7334 short i got too in my head']) {
      const old = boxes(['short 7334 at 935'])
      const entry = old.entries[0]!
      expect(boxes([text], [{ ...entry, data: { ...entry.data, rawText: text } }]).entries, text).toHaveLength(1)
    }
  })
})
