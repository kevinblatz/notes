/**
 * A setup he saw and did not take, as a fact worked out of his words (shared/reading/pass.ts): its
 * side, its level, its time and why he let it go. A cue alone makes none: a setup has to be named
 * beside it, and nothing of a trade he took told in it. Every line here is invented.
 */
import { describe, expect, it } from 'vitest'
import type { Fact } from '@shared/reading/fact'
import { passFacts, passesIn, type Pass, type PassContext } from '@shared/reading/pass'
import { CUES, IN_THE_TRADE, NO_PASS, NOT_QUIET, OF_THE_MARKET, PASSED, QUIET, TAKEN } from './passes'
import { DAY, read as keep, speller } from './doors'
import { within } from '../pace'

const context: PassContext = { speller, instrument: 'MES' }
const read = (text: string, more: Partial<PassContext> = {}): Pass[] => passesIn(text, { ...context, ...more })
const short = (pass: Pass) => [pass.side, pass.price === null ? null : pass.price / 100]
const told = (text: string) => read(text).map(short)

describe('every way he says he let a setup go', () => {
  for (const cue of CUES) {
    it(`${cue.cue}: three wordings, each a setup with its side, its level and why`, () => {
      for (const line of cue.passed) {
        const passes = read(line.text)
        expect(passes.map((pass) => [pass.side, pass.price === null ? undefined : pass.price / 100, pass.why]), line.text).toEqual([[line.side, line.price, cue.why]])
        expect(line.text.slice(passes[0]!.cue.from, passes[0]!.cue.to).length, line.text).toBeGreaterThan(3)
      }
    })
    it(`${cue.cue}: the same words in a trade he took are no setup let go`, () => {
      for (const text of cue.trades) expect(told(text), text).toEqual([])
    })
  }

  it('his real trades with such words in them', () => {
    for (const { text } of IN_THE_TRADE) expect(told(text), text).toEqual([])
  })

  it('a cue about something else, someone else, another day, or a question', () => {
    for (const text of NO_PASS) expect(told(text), text).toEqual([])
    for (const text of ['froze on the 7319 short?', 'did i chicken out of the 7318 long', 'froze on the 7319 short in replay', 'if i skip the 7319 short does it matter']) expect(told(text), text).toEqual([])
  })

  it('without its apostrophes, with them, and with a slip in the cue', () => {
    expect(told('couldn’t press the button on the 7326 short')).toEqual([['short', 7326]])
    expect(told("couldn't press the button on the 7326 short")).toEqual([['short', 7326]])
    expect(told('chikened out of the 7318 long')).toEqual([['long', 7318]])
    expect(told('the 7318 long was there, didnt trsut it')).toEqual([['long', 7318]])
    expect(told('HANDS WOULDNT MOVE ON THE 7318 LONG')).toEqual([['long', 7318]])
  })
})

describe('words that are a setup let go only where no trade is told', () => {
  it('each with what he said of it, and no more', () => {
    for (const line of QUIET) expect(read(line.text).map((pass) => [...short(pass), pass.why]), line.text).toEqual([[line.side, line.price, line.why]])
  })
  it('beside a trade of his they are about that trade', () => {
    for (const text of NOT_QUIET) expect(told(text), text).toEqual([])
  })
  it('a trade added under a blank line later changes nothing told before it', () => {
    for (const { text, side, price } of QUIET) expect(told(`${text}\n\nlong 7352 at 1301 out 7360`), text).toEqual([[side, price]])
  })
  it('what price did is no setup of his, in either box', () => {
    for (const text of OF_THE_MARKET) {
      expect(told(text), text).toEqual([])
      for (const door of ['quick', 'day'] as const) expect(keep(text, door).kept.filter((kept) => kept.as === 'passed'), `${door}: ${text}`).toEqual([])
    }
  })
})

describe('a day with no trades', () => {
  it('the prices of it are the market’s, and what he names is a setup he let go', () => {
    for (const text of ['no trades today. pdl swept, 7322 held and we closed at 7341', 'stayed out today. es pinned between 7322 and 7351']) expect(keep(text, 'day').kept.filter((kept) => kept.as === 'took'), text).toEqual([])
    expect(told('no trades today. short at 7351 was there, too scared')).toEqual([['short', 7351]])
  })
  it('said beside a trade he did take, it holds nothing back', () => {
    expect(keep('no trades today in the pm. long mes 7311 at 912 out 7318', 'day').kept.map((kept) => [kept.as, kept.values.in, kept.values.out])).toEqual([['took', 7311, 7318]])
    expect(told('2 trades today, long 7311 out 7318, short 7351 out 7344')).toEqual([])
  })
})

