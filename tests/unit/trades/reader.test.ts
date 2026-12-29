import { describe, expect, it } from 'vitest'
import { readEntry, readTokens, reconcile, type Field, type Provenance, type ReaderState, type Suggestion } from '@shared/trades/reader/read'
import { ACCOUNTS, CORPUS, GROUPS, SAMPLE_NOTE } from './corpus'
import { context, line, reading, NOW } from './harness'
import { defaultContext } from '@shared/trades/reader/read'
import { within } from '../pace'

const WITH_ACCOUNTS = { accounts: ACCOUNTS, groups: GROUPS }

/** Does a "never" entry match a line? It may be written with or without the confidence. */
const forbidden = (never: string, row: string): boolean => row.startsWith(never) || row.slice(row.indexOf(' ') + 1).startsWith(never)

describe('the corpus: what is read, and what never is', () => {
  for (const item of CORPUS) {
    it(item.name, () => {
      const rows = reading(item.text, context(item.ctx ?? {}))
      expect(rows).toEqual(item.expect)
      for (const never of item.never) for (const row of rows) expect(forbidden(never, row), `${item.name}: "${row}" must not be suggested (${never || 'nothing at all'})`).toBe(false)
    })
  }

  it('has at least 25 paragraphs, runs and single trades, and the sample day note first', () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(25)
    expect(CORPUS.filter((item) => item.expect.some((row) => row.includes(' kind:run'))).length).toBeGreaterThanOrEqual(8)
    expect(CORPUS[0]!.text).toBe(SAMPLE_NOTE)
  })

  it('keeps in the sample day note every trap its never lists rely on', () => {
    // Each never of R1 and R1b means something only while the words that could mislead are there:
    // a hoped-for weekday, "funded" about the future, a duration, a would-be sweep, a missed NWOG.
    const lower = SAMPLE_NOTE.toLowerCase()
    for (const words of ['hopefully thursday', 'they get funded', 'first 15 min', 'would wanna sweep', 'missed the nwog flush', 'missing the new week opening gap', 'rough feeling day', 'micros']) expect(lower, words).toContain(words)
    expect(lower.split('5 min fvg').length - 1).toBe(3)
    // Made-up words only: none of the swearing the other paragraphs are allowed.
    expect(lower).not.toMatch(/\b(shit\w*|fuck\w*|damn)\b/)
    for (const name of ['R1 the sample day note', 'R1b the sample day note, with his accounts and rules']) expect(CORPUS.find((item) => item.name === name)?.text, name).toBe(SAMPLE_NOTE)
  })
})

