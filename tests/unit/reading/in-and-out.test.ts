/**
 * Which number is what: a price of the market's own story, his way in, his way out, one of several, and which trade of the day
 * a later line is about (dayreader/moves.ts, ways.ts, scan.ts, tell.ts, market.ts). Every line here is invented.
 */
import { describe, expect, it } from 'vitest'
import { boxes, lineOf, read, withPass } from './doors'

const kept = (text: string, door: 'day' | 'quick' = 'day'): string[] =>
  read(text, door).kept.filter((one) => one.as !== 'words').map((one) => lineOf(withPass(one)).replaceAll('?', ''))
const all = (lines: Record<string, string[]>, door: 'day' | 'quick' = 'day'): void => {
  for (const [text, wanted] of Object.entries(lines)) expect(kept(text, door), `${door}: ${text}`).toEqual(wanted)
}
const none = (lines: string[], door: 'day' | 'quick' = 'day'): void => all(Object.fromEntries(lines.map((text) => [text, []])), door)

describe('what price did is no trade of his', () => {
  it('a range, a run and a candle', () => {
    none([
      'overnight 7289 to 7336, sitting out til it runs one side', 'asia went 7289 to 7309', 'es ran 7308 to 7323 while i made lunch', '1h closed at 7317, over the .705 of 7289 to 7336',
      'nfp 830, 7289 to 7336 in one candle', 'ran 7308 to 7336 without me', 'mes bounced 7308 to 7323 in 4 min', 'dumped from 7336 to 7315 and i had no part of it', 'we raided 7336 and dropped to 7325', 'price climbed from 7308 to 7334',
      'range today was 7308 to 7334', 'ny swept 7336 then flushed to 7312', 'the leg from 7289 to 7336 is what i drew my fib on'
    ])
  })
  it('its players, in both boxes', () => {
    const lines = ['buyers defended 7308 all morning', 'the big players bought 7308', 'smart money sold 7336', 'algos sold 7323 to the tick', 'sellers showed up at 7336, covered into 7325', 'price went long from 7308 to 7323', 'bulls bought 7308 and sold it at 7323']
    none(lines)
    none(lines, 'quick')
  })
  it('his own trade beside it is his', () => {
    all({
      'mnq did 26110 to 26220 and i was in mes. long 7308 out 7315': ['took MES long in 7308 out 7315 won'],
      'overnight 7289 to 7336. short 7334 out 7326': ['took MES short in 7334 out 7326 won'],
      'sellers showed up at 7336, short 7334 out 7326': ['took MES short in 7334 out 7326 won'],
      'buyers defended 7308 so i longed 7309, out 7316': ['took MES long in 7309 out 7316 won'],
      'sold 7336 out 7329': ['took MES short in 7336 out 7329 won'],
      'long 7308, ran to 7320, out 7318': ['took MES long in 7308 out 7318 won'],
      'long 7308 to 7315 in 4 min': ['took MES long in 7308 out 7315 won'],
      'shorted 7334, dumped to 7326 and i covered': ['took MES short in 7334 out 7326 won'],
      'went with the buyers, long 7308 out 7315': ['took MES long in 7308 out 7315 won']
    })
    expect(kept('7308 to 7315')).toEqual(['took MES in 7308 out 7315'])
  })
  it('beside a trade of the file it makes none, and its words are not of that trade', () => {
    const night = boxes(['file: L 7308 7315 9:30 9:36', 'overnight 7289 to 7336, then ny swept 7336 and dropped to 7308'])
    expect(night.kept).toEqual(['took MES long x1 in 7308 out 7315 from 9:30 to 9:36 won'])
    expect(night.words).toEqual([''])
  })
  it('a plan for tomorrow runs to the end of its line, whatever trade has its price', () => {
    for (const text of ['tmrw: long 7301 if it raids the low, tp 7315', 'tomorrow: want 7301 long, target 7315, stop 7296']) {
      const { entries, words } = boxes(['file: L 7308 7315 9:30 9:36', text])
      expect(entries.map((entry) => [entry.data.targetPrice, entry.data.stopPrice]), text).toEqual([[null, null]])
      expect(words, text).toEqual([''])
    }
  })
})