describe('what he would rather have done', () => {
  it('is no setup let go where a trade of his on that side is told', () => {
    for (const text of ['short 7331 out 7326. shouldve taken the short at the high', 'long 7311, shouldve taken the long lower', 'should have shorted 7351', 'shouldve taken the 7351 short instead of the long']) expect(told(text), text).toEqual([])
  })
  it('nor what he meant to do with a trade he is in', () => {
    for (const text of ['wanted to cut the 7331 short but froze', 'was gonna add to the 7311 long and didnt', 'shouldve taken partials on the 7331 short']) {
      expect(told(text), text).toEqual([])
      expect(keep(text, 'quick').kept.filter((kept) => kept.as === 'passed'), text).toEqual([])
    }
  })
})

describe('where the setup is told', () => {
  it('in the sentence before, never further back', () => {
    expect(told('marked a short up at 7328 on the open. only stared at it.')).toEqual([['short', 7328]])
    expect(told('marked a short up at 7328 on the open. price was slow all morning. coffee was good. only stared at it.')).toEqual([])
  })

  it('further back only over sentences that go on about price, with no trade told', () => {
    expect(told('marked a short up at 7328 on the open. price got up there and rejected. only stared at it.')).toEqual([['short', 7328]])
    expect(told('marked a short up at 7328 on the open. long 7311 out 7318. price got up there and rejected. only stared at it.')).toEqual([])
  })

  it('his day is not how far it went: "already up 300"', () => {
    expect(read('let the 7328 short go, i was already up 300')[0]).toMatchObject({ price: 732_800, after: null })
    expect(read('let the 7328 short go, it went down 30')[0]).toMatchObject({ price: 732_800, after: 30 })
  })

  it('words that go on about it belong to it: "it ran 20", "17 pts without me", his hands', () => {
    const text = 'marked a short up at 7328 on the open. tapped it at 9:12 and i only stared at it. ran 17 pts without me. hands wouldnt move'
    const [pass, ...more] = read(text)
    expect(more).toEqual([])
    expect([pass!.side, pass!.price, pass!.why, pass!.after]).toEqual(['short', 732_800, 'froze', 17])
    expect(pass!.spans).toEqual([{ from: 0, to: text.length }])
  })

  it('its time, on the clock he wrote, also a bare one in front of the side', () => {
    expect(read('froze on the 10:05 short at 7328')[0]!.minute).toBe(605)
    expect(read('chickened out of the 955 long off a 5m breaker at 7252')[0]).toMatchObject({ side: 'long', price: 725_200, minute: 595 })
    expect(read('froze on the 7328 short')[0]!.minute).toBeNull()
  })

  it('the market he names, and none he did not', () => {
    expect(read('froze on the mnq long at 26180')[0]).toMatchObject({ market: 'MNQ', side: 'long', price: 2_618_000 })
    expect(read('froze on the 7328 short')[0]!.market).toBeNull()
  })

  it('a stop or a target told with it is no level of it', () => {
    expect(told('saw a short at 7328, stop 7332, tp 7312, froze on it')).toEqual([['short', 7328]])
  })

  it('a side he never says is not made up', () => {
    expect(told('had the level at 7328 and just stared at it')).toEqual([[null, 7328]])
    expect(told('7328 was a skip, didnt trust it')).toEqual([[null, 7328]])
  })

  it('two setups let go in one breath are two', () => {
    expect(told('passed on the long at 7304 and the short at 7331')).toEqual([['long', 7304], ['short', 7331]])
  })
})

describe('a heading reaches forward', () => {
  it('over the next two, and no further', () => {
    const text = 'too nervous for the next two. 7298 long off the 5m gap, 7327 short off onh. then shorted 7319 at 1018 out 7311'
    expect(told(text)).toEqual([['long', 7298], ['short', 7327]])
    expect(told('chickened out of the next 2 setups. 955 long at 7252, paid. 1025 short at 7271, paid. 1125 short at 7283 out 7276')).toEqual([['long', 7252], ['short', 7271]])
  })

  it('over all of them, up to a trade he took', () => {
    expect(told('sat on my hands at every one of my zones. 7304 hold, 7331 fade, 7318 flip. long 7320 out 7326')).toEqual([[null, 7304], [null, 7331], [null, 7318]])
    expect(told('too scared for both of them: 7304 long, 7331 short')).toEqual([['long', 7304], ['short', 7331]])
  })

  it('over none when the next words are his trade', () => {
    expect(told('too nervous for the next two. long 7298 at 912 out 7304, short 7327 out 7321')).toEqual([])
  })
})

