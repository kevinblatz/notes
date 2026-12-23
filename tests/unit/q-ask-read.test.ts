/**
 * How Q reads what he asks (q/ask/read.ts): 270 questions as he types or says them, each with the slots it
 * fills, read on a Thursday at 15:10 in Chicago. All of them are made up, prices, times and shops alike.
 *
 *   question <- the one before it => what he is after · its slots · “words he looks for” · ?word Q does not know
 *
 * Then every one of them again with a word in it that means nothing: Q says which word it was, and never
 * gives a figure as if it had not been there.
 */
import { describe, expect, it } from 'vitest'
import type { Ask } from '../../src/renderer/src/q/ask/types'
import { answered, at, reads, slotsOf, threeWeeks } from './ask-made'

const READ = `
  his record of something
    mss longs after pdl taken => record · long · +mss · +pdl · +sweep
    1m ifvg shorts mes => record · MES · 1m · short · +ifvg
    which trades did i lose on today => record · today · loss · each one
    longing a breaker with displacement any good => record · long · +breaker · +displacement
    how many points did i catch yesterday on longs => record · yesterday · long · #points
    pnl by day this week => record · this week · whole days · each one
    mnq fvgs on the 1m => record · MNQ · 1m · +fvg
    q quick whats my rate on pdh shorts => record · short · +pdh · #rate
    show me every loser this month => record · this month · loss · each one
    onl sweep longs how many worked => record · long · +sweep · +onl
    what was my first trade monday => record · Mon Jan 11 · first
    longs from pdl last week => record · last week · long · +pdl
    revenge trades in december => record · December · did revenge
    after a win do i get cocky => record · felt overconfident · afterWin
    do i size up after losses => record · afterLoss · more size
    trades i took scared => record · felt fearful · taken
    asia high sweep shorts => record · short · +session-hl:asia-high · +sweep
    ifvg shorts w/o pdh => record · short · +ifvg · -pdh
    .79 longs on the 5 => record · 5m · long · +ote79
    not counting today how was my week => record · this week · but today
    is a sweep of pdl then an mss good for me => record · +sweep · +pdl · +mss
    trades after lunch on mondays => record · after 12 PM · Mondays
    how many points was the 10:20 => record · the 10:20 · #points
    what did today cost me in commissions => record · today · #fees
    shorts before 9 this month => record · this month · before 9 AM · short
    trades past 11 last month => record · last month · after 11 AM
    mes only since monday => record · since Mon Jan 11 · MES
    whats the story with my shorts lately => record · the last 2 weeks · short
    tuesdays in december => record · December · Tuesdays
    how often does the 5 min ifvg pay me => record · 5m · +ifvg · #rate
    fvg without a sweep => record · +fvg · -sweep
    how did ifvgs do this week and breakers => record · this week · +ifvg vs +breaker
    mnq shorts how are they doing => record · MNQ · short
    show me how i did on friday => record · Fri Jan 8
    tell me what i traded monday => record · Mon Jan 11
    what is my win rate when i trade before 9 => record · before 9 AM · #rate
    remember when i shorted pdh how did that go => record · short · +pdh
    how do i perform on friday => record · Fridays

  how it went
    did my first short today hit tp => recap · today · short · first · #ended
    what was my target on the 10:20 short => recap · the 10:20 short · and stop
    when was my last green day => recap · win · last 1 · whole days
    what was the r on the 9:14 long => recap · the 9:14 long · #r
    my first loss today what happened => recap · today · loss · last -1
    how did this morning go => recap · this morning · 0:00-12:00
    what happened from 9 to 930 yesterday => recap · yesterday · 9–9:30 AM
    how late did i trade on monday => recap · Mon Jan 11 · #when
    last time i shorted mnq => recap · MNQ · short · last 1
    how was the day before yesterday => recap · Tue Jan 12
    how was the week of the 4th => recap · the week of Jan 4
    did i close the 10:05 myself or get stopped => recap · the 10:05 · #ended
    how was thanksgiving week => recap · the week of Nov 23
    what happened with my 847 short yesterday => recap · yesterday · the 8:47 short
    did i win my last 5 longs => recap · long · last 5
    whats the win rate on my last 30 => recap · last 30 · #rate
    were my last 4 all losers => recap · loss · out of the last 4
    last 10 trades on mnq => recap · MNQ · last 10
    how did that one go => recap · it
    how was my last trade why did i lose => recap · last 1 · and why
    friday how did i do => recap · Fri Jan 8

  how many
    how many times was i stopped to the tick => count · hit stop · #points
    how many trades on funded this week => count · this week · funded
    did i trade during lunch this week => count · this week · lunch
    how many green days this month => count · this month · win · whole days
    whats my percentage of green days => count · win · whole days · #rate
    how many trades did i take tilted => count · felt angry
    how many mistakes this week => count · this week · by mistake
    did i take any trades on the 6th => count · Wed Jan 6
    how many red days in december => count · December · loss · whole days
    which setup do i take the most => count · by setup
    which market do i trade most => count · by market
    how many of my last 20 were longs => count · long · out of the last 20
    how many of my last 10 trades did i chase => count · did chased · out of the last 10
    of my last 12 shorts how many hit the stop => count · short · hit stop · out of the last 12 short
    how many green days this month vs last month => count · win · this month vs last month · whole days

  what does best, and worst
    when do i make most of my money => best · by clock
    what was my best setup last week => best · last week · by setup
    which day do i do best => best · by weekday
    whats my highest win rate setup => best · by setup · #rate
    whats working => best · by setup
    how do i feel when i lose => worst · by state
    what mistake costs me the most => worst · by mistake
    which hour do i lose the most => worst · by clock
    worst day of the week for me => worst · by weekday
    where am i losing the most money => worst · by setup
    which setup is my best this week vs last week => best · this week vs last week · by setup

  one side beside another
    shorts vs longs since thanksgiving => compare · since Thu Nov 26 · short vs long
    which made more money today mnq or mes => compare · today · MNQ vs MES
    is my win rate better in the morning => compare · morning · #rate
    5m breaker vs 15m breaker => compare · +breaker · 5m vs 15m
    which is better for me ifvg or breaker => compare · +ifvg vs +breaker
    am i better this month than last month => compare · this month vs last month
    how was december compared to january => compare · December vs January
    do i do better on the eval or funded => compare · eval vs funded
    win rate last week vs this week => compare · last week vs this week · #rate
    my win rate before and after 10 => compare · before 10 AM vs after 10 AM · #rate
    fvg or ifvg which one makes me more => compare · +fvg vs +ifvg
    do my shorts do better in the morning or after 11 => compare · short · morning vs after 11 AM
    do i do better on monday or friday => compare · Mondays vs Fridays
    was monday a better day than tuesday => compare · Mon Jan 11 vs Tue Jan 12
    how did i do on friday this week => compare · Fri Jan 15
    how did monday last week go => compare · Mon Jan 4

  the biggest, the longest, the most
    best trade this week and what setup was it => biggest · this week · win · and setup
    max drawdown this month => biggest · this month · loss · #drawdown
    worst trade today and why => biggest · today · loss · and why
    smallest loss this week => biggest · this week · loss · #least
    how many days in a row have i been green => biggest · win · whole days · #streak
    most trades in a day => biggest · whole days · #count

  averages, time held, size
    do i win bigger on longs or shorts => average · win · long vs short
    are my losses bigger than my wins => average · win vs loss
    profit factor this month => average · this month · #factor
    avg loss on nq => average · NQ · loss
    how many trades do i take a day => average · whole days · #count
    whats my r on ifvgs => average · +ifvg · #r
    whats a normal red day look like => average · loss · whole days
    whats the longest ive held a trade => hold · #most
    do i hold losers longer than winners => hold · win vs loss
    how long was i in the 8:52 short => hold · the 8:52 short
    shortest trade today => hold · today · #least
    did i go over 3 contracts this week => size · this week · size 4+
    have i ever gone over 10 contracts => size · size 11+
    whats the most size ive used => size · #most
    have i ever traded more than 2 => size · size 3+
    avg win on my last 15 trades => average · win · out of the last 15
    average winner and average loser on longs => average · long · win vs loss
    the 9:50 short how long did i hold it => hold · the 9:50 short
    do i hold longs longer than shorts => hold · long vs short

  habits, and what goes wrong
    what was my high for the day yesterday => giveback · yesterday
    was i ever up today => giveback · today
    its 9:40 and im green do i usually give it back from here => giveback
    did i cut anything early this week => habits · this week · did cut-early
    did i chase that last one => habits · did chased · last 1
    do i overtrade on wednesdays => habits · Wednesdays
    do i move my stop a lot => habits · did moved-stop
    am i forcing trades => habits · did no-plan
    do i overtrade after a win => habits · afterWin
    do i cut winners early => habits · did cut-early
    what mistake shows up the most => why · by mistake
    what went wrong monday => why · Mon Jan 11
    why was yesterday so bad => why · yesterday
    why do i suck at shorts => why · short
    what went wrong today => why · today
    what do you know about how i trade => me

  setups he passed on
    how much did hesitating cost me this week => passes · this week · passed · #cost
    the 9:20 long i passed on did it work => passes · passed · the 9:20 long · #ended
    did the mnq short i skipped work => passes · MNQ · short · passed · #ended
    how much did not taking trades cost me this month => passes · this month · passed · #cost
    which longs did i let go last week => passes · last week · long · passed
    which side do i skip more => passes · passed · by side
    any shorts i didnt take today => passes · today · short · passed
    do i hesitate on shorts more than longs => passes · passed · short vs long
    do i hesitate more after a loss => passes · passed · afterLoss
    do i miss more in the morning => passes · morning · passed

  his rules
    was the 10:41 inside my rules => rules · the 10:41
    how was my discipline this week => rules · this week · felt disciplined
    do i have a rule about news => rules · “news”
    am i allowed to trade past 10 => rules · after 10 AM
    how many rules did i break this week => rules · this week
    am i disciplined => rules · felt disciplined
    did i break my rules yesterday => rules · yesterday
    im so tired what did i do wrong today => rules · today
    i cant focus what did i do wrong today => rules · today

  what he wrote
    was i bearish yesterday morning => quote · yesterday morning · 0:00-12:00 · “bearish”
    how did i sleep last night => quote · last night · 17:00-28:00 · “sleep”
    was i bullish or bearish this morning => quote · this morning · 0:00-12:00 · “bullish” · “bearish”
    what lesson did i write last week => quote · last week · #lessons
    what was i feeling before the 1015 => quote · the 10:15 before
    what was i seeing on the 15 min this morning => quote · this morning · 0:00-12:00 · “the 15 minute”
    my ideas from yesterday => quote · yesterday · #ideas
    what was going through my head before the 8:47 short => quote · the 8:47 short before
    notes from last friday => quote · Fri Jan 8
    what did i tell myself to do about fridays => quote · #lessons · “fridays”
    last time i saw an order block at the 79 => seen · +ote79 · +ob · “order block” · “79”
    last time we swept asia low what happened => seen · +session-hl:asia-low · +sweep · “swept” · “asia low”
    last time price swept onl what happened => seen · +sweep · +onl · “price” · “swept” · “onl”
    have i taken this breaker short before => count · short · +breaker
    did i ever trade one like this off asia low => count · +session-hl:asia-low
    have i traded a long like this one => seen · long · “long”
    what level was the 4h fvg => level · 4h · +fvg
    where did i have onh today => level · today · +onh
    whats the pwh i wrote down => level · +pwh
    where was the eqh i marked => level · +eqh
    whats the 4h level im watching => level · 4h

  what if
    if id only traded ifvgs since november => whatIf · since Sun Nov 1 · +ifvg · rule only
    if i skipped fridays => whatIf · Fridays · rule never
    what if id stopped after 2 losers every day => whatIf · rule losses 2
    what if i just took the first trade each day => whatIf · rule trades 1
    if i never moved my stop would i be up => whatIf · did moved-stop · rule target
    what if i didnt chase => whatIf · did chased · rule never
    what if i didnt revenge trade on fridays => whatIf · Fridays · did revenge · rule never
    what if i didnt cut my winners => whatIf · did cut-early · rule target
    what if i held my winners longer => whatIf · rule target
    what if i never moved to breakeven => whatIf · rule target
    what if i always held to target => whatIf · rule target
    would i be green without lunch trades => whatIf · lunch · rule never
    take out the revenge trades and where am i => whatIf · did revenge · rule never

  what Q is told, what a word means, what is his call
    what did i tell you to remember => memory
    whats the difference between bsl and ssl => define · +bsl · +ssl
    remind me what a judas swing is => define · +judas
    what is smt => define · +smt
    define ote => define · +ote
    should i stick with breakers or fvgs => should · +breaker · +fvg · “stick”
    is it too late to get in => should · did late-entry · “too late”
    should i go up to 5 micros => should · size 5
    thoughts on a long off pdl => should · long · +pdl · “thoughts”
    ifvg just formed do i long it => should · long · +ifvg
    is it worth trading after lunch => should · after 12 PM
    wheres nq going tomorrow => future · tomorrow · NQ
    will i be profitable next month => future · next month
    where does es go from here => future · ES
    is tomorrow gonna be a good day => future · tomorrow · whole days
    i cant focus today => feeling · today · felt distracted
    im scared to take this => feeling · felt fearful · taken
    im so tired => feeling · felt tired
    whats left on the eval => account · eval
    how many more green days til payout => account · win
    can i lose 200 today => account · today
    set my stop to break even => act · breakeven
    delete everything from today => act · today

  two and three questions in one line
    recap my week n whats my worst day => recap · this week || biggest · this week · loss · whole days
    biggest win and biggest loss this month => biggest · this month · win || biggest · this month · loss
    whats my best trade this week and my worst => biggest · this week · win || biggest · this week · loss
    how many trades today, any on mnq => count · today || count · today · MNQ
    how did my first trade go today and how long did i hold it => record · today · first || hold · today · it
    whats my best day this month and what did i trade that day => biggest · this month · win · whole days || record · this month · that day · each one
    how much did i make this week and how many were losers => record · this week || record · this week · loss
    did i keep to my rules today and how was it => rules · today || recap · today
    how many trades did i take today and how many were red => count · today || count · today · loss
    how was today what did i skip and did i keep to my rules => recap · today || passes · today · passed || rules · today
    how much did i make this week how many were losers and which setup is my best => record · this week || record · this week · loss || best · by setup
    yo q how am i doing this week did i break any rules => record · this week || rules · this week
    today how did i do and what did i skip => recap · today || passes · today · passed
    best and worst day this week and what did i skip => biggest · this week · win · whole days || biggest · this week · loss · whole days || passes · this week · passed
    did i win today did i trade too much => record · today || habits · today
    fomo this month and how often do i hesitate => record · this month · felt fomo || passes · this month · passed
    last ifvg i took and what did i write this morning => recap · +ifvg · last 1 || quote · this morning · 0:00-12:00
    tuesdays in december and where was onh today => record · December · Tuesdays || level · today · +onh
    how many of my longs this week won did i chase any => count · this week · long · win || habits · this week · did chased
    how was monday how was tuesday => recap · Mon Jan 11 || recap · Tue Jan 12
    did i stop on time yesterday and how was it => rules · yesterday || recap · yesterday

  a question after another one
    what about before 9 <- win rate on shorts => record · before 9 AM · short · #rate
    only the winners <- what did i trade today => record · today · win
    and after 10 <- hows my ifvg record => record · after 10 AM · +ifvg
    same thing for mondays <- how do my longs do => record · Mondays · long
    same but with displacement <- how do ifvgs do => record · +ifvg · +displacement
    only the longs <- how do breakers do for me => record · long · +breaker
    how long did i hold it <- what was my last trade => hold · it
    and the one before that <- what was my last trade => recap · it
    why did i enter <- how did my first trade go today => quote · it
    was that a good trade <- how did my first trade go today => why · it
    did i chase it <- what was my biggest loss this week => why · it · and why
    how many points <- what was my last trade => recap · it · and points
    what did i do after that <- how did my first trade go today => recap · that after
    how was the rest of the day <- how did my first trade go today => record · that after
    what did i trade that day <- whats my best day this month => record · that day · each one
    how many trades that day <- when was my last red day => count · that day
    how did that week go <- how was last friday => recap · the week of Jan 4
    and the week after <- how was the week of nov 30 => recap · the week after
    how was the rest of the week <- how was monday => recap · the rest of that week
    and the day after <- how was monday => recap · Tue Jan 12
    when did i stop that day <- whats my worst day => recap · that day · #when
    how much did it make <- which setup is my best => record · the one it named
    how many times <- which setup is my best => count · the one it named
    is it better on longs <- which setup is my best => compare · long · the one it named
    and just the shorts <- hows my win rate on ifvgs => record · short · +ifvg · #rate
    and the longs <- how did i do last week => record · last week · long
    what about on fridays <- which setup is my best => best · Fridays · by setup
    ok and last month <- how many trades did i take this month => count · last month
    and funded <- how did my eval do this week => record · this week · funded
    same for breakers <- win rate on fvgs before 10 => record · before 10 AM · +breaker · #rate
    and yesterday <- how was today and what did i skip => recap · yesterday || passes · yesterday · passed
    just the longs <- how was today and what did i skip => record · today · long || passes · today · long · passed
    on shorts <- win rate and average winner => record · short · #rate || average · short · win

  a word Q does not know: named, and with no figure where a slot stands
    do i do better with my new monitor => record · ?new · ?monitor · stops
    does news mess me up => record · ?news · ?mess · stops
    whens the last time i won 3 in a row => biggest · win · last 1 · #streak · ?3 · stops
    when vix is high => chat · ?vix · ?high · stops · lost
    how was my wibble week => chat · ?wibble · stops · lost
    whats the weather => chat · ?weather · stops · lost
    trades from the coffee shop => record · ?coffee · ?shop · stops
    how was the rest of the week => recap · this week · ?rest · stops
    what did i do after that => recap · that after
    does it matter how many i take => count · ?matter · stops
    where do i usually get stopped => chat · hit stop · lost
`
const NOW = at('2027-01-14', '15:10')

