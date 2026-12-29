import { describe, expect, it } from 'vitest'
import { applyTextEdits, correctText } from '@shared/autocorrect'
import { Dictionary, editDistance, parseWordList } from '@shared/dictionary'
import { MAX_USER_WORDS, sanitizeUserWords } from '@shared/preferences'
import { buildDictionary, capitalise, findMisses, finishesWord, fixAsTyped, isInflectionOf, matchCase, NO_CONTEXT, ownWord, slipCost, Speller, standsWhole, tokenize, wordAt, wordsWithContext, type WordContext } from '@shared/spelling'
import { CASUAL_WORD_SET, TERMS, TRADING_WORD_SET } from '@shared/tradingTerms'
import { ENGLISH_EXTRAS, WORD_FIXES } from '@shared/wordFixes'
import { appDictionary, ENGLISH_LIST as WORD_LIST, TRADING_LIST } from './wordLists'
import { within } from './pace'

const dictionary = appDictionary()
const speller = new Speller(dictionary)

/** The text after autocorrect. */
const corrected = (text: string, by: Speller = speller): string => applyTextEdits(text, correctText(text, by).edits)
/** The words that would be underlined. */
const misses = (text: string, by: Speller = speller): string[] => findMisses(text, by).map((range) => text.slice(range.from, range.to))

describe('the word list', () => {
  it('is the SCOWL list up to level 60, with commonness levels', () => {
    const plain = parseWordList(WORD_LIST)
    expect(plain.size).toBeGreaterThan(70_000)
    expect(plain.level('the')).toBe(10)
    expect(plain.level('impatient')).toBe(35)
    expect(plain.level('liquidity')).toBe(50)
    // Rare words above level 60 are left out so they cannot hide typos.
    expect(plain.level('aecium')).toBeUndefined()
    // It has no names, capitals or apostrophes: the checker adds those itself.
    expect(plain.level("don't")).toBeUndefined()
    expect(dictionary.form("don't")).toBe("don't")
    expect(dictionary.form('london')).toBe('London')
    expect(dictionary.form('monday')).toBe('Monday')
    expect(dictionary.form('premarket')).toBe('premarket')
  })

  it('finds every word within one or two edits, swaps included, exactly as a brute-force search does', () => {
    const small = new Dictionary()
    const words = ['stop', 'stops', 'step', 'steps', 'top', 'tops', 'spot', 'post', 'pots', 'opts', 'stoop', 'stomp', 'strop', 'sweep', 'swept', 'the', 'then', 'than', 'that']
    words.forEach((word, i) => small.add(word, 10 + (i % 5) * 10))
    for (const probe of ['stpo', 'sotp', 'stop', 'tsop', 'swpet', 'teh', 'thn', 'st', 'stopss', 'spto']) {
      for (const limit of [1, 2]) {
        const expected = words.filter((word) => editDistance(probe, word) <= limit).sort()
        expect(small.near(probe, limit).map((near) => near.word).sort(), `${probe} within ${limit}`).toEqual(expected)
        for (const near of small.near(probe, limit)) expect(near.distance).toBe(editDistance(probe, near.word))
      }
    }
  })

  it('counts a swap of neighbours as one edit', () => {
    expect(editDistance('teh', 'the')).toBe(1)
    expect(editDistance('recieve', 'receive')).toBe(1)
    expect(editDistance('displacment', 'displacement')).toBe(1)
    expect(editDistance('kitten', 'sitting')).toBe(3)
  })

  it('searches the whole list quickly', () => {
    const started = performance.now()
    for (const word of ['displacment', 'consolodation', 'manipulaton', 'liquidty', 'retracment', 'patiance', 'imapatient', 'discipine']) dictionary.near(word, 2)
    expect(performance.now() - started).toBeLessThan(within(400))
  })
})

describe('trading terms', () => {
  it('are never underlined, in any case, with plurals and possessives', () => {
    const text = 'nwog ndog fvg Fvg FVG ifvg ifvgs IFVG’s IFVG\'s bisi sibi bpr ote smt mss bos choch cisd pdh pdl pwh pwl pda eqh eql erl irl dol htf ltf ssl bsl adr amd po3 cbdr ipda mmxm mmbm mmsm fomc cpi nfp ppi vwap rth dxy spx nq mnq mes yym rty killzone killzones premarket unswept rebalance retracement Judas judas'
    expect(misses(text).filter((word) => word !== 'yym')).toEqual([])
  })

  it('are written in their usual form', () => {
    expect(corrected('fvg ifvgs nwog choch Fvg ifvg\'s po3 vwap fomc')).toBe("FVG IFVGs NWOG CHoCH FVG IFVG's PO3 VWAP FOMC")
    expect(corrected('asia and london then ny')).toBe('Asia and London then NY')
  })

  it('leave ALL-CAPS spellings alone', () => {
    expect(corrected('CHOCH and IFVGS')).toBe('CHOCH and IFVGS')
  })

  it('rewrite short codes that are also words only in a market sentence', () => {
    expect(corrected('I am late and es is nice')).toBe('I am late and es is nice')
    expect(corrected('ny am killzone, then the pm session')).toBe('NY AM killzone, then the PM session')
    expect(corrected('i am in the ny session')).toBe('I am in the NY session')
    expect(corrected('long es at 6100 and the ob held')).toBe('long ES at 6100 and the OB held')
    expect(corrected('the spy was caught')).toBe('the spy was caught')
    expect(corrected('spy broke the pdh')).toBe('SPY broke the PDH')
    // Never underlined, either way.
    expect(misses('I am late. es ob bb sb vi eth kz')).toEqual([])
  })

  it('do not collide with English words, apart from a few rare ones', () => {
    const english = parseWordList(WORD_LIST)
    const collisions = [...TERMS].filter(([key, term]) => !term.ambiguous && english.level(key) !== undefined).map(([key]) => key)
    expect(collisions.sort()).toEqual(['hod', 'hods', 'mes'])
  })
})