describe('his way in and his way out', () => {
  it('told from the end', () => {
    all({
      'got stopped at 7303 on the 7308 long, then it went 25 without me': ['took MES long in 7308 out 7303 lost'],
      'let the runner go to 7334. long 7321': ['took MES long in 7321 out 7334 won'],
      'let my long go at 7315, was in at 7308': ['took MES long in 7308 out 7315 won'],
      'took the short off at 7327, in from 7334': ['took MES short in 7334 out 7327 won'],
      'closed manually 7313, long from 7308': ['took MES long in 7308 out 7313 won'],
      'got out manually 7313, long from 7308 at 9:10': ['took MES long in 7308 out 7313 from 9:10 won'],
      'closed by hand 7327. short from 7334': ['took MES short in 7334 out 7327 won'],
      'covered early 7327, short from 7334': ['took MES short in 7334 out 7327 won'],
      'the chat was calling for 7290 but i took profit at 7303, short from 7315': ['took MES short in 7315 out 7303 won'],
      'my friend told me to wait for 7308. i did. long there, 7316 out': ['took MES long in 7308 out 7316 won']
    })
    all({ 'closed manually 7313, long from 7308': ['took MES long in 7308 out 7313 won'], 'long 7308, closed manually 7313': ['took MES long in 7308 out 7313 won'], 'closed by hand 7313, long from 7308': ['took MES long in 7308 out 7313 won'] }, 'quick')
  })
  it('the price he did not get is neither', () => {
    all({
      'didnt get my 7303 entry, got 7305 instead, long, out 7312': ['took MES long in 7305 out 7312 won'],
      'wanted 7341 got 7339.5, short, out 7333': ['took MES short in 7339.5 out 7333 won'],
      'hesitated on the 7334 short, got in late 7331, out 7324': ['took MES short in 7331 out 7324 won'],
      'i meant to hold it to 7341. long 7329 out 7333': ['took MES long in 7329 out 7333 won']
    })
  })
  it('nor is what the market did around it', () => {
    all({
      'short 7334 out 7327, low of the move was 7312': ['took MES short in 7334 out 7327 won'],
      'short 7334 out 7327, 7318 after that lol': ['took MES short in 7334 out 7327 won'],
      'long 7308 out 7315. scratch the runner idea, 7322 never came': ['took MES long in 7308 out 7315 won'],
      'dumped 40 pts off 7341 then i got long 7301 out 7310': ['took MES long in 7301 out 7310 won'],
      'their stops got run at 7336, i shorted 7335, covered 7326': ['took MES short in 7335 out 7326 won']
    })
  })
  it('his exits, however he lists them, are of one trade', () => {
    all({
      'long 7308 out 7312 7315 7320': ['took MES long in 7308 out 7320 won'], 'long 7308 scaled out 7312 7315 7320': ['took MES long in 7308 out 7320 won'],
      'long 7308 stop 7303 out 7312 7315 7320': ['took MES long in 7308 out 7320 stop 7303 won'], 'short 7334 out 7329 7326 7322 3 cons': ['took MES short x3 in 7334 out 7322 won'],
      'long 7308 out 7312/7315/7320': ['took MES long in 7308 out 7320 won'], 'long 7308 out at 7312 then 7315 then 7320': ['took MES long in 7308 out 7320 won'],
      'long 7308 out 7312, 7315 and 7320': ['took MES long in 7308 out 7320 won'],
      'long 7308 out 7312 7315 7320\nshort 7334 out 7327': ['took MES long in 7308 out 7320 won', 'took MES short in 7334 out 7327 won'],
      'long 7308 out 7312 long 7315 out 7320': ['took MES long in 7308 out 7312 won', 'took MES long in 7315 out 7320 won']
    })
    const { kept: after } = boxes(['long 7308 out 7312 7315 7320', 'file: L 7308 7320 9:02 9:09'])
    expect(after).toEqual(['took MES long x1 in 7308 out 7320 from 9:02 to 9:09 won'])
  })
  it('in the quick box too, where a part taken off is no way out by itself', () => {
    all({
      'long 7308 out 7312 7315 7320': ['took MES long in 7308 out 7320 won'], 'long 7308 out 7312, 7315 and 7320': ['took MES long in 7308 out 7320 won'],
      'short mes 7334, trimmed 1/2 at 7327, rest out 7329': ['took MES short in 7334 out 7329 won'], 'half off at 7312, rest at 7316, in at 7308 long': ['took MES long in 7308 out 7316 won'],
      'long 7308, half off at 7312': ['took MES long in 7308'], 'long 7308 out 7315, 7320 tagged after': ['took MES long in 7308 out 7315 won']
    }, 'quick')
  })
  it('a price named his stop or his target after it is that, and no way out', () => {
    const lines = {
      'long 7308 out 7315 7302 stop': ['took MES long in 7308 out 7315 stop 7302 won'], 'long 7308 out 7315, 7302 was my stop': ['took MES long in 7308 out 7315 stop 7302 won'],
      'long 7308 out 7315 (7303 stop)': ['took MES long in 7308 out 7315 stop 7303 won'], 'long 7308 out 7315, 7320 was the target': ['took MES long in 7308 out 7315 target 7320 won'],
      'long 7308, 7302 stop, 7315 target hit': ['took MES long in 7308 out 7315 stop 7302 won'], 'long 7308 7302 stop out 7315': ['took MES long in 7308 out 7315 won'],
      'long 7308 out 7315 target hit': ['took MES long in 7308 out 7315 won'], 'short 7334 tp 7327 out 7329': ['took MES short in 7334 out 7329 target 7327 won']
    }
    all(lines)
    all(lines, 'quick')
    all({ 'long 7308 out 7315, 7320 next': ['took MES long in 7308 out 7315 won'], '7308 target hit, long from 7301': ['took MES long in 7301 won'] })
  })
  it('the trade he got out of, and where', () => {
    const lines = {
      'closed the 7308 long at 7315': ['took MES long in 7308 out 7315 won'], 'closed the long at 7315': ['took MES long out 7315'], 'covered my short at 7327': ['took MES short out 7327'],
      'short 7334 at 915. covered the short 7327': ['took MES short in 7334 out 7327 from 9:15 won'], 'got out of the long 7315, in at 7308': ['took MES long in 7308 out 7315 won']
    }
    all(lines)
    all(lines, 'quick')
  })
  it('half off, the rest, and then the In', () => {
    all({
      'half off at 7312, rest at 7315, in at 7308 long': ['took MES long in 7308 out 7315 won'],
      'took 1/2 off at 7322, rest at 7328. long from 7314': ['took MES long in 7314 out 7328 won'],
      'long 7308 out 7315\nadded at 7306': ['took MES long in 7308 out 7315 won']
    })
  })
  it('a time beside the In is when he got in', () => {
    all({ 'short 7328 no sorry 7346 at 903, out 7339': ['took MES short in 7346 out 7339 from 9:03 won'], 'long 7308 at 9:12, out 7315': ['took MES long in 7308 out 7315 from 9:12 won'], 'long 7308, 9:20 out 7315': ['took MES long in 7308 out 7315 to 9:20 won'] })
  })
  it('money of before is not of this one', () => {
    for (const door of ['quick', 'day'] as const) all({ 'long 7308 out 7315, gave back 180 before that': ['took MES long in 7308 out 7315 won'], 'short 7334 out 7327, had given back 240 earlier': ['took MES short in 7334 out 7327 won'] }, door)
  })
})