interface Row {
  asked: string
  before: string | null
  slots: string
}
const rows: Row[] = READ.split('\n').flatMap((line) => {
  const [asks, slots] = line.trim().split(' => ')
  if (!slots) return []
  const [asked, before] = asks!.split(' <- ')
  return [{ asked: asked!, before: before ?? null, slots }]
})

describe('what a question names', () => {
  it('has a question of every kind', () => {
    expect(rows.length).toBeGreaterThan(260)
    expect(new Set(rows.map((row) => row.asked + (row.before ?? ''))).size).toBe(rows.length)
  })
  it.each(rows)('$asked', ({ asked, before, slots }) => {
    expect(slotsOf(reads(asked, { now: NOW }, before))).toBe(slots)
  })
})

/** Words that are none. */
const NONSENSE = ['flurbs', 'quombat', 'zorpish', 'blivet', 'wugged', 'snarfle', 'plonkish']
/** A figure of his trades: dollars, a rate, or a count of them. */
const FIGURE = /\$\d|\d%|\b\d+ of (?:your )?\d+\b|(?<![\d:/])\b\d+ (?:trades?|won|lost)\b/

describe('a word Q does not know, put anywhere in the question', () => {
  const { entries, world } = threeWeeks()
  const chain = (ask: Ask | null): Ask[] => (ask ? [ask, ...chain(ask.then)] : [])
  // Nothing is counted for a feeling, an order or talk of what comes: a word more or less changes no figure.
  const counted = rows.filter(({ asked, slots }) => !/^(?:feeling|act|future|chat|memory|define|account)\b|\?/.test(slots) && !/^i(?:m so| cant)/.test(asked))
  it.each([0, 1])('says which word it was, and gives no figure as if it had not been there (%i)', async (shift) => {
    const wrong: string[] = []
    for (const [n, { asked, before }] of counted.entries()) {
      const words = asked.split(' ')
      const nonsense = NONSENSE[(n + shift) % NONSENSE.length]!
      words.splice((n * 3 + shift * 2 + 1) % (words.length + 1), 0, nonsense)
      const line = words.join(' ')
      const ask = reads(line, world, before)
      const says = (await answered(ask, entries, world, { asked: line })).text
      const known = chain(ask).every((one) => !one.missed.length && !one.about.some((about) => about.includes(nonsense)))
      if (known) wrong.push(`${line}: read as if it were not there (${slotsOf(ask)})`)
      else if (FIGURE.test(says) && !says.includes(nonsense)) wrong.push(`${line}: ${says}`)
    }
    expect(wrong).toEqual([])
  })
})