describe('never underlined or changed', () => {
  it('numbers, prices, times, percentages, timeframes, tickers, addresses', () => {
    const text = 'at 6123.25 and 6,123.25 for $500 or -$120 at 9:30 09:31:05 9:30am 10am up 12% on 1m 5m 15m 4H H1 M15 with 2R +2R -1R on ES1! NQ1! see https://tradingview.com/x www.example.com tradingview.com me@example.com 10-11 1:2 1st'
    expect(misses(text)).toEqual([])
    expect(corrected(text)).toBe(text)
  })

  it('but r multiples get their capital R', () => {
    expect(corrected('second entry worked +2r and -1r')).toBe('second entry worked +2R and -1R')
    expect(misses('+2r')).toEqual([])
  })

  it('acronyms of two to six capitals, words with a capital inside, and names mid-sentence', () => {
    const text = 'the ABC and XYZQ levels on TradingView and iPhone, Powell and Kenzie said'
    expect(misses(text)).toEqual([])
    expect(corrected(text)).toBe(text)
  })

  it('the user’s own words, in any case', () => {
    const mine = new Speller(dictionary, ['kenzie', 'Smoove'])
    expect(misses('kenzie and smoove and SMOOVE', mine)).toEqual([])
    expect(corrected('kenzie and smoove', mine)).toBe('kenzie and smoove')
    // ... and they are suggested for close misspellings.
    expect(mine.suggest('smoovee')).toContain('Smoove')
  })

  it('text the caller locks (links, code)', () => {
    const text = 'teh dont teh'
    const locked = (from: number, to: number): boolean => from < 3 && to > 0
    expect(applyTextEdits(text, correctText(text, speller, locked).edits)).toBe("teh don't the")
    expect(findMisses(text, speller, locked).map((r) => text.slice(r.from, r.to))).toEqual(['dont', 'teh'])
  })

  it('casual words and trader shorthand', () => {
    expect(misses('lol tho gonna btw imo tbh ok yeah')).toEqual([])
    expect(corrected('lol tho gonna')).toBe('lol tho gonna')
  })
})

describe('autocorrect', () => {
  it('puts back the apostrophes of contractions', () => {
    expect(corrected('dont didnt doesnt cant wont isnt wasnt werent arent couldnt shouldnt wouldnt havent hasnt')).toBe("don't didn't doesn't can't won't isn't wasn't weren't aren't couldn't shouldn't wouldn't haven't hasn't")
    expect(corrected('im ive youre theyre thats whats theres')).toBe("I'm I've you're they're that's what's there's")
    // "lets" and "its" are words of their own and stay ("its" only becomes "it's" where it
    // cannot be the possessive: see the grammar slips below).
    expect(corrected('it lets me and its range held')).toBe('it lets me and its range held')
  })

  it('makes a standalone i a capital I', () => {
    expect(corrected("i think i was early, i'm sure, i’m sure")).toBe("I think I was early, I'm sure, I’m sure")
    expect(misses('i')).toEqual(['i'])
  })

  it('fixes common slips and a few safe shorthands', () => {
    expect(corrected('teh adn taht recieve seperate definately alot')).toBe('the and that receive separate definitely a lot')
    expect(corrected('bc b/c w/ w/o tmrw tmr b4')).toBe('because because with without tomorrow tomorrow before')
  })

  it('keeps the capitals the word was typed with', () => {
    expect(corrected('Dont Teh DISPLACMENT')).toBe("Don't The DISPLACEMENT")
    expect(matchCase('london', 'London')).toBe('London')
    expect(matchCase('Im', "I'm")).toBe("I'm")
  })

  it('corrects misspellings to the closest, most likely word', () => {
    const cases: Record<string, string> = {
      displacment: 'displacement', imapatient: 'impatient', tommorrow: 'tomorrow', enterd: 'entered', stoped: 'stopped', liek: 'like',
      wiat: 'wait', retracment: 'retracement', consolodation: 'consolidation', bullsih: 'bullish', beraish: 'bearish', liquidty: 'liquidity',
      patiance: 'patience', discipine: 'discipline', killzon: 'killzone', premarkt: 'premarket', manipulaton: 'manipulation', shoud: 'should'
    }
    for (const [typo, word] of Object.entries(cases)) expect(speller.fix(typo), typo).toBe(word)
  })

  it('leaves a word alone when no candidate clearly wins, but still underlines it', () => {
    // "swep" is one letter from both "sweep" and "swept".
    expect(speller.fix('swep')).toBeNull()
    expect(misses('the swep')).toEqual(['swep'])
    expect(speller.suggest('swep').slice(0, 2).sort()).toEqual(['sweep', 'swept'])
    // Two letters replaced in a five-letter word is too far to guess.
    expect(speller.fix('becuz')).toBeNull()
  })

  it('leaves a word alone when it is a known word with an ending added or taken away', () => {
    expect(isInflectionOf('overtrade', 'overtraded')).toBe(true)
    expect(isInflectionOf('setups', 'setup')).toBe(true)
    expect(isInflectionOf('scalps', 'scalped')).toBe(true)
    // Real slips are still corrected.
    expect(isInflectionOf('stoped', 'stopped')).toBe(false)
    expect(isInflectionOf('enterd', 'entered')).toBe(false)
    const small = new Dictionary()
    small.add('scalped', 10)
    expect(new Speller(small).fix('scalps')).toBeNull()
    expect(new Speller(small).fix('scalpe')).toBeNull()
    expect(new Speller(small).fix('scalpde')).toBe('scalped')
    expect(corrected('didnt overtrade')).toBe("didn't overtrade")
  })

  it('changes words of one or two letters only through the fixed lists', () => {
    expect(corrected('ot is ti')).toBe('ot is ti')
    expect(corrected('im')).toBe("I'm")
  })

  it('ranks by distance, then trading words, then commonness, then the likelier slip', () => {
    expect(slipCost('teh', 'the')).toBe(1)
    expect(slipCost('enterd', 'entered')).toBe(1)
    expect(slipCost('enterd', 'enters')).toBe(2)
    expect(slipCost('stoped', 'stopped')).toBe(1)
    expect(slipCost('tje', 'the')).toBe(2)
    expect(slipCost('tqe', 'the')).toBe(3)
  })

  it('flags a capitalised word at the start of a sentence only when it is clearly a misspelling', () => {
    expect(misses('Imapatient again. Kenzie said hi. Teh end.')).toEqual(['Imapatient', 'Teh'])
    expect(corrected('Imapatient again. Kenzie said hi.')).toBe('Impatient again. Kenzie said hi.')
  })

  it('fixes "to" before too-words, joins "re" to its word and drops doubled words', () => {
    expect(corrected('re entered to early.')).toBe('re-entered too early.')
    expect(corrected('i took to many trades and it was to much')).toBe('I took too many trades and it was too much')
    expect(corrected('the the market')).toBe('the market')
    // English that must stay as it is.
    expect(corrected('this applies to many traders')).toBe('this applies to many traders')
    expect(corrected('i want to close it and to slow down')).toBe('I want to close it and to slow down')
    expect(corrected('he had had enough, that that was it')).toBe('he had had enough, that that was it')
    expect(corrected('re the trade')).toBe('re the trade')
  })

  it('is stable: correcting corrected text changes nothing', () => {
    const once = corrected("nwog at 6120 was the draw, i was bullish bc pdh unswept. took long at 6104 stop 6096 re entered to early. dont chase, wait for mss")
    expect(corrected(once)).toBe(once)
  })
})

