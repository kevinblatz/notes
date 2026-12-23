/**
 * Q's answers go by every slot a question filled, or they are not given (q/ask/answer.ts): with a slot he
 * named left in, the answer is another one than without it, and it says so; with a slot taken off an answer's
 * list, that answer is refused by the slot's name. Every trade, price and dollar here is made up.
 */
import { describe, expect, it } from 'vitest'
import { wayOf } from '../../src/renderer/src/q/ask/answer'
import type { Ask, Filters, Slot } from '../../src/renderer/src/q/ask/types'
import { answered, reads, threeWeeks } from './ask-made'

const { entries, world, today: TODAY } = threeWeeks()

/** A value for each slot that leaves some of the trades out, and how an answer that goes by it says so. */
const SLOTS: Array<[slot: Partial<Filters> & Partial<Ask>, says: RegExp]> = [
  [{ days: { from: '2026-12-14', to: TODAY, label: 'this week' } }, /this week|Dec 1[4-7]|today|yesterday|Mon|Tue|Wed/i],
  [{ clock: { from: 600, to: 1440, label: 'after 10 AM' } }, /after 10 AM/i],
  [{ weekday: 2 }, /Tuesday/],
  [{ market: 'MNQ' }, /MNQ/],
  [{ side: 'short' }, /short/i],
  [{ tags: ['ifvg'] }, /IFVG/],
  [{ without: ['sweep'] }, /without a sweep/],
  [{ tf: '5m' }, /5m/],
  [{ state: 'fearful' }, /Fearful/],
  [{ mistake: 'chased' }, /Chased/],
  [{ order: 'first' }, /first/i],
  [{ order: 'later', nth: 2 }, /second/],
  [{ order: 'later', nth: 3, onward: true }, /third/],
  [{ order: 'afterLoss' }, /after a loss/],
  // A loss is told by its minus too.
  [{ outcome: 'loss' }, /lost|losers|losses|losing|red|−/i],
  [{ size: { min: 3, max: null } }, /3 contracts/],
  [{ book: 'funded' }, /Funded/],
  [{ sleep: { how: 'less', hours: 6 } }, /6 hours of sleep/],
  [{ ended: 'stop' }, /stop/],
  [{ held: { min: 0, max: 5 } }, /under 5 minutes/],
  [{ but: { weekday: 5 } }, /Friday/],
  [{ last: 4 }, /last 4/i],
  // Two sides of one thing: both are named.
  [{ versus: [{ side: 'long' }, { side: 'short' }] }, /\blongs?\b[^]*\bshorts?\b/i],
  [{ versus: [{ market: 'MES' }, { market: 'MNQ' }] }, /MES[^]*MNQ/],
  [{ versus: [{ tags: ['ifvg'] }, { tags: ['fvg'] }] }, /IFVG[^]*\bFVG/],
  [{ versus: [{ days: { from: '2026-12-07', to: '2026-12-11', label: 'last week' } }, { days: { from: '2026-12-14', to: TODAY, label: 'this week' } }] }, /last week[^]*this week/i]
]
/** One question for every kind of answer that has a figure of his trades in it (answer.ts `wayOf`). */
const ASKED = [
  'how am i doing overall', 'my win rate', 'how many points did i make', 'what did i pay in fees', 'whats my profit factor', 'how did the month go', 'show me my trades', 'pnl by day',
  'how many trades did i take', 'how many green days', 'what setup do i trade the most', 'how many of my trades hit my target', 'when do i usually stop trading', 'when was my last green day',
  'which setup is my best', 'which setup is my worst', 'which setup has the best win rate', 'longs vs shorts', 'first trade vs later ones', 'my biggest win', 'whats my best day', 'whats my longest win streak', 'max drawdown',
  'whats my average win', 'how many trades do i take a day', 'whats my average r', 'how long do i hold', 'whats my longest trade', 'what size do i trade', 'whats the most size ive used',
  'do i give it back',
  'do i overtrade', 'do i chase',
  'why do i lose', 'which mistake do i make the most', 'how many setups have i passed on', 'which setup do i pass on most', 'do i skip more longs or shorts', 'what did hesitating cost me',
  'what if i stopped after 2 losses', 'what if i had stopped at 11 every day'
]

const text = async (ask: Ask): Promise<string> => (await answered(ask, entries, world)).text

/** The day an answer names is the last green one, whatever stretch it was looked for in. */
const NAMED: Record<string, Slot[]> = { 'when was my last green day': ['days', 'last'] }

/** A figure of his trades: dollars, a rate, or a count of them. */
const FIGURE = /\$\d|\d%|\b\d+ of \d+\b|\b\d+ (?:trades?|won|lost)\b/

describe('an answer that cannot go by a slot is not given', () => {
  for (const question of ASKED)
    it(question, async () => {
      const plain = reads(question, world)
      const wrong: string[] = []
      for (const [slot] of SLOTS) {
        const ask: Ask = { ...plain, ...slot }
        // Asked of each of two sides, it goes by the slot they differ in.
        const asks = [ask, ...(ask.versus ? [{ ...ask, ...ask.versus[0], versus: null }] : [])]
        const own = [...Object.keys(slot), ...(slot.versus ? Object.keys(slot.versus[0]) : [])] as Slot[]
        // Taken off the answer's list, or never on it: refused by its name, with no figure.
        const taken = asks.flatMap((one) => own.filter((name) => wayOf(one).uses.has(name)).map((name) => [wayOf(one).uses as Set<Slot>, name] as const))
        for (const [uses, name] of taken) uses.delete(name)
        const says = await text(ask)
        for (const [uses, name] of taken) uses.add(name)
        if (!/^I can’t answer that by .+ yet\.$/.test(says) || FIGURE.test(says)) wrong.push(`${own.join('+')}: ${says}`)
      }
      expect(wrong).toEqual([])
    })

  it('says nothing of his trades when he asks what comes, what he should do, or what a word means', async () => {
    for (const question of ['what is an ifvg', 'where are we going today', 'im so tired', 'set my stop to breakeven', 'can i take a payout', 'thanks q']) {
      const says = await text(reads(question, world))
      expect(says, question).not.toBe('')
      expect(says, question).not.toMatch(FIGURE)
    }
  })
})

describe('an answer goes by every slot it says it goes by', () => {
  for (const question of ASKED)
    it(question, async () => {
      const plain = reads(question, world)
      expect(plain.missed).toEqual([])
      const before = await text(plain)
      const wrong: string[] = []
      for (const [slot, says] of SLOTS) {
        const names = Object.keys(slot) as Slot[]
        const ask: Ask = { ...plain, ...slot }
        if (names.some((name) => !wayOf(ask).uses.has(name) || NAMED[question]?.includes(name)) || names.some((name) => ask.versus?.some((side) => name in side) || JSON.stringify(plain[name as keyof Ask]) === JSON.stringify(ask[name as keyof Ask]))) continue
        const after = await text(ask)
        // Winners and losers may stand side by side whichever of them he asked about.
        if (after === before && !(names[0] === 'outcome' && says.test(before))) wrong.push(`${names.join('+')} changes nothing: ${after}`)
        else if (!says.test(after) && !/I can only run .* on whole days, with every trade in them/.test(after)) wrong.push(`${names.join('+')} is not named: ${after}`)
      }
      expect(wrong).toEqual([])
    })
})
