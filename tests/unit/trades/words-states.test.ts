/**
 * What the reader takes from the way he says his state of mind, a mistake and what the market did:
 * one made-up sentence in his voice per rule, with what must be filled ("high"), what may only be
 * offered, and what must never be read. None of these sentences is his.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { MAX_ALIASES } from '@shared/trades/sanitize'
import { context, journalContext, reading } from './harness'

/** The lines of one kind, as "id «words»" for what is filled; an offered one keeps its "medium". */
const of = (kind: string, text: string, ctx = context()): string[] =>
  reading(text, ctx)
    .filter((row) => row.split(' ')[1]!.startsWith(`${kind}:`))
    .map((row) => row.replace(/^high /, '').replace(`${kind}:`, ''))
const states = (text: string): string[] => of('mindset', text)
const mistakes = (text: string): string[] => of('mistake', text)
const confluences = (text: string): string[] => of('confluence', text)

describe('states of mind, said his way', () => {
  it('doubt in himself and the lack of confidence are Hesitant', () => {
    expect(states('took the long at 7112 but wasnt confident was second guessing it. sold right away')).toEqual(['hesitant «wasnt confident … second guessing»'])
    expect(states('i had no confidence today')).toEqual(['hesitant «no confidence»'])
    expect(states('was not confident at all')).toEqual(['hesitant «not confident»'])
    expect(states('wasnt that confident tbh')).toEqual(['hesitant «wasnt that confident»'])
    expect(states('lost my confidence on the second one')).toEqual(['hesitant «lost my confidence»'])
    expect(states('kept doubting myself on the entry')).toEqual(['hesitant «doubting myself»'])
    expect(states('i was unsure and second guessing the whole way')).toEqual(['hesitant «unsure … second guessing»'])
    expect(states('my confidence was low on this one')).toEqual(['hesitant «confidence was low»'])
    expect(states('i was confident in the level')).toEqual(['confident «confident»'])
    // Wished for, not felt.
    expect(states('should have been confident there')).toEqual([])
    // A state he removed from his list is not brought back by the rule.
    const own = defaultJournalConfig()
    own.states = own.states.filter((item) => item.id !== 'hesitant')
    expect(of('mindset', 'i had no confidence today', journalContext(own))).toEqual([])
  })

  it('acting on impulse and adrenaline is Impulsive', () => {
    expect(states('shorted again at 7120 on impulse')).toEqual(['impulsive «on impulse»'])
    expect(states('got out from pure impulse and adrenaline rush at 7118.50')).toEqual(['impulsive «impulse … adrenaline rush»'])
    expect(states('i was impulsive on that one')).toEqual(['impulsive «impulsive»'])
    expect(states('trigger happy today, itchy all morning')).toEqual(['impulsive «trigger happy … itchy»'])
    // The market's impulse is not his.
    expect(states('big impulsive move down through the lows')).toEqual([])
    expect(states('price made an impulse leg up into the fvg')).toEqual([])
    expect(states('i saw the impulse and waited for the retrace')).toEqual([])
    expect(states('took an impulse entry at 7100')).toEqual(['impulsive «impulse»'])
    expect(mistakes('shorted again at 7120 on impulse')).toEqual([])
  })

  it('anger said as a noun is Angry', () => {
    expect(states('took it out of anger and frustration')).toEqual(['angry «anger»', 'frustrated «frustration»'])
    expect(states('pure rage after that stop, i was pissed')).toEqual(['angry «pissed»'])
    expect(states('shorted out of rage')).toEqual(['angry «rage»'])
    expect(states('price ran out of steam, no anger here')).toEqual([])
  })

  it('late and rushed for outside reasons is Impatient, where "rushed" already lived', () => {
    expect(states('got to the desk at 9:40 after waking up late and took the first thing i saw. rushed.')).toEqual(['impatient «waking up late … rushed»'])
    expect(states('overslept and got to the charts at 9:45')).toEqual(['impatient «overslept»'])
    expect(states('was late to the desk, rushed the first entry')).toEqual(['impatient «late to the desk … rushed»'])
    expect(states('price was rushing up so i waited')).toEqual([])
    expect(states('nq rushed through the highs')).toEqual([])
  })

  it('fear said as an event is Fearful', () => {
    expect(states('it pulled back a little and i got scared out')).toEqual(['fearful «scared out»'])
    expect(states('got shook out right before the move')).toEqual(['fearful@before «got shook out»'])
    expect(states('scared out of it at 7104')).toEqual(['fearful «scared out of it»'])
    expect(states('the market was scared after cpi')).toEqual([])
    expect(states('sellers got scared and covered')).toEqual([])
    expect(states('everyone was greedy up here')).toEqual([])
  })

  it('negation and other people stay right', () => {
    expect(states('wasnt scared at all on this one')).toEqual([])
    expect(states('no fomo today')).toEqual([])
    expect(states('i wasnt rushing for once')).toEqual([])
    expect(states('panic selling into the lows, i stayed calm')).toEqual(['calm «calm»'])
  })
})