describe('never invents', () => {
  const all = CORPUS.map((item) => ({ item, result: readEntry(item.text, context(item.ctx ?? {})) }))

  it('every suggestion points at words that are in the text, in order, without overlap', () => {
    for (const { item, result } of all) {
      for (const suggestion of result.suggestions) {
        expect(suggestion.spans.length, `${item.name} ${suggestion.key}`).toBeGreaterThan(0)
        let end = 0
        for (const span of suggestion.spans) {
          expect(span.from, `${item.name} ${suggestion.key}`).toBeGreaterThanOrEqual(end)
          expect(span.to).toBeGreaterThan(span.from)
          expect(span.to).toBeLessThanOrEqual(item.text.length)
          expect(item.text.slice(span.from, span.to).trim()).toBe(item.text.slice(span.from, span.to))
          end = span.to
        }
      }
    }
  })

  it('every number in a suggestion is a number that was typed', () => {
    // A count typed as a word ("first two were losers") is typed all the same.
    const WORDS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' }
    // ... and so is an amount typed with "k" ("made 1.2k" is 1200).
    const thousands = (text: string): string => text.replace(/(\d+(?:\.\d+)?)k\b/gi, (_, figure: string) => String(Math.round(parseFloat(figure) * 1000)))
    const digits = (text: string): string => thousands(text).toLowerCase().replace(/[a-z]+/g, (word) => WORDS[word] ?? '').replace(/[^0-9]/g, '')
    for (const { item, result } of all) {
      for (const suggestion of result.suggestions) {
        if (/sum|counted/.test(suggestion.why)) continue
        const source = digits(suggestion.spans.map((span) => item.text.slice(span.from, span.to)).join(' '))
        const value = suggestion.value as Record<string, unknown> | number | string
        let typed: string | null = null
        if (['entryPrice', 'stopPrice', 'targetPrice', 'exitPrice'].includes(suggestion.field)) typed = String(Math.floor((value as number) / 100)).slice(-2)
        else if (suggestion.field === 'pnl') typed = String(Math.abs((value as { cents: number }).cents) / 100).replace('.', '')
        // "+.5r" is typed without its zero.
        else if (suggestion.field === 'r') typed = digits(String(Math.abs(value as number))).replace(/^0+(?=\d)/, '')
        else if (suggestion.field === 'contracts') typed = String((value as { count: number }).count)
        else if (suggestion.field === 'tradeCount') typed = String((value as { max: number }).max)
        else if (['winners', 'losers', 'breakevens'].includes(suggestion.field)) typed = String(value)
        if (typed !== null) expect(source.includes(typed), `${item.name}: ${suggestion.key} from «${source}»`).toBe(true)
      }
    }
  })

  it('never fills a setup, a direction or a price at high with a hedge before it in its clause', () => {
    // "think it was a silver bullet", "i think i went short around 6100", "prob a judas swing": offered at most.
    // A hedge that a closer follows ("idk either way i longed it") is about what came before.
    const HEDGE = [['think'], ['maybe'], ['prob'], ['probably'], ['pretty', 'sure'], ['kinda'], ['not', 'sure'], ['idk']]
    const CLOSERS = new Set(['either', 'regardless', 'anyway', 'anyways', 'whatever', 'but'])
    const FIELDS = new Set<Field>(['setup', 'direction', 'entryPrice', 'stopPrice', 'targetPrice', 'exitPrice'])
    for (const { item, result } of all) {
      const tokens = readTokens(item.text, context(item.ctx ?? {}))
      let cursor = 0
      const at = tokens.map((token) => {
        const from = item.text.indexOf(token.text, cursor)
        cursor = from + token.text.length
        return from
      })
      for (const suggestion of result.suggestions) {
        if (!FIELDS.has(suggestion.field) || suggestion.confidence !== 'high') continue
        const start = suggestion.spans[0]!.from
        const first = at.findIndex((from) => from >= start)
        if (first < 0) continue
        const clause = tokens[first]!.clause
        for (let i = first - 1; i >= 0 && tokens[i]!.clause === clause; i--) {
          const hedge = HEDGE.find((words) => words.every((word, offset) => tokens[i + offset]?.norm === word))
          if (!hedge) continue
          const after = tokens[i + hedge.length]
          expect(!!after && after.clause === clause && CLOSERS.has(after.norm), `${item.name}: ${suggestion.key} is filled after "${hedge.join(' ')}"`).toBe(true)
        }
      }
    }
  })

  it('reads nothing from nothing', () => {
    for (const text of ['', '   ', 'lol', 'ok', '🔥🔥', 'idk', '...', 'thanks', 'shit']) expect(readEntry(text, context()).suggestions, text).toEqual([])
  })

  it('is a pure function: the same words and context give the same reading', () => {
    for (const item of CORPUS) {
      const ctx = context(item.ctx ?? {})
      expect(readEntry(item.text, ctx)).toEqual(readEntry(item.text, ctx))
    }
  })

  it('keeps what it read when a line that says nothing is added', () => {
    for (const item of CORPUS) {
      const ctx = context(item.ctx ?? {})
      const before = readEntry(item.text, ctx).suggestions.map((suggestion) => suggestion.key)
      const after = readEntry(`${item.text}\nok thats it.`, ctx).suggestions.map((suggestion) => suggestion.key)
      expect(after, item.name).toEqual(before)
    }
  })
})