describe('worked out from what he says of the low or the high', () => {
  it('a limit the market never reached did not fill', () => {
    const passes = read('limit long rested at 7288 from 9 til 11, low was 7288.50')
    expect(passes.map((pass) => [...short(pass), pass.why, pass.sure])).toEqual([['long', 7288, 'noFill', 'workedOut']])
    expect(told('limit short at 7340 all morning. high was 7339.75')).toEqual([['short', 7340]])
  })
  it('one it did reach says nothing', () => {
    expect(told('limit long at 7288, low was 7287.25')).toEqual([])
    expect(told('limit long at 7288, low was 7288')).toEqual([])
    expect(told('limit long at 7288 filled at 940, low was 7288.50 after, out 7294')).toEqual([])
  })
})

describe('told twice is told once', () => {
  it('the same side with the same level, or within a quarter of an hour', () => {
    expect(told('froze on the 7319 short. still mad i skipped that 7319 short')).toEqual([['short', 7319]])
    expect(told('froze on the 10:05 short at 7319. couldnt press it on the 10:12 short either')).toEqual([['short', 7319]])
  })
  it('not the other side, and not another level', () => {
    expect(told('froze on the 7319 short. passed on the 7319 long too')).toEqual([['short', 7319], ['long', 7319]])
    expect(told('froze on the 7319 short. chickened out of the 7340 short too')).toEqual([['short', 7319], ['short', 7340]])
  })
})

describe('as facts', () => {
  const facts = (text: string): Fact[] => passFacts(text, { shelf: 'writeUp', id: 'day-1', day: DAY }, context)

  it('says what it is, how sure, and where in his words, and never copies them', () => {
    const text = 'froze on the mes 7319 short off the 15m fvg, it ran 20 after'
    const [pass, after, ...more] = facts(text)
    expect(more).toEqual([])
    expect(pass).toMatchObject({ type: 'pass', stance: 'saw', sure: 'said', day: DAY, market: 'MES', side: 'short', from: { shelf: 'writeUp', id: 'day-1' }, at: null })
    expect(pass!.value).toMatchObject({ why: 'froze', price: 731_900 })
    expect(pass!.keys).toContain('fvg@15m')
    expect(text.slice(pass!.span.from, pass!.span.to)).toContain('froze on the mes 7319 short')
    expect(after).toMatchObject({ type: 'after', value: { points: 20 }, side: 'short', stance: 'saw' })
    expect(JSON.stringify([pass, after])).not.toContain('froze on')
  })

  it('an indicator’s call he turned down is marked so: it is no hesitation of his', () => {
    expect(facts('my script printed a long up at 7310, ignored it')[0]!.value).toMatchObject({ tool: true, price: 731_000 })
    expect(facts('froze on the 7319 short')[0]!.value).not.toHaveProperty('tool')
  })

  it('knows nothing of what comes after: words added later change no pass told before them', () => {
    for (const { text } of PASSED) {
      const before = passesIn(text, context)
      const later = passesIn(`${text}\n\nlong 7352 at 1301 out 7360. done for today`, context)
      expect(later.slice(0, before.length).map((pass) => [...short(pass), pass.why, pass.minute]), text).toEqual(before.map((pass) => [...short(pass), pass.why, pass.minute]))
      expect(later.length, text).toBe(before.length)
    }
  })

  it('a rule of his is no setup he let go; one he tells of is', () => {
    for (const text of ['i dont short before 9', 'i dont long before 9:30', 'i never short before 9', 'i never take shorts in the morning', 'dont short into news', 'i dont short lows', 'i dont short on fomc days'])
      expect(passesIn(text, context), text).toEqual([])
    for (const text of ['price tapped 7303 and i dont short it', 'didnt short before 9', 'never shorted the sweep of the highs'])
      expect(passesIn(text, context), text).toHaveLength(1)
  })
  it('costs next to nothing: a line well under 5 ms, a long day at once less than its lines one at a time', () => {
    const lines = [...PASSED.map((line) => line.text), ...TAKEN.map((line) => line.text)]
    const long = lines.join('. ')
    for (let warm = 0; warm < 3; warm++) for (const line of lines) passesIn(line, context)
    const best = (run: () => void): number => Math.min(...Array.from({ length: 5 }, () => { const from = performance.now(); run(); return performance.now() - from }))
    const each = best(() => { for (const line of lines) passesIn(line, context) })
    expect(each / lines.length).toBeLessThan(within(5))
    // Against its lines, not the clock: GitHub's machines take up to four times as long as a PC for the same work.
    expect(best(() => { passesIn(long, context) })).toBeLessThan(each)
  })
})