describe('several trades in one go', () => {
  it('each with its own two prices', () => {
    all({
      'long 7308.50/7315.25 and short 7334/7338': ['took MES long in 7308.5 out 7315.25 won', 'took MES short in 7334 out 7338 lost'],
      'sold 7336 bought 7329 sold 7333 bought 7335': ['took MES short in 7336 out 7329 won', 'took MES short in 7333 out 7335 lost'],
      'bought 7308 sold 7315 bought 7312 sold 7309': ['took MES long in 7308 out 7315 won', 'took MES long in 7312 out 7309 lost'],
      'L 7308.25 7315\nS 7334 7338\nL 7312.5 7320': ['took MES long in 7308.25 out 7315 won', 'took MES short in 7334 out 7338 lost', 'took MES long in 7312.5 out 7320 won'],
      'long 7308 out 7315 and again at 7310 out 7318': ['took MES long in 7308 out 7315 won', 'took MES long in 7310 out 7318 won'],
      'first one 7308 to 7315, second 7334 to 7327': ['took MES in 7308 out 7315', 'took MES in 7334 out 7327']
    })
  })
  it('a run of losers by their prices', () => {
    all({ 'lost three straight on shorts, 7328 7330 7333, then won on the 7336 short': ['took MES short in 7328 lost', 'took MES short in 7330 lost', 'took MES short in 7333 lost', 'took MES short in 7336 won'] })
  })
  it('a count is no size, and one he did not take is none', () => {
    all({
      '5 setups, took 2, passed on 3. long 7308 out 7315, short 7334 out 7338': ['passed MES', 'passed MES', 'passed MES', 'took MES long in 7308 out 7315 won', 'took MES short in 7334 out 7338 lost'],
      'short 7334 out 7327, no reentry at 7331, wasnt feeling it': ['took MES short in 7334 out 7327 won'],
      'long 7308 out 7315. actually short at 7334 was the better trade': ['took MES long in 7308 out 7315 won']
    })
  })
  it('a heading is of every setup on its line, whatever line comes next', () => {
    all({
      'passed: 7334 short, 7341 short': ['passed MES short in 7334', 'passed MES short in 7341'],
      'missed: 7308 long, 7336 short': ['passed MES long in 7308', 'passed MES short in 7336'],
      'passed: 7334 short, 7341 short\ntook: 7348 short out 7339': ['passed MES short in 7334', 'passed MES short in 7341', 'took MES short in 7348 out 7339 won'],
      'took: 7348 short out 7339\npassed: 7334 short, 7341 short': ['took MES short in 7348 out 7339 won', 'passed MES short in 7334', 'passed MES short in 7341']
    })
  })
})