describe('typos of a state word', () => {
  it('a word that is no word, one or two letters off a state word, is that state word', () => {
    expect(states('felt anxios and hesitent before the open')).toEqual(['anxious@before «anxios»', 'hesitant@before «hesitent»'])
    expect(states('shorted out of frustraton')).toEqual(['frustrated «frustraton»'])
    expect(states('pure adrenalin on that entry')).toEqual(['impulsive «adrenalin»'])
    expect(states('got out from impluse')).toEqual(['impulsive «impluse»'])
    expect(states('i was overconfdent on this one')).toEqual(['overconfident «overconfdent»'])
  })

  it('as close to other real words, it is the state word only where a feeling is named', () => {
    // "scard": scared, scar and card are as close. After "got" or "out of" it is his fear; elsewhere it is only offered.
    expect(states('got scard and closed it')).toEqual(['fearful «scard»'])
    expect(states('closed it out of scard and angr')).toEqual(['fearful «scard»', 'angry «angr»'])
    expect(states('i closed it scard')).toEqual(['medium fearful «scard»'])
    // "tird": tired, tied and bird are as close, and nothing says a feeling is named.
    expect(states('the tird one was a long')).toEqual([])
  })

  it('never turns a real word into a state, and reads no typo without the word list', () => {
    expect(states('i was eager to get in')).toEqual([])
    expect(states('the clam before the open')).toEqual([])
    expect(states('made a mad dash for the highs')).toEqual([])
    expect(of('mindset', 'felt anxios before the open', context({ speller: null }))).toEqual([])
  })
})

describe('mistakes', () => {
  it('revenge, however it is said', () => {
    expect(mistakes('took it out of revenge at 7104')).toEqual(['revenge «revenge»'])
    expect(mistakes('total revenge trade')).toEqual(['revenge «revenge trade»'])
    expect(mistakes('sized up to make it all back')).toContain('revenge «make it all back»')
    expect(mistakes('no revenge today, walked away')).toEqual([])
  })

  it('the market chasing a level is not his chase', () => {
    expect(mistakes('i knew price was chasing the 10am highs so i held')).toEqual([])
    expect(mistakes('price was chasing the london lows')).toEqual([])
    expect(mistakes('chased the entry at 7100')).toEqual(['chased «chased»'])
    expect(mistakes('i chased it')).toEqual(['chased «chased it»'])
  })
})

describe('what the market did, in his words', () => {
  it('a chart in front of the fvg belongs to it, one of the journal\'s timeframes or not', () => {
    expect(confluences('long off a 45s fvg')).toEqual(['fvg «45s fvg»'])
    expect(confluences('tapped the 5m fvg and went')).toEqual(['fvg@5m «5m fvg»'])
  })

  it('equal highs and lows, one or many, typed fast', () => {
    expect(confluences('took profit at the eqaul highs')).toEqual(['eqh «eqaul highs»'])
    expect(confluences('we held above that equal high so i stayed in')).toEqual(['eqh «equal high»'])
    expect(confluences('target was the eqaul lows')).toEqual(['eql «eqaul lows»'])
  })

  it('the high or low of a clock hour or a session is a level', () => {
    expect(confluences('we were going for the 10am highs')).toEqual(['session-hl «10am highs»'])
    expect(confluences('target was the 8:30 low')).toEqual(['session-hl «8:30 low»'])
    expect(confluences('the ny lows held all morning')).toEqual(['session-hl «ny lows»'])
    // A time of the trade stays a time.
    expect(confluences('entered at 9:42 high conviction')).toEqual([])
    expect(confluences('out at 9:52 highs were taken')).toEqual(['sweep «highs were taken»'])
    expect(reading('long at 9:42 at 7091.50').some((row) => row.includes('entryTime:09:42'))).toBe(true)
  })

  it('sweep, displacement and their spellings', () => {
    expect(confluences('liqudity sweep then displacment up')).toEqual(['sweep «liqudity sweep»', 'displacement «displacment»'])
    expect(confluences('got out after the sweep at 7105.00')).toEqual(['sweep «sweep»'])
    // Looked for, and the "but" says it did not come.
    expect(confluences('got out at the highs, expected a sweep but it kept going')).toEqual([])
    expect(confluences('was expecting a sweep of the lows but we just ran')).toEqual([])
    expect(confluences('anticipated the sweep and it came, long off the fvg')).toEqual(['sweep «sweep»', 'fvg «fvg»'])
    expect(confluences('anticipated a sweep of the lows but we just ran, longed anyway')).toEqual([])
  })

  it('a sweep only looked for answers no rule either: "Liquidity swept first" is not followed by "expected a sweep but"', () => {
    const rules = (text: string): string[] => of('rule', text)
    expect(rules('got out at the highs, expected a sweep but it kept going').filter((row) => row.includes('followed'))).toEqual([])
    expect(rules('anticipated a sweep of the lows but we just ran, longed anyway').filter((row) => row.includes('followed'))).toEqual([])
    // Swept, and said so: followed.
    expect(rules('anticipated the sweep and it came, long off the fvg').some((row) => row.includes('followed'))).toBe(true)
  })
})

describe('the lists', () => {
  it('no built-in item holds more spellings than a stored journal keeps', () => {
    const config = defaultJournalConfig()
    for (const item of [...config.setups, ...config.confluences, ...config.states, ...config.mistakes]) {
      expect(item.aliases.length, item.id).toBeLessThanOrEqual(MAX_ALIASES)
      expect((item.strong ?? []).length, item.id).toBeLessThanOrEqual(MAX_ALIASES)
      for (const strong of item.strong ?? []) expect([item.name.toLowerCase(), ...item.aliases], `${item.id}: ${strong}`).toContain(strong)
    }
  })

  it('no spelling belongs to two states, or to a state and a mistake', () => {
    const config = defaultJournalConfig()
    const seen = new Map<string, string>()
    for (const item of [...config.states, ...config.mistakes]) {
      for (const alias of [item.name.toLowerCase(), ...item.aliases]) {
        expect(seen.get(alias), `${alias}: ${seen.get(alias)} and ${item.id}`).toBeUndefined()
        seen.set(alias, item.id)
      }
    }
  })
})