describe('trader words', () => {
  it('leaves shorthand and trading words as typed: never underlined, never "corrected" into another word', () => {
    const words =
      'journaling backtest backtesting fakeout stopout rewatched intraday prop rangebound nonfarm eval evals topstep acct acc avg max vol prev liq cont mkt pos qty approx sec vid lon ldn eod wk yr esp bal fxreplay wifi intro admin config tech breathwork bro rekt prolly r:r'
    expect(misses(words)).toEqual([])
    expect(corrected(words)).toBe(words.replace('topstep', 'Topstep'))
    const sentences: Record<string, string> = {
      'need to keep journaling every day and backtest more on fxreplay': 'need to keep journaling every day and backtest more on fxreplay',
      'Topstep eval failed': 'Topstep eval failed',
      'waited 30 sec after the candle closed then entered, max 2 contracts': 'waited 30 sec after the candle closed then entered, max 2 contracts',
      'avg entry 6104, acct up 3% this week': 'avg entry 6104, acct up 3% this week',
      'lon high at 6131 got taken, then ny reversed': 'lon high at 6131 got taken, then NY reversed',
      'that was a fakeout, classic stopout then it ran': 'that was a fakeout, classic stopout then it ran',
      'watched a vid on the silver bullet, intro was long': 'watched a vid on the silver bullet, intro was long',
      'my wifi dropped at the open': 'my wifi dropped at the open',
      'did some breathwork before the open': 'did some breathwork before the open',
      'prev day high at 6140, vol was low': 'prev day high at 6140, vol was low',
      'liq above the highs, cont higher expected': 'liq above the highs, cont higher expected',
      'bro this market is rekt lol': 'bro this market is rekt lol',
      'took it on my topstep eval through tradovate and charted on tradingview': 'took it on my Topstep eval through Tradovate and charted on TradingView',
      'the new york session was rangebound and r:r was 1:3': 'the New York session was rangebound and r:r was 1:3'
    }
    for (const [typed, expected] of Object.entries(sentences)) expect(corrected(typed), typed).toBe(expected)
  })

  it('changes a word of four letters or fewer only when two neighbouring letters were swapped', () => {
    expect(speller.fix('lnog')).toBe('long')
    expect(speller.fix('liek')).toBe('like')
    // Anything else is underlined and suggested, never changed.
    expect(speller.fix('thw')).toBeNull()
    expect(misses('thw open')).toEqual(['thw'])
    expect(speller.suggest('thw')).toContain('the')
    for (const word of ['iwm', 'pos', 'qty', 'bal', 'yrs', 'wks', 'esp', 'tech', 'atl']) expect(speller.fix(word) ?? word, word).not.toMatch(/^(?:I'm|post|RTY|ball|yes|was|Sep|teach|at)$/)
  })

  it('keeps a word made of known parts as typed, unless only its ending is wrong', () => {
    for (const word of ['retraded', 'flatlined', 'mispriced', 'recentered', 'chartbook', 'forwardtest', 'macbooks']) expect(speller.fix(word), word).toBeNull()
    const slips: Record<string, string> = { enterring: 'entering', stoped: 'stopped', transfering: 'transferring', opend: 'opened', tradeing: 'trading', begining: 'beginning', runing: 'running' }
    for (const [typo, word] of Object.entries(slips)) expect(speller.fix(typo), typo).toBe(word)
  })

  it('accepts British spellings as they are', () => {
    const british = 'realised behaviour analysed colour organised favourite centre travelled grey practise defence catalogue'
    expect(misses(british)).toEqual([])
    expect(corrected(british)).toBe(british)
    expect(misses('I realised my behaviour after a loss is the problem. I analysed the colour of the candles')).toEqual([])
    // Not a misspelling that only looks British.
    expect(speller.fix('fourty')).toBe('forty')
    expect(misses('the sise of it')).toEqual(['sise'])
  })

  it('know the ICT codes in lower case: never underlined, written in capitals', () => {
    const codes = 'ce poi idm ith itl sth stl lth ltl sfp lv rdrb idr rto msb iofed lokz nykz orh orl org mt dr pd pb ib cl gc atl mtf'
    expect(misses(codes)).toEqual([])
    expect(misses('two fvgs and three ifvgs, the fvg’s ce held')).toEqual([])
    expect(corrected('ce of the fvg held, idm got swept at 9:35 and the sfp at the ith was the poi')).toBe('CE of the FVG held, IDM got swept at 9:35 and the SFP at the ITH was the POI')
    expect(corrected('the org filled at 9:35, mt of the ob held at 6100, the stl and lokz high')).toBe('the ORG filled at 9:35, MT of the OB held at 6100, the STL and LOKZ high')
    expect(corrected('the pd array was clean')).toBe('the PD array was clean')
    // Codes that are also words or abbreviations change only in a market sentence.
    expect(corrected('the org meeting at work and mt everest, dr said rest')).toBe('the org meeting at work and mt everest, dr said rest')
  })

  it('fixes the grammar slips a hurried journal makes, only where there is no doubt', () => {
    expect(corrected('should of waited, could of been +3r, i shouldnt of took it, would of just waited')).toBe("should have waited, could have been +3R, I shouldn't have took it, would have just waited")
    expect(corrected('i was to nervous to take it and to tired to care, to scared to enter')).toBe('I was too nervous to take it and too tired to care, too scared to enter')
    expect(corrected('my stop was to high. i was to slow')).toBe('my stop was too high. I was too slow')
    expect(corrected('its not the setup, its been a week, its a good day, its fine')).toBe("it's not the setup, it's been a week, it's a good day, it's fine")
    expect(corrected('i dont want to loose more than 1r. if i loose 2 trades i stop. stop loosing')).toBe("I don't want to lose more than 1R. if I lose 2 trades I stop. stop losing")
    expect(corrected('a ifvg, a ob, a ote and a ny open. A IFVG. TOOK A IFVG')).toBe('an IFVG, an OB, an OTE and a NY open. An IFVG. TOOK AN IFVG')
    // English that must stay as it is.
    expect(corrected('could of course, the market and its range, cut loose, price went to high of day, need to slow down')).toBe(
      'could of course, the market and its range, cut loose, price went to high of day, need to slow down'
    )
    expect(corrected('a fvg and a mss')).toBe('a FVG and a MSS')
  })

  it('writes "it\u2019s" for "its" only before words that cannot follow "its" as an owner', () => {
    expect(corrected("its just the fast wicks. its very hard to wait. its all good. its ok, its over, its about time, its really not, its too much, its so slow")).toBe(
      "it's just the fast wicks. it's very hard to wait. it's all good. it's ok, it's over, it's about time, it's really not, it's too much, it's so slow"
    )
    expect(corrected('its going to run, its gonna run, its the open, its an IFVG, its hard to sit, its crazy how fast, its done.')).toBe(
      "it's going to run, it's gonna run, it's the open, it's an IFVG, it's hard to sit, it's crazy how fast, it's done."
    )
    // Where "its" owns what follows, it stays.
    expect(corrected('its range, its high, its own range, its going rate, its all-time high, its all time high, its very own range, its very first candle')).toBe(
      'its range, its high, its own range, its going rate, its all-time high, its all time high, its very own range, its very first candle'
    )
    expect(corrected('its hard edge, its wild swings, its crazy volatility, its weird wick, its really long wick, its like count, its done deal')).toBe(
      'its hard edge, its wild swings, its crazy volatility, its weird wick, its really long wick, its like count, its done deal'
    )
  })

  it('capitalises day and month names; the ones that are also words only as dates', () => {
    expect(corrected('monday tuesday wednesday thursday friday saturday sunday, fridays')).toBe('Monday Tuesday Wednesday Thursday Friday Saturday Sunday, Fridays')
    expect(corrected('january february april june july august september october november december')).toBe('January February April June July August September October November December')
    expect(corrected('jan feb apr jun jul aug sep sept oct nov dec, mon tue thu fri')).toBe('Jan Feb Apr Jun Jul Aug Sep Sept Oct Nov Dec, Mon Tue Thu Fri')
    expect(corrected('on may 5th and march 20, 2026. in march it ran. the 5th of may. since may the range held. 3rd march')).toBe(
      'on May 5th and March 20, 2026. in March it ran. the 5th of May. since May the range held. 3rd March'
    )
    expect(corrected('sat 11/22 was slow, wed nov 25 too')).toBe('Sat 11/22 was slow, Wed Nov 25 too')
    // The words stay words.
    expect(corrected('price may march on. we sat in the sun. the sun may rise. we may 2 more contracts. march 20 was the low')).toBe(
      'price may march on. we sat in the sun. the sun may rise. we may 2 more contracts. march 20 was the low'
    )
    // "may" the verb after a word that often comes before a month, or after an ordinal.
    expect(corrected('whatever trade im in may hit stop. the position im in may run. the 2nd may be the better entry, the 3rd may work too')).toBe(
      "whatever trade I'm in may hit stop. the position I'm in may run. the 2nd may be the better entry, the 3rd may work too"
    )
    expect(corrected('in may i sized up. in may, i sized up. the setup in may 2025 was clean. since march we held. late may and june. early march rally')).toBe(
      'in May I sized up. in May, I sized up. the setup in May 2025 was clean. since March we held. late May and June. early March rally'
    )
  })
})

describe('the trading vocabulary (src/shared/words/trading-en.txt)', () => {
  const entries = TRADING_LIST.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#') && !line.startsWith('@'))

  it('is thousands of plain words of our own, rarer than everyday English, with no misspelling and nothing the other lists hold', () => {
    expect(TRADING_LIST).toContain('compiled for Trading Notes')
    expect(entries.length).toBeGreaterThanOrEqual(3000)
    expect(new Set(entries).size).toBe(entries.length)
    expect(entries.filter((word) => !/^[a-z]+$/.test(word))).toEqual([])
    expect([...new Set(TRADING_LIST.match(/^@\d+$/gm))].sort()).toEqual(['@40', '@45'])
    const extras = new Set(ENGLISH_EXTRAS.map((word) => word.toLowerCase()))
    expect(entries.filter((word) => TERMS.has(word) || WORD_FIXES.has(word) || CASUAL_WORD_SET.has(word) || TRADING_WORD_SET.has(word) || extras.has(word))).toEqual([])
    // Loaded with the English list, so the words the English list lacks are known too.
    const english = parseWordList(WORD_LIST)
    expect(entries.filter((word) => english.level(word) === undefined).length).toBeGreaterThan(400)
    for (const word of ['contango', 'harami', 'orderblocks', 'stoploss']) expect(dictionary.level(word), word).toBe(word === 'orderblocks' || word === 'stoploss' ? 45 : 40)
  })

  it('knows the words of ICT, price action, candles, indicators, order flow, options and trader slang, with their inflections', () => {
    const words =
      'displacement retracement mitigation mitigated rebalance inversion consequent encroachment equilibrium inducement turtle macro killzone ' +
      'wick wicky wicked gapped gapping gappy choppy rangebound trendline uptrend downtrend pullback retest breakout breakdown fakeout shakeout washout selloff meltup runup rundown blowoff ' +
      'doji harami marubozu hammer engulfing bollinger ichimoku keltner stochastic donchian supertrend heikin ashi renko ' +
      'absorption exhaustion iceberg spoofing footprint imbalance delta sweep swept contango backwardation rollover settlement emini micro vanna charm gamma theta vega straddle strangle condor expiry ' +
      'hodl btfd degen bagholder orderblock orderblocks silverbullet turtlesoup breakerblock stophunt stoprun liquidityvoid gapfill wickfill takeprofit stoploss propfirm papertrade frontrun intraweek afterhours premarket postmarket ' +
      'gapdown gapups newhigh trendday insideday outsideday scaleout priceaction marketstructure liquiditysweep liquiditysweeps judasswing ' +
      'scalp scalps scalped scalping scalper scalpers'
    expect(misses(words)).toEqual([])
    expect(corrected(words)).toBe(words)
  })

  it('leaves alone the trading words it used to rewrite, in a sentence about the market and outside one; codes get their capitals', () => {
    // Each of these was rewritten by Organize before: gapped -> mapped, heikin -> heroin, tpo -> top, gapup -> gap, scalein -> scalping ...
    const words: Record<string, string> = {
      gapped: 'gapped', heikin: 'heikin', vanna: 'vanna', emini: 'emini', runup: 'runup', meltup: 'meltup', hodl: 'hodl', keltner: 'keltner', harami: 'harami', marubozu: 'marubozu',
      trendline: 'trendline', wicky: 'wicky', manip: 'manip', 'intra-day': 'intra-day', stoploss: 'stoploss', orderblock: 'orderblock', tpo: 'TPO', avwap: 'aVWAP',
      gapup: 'gapup', scalein: 'scalein', newlow: 'newlow', rangeday: 'rangeday'
    }
    for (const [typed, written] of Object.entries(words)) {
      expect(corrected(`at 9:30 the ${typed} at 6100 held`), typed).toBe(`at 9:30 the ${written} at 6100 held`)
      expect(corrected(`the ${typed} was there`), typed).toBe(`the ${written} was there`)
      expect(misses(`the ${typed} was there`), typed).toEqual([])
    }
  })

  it('writes the new codes in their capitals; a code that is also a word or a name only in a sentence about the market, and never a name', () => {
    expect(corrected('cvd tpo vpoc npoc avwap iv dte opex gex vvix rvol 0dte mt4')).toBe('CVD TPO VPOC nPOC aVWAP IV DTE OPEX GEX VVIX RVOL 0DTE MT4')
    expect(misses('cvd tpos npoc ivs val dom orb')).toEqual([])
    expect(corrected('at 9:30 the val held and the dom showed bids')).toBe('at 9:30 the VAL held and the DOM showed bids')
    expect(corrected('val and dom came over for dinner')).toBe('val and dom came over for dinner')
    expect(corrected('at 9:30 Val said the 6100 level held, Dom agreed')).toBe('at 9:30 Val said the 6100 level held, Dom agreed')
    expect(corrected('at 9:30 Dr Reed said the 6100 level held')).toBe('at 9:30 Dr Reed said the 6100 level held')
    // A code that is no name gets its capitals however it was typed.
    expect(corrected('the ny Am killzone at 9:30')).toBe('the NY AM killzone at 9:30')
    expect(corrected('long Es at 6100')).toBe('long ES at 6100')
    expect(corrected('the Ob at 6100 held')).toBe('the OB at 6100 held')
    expect(corrected('NY Pm session was choppy')).toBe('NY PM session was choppy')
    expect(corrected('the Pd array at 6100')).toBe('the PD array at 6100')
  })

  it('reads a hyphenated word that is a known word without its hyphens as one word: never split, underlined or changed', () => {
    const text = 'the intra-day high, the pre-market low and the e-mini re-entered'
    expect(misses(text)).toEqual([])
    expect(corrected(text)).toBe(text)
    expect(wordsWithContext(text, speller).words.map((word) => word.token.text)).toEqual(['the', 'intra-day', 'high', 'the', 'pre-market', 'low', 'and', 'the', 'e-mini', 're-entered'])
    // Others are still read part by part, and "intra" alone is no word.
    expect(misses('the intra-dya high')).toEqual(['intra', 'dya'])
  })
})

describe('badly misspelled words', () => {
  const englishOnly = new Speller(buildDictionary(WORD_LIST))

  it('are recognised three edits away: corrected when the word looks and sounds like one word only, and suggested', () => {
    for (const typo of ['opertunaty', 'opurtunaty', 'oprtunaty', 'opertuinty', 'opertunety', 'oppertunetty']) {
      expect(speller.fix(typo), typo).toBe('opportunity')
      expect(speller.suggest(typo)[0], typo).toBe('opportunity')
      expect(corrected(`a great ${typo} today`), typo).toBe('a great opportunity today')
    }
    // Its skeleton is not the word's: only suggested.
    expect(speller.fix('opotunaty')).toBeNull()
    expect(speller.suggest('opotunaty')).toContain('opportunity')
  })

  it('are suggested quickly', () => {
    const fresh = new Speller(dictionary)
    fresh.suggest('consolidashun')
    const started = performance.now()
    for (const typo of ['opertunaty', 'opurtunaty', 'oprtunaty', 'opertuinty', 'opertunety', 'oppertunetty']) fresh.suggest(typo)
    expect(performance.now() - started).toBeLessThan(within(150))
  })

  it('never turn a real trading word or a name the English list lacks into another word three edits away', () => {
    const unknown =
      'contango stoploss backwardation bollinger ichimoku keltner donchian supertrend heikin marubozu harami doji renko vanna vomma zomma emini hodl btfd degen bagholder stonks tendies ' +
      'orderblock silverbullet turtlesoup breakerblock stophunt stoprun liquidityvoid gapfill wickfill takeprofit propfirm papertrade frontrun intraweek afterhours meltup runup blowoff ' +
      'trendline countertrend overleveraged pinescript stochrsi crossunder watchlist screener winrate backtester tokenomics stablecoin altcoin microcap fedspeak steepener darkpool'
    const words = unknown.split(' ')
    expect(words.length).toBeGreaterThanOrEqual(40)
    for (const word of words) {
      expect(englishOnly.check(word), word).toBe(false)
      const fixed = englishOnly.fix(word)
      // The English list alone may still guess within two edits (that is what the trading list fixes); never three.
      expect(fixed === null || editDistance(word, fixed.toLowerCase()) <= 2, `${word} -> ${fixed}`).toBe(true)
      expect(speller.fix(word), word).toBeNull()
    }
    // Three edits away, only an everyday or core trading word in lower case is written: not a place, not a rare word.
    expect(speller.fix('madeleine')).toBeNull()
    expect(speller.sureFix('madeleine')).toBeNull()
    expect(corrected('the madeleine was there')).toBe('the madeleine was there')
    // A common name is known now (names.ts): Organize gives it its capital, and it is never Britain.
    expect(speller.sureFix('brittany')).toBeNull()
    expect(corrected('told brittany about it')).toBe('told Brittany about it')
  })

  it('offer two known words run together as a split, never as a fix', () => {
    expect(speller.suggest('atleast')[0]).toBe('at least')
    expect(speller.suggest('thesetup')[0]).toBe('the setup')
    expect(speller.suggest('londonsession')).toEqual(['London session'])
    expect(speller.suggest('orderblocks')).toContain('order blocks')
    expect(speller.fix('atleast')).toBeNull()
    expect(corrected('atleast the setup held')).toBe('atleast the setup held')
    // Never a code or a word that is only the start of a hyphenated one: "ATL east", "un till".
    expect(speller.suggest('atleast')).not.toContain('ATL east')
    expect(speller.suggest('untill')).not.toContain('un till')
  })

  it('get the right ending when only the ending is wrong, while a real word the list lacks keeps its own', () => {
    expect(speller.fix('opportunitys')).toBe('opportunities')
    expect(corrected('two opportunitys today')).toBe('two opportunities today')
    const small = new Dictionary()
    for (const word of ['overtrade', 'overtrades', 'rewatch', 'rewatched', 'opportunity', 'opportunities']) small.add(word, 20)
    expect(new Speller(small).fix('overtraded')).toBeNull()
    expect(new Speller(small).fix('rewatches')).toBeNull()
    expect(new Speller(small).fix('opportunitys')).toBe('opportunities')
  })
})

describe('fixing as he types (Speller.sureFix)', () => {
  const at = (sentenceStart: boolean): WordContext => ({ ...NO_CONTEXT, sentenceStart })
  const market: WordContext = { ...NO_CONTEXT, marketSentence: true }

  it('fixes what is certain: the fixed lists, a lone i, the usual form of known words and codes, and a clear misspelling', () => {
    const sure: Record<string, string> = {
      teh: 'the', dont: "don't", im: "I'm", bc: 'because', recieve: 'receive', i: 'I', london: 'London', monday: 'Monday', fvg: 'FVG', ote: 'OTE', ifvgs: 'IFVGs',
      "fvg's": "FVG's", choch: 'CHoCH', asia: 'Asia', ny: 'NY', tpo: 'TPO', avwap: 'aVWAP', displacment: 'displacement', retracment: 'retracement', liquidty: 'liquidity',
      opertunity: 'opportunity', opptunity: 'opportunity', opertunaty: 'opportunity', DISPLACMENT: 'DISPLACEMENT'
    }
    for (const [typed, fix] of Object.entries(sure)) expect(speller.sureFix(typed), typed).toBe(fix)
    expect(speller.sureFix('Displacment', at(true))).toBe('Displacement')
    expect(speller.sureFix('Teh', at(true))).toBe('The')
  })

  it('leaves alone every trading word that used to be rewritten', () => {
    for (const word of ['gapped', 'heikin', 'vanna', 'emini', 'runup', 'meltup', 'hodl', 'keltner', 'harami', 'marubozu', 'trendline', 'wicky', 'manip', 'intra-day', 'intraday', 'orderblock', 'stoploss']) {
      expect(speller.sureFix(word), word).toBeNull()
      expect(speller.sureFix(word, market), word).toBeNull()
    }
  })

  it('never touches what may be meant: names, codes that are also words, capitals, digits, his own words', () => {
    // A capitalised word in the middle of a sentence is a name, or meant.
    for (const word of ['Powell', 'Kenzie', 'Teh', 'Dont', 'Displacment', 'Fvg', 'Val', 'Dom']) expect(speller.sureFix(word, at(false)), word).toBeNull()
    // Codes that are also words: the rest of the sentence is not typed yet.
    for (const word of ['am', 'pm', 'es', 'ob', 'pd', 'bb', 'val', 'dom', 'orb', 'atm', 'eth', 'spy']) {
      expect(speller.sureFix(word, market), word).toBeNull()
      expect(speller.sureFix(word, { ...market, previous: 'ny' }), word).toBeNull()
    }
    for (const word of ['TEH', 'DONT', 'FVG', 'iPhone', 'tradingView', 'b4', 'tp1', 'po3', '0dte']) expect(speller.sureFix(word), word).toBeNull()
    expect(new Speller(dictionary, ['teh', 'Displacment']).sureFix('teh')).toBeNull()
    expect(new Speller(dictionary, ['teh', 'Displacment']).sureFix('displacment')).toBeNull()
    // Nor is a misspelling he kept written into another typo, while it still stands in the way of any other guess.
    const kept = new Speller(dictionary, ['recieve', 'displacment', 'opertunity'])
    for (const typo of ['reciev', 'displacmnt', 'opertunty']) expect(kept.sureFix(typo), typo).toBeNull()
    expect(speller.sureFix('opertunty')).toBe('opportunity')
  })

  it('never turns a name the list lacks into another word: in lower case, or capitalised at the start of a sentence or a log line', () => {
    const names = [
      'tyler', 'stacey', 'christina', 'whitney', 'collins', 'jenkins', 'simmons', 'gibson', 'torres', 'martinez', 'caroline', 'evangeline', 'nickolas', 'vanessa', 'schultz',
      'exxon', 'venmo', 'lolol', 'landon', 'brittany', 'madeleine', 'sydnee'
    ]
    for (const name of names) {
      expect(speller.sureFix(name), name).toBeNull()
      expect(speller.sureFix(capitalise(name), at(true)), name).toBeNull()
    }
    // Capitalised, a name is not a slip of an everyday word either.
    for (const name of ['Steven', 'Taylor', 'Diane']) expect(speller.sureFix(name, at(true)), name).toBeNull()
    expect(fixAsTyped('09:31:05 — Tyler', '', speller)).toBeNull()
    expect(fixAsTyped('Tyler said the open was clean. Exxon', '', speller)).toBeNull()
  })

  it('never guesses unless one word is clearly meant: short words, ties, other endings, words made of known parts', () => {
    // Four letters or fewer, or five with two letters off.
    for (const word of ['swep', 'wiat', 'lnog', 'thw', 'becuz']) expect(speller.sureFix(word), word).toBeNull()
    // Two candidates as close (enterd: entered, enters, enter; manipulaton: manipulation, manipulator).
    for (const word of ['enterd', 'manipulaton']) expect(speller.sureFix(word), word).toBeNull()
    // The known word with another ending, and words made of known parts.
    for (const word of ['opportunitys', 'overtraded', 'stoped', 'tradeing', 'rewatched', 'journaling', 'backtest', 'kenzie']) expect(speller.sureFix(word), word).toBeNull()
    // Two edits from a word, but with consonants of its own: a word the list lacks, not a misspelling.
    for (const word of ['chatgpt', 'linkedin']) expect(speller.sureFix(word), word).toBeNull()
    // Texting shorthand one letter from another.
    expect(speller.sureFix('lmfao')).toBeNull()
    // Organize is less strict.
    expect(speller.fix('stoped')).toBe('stopped')
    expect(speller.fix('enterd')).toBe('entered')
  })

  it('works before the word list is in for what needs no list', () => {
    const waiting = new Speller(null)
    expect(waiting.sureFix('teh')).toBe('the')
    expect(waiting.sureFix('dont')).toBe("don't")
    expect(waiting.sureFix('i')).toBe('I')
    expect(waiting.sureFix('fvg')).toBe('FVG')
    expect(waiting.sureFix('displacment')).toBeNull()
    expect(waiting.sureFix('london')).toBe('London')
  })

  it('finds the word a key has just finished, from the text before it only', () => {
    expect(fixAsTyped('we saw teh', '', speller)).toEqual({ from: 7, to: 10, word: 'teh', fix: 'the' })
    expect(fixAsTyped('we saw teh,', ' high', speller)).toEqual({ from: 7, to: 10, word: 'teh', fix: 'the' })
    expect(fixAsTyped('he said (teh', '', speller)).toMatchObject({ word: 'teh', fix: 'the' })
    // A key typed inside a word finishes nothing; nor does one after a space, a number or an address.
    expect(fixAsTyped('displac', 'ment', speller)).toBeNull()
    expect(fixAsTyped('teh ', '', speller)).toBeNull()
    expect(fixAsTyped('at 6100', '', speller)).toBeNull()
    expect(fixAsTyped('see tradingview.com', '', speller)).toBeNull()
    expect(fixAsTyped('i.e', '', speller)).toBeNull()
    // Only the words before it make the sentence about the market: "am" waits for nothing it cannot see.
    expect(fixAsTyped('ny am', '', speller)).toBeNull()
    // Text that must stay as it is (a link, code).
    expect(fixAsTyped('teh', '', speller, () => true)).toBeNull()
  })

  it('takes a space or a closing mark as the end of a word, never a full stop, a colon, an apostrophe or a line break', () => {
    for (const key of [' ', ',', ';', '!', '?', ')', ']', '}', '"', '”', '…']) expect(finishesWord(key), key).toBe(true)
    for (const key of ['.', ':', "'", '’', '\n', '-', '/', 'a', '1', '']) expect(finishesWord(key), key).toBe(false)
  })

  it('learns the word itself from a possessive he put back, and only while it stands whole', () => {
    expect(ownWord("displacment's")).toBe('displacment')
    expect(ownWord('displacment’s')).toBe('displacment')
    expect(ownWord('teh')).toBe('teh')
    // "we waited for teh": the word starts at 14.
    expect(standsWhole('we waited for teh ', 14, 'teh')).toBe(true)
    expect(standsWhole('we waited for teh', 14, 'teh')).toBe(true)
    expect(standsWhole('teh', 0, 'teh')).toBe(true)
    // Cut into, or run on into another word.
    expect(standsWhole('we waited for te', 14, 'teh')).toBe(false)
    expect(standsWhole('we waited for tehs', 14, 'teh')).toBe(false)
    expect(standsWhole('we waited for xteh', 15, 'teh')).toBe(false)
    expect(standsWhole('we waited for the ', 14, 'teh')).toBe(false)
  })
})

describe('reading text', () => {
  it('splits words from punctuation and knows where sentences start', () => {
    const tokens = tokenize('ok. then "this" — 09:31:05 — fvg, re-entered')
    expect(tokens.map((t) => [t.text, t.kind, t.sentenceStart])).toEqual([
      ['ok', 'word', true],
      ['then', 'word', true],
      ['this', 'word', false],
      ['09:31:05', 'protected', false],
      ['fvg', 'word', false],
      ['re', 'word', false],
      ['entered', 'word', false]
    ])
    const log = tokenize('09:31:05 — london high taken')
    expect(log.map((t) => t.sentenceStart)).toEqual([true, true, false, false])
    expect(tokenize('e.g. this').map((t) => t.sentenceStart)).toEqual([true, false])
  })

  it('finds the word under the pointer for the right-click menu', () => {
    const text = 'the displacment was clean'
    expect(wordAt(text, 7, speller)?.token.text).toBe('displacment')
    expect(wordAt(text, 3, speller)?.token.text).toBe('the')
    expect(wordAt(text, 100, speller)).toBeNull()
  })

  it('underlines nothing before the word list has loaded', () => {
    const waiting = new Speller(null)
    expect(waiting.ready).toBe(false)
    expect(findMisses('teh displacment dont', waiting)).toEqual([])
  })
})

describe('names, slang and shorthand', () => {
  const inSentence: WordContext = { sentenceStart: false, marketSentence: true, previous: 'told', next: null }

  it('never writes a name, a brand or an app into another word, as he types or with Organize', () => {
    const names =
      'steven taylor paige diane claude seattle mendoza meyer david william richard joseph charles daniel andrew brian jason jacob gary stephen brandon dennis tyler nathan ethan ' +
      'jennifer karen nancy laura nicole johnson williams garcia davis martinez wilson anderson clark lewis chatgpt gemini openai spotify linkedin venmo zelle reuters benzinga bloomberg ' +
      'dallas houston denver detroit atlanta naperville buffett druckenmiller wyckoff livermore starbucks toyota rolex adderall'
    for (const name of names.split(' ')) {
      expect(fixAsTyped(`told ${name}`, '', speller), name).toBeNull()
      expect((speller.fix(name, inSentence) ?? name).toLowerCase(), name).toBe(name)
      expect(speller.check(name), name).toBe(true)
    }
    expect(corrected('told david and brian about the setup')).toBe('told David and Brian about the setup')
    expect(corrected('chatgpt said long but claude said wait')).toBe('ChatGPT said long but Claude said wait')
    expect(corrected('reuters headline at 945 tanked it')).toBe('Reuters headline at 945 tanked it')
    // A name that is an English word too stays that word: nothing says which was meant.
    expect(corrected('mark the hunter in chase of grace')).toBe('mark the hunter in chase of grace')
  })

  it('never offers a name from the list as the right spelling of a word', () => {
    for (const typed of ['clauze', 'reutters', 'tylor', 'dallus']) for (const word of speller.suggest(typed)) expect(['Claude', 'Reuters', 'Tyler', 'Dallas']).not.toContain(word)
  })

  it('leaves a name one slip from a trading word to him: underlined, the trading word offered, never changed', () => {
    for (const [typed, meant] of [['marco', 'macro'], ['trent', 'trend'], ['marcos', 'macros']] as const) {
      expect(speller.check(typed), typed).toBe(false)
      expect(speller.fix(typed, inSentence), typed).toBeNull()
      expect(fixAsTyped(`the ${typed}`, '', speller), typed).toBeNull()
      expect(speller.suggest(typed), typed).toContain(meant)
    }
  })

  it('leaves the way he talks alone, on both paths, without a red line', () => {
    const slang = 'shoulda coulda woulda mighta musta oughta lotta lotsa imma ima bouta boutta aight ight hella gimmie whatcha gunna sesh yessir naw lmfaoo frfr idc nvm ofc goated tradin waitin sittin holdin sizin sweepin choppin watchin'
    for (const word of slang.split(' ')) {
      expect(fixAsTyped(`i ${word}`, '', speller), word).toBeNull()
      expect(speller.fix(word, inSentence), word).toBeNull()
      expect(speller.check(word), word).toBe(true)
    }
    expect(corrected('shoulda held')).toBe('shoulda held')
    expect(corrected('imma wait')).toBe('imma wait')
    expect(corrected('aight done')).toBe('aight done')
  })

  it('is surer of what it reads than of what it writes: whoever reads his words says which ones it goes by', () => {
    // A rare word, and a word whose parts the guess would change, are offered and never written.
    for (const [typed, meant] of [['overiszed', 'oversized'], ['countertrned', 'countertrend'], ['sellsdie', 'sellside'], ['ovenight', 'overnight'], ['tlted', 'tilted']] as const) {
      expect(speller.fix(typed, inSentence), typed).toBeNull()
      expect(speller.fix(typed, inSentence, (word) => word === meant), typed).toBe(meant)
      expect(speller.fix(typed, inSentence, () => false), typed).toBeNull()
      expect(corrected(`it was ${typed}`), typed).toBe(`it was ${typed}`)
    }
    // What is sure is the same to both, and a name stays a name to both.
    expect(speller.fix('displacment', inSentence, () => false)).toBe('displacement')
    for (const name of ['marco', 'trent']) expect(speller.fix(name, inSentence, () => true), name).toBeNull()
    // A word said without its g has it only for who reads: "tradin", but not a word of its own, a name or a code.
    for (const [said, meant] of [['tradin', 'trading'], ['forcin', 'forcing'], ['overtradin', 'overtrading'], ['Waitin', 'waiting']] as const) {
      expect(speller.withG(said, { ...inSentence, sentenceStart: true }), said).toBe(meant)
      expect(speller.fix(said, inSentence), said).toBeNull()
    }
    for (const word of ['margin', 'begin', 'cabin', 'win', 'in', 'austin', 'Rollin', 'BALLIN', 'waiting', 'displacment']) expect(speller.withG(word, inSentence), word).toBeNull()
  })

  it('Organize only underlines a word whose nearest guess is a rare one', () => {
    expect(speller.fix('tarrif', inSentence)).toBe('tariff')
    expect(corrected('tarrif news')).toBe('tariff news')
    for (const word of ['phidias', 'elliotte', 'etrades']) {
      const fixed = speller.fix(word, inSentence)
      expect(fixed === null || (dictionary.level(fixed) ?? 0) <= 35 || TRADING_WORD_SET.has(fixed), `${word} -> ${fixed}`).toBe(true)
    }
    expect(speller.fix('physcology', inSentence)).toBe('psychology')
    // The everyday slips it fixed before are still fixed.
    for (const [typed, meant] of [['divergance', 'divergence'], ['absorbtion', 'absorption'], ['resarch', 'research'], ['manipulaton', 'manipulation'], ['patince', 'patience']] as const) expect(speller.fix(typed, inSentence), typed).toBe(meant)
  })

  it('knows the shorthand of a trading note: never underlined; clear codes get their capitals, the rest stays as typed', () => {
    const asTyped = 'hh hl lh ll rel rels eq std dev ext div divs cum dd mdd wr pl mtg conf res goog meta ytd ai pc tv adhd asap'
    for (const word of asTyped.split(' ')) {
      expect(speller.check(word), word).toBe(true)
      expect(speller.fix(word, inSentence), word).toBeNull()
    }
    const codes = { nvda: 'NVDA', tsla: 'TSLA', aapl: 'AAPL', nyh: 'NYH', nyl: 'NYL', pdc: 'PDC', nyam: 'NYAM', dfr: 'DFR', tgif: 'TGIF', tlt: 'TLT' }
    for (const [typed, code] of Object.entries(codes)) {
      expect(speller.check(typed), typed).toBe(true)
      expect(fixAsTyped(`the ${typed}`, '', speller)?.fix, typed).toBe(code)
    }
    // A code is never the guess for a misspelled word.
    for (const typed of ['nvad', 'aaplle', 'ngmii']) for (const word of speller.suggest(typed)) expect(['NVDA', 'AAPL', 'ngmi']).not.toContain(word)
  })

  it('leaves a word with a bracket inside it whole', () => {
    for (const text of ['level(s)', 'setup(s)', 'firm(s)', 'account(s)', 'wait(ing)', 'displacment(s)', 'array[idx]']) {
      const inner = text.slice(0, -1)
      expect(fixAsTyped(`the ${inner}`, '', speller), text).toBeNull()
      expect(corrected(`the ${text} at 7400`), text).toBe(`the ${text} at 7400`)
      expect(misses(`the ${text} at 7400`), text).toEqual([])
    }
    // A word in brackets of its own is still a word.
    expect(corrected('the low (teh real one)')).toBe('the low (the real one)')
  })
})

describe('the user’s words', () => {
  it('are trimmed single words, without duplicates, capped', () => {
    expect(sanitizeUserWords(['  Kenzie ', 'kenzie', 'two words', '', 42, 'x'.repeat(60), '123', 'Smoove'])).toEqual(['Kenzie', 'Smoove'])
    expect(sanitizeUserWords('nope')).toEqual([])
    expect(sanitizeUserWords(Array.from({ length: MAX_USER_WORDS + 50 }, (_, i) => `word${i}`))).toHaveLength(MAX_USER_WORDS)
  })

  it('never hold control or invisible characters', () => {
    expect(sanitizeUserWords(['bad\u0000word', 'zero\u200bwidth', 'join\u200dme', 'bom\ufeffword', 'word\u2060joiner', 'tab\tword', 'Kenzie'])).toEqual(['Kenzie'])
  })
})