describe('a price said out loud, a runner still on, a planned way out', () => {
  it('"and a half" is part of the price, and never half of the trade', () => {
    for (const door of ['quick', 'day'] as const) {
      const said = (text: string): string[] => kept(text, door).map((line) => line.replace('MES?', 'MES'))
      expect(said('longed 7306 and a quarter, closed 7309 and three quarters'), door).toEqual(['took MES long in 7306.25 out 7309.75 won'])
      expect(said('long 7306 stop 7301 and a half out 7311'), door).toEqual(['took MES long in 7306 out 7311 stop 7301.5 won'])
      expect(said('long 7306, held an hour and a half, out 7311'), door).toEqual(['took MES long in 7306 out 7311 won'])
      for (const text of ['long 7306, out 7311 and a half at 7314', 'long 7306, out 7311 and a half size at 7314']) expect(said(text).join(), `${door}: ${text}`).not.toContain('7311.5')
    }
  })
  it('what came off is no way out while the runner is on', () => {
    for (const door of ['quick', 'day'] as const) for (const text of ['long 7306, rest came off 7313 and 7318, runner still on', 'runner still going, long from 7306. rest came off 7313 and 7318']) expect(kept(text, door).join(), `${door}: ${text}`).not.toMatch(/out|won/)
  })
  it('a stop with a slip in it is no way out', () => {
    for (const door of ['quick', 'day'] as const) expect(kept('short 7319.25, stp 7323, tp 7306 hit it 944', door).join(), door).not.toMatch(/out|lost/)
  })
})

describe('prices, totals and times that are no trade’s', () => {
  it('a price of an earlier trade, beside the one he tells', () => {
    for (const text of ['i was in at 7304 before that. long 7308 out 7315', 'long 7308 out 7315, was in at 7304 before that', 'long 7308 out 7315. got stopped at 7304 before that', 'long 7308, news dropped, out 7315 before that']) {
      expect(kept(text, 'day'), text).toEqual(['took MES long in 7308 out 7315 won'])
    }
  })
  it('a part and the rest, told before the way in', () => {
    for (const text of ['half 7311, rest 7315, long from 7308', 'half at 7311 rest at 7315 long from 7308', 'half out 7311, rest out 7315. long from 7308']) expect(kept(text, 'day'), text).toEqual(['took MES long in 7308 out 7315 won'])
  })
  it('levels named one by one, and where stops rest', () => {
    expect(kept('7304 hold, 7331 fade, 7318 flip', 'day').filter((line) => line.startsWith('took'))).toEqual([])
    for (const text of ['stops lined up at 7302. long 7308, out 7315', 'stops resting right under 7302. long 7308, out 7315', 'my stops at 7302, long 7308, out 7315', 'long 7308, stops sitting at 7302, out 7315']) {
      expect(kept(text, 'day').map((line) => line.replace(/ \|.*$/, '')), text).toEqual(['took MES long in 7308 out 7315 won'])
    }
  })
  it('an account’s standing, and a day that peaked', () => {
    for (const text of ['long 7308 out 7315. still up 1100 on the bigger account', 'long 7308 out 7315. peaked at +410, ended +55']) expect(kept(text, 'day'), text).toEqual(['took MES long in 7308 out 7315 won'])
  })
  it('a time of a rule', () => {
    all({ 'long 7308 out 7315. new rule, no clicks til 8:45': ['took MES long in 7308 out 7315 won'] })
  })
})