describe('figures that are not the trade', () => {
  const NUMERIC: Field[] = ['pnl', 'risk', 'r', 'resultPoints', 'stopDistance', 'entryPrice', 'stopPrice', 'targetPrice', 'exitPrice', 'contracts', 'entryTime', 'exitTime']
  const overlaps = (suggestion: Suggestion, from: number, to: number): boolean => suggestion.spans.some((span) => span.from < to && from < span.to)

  it('points behind a stop are what it cost, whatever small word stands between', () => {
    const points = (text: string): unknown[] => readEntry(text, context()).suggestions.filter(({ field }) => field === 'resultPoints').map(({ key }) => key)
    for (const text of ['long at 9:05, stopped for 8 points', 'short at 9:05, stopped out for about 8 points', 'long at 9:05, lost 8 points']) expect(points(text), text).toEqual(['resultPoints:-800:points'])
    for (const text of ['long at 9:05 for 8 points', 'stopped out, then long at 9:40 for 8 points']) expect(points(text), text).toEqual(['resultPoints:800:points'])
  })

  it('reads any beginning of a paragraph without throwing, and never points outside it', () => {
    for (const item of CORPUS) {
      const ctx = context(item.ctx ?? {})
      for (let length = 0; length <= item.text.length; length += 10) {
        const prefix = item.text.slice(0, length)
        const result = readEntry(prefix, ctx)
        for (const span of [...result.suggestions.flatMap((suggestion) => suggestion.spans), ...result.unplaced]) {
          expect(span.from, `${item.name} at ${length}`).toBeGreaterThanOrEqual(0)
          expect(span.to, `${item.name} at ${length}`).toBeLessThanOrEqual(prefix.length)
          expect(span.to).toBeGreaterThan(span.from)
        }
      }
    }
  })

  it('never reads an account size as money, points, a price or a size', () => {
    // "the 50k", "150k eval", "my 100k": a size of 25k and up, said as an account.
    const SIZE = /\b(?:the|my|a|an|on|new|both|this|that)\s+(\d{2,3})k\b|\b(\d{2,3})k\s+(?:eval|evals|account|accounts|pa|pas|funded|combine|challenge|xfa)\b/gi
    const check = (name: string, text: string, ctx = context(WITH_ACCOUNTS)): void => {
      const result = readEntry(text, ctx)
      for (const match of text.matchAll(SIZE)) {
        const figure = match[1] ?? match[2]!
        if (Number(figure) < 25) continue
        const from = match.index + match[0].indexOf(figure)
        const to = from + figure.length + 1
        for (const suggestion of result.suggestions) {
          if (!NUMERIC.includes(suggestion.field)) continue
          // The words of an amount may run up to the size ("made 2k on the 150k"); its value is never the size.
          const value = suggestion.value as { cents?: number; value?: number; count?: number } | number
          const number = typeof value === 'number' ? value : value.cents ?? value.value ?? value.count ?? 0
          const isSize = [Number(figure), Number(figure) * 100, Number(figure) * 1000, Number(figure) * 100000].includes(Math.abs(number))
          expect(isSize && overlaps(suggestion, from, to), `${name}: ${suggestion.key} from the account size "${figure}k" in "${text}"`).toBe(false)
          expect(suggestion.spans.some((span) => span.from >= from && span.to <= to), `${name}: ${suggestion.key} read from "${figure}k" alone`).toBe(false)
        }
      }
    }
    for (const item of CORPUS) check(item.name, item.text, context(item.ctx ?? {}))
    for (const size of ['25k', '50k', '100k', '150k', '250k']) {
      for (const text of [`long es 6100 on the ${size} +300`, `${size} eval, long nq 21480 stop 21460`, `made 500 on the ${size}`, `my ${size} account is close, short es 6130 stop 6136 tp 6110`, `2 cons on the ${size} eval and 1 on the ${size} pa`, `lost 2 points on es on my ${size}`, `passed the ${size} today, +420 on the last trade`]) {
        check('made up', text)
        const fields = readEntry(text, context(WITH_ACCOUNTS)).suggestions.filter((suggestion) => suggestion.field === 'pnl').map((suggestion) => (suggestion.value as { cents: number }).cents)
        for (const cents of fields) expect(Math.abs(cents), text).toBeLessThan(2500000)
      }
    }
  })

  it('never fills a figure from what would have, could have or might have happened', () => {
    // From the words to the end of their clause.
    const WISH = /\b(?:would have|would've|woulda|would of|could have|could've|coulda|could of|if i had|if i'd|if only i)\b[^,.;!?\n]*/gi
    const check = (name: string, text: string, ctx = context(WITH_ACCOUNTS)): void => {
      const result = readEntry(text, ctx)
      for (const clause of text.matchAll(WISH)) {
        // "... but took 1r": what did happen starts a clause of its own.
        const wished = clause[0].split(/\s(?:but|instead|so|then|and i|and it)\s/)[0]!
        for (const figure of wished.matchAll(/[+-]?\$?\d[\d,.]*[a-z]*/gi)) {
          const from = clause.index + figure.index
          const to = from + figure[0].length
          for (const suggestion of result.suggestions) {
            if (!NUMERIC.includes(suggestion.field) || suggestion.confidence !== 'high') continue
            expect(overlaps(suggestion, from, to), `${name}: ${suggestion.key} filled from "${figure[0]}" in "${clause[0]}"`).toBe(false)
          }
        }
      }
    }
    for (const item of CORPUS) check(item.name, item.text, context(item.ctx ?? {}))
    for (const wish of ['would have been', 'could have been', 'woulda been', 'coulda had', 'if i had held it was', "would've made"]) {
      for (const figure of ['5r', '+3r', '+$900', '$1,200', '40 points', '22 pts', '6130', '1.2k', '-2r']) {
        for (const text of [`long es 6100. ${wish} ${figure}`, `${wish} ${figure} but took 1r on the nq short`, `short nq 21650 stop 21670, ${wish} ${figure}, closed at breakeven`]) {
          check('made up', text)
          const keys = readEntry(text, context(WITH_ACCOUNTS)).suggestions.map((suggestion) => `${suggestion.confidence} ${suggestion.key}`)
          for (const never of ['high r:500', 'high r:300', 'high r:-200', 'high pnl:90000', 'high pnl:120000', 'high resultPoints:4000', 'high resultPoints:2200', 'high targetPrice:613000', 'high exitPrice:613000', 'high entryPrice:613000']) expect(keys, text).not.toContain(never)
        }
      }
    }
  })
})

describe('negation, regret, plans and hedges (after NegEx / ConText)', () => {
  const modality = (text: string, word: string): string => {
    const tokens = readTokens(text, context())
    const found = tokens.find((token) => token.norm === word || token.text === word)
    if (!found) throw new Error(`no "${word}" in "${text}": ${tokens.map((token) => token.norm).join(' ')}`)
    return found.modality
  }
  const cases: Array<[string, string, string]> = [
    ['didnt wait for the sweep', 'sweep', 'neg'],
    ['no fomo today and felt calm', 'fomo', 'neg'],
    ['no fomo today and felt calm', 'calm', 'fact'],
    ['the sweep never came', 'sweep', 'neg'],
    ['mss wasnt there', 'mss', 'neg'],
    ['took it without the mss', 'mss', 'neg'],
    ['didnt chase and waited for the mss', 'mss', 'fact'],
    ['should have waited for the mss', 'mss', 'cf'],
    ['shoulda waited for the mss', 'mss', 'cf'],
    ['should of waited for the mss', 'mss', 'cf'],
    ['shouldnt have chased it', 'chased', 'cfneg'],
    ['wish i hadnt moved my stop', 'moved', 'cfneg'],
    ['was gonna short the nwog', 'short', 'hyp'],
    ['wanted to long the sweep', 'sweep', 'hyp'],
    ['if price takes the pdh then i want to see a mss', 'pdh', 'hyp'],
    ['if price takes the pdh then i want to see a mss', 'mss', 'hyp'],
    ['next time wait for the mss, this time i just hopped in', 'mss', 'hyp'],
    ['next time wait for the mss, this time i just hopped in', 'hopped', 'fact'],
    ['almost revenge traded after', 'revenge', 'almost'],
    ['i think it was an ob', 'ob', 'hedge'],
    ['missed the flush into the nwog', 'nwog', 'missed'],
    ['my rule is to skip the opening 15 min but i was patient', 'skip', 'general'],
    ['my rule is to skip the opening 15 min but i was patient', 'patient', 'fact'],
    // A negated word inside a rule is the rule, not a thing he did not do.
    ['my rule is not to trade the open but i was patient', 'trade', 'general'],
    ['my rule is not to trade the open but i was patient', 'patient', 'fact'],
    ['lesson dont chase the first push wait for mss', 'mss', 'general'],
    ['not gonna lie the fvg was clean', 'fvg', 'fact'],
    ['no doubt the sweep was clean', 'sweep', 'fact'],
    ['waited for the sweep then took it', 'sweep', 'fact'],
    ['took the long bc the fvg held', 'fvg', 'fact'],
    ['it would wanna run lower and fill the 1 min fvg', 'fvg', 'hyp'],
    ['rather than waiting for a retest i took the fvg', 'waiting', 'neg'],
    ['so instead of waiting for a retest i took the fvg', 'waiting', 'neg'],
    ['so instead of waiting for a retest i took the fvg', 'retest', 'neg']
  ]
  for (const [text, word, expected] of cases) it(`"${text}": ${word} is ${expected}`, () => expect(modality(text, word)).toBe(expected))

  it('offers a rule he states with its "not" kept, and reads what he did after it', () => {
    const text = 'my rule is not to trade the open but i was patient'
    expect(readEntry(text, context()).suggestions.map((suggestion) => line(text, suggestion))).toEqual([
      'high mindset:patient «patient»',
      'medium newRule:not to trade the open «not to trade the open»'
    ])
  })
})

describe('ratings, other people, jokes and corrections', () => {
  /** What is filled ("direction:long") and what is only offered ("?direction:long"). */
  const keys = (text: string): string[] => readEntry(text, context()).suggestions.map((item) => `${item.confidence === 'high' ? '' : '?'}${item.key}`)
  const fills = (text: string): string[] => keys(text).filter((key) => !key.startsWith('?'))
  const TRADE = /^\??(?:direction|entryPrice|exitPrice|stopPrice|targetPrice|outcome|contracts|instrument|r|pnl|resultPoints|winners|losers|tradeCount|kind)\b/
  const trade = (text: string): string[] => keys(text).filter((key) => TRADE.test(key))
  const about = (text: string, field: string): string[] => keys(text).filter((key) => key.replace('?', '').startsWith(`${field}:`))

  it('a rating is no date, and a day he writes is one', () => {
    for (const text of ['conf 4/5 on that long at 7311', 'the setup was a 3/5, short 7326', 'execution 7/10, covered 7304', 'short 7326. 4/5', '9/10 day']) expect(about(text, 'date'), text).toEqual([])
    expect(about('on 11/5 i shorted 7326', 'date')).toEqual(['date:2026-11-05'])
    expect(about('11/24: long 7304 out 7311', 'date')).toEqual(['date:2026-11-24'])
    expect(about('forgot this one from 11/20, long 7304', 'date')).toEqual(['date:2026-11-20'])
  })
  it('a share of the size is no date and no size', () => {
    for (const text of ['short 7326, trimmed 2/3 at 7318', 'took 3/4 off at 7318', 'sold 1/2 at 7318, rest at 7321']) expect([...about(text, 'date'), ...about(text, 'contracts')], text).toEqual([])
    // Too long ago to be the day of what he logs, and nothing says it is one.
    expect(about('on 3/4 i shorted 7326', 'date')).toEqual([])
    expect(about('short 7326, 3/4 of it was luck', 'date')).toEqual([])
    // The year typed with it leaves no doubt.
    expect(about('on 9/14/2026 i shorted 7326', 'date')).toEqual(['date:2026-09-14'])
    expect(about('short 7326 on tues 11/24', 'date')).toEqual(['date:2026-11-24'])
  })
  it('a weekday is the day of the trade only where he puts it as one', () => {
    for (const text of ['monday me would hold that long', "tuesday's range was tiny, long 7304", 'long 7304, felt like a thursday scalp']) expect(about(text, 'date'), text).toEqual([])
    expect(about('monday: long 7304 out 7311', 'date')).toEqual(['date:2026-11-23'])
    expect(about('monday, short 7326 out 7319', 'date')).toEqual(['date:2026-11-23'])
    expect(about('the short from tuesday at 7326', 'date')).toEqual(['date:2026-11-24'])
    expect(about('tuesday short 7326 out 7319', 'date')).toEqual(['date:2026-11-24'])
    expect(about('forgot to log thursday: short 7326', 'date')).toEqual(['date:2026-11-26'])
  })
  it('nothing of someone else’s trade', () => {
    for (const text of ['my buddy shorted 7326 and lost 400', 'they longed 7304 out 7311', 'some guy in chat is short 3 mnq', 'my mentor was so nervous']) expect(keys(text), text).toEqual([])
    expect(fills('copied the discord short at 7326')).toContain('direction:short')
    expect(fills('dude i shorted 7326')).toContain('direction:short')
  })
  it('a tool’s call is no trade, and “took the signal” is his', () => {
    for (const text of ['the indicator had a long call at 7304', 'bot flashed short 7326, target 7311', 'the signal printed long and it won']) expect(trade(text), text).toEqual([])
    expect(fills('took the signal long 7304')).toEqual(expect.arrayContaining(['direction:long', 'entryPrice:730400']))
    expect(fills('indicator said long so i longed 7304')).toEqual(expect.arrayContaining(['direction:long', 'entryPrice:730400']))
  })
  it('“we” that trades is only offered, “we” that moves is the market', () => {
    for (const text of ['we shorted 7326', 'we took the long at 7304', 'we were short from 7326']) {
      expect(fills(text).filter((key) => TRADE.test(key)), text).toEqual([])
      expect(trade(text).length, text).toBeGreaterThan(0)
    }
    expect(fills('we swept the lows then i longed 7304')).toEqual(expect.arrayContaining(['confluence:sweep', 'direction:long', 'entryPrice:730400']))
    expect(trade('we ran straight through 7304')).toEqual([])
  })
  it('practice is no trade', () => {
    for (const text of ['sim: short 7326 out 7319', 'paper traded a long 7304 out 7311', 'on the demo i shorted 7326', 'replayed it and longed 7304']) expect(trade(text), text).toEqual([])
    expect(fills('good on paper but short 7326 out 7331')).toContain('direction:short')
    expect(fills('paper hands. short 7326 out 7325')).toContain('entryPrice:732600')
  })
  it('a goal, an earlier trade, a tally and a lost plot are no result', () => {
    for (const text of ['one more win and i pass', 'need a green day', 'after a loss i just sit', 'since the first loss i sized down', 'lost the plot', 'lost my patience', 'lost count', 'every long this week worked', 'shorts went 3 for 4 this week', 'scratch that', 'in from 7304, still on']) expect([...about(text, 'outcome'), ...about(text, 'losers'), ...about(text, 'winners'), ...about(text, 'tradeCount')], text).toEqual([])
    expect(about('took a loss on that one', 'outcome')).toEqual(['outcome:loss'])
    expect(about('scratched the long at 7304', 'outcome')).toEqual(['outcome:breakeven'])
    expect(about('after a loss i took a long 7304 out 7311 for a win', 'outcome')).toEqual(['outcome:win'])
  })
  it('“not gonna revenge” is no Revenge tag, and “not gonna lie” still says nothing', () => {
    for (const text of ['not gonna revenge this', 'not gonna chase it', 'im not gonna fomo into a long']) expect([...about(text, 'mistake'), ...about(text, 'mindset')], text).toEqual([])
    expect(fills('not gonna lie i chased that long')).toContain('mistake:chased')
    expect(fills('not gonna front i was scared')).toContain('mindset:fearful')
  })
  it('going for a few ticks is no chase, and a stop moved towards the price is no slip', () => {
    for (const text of ['chasing 4 ticks all morning', 'long 7304, moved my stop higher way early, out 7309', 'shorted 7319, moved my stop down to 7315']) expect(about(text, 'mistake'), text).toEqual([])
    for (const text of ['long 7304, moved my stop down, out 7297', 'moved my stop and paid for it']) expect(about(text, 'mistake'), text).toEqual(['mistake:moved-stop'])
    expect(about('chased 7319 like a clown', 'mistake')).toEqual(['mistake:chased'])
  })
  it('a structure of the other side he traded into is no reason for the trade', () => {
    for (const text of ['short 7304 into a 15m bullish fvg', '3 longs into the 1h bearish ob, all stopped']) expect(about(text, 'confluence'), text).toEqual([])
    expect(about('long 7304 off a 15m bullish fvg', 'confluence')).toEqual(['confluence:fvg'])
    expect(about('shorted into a 15m bearish fvg', 'confluence')).toEqual(['confluence:fvg'])
  })
  it('praise beside a loss, a stop or a pass says nothing, and is not turned round', () => {
    for (const text of ['10/10 discipline lol, stopped out 7302', 'so proud of that one, bought the top for a loss', 'so patient. shorted the low, full stop', 'amazing discipline again, revenge traded it']) expect(about(text, 'mindset').filter((key) => /disciplined|patient|proud|confident/.test(key)), text).toEqual([])
    expect(fills('calm and disciplined today')).toEqual(expect.arrayContaining(['mindset:calm', 'mindset:disciplined']))
    expect(fills('took the loss, stayed patient after')).toContain('mindset:patient@after')
  })
  it('a rating is never a state', () => {
    for (const text of ['confidence 1/5', 'confident? 2/10', '3/5 confidence on the short', 'conf maybe 3 outta 10', 'discipline 4/5']) expect(about(text, 'mindset'), text).toEqual([])
    expect(fills('felt confident on that one')).toContain('mindset:confident')
    expect(fills('confident today, 3/5 setup tho')).toContain('mindset:confident')
  })
  it('what follows “scratch that” or “typo” takes the place of what stood before it', () => {
    expect(fills('long 7304 stop 7298. scratch that, stop 7299')).toEqual(expect.arrayContaining(['entryPrice:730400', 'stopPrice:729900']))
    expect(fills('short 7326 out 7319, typo, out 7316')).toEqual(expect.arrayContaining(['entryPrice:732600', 'exitPrice:731600']))
    expect(fills('long 7304. wait no, short 7331 out 7325')).toEqual(expect.arrayContaining(['direction:short', 'entryPrice:733100', 'exitPrice:732500']))
    for (const text of ['long 7304 stop 7298. scratch that, stop 7299', 'short 7326 out 7319, typo, out 7316', 'long 7304. wait no, short 7331 out 7325']) expect(trade(text).filter((key) => /729800|731900|730400.*long|breakeven/.test(key)), text).toEqual([])
    // Not a correction: he goes on.
    expect(fills('scratched the first one, then short 7326 out 7319')).toContain('exitPrice:731900')
    expect(fills('sorry for the late log. short 7326 out 7319')).toEqual(expect.arrayContaining(['entryPrice:732600', 'exitPrice:731900']))
  })
  it('a line that only puts another right is no trade', () => {
    for (const text of ['wrong, stop was 7304.5 not 7340.5', 'sorry that one was mnq not mes', 'correction, 2 cons not 3', 'i meant long not short', 'exit was 7311 not 7317']) expect(trade(text), text).toEqual([])
    expect(fills('wrong side again, short 7304 out 7311')).toEqual(expect.arrayContaining(['direction:short', 'entryPrice:730400', 'exitPrice:731100']))
    expect(fills('took the long at 7304 not my best')).toEqual(expect.arrayContaining(['direction:long', 'entryPrice:730400']))
  })
  it('a question is no trade', () => {
    for (const text of ['did i short 7326 today?', 'was i long from 7304', 'should i short 7326 or wait', 'if i long 7304 where is my stop']) expect(fills(text).filter((key) => TRADE.test(key)), text).toEqual([])
    expect(fills('idk why i did it but i shorted 7326')).toContain('direction:short')
    expect(fills('if i remember right i shorted 7326')).toContain('entryPrice:732600')
  })
})

describe('his spelling', () => {
  const ctx = context()
  const fills = (text: string): string[] => readEntry(text, ctx).suggestions.filter((suggestion) => suggestion.confidence === 'high').map((suggestion) => suggestion.key)

  it('a slip in a word of his lists is that word, however rare, though autocorrect would never write it', () => {
    for (const [text, right] of [
      ['long 7304 out 7298, overiszed', 'long 7304 out 7298, oversized'],
      ['long 7304 out 7298, countertrned', 'long 7304 out 7298, countertrend'],
      ['long 7304 on the sellsdie sweep, out 7311', 'long 7304 on the sellside sweep, out 7311'],
      ['long 7304 off the ovenight low, out 7311', 'long 7304 off the overnight low, out 7311'],
      ['long 7304 out 7298, was tlted', 'long 7304 out 7298, was tilted']
    ] as const) {
      expect(fills(text), text).toEqual(fills(right))
      expect(fills(text).length, text).toBeGreaterThan(fills('long 7304 out 7298').length)
    }
    expect(fills('long 7304 out 7298, overiszed')).toContain('mistake:oversized')
  })

  it('a word without its last g is read with it', () => {
    for (const text of ['short 7326 out 7331, overtrading again', 'long 7304 out 7298, forcing trades', 'short 7326 out 7331, tilting', 'long 7304 out 7298, hesitating on the entry', 'long 7304 out 7298, revenge trading', 'took MES long 7304 waiting for the retest, out 7311']) {
      const said = text.replace(/ing\b/g, 'in')
      expect(said).not.toBe(text)
      expect(fills(said), said).toEqual(fills(text))
    }
    expect(fills('long 7304 out 7298, revenge tradin')).toContain('mistake:revenge')
    // A name one slip from a word of his lists ("marco", not macro) says nothing of the trade.
    expect(fills('long 7304 out 7298, marco was up too')).toEqual(fills('long 7304 out 7298, he was up too'))
  })
})

describe('without the word list', () => {
  it('still reads words typed correctly, and guesses at none', () => {
    const ctx = defaultContext(NOW, null)
    const text = 'long es 6104 stop 96 tp 30, 3 cons, closed it +450 on the eval'
    expect(readEntry(text, ctx).suggestions.map((suggestion) => line(text, suggestion))).toEqual(CORPUS.find((item) => item.name.startsWith('T2'))!.expect)
    const typo = 'tok a shrot on nq, liqudity sweeped'
    expect(readEntry(typo, ctx).suggestions.map((suggestion) => suggestion.key)).toEqual(['instrument:NQ', 'confluence:sweep', 'rule:sweep-first:followed'])
    expect(readTokens(typo, ctx).some((token) => token.fuzzy)).toBe(false)
  })
})

describe('reading again after an edit', () => {
  const ctx = context()
  const first = 'took a long on es at 6104 stop 6096, felt calm'
  const state = (patch: Partial<ReaderState> = {}): ReaderState => ({ dismissed: [], applied: [], ...patch })
  const keys = (list: Suggestion[]): string[] => list.map((suggestion) => suggestion.key)

  it('fills what it is sure of and offers the rest', () => {
    const result = reconcile(readEntry(first, ctx), state(), {})
    expect(keys(result.fill)).toEqual(['instrument:ES', 'direction:long', 'entryPrice:610400', 'stopPrice:609600', 'mindset:calm'])
    expect(result.ask).toEqual([])
  })

  it('keeps what was applied, with fresh spans, and adds only what is new', () => {
    const applied = keys(reconcile(readEntry(first, ctx), state(), {}).fill)
    const edited = `ok so ${first} and tp 6130. hit tp`
    const result = reconcile(readEntry(edited, ctx), state({ applied }), {})
    expect(keys(result.kept)).toEqual(applied)
    expect(keys(result.fill)).toEqual(['targetPrice:613000', 'outcome:win'])
    expect(result.withdraw).toEqual([])
    const direction = result.kept.find((suggestion) => suggestion.key === 'direction:long')!
    expect(edited.slice(direction.spans[0]!.from, direction.spans[0]!.to)).toBe('long')
  })

  it('never offers again what was dismissed, wherever the words move', () => {
    const result = reconcile(readEntry(`felt calm. ${first.replace(', felt calm', '')}`, ctx), state({ dismissed: ['mindset:calm'] }), {})
    expect(keys(result.fill)).not.toContain('mindset:calm')
    expect(keys(result.ask)).not.toContain('mindset:calm')
  })

  it('never touches a field set by hand', () => {
    const provenance: Partial<Record<Field, Provenance>> = { direction: 'hand', entryPrice: 'hand' }
    const result = reconcile(readEntry(first, ctx), state(), provenance)
    expect(keys(result.fill)).toEqual(['instrument:ES', 'stopPrice:609600', 'mindset:calm'])
  })

  it('takes a value back out when its words are gone, and reads the new ones', () => {
    const applied = keys(reconcile(readEntry(first, ctx), state(), {}).fill)
    const result = reconcile(readEntry(first.replace('long', 'short').replace(', felt calm', ''), ctx), state({ applied }), {})
    expect(result.withdraw.sort()).toEqual(['direction:long', 'mindset:calm'])
    expect(keys(result.fill)).toEqual(['direction:short'])
  })

  it('a choice between two is settled by picking one, or by dismissing both', () => {
    const text = 'up 300 on the micros'
    const reading = readEntry(text, ctx)
    expect(keys(reconcile(reading, state(), {}).ask)).toEqual(['instrument:MES|MNQ'])
    expect(keys(reconcile(reading, state({ applied: ['instrument:MNQ'] }), {}).ask)).toEqual([])
    expect(keys(reconcile(reading, state({ dismissed: ['instrument:MES', 'instrument:MNQ'] }), {}).ask)).toEqual([])
    expect(keys(reconcile(reading, state({ dismissed: ['instrument:MES|MNQ'] }), {}).ask)).toEqual([])
  })
})

describe('speed', () => {
  it('reads a 2,000-word dump at once', () => {
    const ctx = context()
    const text = Array.from({ length: 40 }, (_, i) => CORPUS[(i * 7) % CORPUS.length]!.text).join(' ')
    readEntry(text, ctx)
    const started = performance.now()
    const result = readEntry(text, ctx)
    const ms = performance.now() - started
    console.log(`[reader] ${text.split(/\s+/).length} words: ${ms.toFixed(1)} ms, ${result.suggestions.length} suggestions`)
    expect(ms).toBeLessThan(within(400))
  })
})