describe('the market he traded, and one he only names', () => {
  it('the one of its price, not the one it is held beside', () => {
    for (const door of ['quick', 'day'] as const) {
      for (const text of ['smt with nq, long 7308 out 7315', 'divergence on nq, long 7308 out 7315', 'long 7308 with nq leading, out 7315', 'long 7308 with mnq lagging, out 7315', 'nq was weak, long 7308 out 7315', 'did this on nq, long 7308 out 7315']) {
        expect(kept(text, door).map((line) => line.replace(/ \|.*$/, '')), `${door}: ${text}`).toEqual(['took MES long in 7308 out 7315 won'])
      }
      for (const text of ['passed on the 7334 short off the 15m ob, smt with nq', 'skipped the 7308 long, nq was lagging']) expect(kept(text, door).join(), `${door}: ${text}`).not.toContain('NQ')
    }
  })
  it('the one he says he traded, where its price fits', () => {
    all({ 'short with es 7334 out 7326': ['took ES short in 7334 out 7326 won'], 'on nq short 26310 out 26271': ['took NQ short in 26310 out 26271 won'], 'mnq long 26190 out 26222, smt with es': ['took MNQ long in 26190 out 26222 won'] })
    all({ 'on nq short 26310 out 26271': ['took NQ short in 26310 out 26271 won'] }, 'quick')
  })
  it('the file fills it', () => {
    expect(boxes(['smt with nq, long 7308 out 7315', 'file: L 7308 7315 9:02 9:09']).kept).toEqual(['took MES long x1 in 7308 out 7315 from 9:02 to 9:09 won'])
  })
})

describe('which trade a later line is of', () => {
  const FILE = 'file: S 7334 7327 9:02 9:07; L 7308 7315 9:44 9:50'
  it('one he names by its time, or by its side', () => {
    expect(boxes([FILE, 'the 944 one was the only a+ setup, 5/5. the 902 was a 1/5']).words).toEqual(['the 902 was a 1/5', 'the 944 one was the only a+ setup, 5/5.'])
    expect(boxes([FILE, 'confidence 4/5 on the long 2/5 on the short']).words).toEqual(['2/5 on the short', 'confidence 4/5 on the long'])
  })
  it('one the file has nothing near is the day’s, until the file brings it', () => {
    expect(boxes([FILE, 'short at 1135 out for a loss']).words).toEqual(['', ''])
    // An hour off is his own clock: the 9:02 one.
    expect(boxes([FILE, 'short was at 1002, felt good about it']).words).toEqual(['short was at 1002, felt good about it', ''])
    expect(boxes([FILE, 'long again, out for a win']).words).toEqual(['', ''])
  })
  it('one at another time, or "again", is another trade', () => {
    const third = boxes(['short 26310 at 902 out 26271', 'long 7308 at 930 out 7315', 'short at 1005 out for a loss'])
    expect(third.kept).toHaveLength(3)
    expect(third.kept[2]).toContain('short from 10:05 lost')
    for (const text of ['long again, out for a win', 'another long, for a win', 'next long, out for a win']) {
      const { kept: two, words } = boxes(['back on mes, long 7308 out 7315', text])
      expect(two, text).toHaveLength(2)
      expect(words[0], text).toBe('back on mes, long 7308 out 7315')
      expect(two[1], text).toContain('long won')
    }
  })
  it('a way out alone is of the one trade still on', () => {
    for (const [text, out] of [['out 7315', 'out 7315'], ['stopped 7303', 'out 7303'], ['closed it 7315 at 851', 'out 7315'], ['got out at 7315', 'out 7315']] as const) {
      const { kept: one, words } = boxes(['long 7308 at 842', text])
      expect(one, text).toHaveLength(1)
      expect(one[0], text).toContain(out)
      expect(words, text).toEqual([`long 7308 at 842\n\n${text}`])
      expect(boxes(['long 7308 at 842', text, `file: L 7308 ${out.slice(4)} 8:42 8:51`]).kept, text).toHaveLength(1)
    }
    for (const text of ['covered the short at 7327', 'covered the short 7327']) {
      expect(boxes(['long 7308 at 842', 'short 7334 at 915', text]).kept, text).toEqual(['took MES long in 7308 from 8:42', 'took MES short in 7334 out 7327 from 9:15 won'])
    }
    expect(boxes(['long 7308 at 842', 'out 7312 7315 7320']).kept).toEqual(['took MES long in 7308 out 7320 from 8:42 won'])
    // None on, or two: the day's.
    expect(boxes(['long 7308 at 842 out 7315', 'out 7318']).kept).toHaveLength(1)
    expect(boxes(['long 7308 at 842', 'short 7334 at 915', 'out 7320']).kept.filter((line) => line.includes('out'))).toEqual([])
  })
})
