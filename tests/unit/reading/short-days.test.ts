/**
 * Days of a few lines, and all that Q is to tell of each: what was taken, what was let go, when, why, how far it ran and how it
 * ended. Every group is a kind of line that was once told wrong, with the lines beside it that look the same and mean something else.
 */
import { describe, it } from 'vitest'
import { says } from './as-told'

describe('short days, as Q tells them', () => {
  describe('a setup by its name, and what became of it', () => {
    it.each([
      ['pdl long at 9:42\ntoo late', 'missed long 9:42: away'],
      ['london low long at 9:42\nwent 40 without me', 'missed long 9:42: ran 40'],
      ['gap long at 9:42\nwent 40 without me', 'missed long 9:42: ran 40'],
      ['pdh sweep short at 9:42\ncouldnt click', 'missed short 9:42: froze'],
      ['pdh sweep short at 9:42\ngot there late', 'missed short 9:42: away'],
      ['pdh sweep short at 9:42\nalready gone when i looked', 'missed short 9:42'],
      ['pdh sweep short at 9:42\nwatched the whole thing', 'missed short 9:42'],
      ['pdh sweep short at 9:42\nby the time i saw it it was gone', 'missed short 9:42'],
      ['breaker long at 9:42\ncouldnt pull the trigger', 'missed long 9:42: froze'],
      ['pdh sweep short at 9:42. went 40 points without me', 'missed short 9:42: ran 40'],
      ['pdh sweep short at 9:42\nwent without me', 'missed short 9:42'],
      ['nice pdh sweep short at 9:42\nwent without me', 'missed short 9:42'],
      ['the pdh sweep short at 9:42\nwent without me', 'missed short 9:42'],
      ['5m gap long at 5012\nran without me', 'missed long'],
      ['pdl long at 5012\nleft without me', 'missed long'],
      ['missed the 9:42 long\npdh sweep short at 10:05\nwent without me', 'missed long 9:42 | missed short 10:05'],
      ['took the 9:42 long, +12\npdh sweep short at 10:05\ntoo late', 'taken long 9:42: win | missed short 10:05: away'],
      ['pdh sweep short at 9:42\nwent 40 without me\npdl long at 10:20\ngot in late, +6', 'missed short 9:42: ran 40 | taken long 10:20: win'],
      ['pdh short 9:50\nwatched it go', 'missed short 9:50'],
      ['london high short 9:47\nplatform lagged, dropped 35', 'missed short 9:47: away, ran 35'],
      ['gap long 9:36\n40 points\nwasnt ready', 'missed long 9:36: away, ran 40'],
      ['gap long 9:36\nplatform froze', 'missed long 9:36: away'],
      ['asia low long 9:36. ran 40 without me', 'missed long 9:36: ran 40'],
      ['9:36 gap long. ran 40 without me. was at the store', 'missed long 9:36: ?away, ran 40'],
      ['pdh short 9:50 was at the store', 'missed short 9:50: ?away'],
      ['missed two. pdh short 9:50 and gap long 10:15', 'missed short 9:50 | missed long 10:15'],
      ['passed on two. pdh short 9:50 and gap long 10:15, both worked', 'missed short 9:50 | missed long 10:15'],
      ['judas short 9:35, watched', 'missed short 9:35'],
      ['asia high sweep short at 9:42. buddy took it', 'nothing'],
      ['judas short at 9:35\nas always', 'nothing'],
      ['9:41 pdl long +12\n10:05 gap long watched it\n10:30 pdh short froze', 'taken long 9:41: win | missed long 10:05 | missed short 10:30: froze'],
      ['9:41 pdl long +12\n10:05 gap long, ran 30 without me', 'taken long 9:41: win | missed long 10:05: ran 30'],
      ['pdh short 9:50 +10', 'taken short 9:50: win'],
      ['took pdh short 9:50 +10', 'taken short 9:50: win'],
      ['order block long 9:42 +9\norder block short 10:10 no fill', 'taken long 9:42: win | missed short 10:10: noFill'],
      ['9:42 long +12\n10:05 gap -5', 'taken long 9:42: win | taken 10:05: loss'],
      ['9:42 long +12\n10:30 ny low +40 points', 'taken long 9:42: win'],
      ['pdh short 9:50, tp', 'taken short 9:50: win'],
      ['gap long 9:36\n+12', 'taken long 9:36: win'],
      ['gap long 9:36, stopped', 'taken long 9:36: loss'],
      ['9:41 long breaker, 14 points', 'taken long 9:41: win'],
      ['silver bullet long 10:05. im done', 'taken long 10:05'],
      ['silver bullet long 10:05, 20 points, im done', 'taken long 10:05: win'],
      ['gap long 9:42, wrong side, hit my stop', 'taken long 9:42: loss'],
      ['9:42 fvg long 2 contracts', 'taken long 9:42'],
      ['pdh short 9:42\nstill in', 'taken short 9:42'],
      ['gap long 9:42\nred', 'taken long 9:42: loss']
    ])('%s', says)
  })
  describe('one after another', () => {
    it.each([
      ['took the 9:42 long +12\ntook the 10:05 short -5\nwish i held the 9:42 long', 'taken long 9:42: win | taken short 10:05: loss'],
      ['took the 9:42 long +12\ntook the 10:05 short -5\nhappy with the 9:42 long', 'taken long 9:42: win | taken short 10:05: loss'],
      ['took the 9:42 long +12\ntook the 10:05 short -5\nthe 9:42 long was the better one', 'taken long 9:42: win | taken short 10:05: loss'],
      ['took the 9:42 long +12\ntook the 10:05 short -5\nthe long was right at pdl', 'taken long 9:42: win | taken short 10:05: loss'],
      ['took the 9:42 long +12\ntook the 10:05 short -5\ntook the 10:40 long +8\nthe 10:05 short was dumb', 'taken long 9:42: win | taken short 10:05: loss | taken long 10:40: win'],
      ['took the 9:42 long +12\nmissed the 10:05 short\nthe 9:42 long was the better one', 'taken long 9:42: win | missed short 10:05'],
      ['took the 9:42 long, +12. took the 10:05 short, -5. the 9:42 long was the better one', 'taken long 9:42: win | taken short 10:05: loss'],
      ['took the 9:42 long, +12\ni took the 9:42 long cause the 5m gap held', 'taken long 9:42: win'],
      ['9:48 short, moved to be, stop hit\n10:05 short again, +10', 'taken short 9:48: breakeven | taken short 10:05: win'],
      ['9:48 short stopped be\n10:05 short again, +10', 'taken short 9:48: breakeven | taken short 10:05: win'],
      ['9:48 short stopped out, long right after, +16', 'taken short 9:48: loss | taken long 9:48: win'],
      ['took the 9:39 long, target hit, took the 10:02 short, out at +10', 'taken long 9:39: win | taken short 10:02: win'],
      ['9:39 long stopped be then 9:53 long +10', 'taken long 9:39: breakeven | taken long 9:53: win'],
      ['10:02 short. perfect entry. +20\ntook the 10:39 short, target hit', 'taken short 10:02: win | taken short 10:39: win'],
      ['10:02 short, small, +4\ntook the 10:39 short, target hit', 'taken short 10:02: win | taken short 10:39: win'],
      ['10:02 short, scalp, +8\ntook the 10:39 short, tp', 'taken short 10:02: win | taken short 10:39: win'],
      ['9:44 long, small one, +6\ntook the 10:20 short, +11', 'taken long 9:44: win | taken short 10:20: win'],
      ['9:44 long. good fill. +15\nthen took the 10:20 short, -7', 'taken long 9:44: win | taken short 10:20: loss'],
      ['9:44 long, half size, +15\ntook the 10:20 short, -7', 'taken long 9:44: ?win | taken short 10:20: loss'],
      ['9:44 long, chased it, -9\ntook the 10:20 short too, +7', 'taken long 9:44: loss | taken short 10:20: win'],
      ['9:44 long. waited for it. +15\ntook the 10:20 short, tp\n11:05 short missed', 'taken long 9:44: win | taken short 10:20: win | missed short 11:05'],
      ['long at 9:44, small, +6\ntook the 10:20 short, tp', 'taken long 9:44: win | taken short 10:20: win']
    ])('%s', says)
  })
  describe('gave it back', () => {
    it.each([
      ['took the 9:42 long +12, gave most of it back on the next one', 'taken long 9:42: win'],
      ['long 9:42 +12, gave it all back after lunch', 'taken long 9:42: win'],
      ['9:35 long, +12, done, didnt want to give it back', 'taken long 9:35: win'],
      ['9:42 long +20, done, didnt want to give it back', 'taken long 9:42: win'],
      ['9:42 long, +20, walked away before i give it back', 'taken long 9:42: win'],
      ['short 9:48 -8. didnt want to give it all back so i stopped trading', 'taken short 9:48: loss'],
      ['9:42 long, tp. shut it down so i dont give it back', 'taken long 9:42: win'],
      ['9:42 long +20\n10:15 short -20\ngave it all back, stupid', 'taken long 9:42: win | taken short 10:15: loss'],
      ['9:35 long +12, 9:52 long +10, 10:20 short -25. gave it all back', 'taken long 9:35: win | taken long 9:52: win | taken short 10:20: loss'],
      ['9:35 long +12\n9:52 long +10\n10:20 short -15\ngave most of it back', 'taken long 9:35: win | taken long 9:52: win | taken short 10:20: loss'],
      ['9:35 long +12, 9:52 short +10, 10:20 short stopped, gave it all back', 'taken long 9:35: win | taken short 9:52: win | taken short 10:20: loss'],
      ['9:42 long +20, quit while i was ahead, didnt want to give it all back', 'taken long 9:42: win'],
      ['9:42 long, tp, +20. closed the laptop before i gave it back', 'taken long 9:42: win'],
      ['9:42 long, tp\n10:15 short, stopped, gave it all back', 'taken long 9:42: win | taken short 10:15: loss'],
      ['9:42 long, tp\n10:15 short, stopped\ngave it back', 'taken long 9:42: win | taken short 10:15: loss'],
      ['9:42 long, +12\n10:15 short, +8\ndidnt give it back today, proud of that', 'taken long 9:42: win | taken short 10:15: win'],
      ['9:42 long, +12\n10:15 short, +8\nglad i didnt give it all back like yesterday', 'taken long 9:42: win | taken short 10:15: win'],
      ['9:42 long, stopped, -8. 10:15 short, +20. usually i give it back after a win, not today', 'taken long 9:42: loss | taken short 10:15: win'],
      ['long 9:42 +20\nshort 10:15 -20\ngave it all back', 'taken long 9:42: win | taken short 10:15: loss'],
      ['9:36 long +15. 10:01 long -8. 10:22 short -7. gave it all back lol', 'taken long 9:36: win | taken long 10:01: loss | taken short 10:22: loss'],
      ['long at 9:40, no stop in profit, gave it all back, stopped out', 'taken long 9:40: loss'],
      ['took the 9:42 long, was +12, gave it all back, out at be', 'taken long 9:42: breakeven']
    ])('%s', says)
  })
  describe('what came after the stop, and what the stop came to', () => {
    it.each([
      ['9:35 long stopped out, +40 from there, unreal\n10:10 short, tp', 'taken long 9:35: loss | taken short 10:10: win'],
      ['long at 9:42, stopped out, +30 after that', 'taken long 9:42: loss'],
      ['long at 9:42 stop hit, +6 on the day', 'taken long 9:42: loss'],
      ['long at 9:42 got stopped out, +12 on the day still', 'taken long 9:42: loss'],
      ['9:42 long stopped, +20 right after of course', 'taken long 9:42: loss'],
      ['short at 9:42, stop hit, +25 after that without me', 'taken short 9:42: loss'],
      ['took the 9:42 long and got stopped, +15 on the next one', 'taken long 9:42: loss'],
      ['took the 9:42 long and got stopped, +40 without me after', 'taken long 9:42: loss'],
      ['took the 9:42 long, stopped out, +8 on the day anyway', 'taken long 9:42: loss'],
      ['9:35 long stopped, +30 right after', 'taken long 9:35: loss'],
      ['9:35 long, got stopped, +45 from there without me\n9:58 long again +12', 'taken long 9:35: loss | taken long 9:58: win'],
      ['long 9:35 stopped, +40 after without me\nshort 10:10 tp', 'taken long 9:35: loss | taken short 10:10: win'],
      ['long 9:42, moved to be, stop hit, +30 after', 'taken long 9:42: breakeven'],
      ['9:35 long stop hit, +12 on the reentry at 9:41', 'taken long 9:35: loss'],
      ['9:35 long stopped, +30 without me', 'taken long 9:35: loss'],
      ['9:50 short stopped out, +30 points it would have been', 'taken short 9:50: loss'],
      ['long at 9:40 stopped out, +6 on the day', 'taken long 9:40: loss'],
      ['short 9:50 stopped, +5 for the day', 'taken short 9:50: loss'],
      ['long at 9:40 stopped out, +4 total', 'taken long 9:40: loss'],
      ['long at 9:40 stopped out +4 on the day', 'taken long 9:40: loss'],
      ['long 6010 stop 6005 got stopped out, +3 on the week', 'taken long: loss'],
      ['long mes 6010 stop 6005, stopped out, +3 on the day still', 'taken long: loss'],
      ['took the short at 9:40, stop hit, +10 on the day still green', 'taken short 9:40: loss'],
      ['long 9:40 stopped out, +3 net today', 'taken long 9:40: loss'],
      ['nq long at 9:40 stopped, +20 on the day still', 'taken long 9:40: loss'],
      ['long at 10:02, sl hit, +2 slippage, lost 6 pts', 'taken long 10:02: loss'],
      ['long at 9:40 won 12\nshort at 10:05 stopped out, +7 on the day', 'taken long 9:40: win | taken short 10:05: loss'],
      ['long at 9:40 hit tp +12\nsecond long at 10:15 got stopped, +7 on the day, done', 'taken long 9:40: win | taken long 10:15: loss'],
      ['took a loss on the 9:40 long, stopped out, +2 on the week', 'taken long 9:40: loss'],
      ['long at 9:42 stopped at -6', 'taken long 9:42: loss'],
      ['short at 9:41 stopped out. 2nd short at 9:55 stopped out for +5', 'taken short 9:41: loss | taken short 9:55: win'],
      ['9:48 short, trailed my stop above every lower high, finally got stopped at +31', 'taken short 9:48: win'],
      ['stopped out in profit on the 9:50 long, +4', 'taken long 9:50: win'],
      ['9:31 long nq, off the open, stopped -10\n9:44 long again, trailed it, stopped in profit +22', 'taken long 9:31: loss | taken long 9:44: win'],
      ['long 10:03, moved stop to +5, got tagged', 'taken long 10:03: win'],
      ['long at 9:33 moved stop to +5 and it got hit', 'taken long 9:33: win'],
      ['9:42 long, trailed it, stopped +15', 'taken long 9:42: win'],
      ['9:42 long, trailed it, stopped, +15', 'taken long 9:42: win'],
      ['9:42 long, trailed it, stopped at +15\n10:20 short, tp', 'taken long 9:42: win | taken short 10:20: win'],
      ['long at 9:40, moved stop to be, pdh got tagged, out +12', 'taken long 9:40: win'],
      ['long at 9:40, moved stop to be, high got hit and i took profit', 'taken long 9:40: win'],
      ['long at 9:40, moved my stop to be, 6020 got tagged and i took it off, won 10', 'taken long 9:40: win'],
      ['long at 9:40, moved stop to be then 6020 got hit, took the 10 pts', 'taken long 9:40: win'],
      ['long at 9:40, moved stop to be, asia high got taken out, closed it +14', 'taken long 9:40: win'],
      ['long at 9:40, stop to be, pdh got hit, out there +11', 'taken long 9:40: win'],
      ['long at 9:40, trailed stop to be, then bsl got tagged for 10 pts, win', 'taken long 9:40: win'],
      ['short at 9:40, moved stop to be and price got hit hard down, +20', 'taken short 9:40: win'],
      ['took the 9:42 long, moved stop to be, made 12 points, next one stopped', 'taken long 9:42: win'],
      ['took the 9:42 long, moved my stop to be too early and got tagged, ran 40 after', 'taken long 9:42: breakeven'],
      ['took the long at 9:40, moved stop to be and got tagged. would have been +20', 'taken long 9:40: breakeven'],
      ['9:46 long. moved stop to be too fast. stopped. went 40 without me', 'taken long 9:46: breakeven'],
      ['short at 9:40, moved stop to be. took me out. then it dumped 40', 'taken short 9:40: breakeven'],
      ['long at 9:40 stop to be too early, stopped out, then it ran 30', 'taken long 9:40: breakeven'],
      ['long at 9:40 put stop at be, wicked out by a tick then it ran 25 without me', 'taken long 9:40: breakeven'],
      ['one trade today, short at 9:55\nwas +12, moved to be, came back and took me out\nthen it dropped 45, of course', 'taken short 9:55: breakeven'],
      ['9:42 long, moved to be, stop hit\n9:55 short, moved to be, tp', 'taken long 9:42: breakeven | taken short 9:55: win'],
      ['long at 9:40, wish i had my stop in profit, lost 5', 'taken long 9:40: loss'],
      ['long at 9:40, should of put my stop in profit, lost 5', 'taken long 9:40: loss'],
      ['long at 9:40, didnt put my stop in profit and it came all the way back, -5', 'taken long 9:40: loss'],
      ['long at 9:40, forgot to put stop in profit, full loss', 'taken long 9:40: loss'],
      ['short at 9:40, never got my stop in profit, stopped out', 'taken short 9:40: loss'],
      ['short 9:40, couldnt get my stop in profit before it reversed, -4', 'taken short 9:40: loss'],
      ['took the short at 9:40, got my stop in profit now, still in it', 'taken short 9:40'],
      ['took the short at 9:40, stop in profit, still running', 'taken short 9:40'],
      ['long at 9:40, stop in profit, target 6030', 'taken long 9:40'],
      ['9:42 long, stop in profit got hit', 'taken long 9:42: win'],
      ['9:42 long, moved stop in profit, stopped out', 'taken long 9:42: win'],
      ['9:42 long, moved stop to be after it made 10, stopped', 'taken long 9:42: breakeven'],
      ['9:42 long, moved stop to be and of course got tagged', 'taken long 9:42: breakeven'],
      ['9:42 long, stop in profit, got stopped there', 'taken long 9:42: win'],
      ['9:42 long, got my stop in profit and got stopped there, +5', 'taken long 9:42: win']
    ])('%s', says)
  })
  describe('points without a sign', () => {
    it.each([
      ['took the 9:42 long, didnt go anywhere, 8 points', 'taken long 9:42'],
      ['nice long at 9:41, 20 points. im done for the day', 'taken long 9:41: win'],
      ['nice long at 9:41, 20 points. my buddy took the short and lost', 'taken long 9:41: win'],
      ['took the 9:42 long, 14 points', 'taken long 9:42: win'],
      ['took the 9:42 long, easy, 14 points', 'taken long 9:42: win'],
      ['took the 9:42 long, held it, 14 points', 'taken long 9:42: win'],
      ['took the 9:42 long, 14 points, easy', 'taken long 9:42: win'],
      ['long from 9:41 to 10:05, 24 points', 'taken long 9:41: win'],
      ['at 9:48 i shorted, at 9:58 i covered, 12 points', 'taken short 9:48: win'],
      ['took the 9:42 long, moved stop to be, closed it up 12 points. then stopped trading', 'taken long 9:42: win'],
      ['took the 9:42 long, no hesitation, 14 points', 'taken long 9:42: win'],
      ['took the 9:41 long, 1m fvg, 14 points', 'taken long 9:41: win'],
      ['took the 9:41 long, 2 contracts, 14 points', 'taken long 9:41: win'],
      ['took the 9:41 long, low held, 14 points', 'taken long 9:41: win'],
      ['took the 9:41 long, trailed it, 14 points', 'taken long 9:41: win'],
      ['took the 9:41 long, followed the plan, 14 points', 'taken long 9:41: win'],
      ['took the 9:41 long, got nervous, 14 points', 'taken long 9:41: win'],
      ['long 9:05, 5m gap, 30 points', 'taken long 9:05: win']
    ])('%s', says)
  })
  describe('a level that held, and a trade that was held', () => {
    it.each([
      ['9:42 long, didnt take it, pdl held', 'missed long 9:42'],
      ['9:42 long, too scared, lows held', 'missed long 9:42: fear'],
      ['9:42 long, too scared, pdl held', 'missed long 9:42: fear'],
      ['9:42 long, didnt click and pdl held', 'missed long 9:42: froze'],
      ['nice long at 9:42, too scared, vwap held', 'missed long 9:42: fear'],
      ['long at 9:42, hesitated, support held', 'missed long 9:42: froze'],
      ['long at pdl 9:42, was too scared, lows held and it ran 40', 'missed long 9:42: fear, ran 40'],
      ['9:42 long, was scared, buyers held it and it ran 40', 'missed long 9:42: fear, ran 40'],
      ['long at 9:42, froze, lows held', 'missed long 9:42: froze'],
      ['9:42 short, too nervous, highs held', 'missed short 9:42: fear'],
      ['9:36 long\nhesitated, didnt think the lows would hold\nran 45', 'missed long 9:36: froze, ran 45'],
      ['9:36 long, hesitated, didnt think the low would hold, ran 30', 'missed long 9:36: froze, ran 30'],
      ['9:36 long, didnt take it, didnt think the low would hold. ran 30\n10:05 short +12', 'missed long 9:36: ?doubt, ran 30 | taken short 10:05: win'],
      ['long at 9:40, froze, lows held, ran 40', 'missed long 9:40: froze, ran 40'],
      ['long at 9:40 off the pdl, too scared, pdl held and it ran 35', 'missed long 9:40: fear, ran 35'],
      ['9:40 long, i skipped it, vwap held, 35 points without me', 'missed long 9:40: choice, ran 35'],
      ['9:44 short, passed, didnt trust the high to hold\n10:12 short, took it, +9', 'missed short 9:44: ?doubt | taken short 10:12: win'],
      ['morning notes\n9:38 short off the pdh, was scared, pdh held and it dropped 40\n10:02 long +11', 'missed short 9:38: fear, ran 40 | taken long 10:02: win'],
      ['10:15 long at the open price, hesitated, open held, ran 25', 'missed long 10:15: froze, ran 25'],
      ['9:50 short, froze, highs held, dropped 30', 'missed short 9:50: froze, ran 30'],
      ['9:50 short, skipped, thought the lows would hold', 'missed short 9:50: choice'],
      ['9:36 long, let it go, wasnt sure vwap would hold', 'missed long 9:36: doubt'],
      ['9:36 long\nskipped it, didnt think the lows would hold\n10:10 short +12', 'missed long 9:36: doubt | taken short 10:10: win'],
      ['9:42 long, was scared but held it, +16', 'taken long 9:42: win'],
      ['9:44 long, scared\n10:20 long, scared but held it, +16', 'missed long 9:44: fear | taken long 10:20: win'],
      ['missed the 9:44 long\n10:20 long, held it, +16', 'missed long 9:44 | taken long 10:20: win'],
      ['9:44 long, was scared, ran 40\n10:20 long, was scared but held, +16', 'missed long 9:44: fear, ran 40 | taken long 10:20: win'],
      ['long at 9:42, was scared but held it', 'taken long 9:42'],
      ['9:42 long, hesitated but held on, +20', 'taken long 9:42: win']
    ])('%s', says)
  })
  describe('done for the day', () => {
    it.each([
      ['there was a long at 11:30 but i was done by then', 'missed long 11:30: choice'],
      ['there was a good long at 9:36 but i was flat', 'missed long 9:36'],
      ['there was a clean short at 11:05 but i was done', 'missed short 11:05: choice'],
      ['clean short at 11:05 but i was done for the day', 'missed short 11:05: choice'],
      ['the 11:05 short went 30, i was done for the day', 'missed short 11:05: away, ran 30']
    ])('%s', says)
  })
  describe('got in, or not', () => {
    it.each([
      ['missed the first leg of the 9:42 long and never got in', 'missed long 9:42'],
      ['missed the first leg of the 9:42 long, never got another entry', 'missed long 9:42'],
      ['missed the first push of the 9:42 long, never got another chance', 'missed long 9:42'],
      ['missed the start of the 9:42 long, still mad', 'missed long 9:42'],
      ['missed the first half of the 9:42 long, never got a pullback', 'missed long 9:42'],
      ['missed the first part of the 9:42 long, didnt want to chase, still went 40', 'missed long 9:42: ?choice, ran 40'],
      ['missed the first leg of the 9:42 long, got the second one at 9:50 for 12 points', 'missed long 9:42 | taken 9:50: win'],
      ['missed the first part of the 9:42 long but got in late, +8', 'taken long 9:42: win'],
      ['missed the first 10 points of the long at 9:42 but got the rest', 'taken long 9:42'],
      ['missed the first half of the 9:42 long but still got 12 points', 'taken long 9:42: ?win'],
      ['two trades, long 9:40, short 10:20. missed the first part of the long but still made 12, short lost 6', 'taken long 9:40: ?win | taken short 10:20: loss'],
      ['let the 9:42 short run all the way to pdl, 30 points. never got in', 'missed short 9:42: ran 30'],
      ['let the 9:42 short run, 30 points, wasnt in it', 'missed short 9:42: ran 30'],
      ['just let the 9:42 long run, didnt trust it, 30 points', 'missed long 9:42: doubt, ran 30'],
      ['let the 10:05 short run all the way to the lows without a position', 'missed short 10:05'],
      ['let the 9:42 long run for 40 points, watched the whole thing', 'missed long 9:42: ran 40'],
      ['let the 9:42 long run by me, 40 points', 'missed long 9:42: ran 40'],
      ['let the 9:42 long run to pdh, +22', 'taken long 9:42: win'],
      ['let my 9:42 long run to pdh', 'taken long 9:42'],
      ['let the 9:42 long run without me', 'missed long 9:42'],
      ['no hesitation on the 9:42 long, limit never filled', 'missed long 9:42: noFill'],
      ['didnt hesitate on the 9:42 long, it just never filled me', 'missed long 9:42: noFill'],
      ['wasnt nervous about the 9:42 long, just no fill', 'missed long 9:42: noFill'],
      ['didnt hesitate on the 10:05 short, just never got filled', 'missed short 10:05: noFill'],
      ['didnt hesitate on the 9:42 long, no fill', 'missed long 9:42: noFill'],
      ['didnt hesitate on the 9:41 long but no fill. 10:15 short +9', 'missed long 9:41: noFill | taken short 10:15: win'],
      ['no doubt about the 9:42 long but i was in a meeting', 'missed long 9:42: away'],
      ['no doubt about the 9:42 long, shouldve taken it', 'missed long 9:42'],
      ['wasnt scared of the 9:42 long, just wasnt at the desk', 'missed long 9:42: away'],
      ['not scared of the 10:05 short, i was just too late', 'missed short 10:05: away'],
      ['missed the 9:42 long. wasnt scared to take it, just wasnt at the desk', 'missed long 9:42: away'],
      ['put a limit in so i didnt miss the 9:42 long, never filled', 'missed short 9:42: noFill'],
      ['didnt miss the 9:42 long by much, 2 ticks from filling', 'missed long 9:42'],
      ['didnt miss the 9:42 long, i skipped it', 'missed long 9:42: choice'],
      ['i didnt miss the 9:42 long i just didnt want it', 'missed long 9:42: choice'],
      ['didnt skip the 9:42 long on purpose, was in the shower', 'missed long 9:42: away'],
      ['didnt hesitate on the 9:42 long, +12', 'taken long 9:42: win'],
      ['didnt hesitate on the 9:42 long, got in, +12. missed the 10:05 short', 'taken long 9:42: win | missed short 10:05'],
      ['didnt miss the 9:42 long today, +12', 'taken long 9:42: win'],
      ['glad i didnt miss the 9:42 long', 'taken long 9:42'],
      ['at least i didnt miss the 9:42 long', 'taken long 9:42'],
      ['no hesitation on the 9:42 long, tp\n10:05 short no fill', 'taken long 9:42: win | missed short 10:05: noFill'],
      ['bailed on the 9:42 short before it filled the gap', 'taken short 9:42'],
      ['closed the 9:42 short before it filled the gap, +6', 'taken short 9:42: win'],
      ['bailed on the 9:44 long before entry', 'missed long 9:44'],
      ['backed out of the 9:44 long before it triggered', 'missed long 9:44'],
      ['bailed on the 9:44 long right before i got in, ran 30', 'missed long 9:44: ran 30'],
      ['finally found one at 10:05 long and didnt take it', 'missed long 10:05'],
      ['later i had one long setup at 10:05 but didnt take it', 'missed long 10:05'],
      ['got the pdh sweep short at 9:42 but didnt take it', 'missed short 9:42'],
      ['pdh short at 9:42\ntarget pdl\ndidnt take it', 'missed short 9:42'],
      ['shouldve passed on the 9:42 short and gone long at 9:50', 'taken short 9:42 | missed long 9:50'],
      ['shouldve skipped the 9:42 short, -5', 'taken short 9:42: loss'],
      ['wish i left the 9:42 long alone, -9', 'taken long 9:42: loss'],
      ['no hesitation on the 9:42 long, didnt chase it, +12', 'taken long 9:42: win'],
      ['let the 9:42 long run and got paid', 'taken long 9:42: win'],
      ['let the 9:42 long run today instead of cutting it early', 'taken long 9:42'],
      ['didnt hesitate on the 9:42 long, didnt want to miss it, +12', 'taken long 9:42: win'],
      ['didnt hesitate on the 9:42 long, never came near my stop, +20', 'taken long 9:42: win'],
      ['didnt hesitate on the 10:05 short, shouldve taken more size, +8', 'taken short 10:05: win'],
      ['wasnt scared to take the 9:42 long, never went against me, 20 points', 'taken long 9:42: win'],
      ['let the 9:42 long run all morning, made 22', 'taken long 9:42: win'],
      ['let the 9:42 long run to pdh, 22 points', 'taken long 9:42: win'],
      ['let the 9:42 long run to target', 'taken long 9:42'],
      ['missed the first part of the 9:42 long but took it on the retest, 12 points', 'taken long 9:42: win']
    ])('%s', says)
  })
  describe('how it went, and whether it was taken', () => {
    it.each([
      ['the 9:42 long worked, +40, i wasnt in it', 'missed long 9:42: ran 40'],
      ['the long at 9:42 worked, +40. i was in the shower', 'missed long 9:42: ?away, ran 40'],
      ['the 9:42 short hit target, +30, missed it', 'missed short 9:42: ran 30'],
      ['the 9:42 long worked, +40, didnt take it', 'missed long 9:42: ran 40'],
      ['the 9:42 long worked, +40. of course i didnt take it', 'missed long 9:42: ran 40'],
      ['that 9:42 long worked, +40, and i just watched', 'missed long 9:42: ran 40'],
      ['the long at 9:41 worked, +30. i wasnt in it', 'missed long 9:41: ran 30'],
      ['the long at 9:41 hit, +40, and i missed it', 'missed long 9:41: ran 40'],
      ['the long at 9:41 paid, +30. watched it', 'missed long 9:41: ran 30'],
      ['the 9:41 long worked, +30, wasnt at the desk', 'missed long 9:41: ran 30'],
      ['that 9:41 long worked, +30, and i just watched', 'missed long 9:41: ran 30'],
      ['the 9:41 long worked, +30, didnt take it. took the 10:15 short, -6', 'missed long 9:41: ran 30 | taken short 10:15: loss'],
      ['my long at 9:41 worked, +30', 'taken long 9:41: win'],
      ['the long at 9:41 worked, +10', 'taken long 9:41: win'],
      ['the 9:41 long worked, +10. missed the 10:05 short', 'taken long 9:41: win | missed short 10:05']
    ])('%s', says)
  })
  describe('how far a missed one ran, and what the day made', () => {
    it.each([
      ['missed the 9:42 long, ended up 40 points', 'missed long 9:42: ran 40'],
      ['missed the 9:42 long, ended up being a 40 point move', 'missed long 9:42: ran 40'],
      ['missed the 9:42 short, ended up like 40 points lower', 'missed short 9:42: ran 40'],
      ['missed the 9:42 long, went a total of 40 points', 'missed long 9:42: ran 40'],
      ['missed the 9:42 long, total of 40 points', 'missed long 9:42: ran 40'],
      ['skipped the 9:42 short. the short still made 40 points', 'missed short 9:42: choice, ran 40'],
      ['missed the 9:42 long, nq still made 80 points', 'missed long 9:42: ran 80'],
      ['missed the 9:42 long, that long still made 40', 'missed long 9:42: ran 40'],
      ['missed the 9:42 long, nq ended up 100 points higher', 'missed long 9:42: ran 100'],
      ['missed a nice morning long at 9:42, 40 points', 'missed long 9:42: ran 40'],
      ['missed the big morning long at 9:42, 40 points', 'missed long 9:42: ran 40'],
      ['missed the 9:42 long, good morning move, 40 points', 'missed long 9:42: ran 40'],
      ['missed the 9:42 short, went 40 points against htf bias', 'missed short 9:42: ran 40'],
      ['missed the 9:42 long, 40 points against trend', 'missed long 9:42: ran 40'],
      ['missed the 9:42 long, didnt get in, ended up being like a 40 point move', 'missed long 9:42: ran 40'],
      ['missed the 9:42 long, still made 40 on the day', 'missed long 9:42'],
      ['missed the 9:42 long, ended the day up 40', 'missed long 9:42'],
      ['missed the 9:42 long, i still made 12 points', 'missed long 9:42'],
      ['missed the 9:42 long. overall green day, +10 points', 'missed long 9:42'],
      ['missed the 9:42 long, finished green, +10', 'missed long 9:42'],
      ['missed the 9:42 long. good day, +14 points', 'missed long 9:42'],
      ['skipped the 9:42 long, good, it went 15 the other way', 'missed long 9:42: choice, ran -15'],
      ['skipped the 9:42 long, 15 points against', 'missed long 9:42: choice, ran -15'],
      ['short 9:44 +12\nlong 10:02 -6\nshort 10:31 missed\ntotal +6', 'taken short 9:44: win | taken long 10:02: loss | missed short 10:31'],
      ['missed the 9:42 long but i ended up 12 points', 'missed long 9:42'],
      ['missed the 9:42 long, still ended up green 12 points', 'missed long 9:42'],
      ['missed the 9:42 long. ended up 15 pts on 2 trades', 'missed long 9:42']
    ])('%s', says)
  })
  describe('a part of the move, and one of several', () => {
    it.each([
      ['took two longs today, 9:42 and 10:05. missed the last part of the move', 'taken long 9:42 | taken long 10:05'],
      ['took 2 longs today, 9:42 and 10:05. missed the second half of the move', 'taken long 9:42 | taken long 10:05'],
      ['took two longs today, 9:42 and 10:05. didnt get the last push', 'taken long 9:42 | taken long 10:05'],
      ['took longs at 9:42 and 10:05. let go of the first one too early', 'taken long 9:42 | taken long 10:05'],
      ['took longs at 9:42 and 10:05. let go of the last one too early', 'taken long 9:42 | taken long 10:05'],
      ['longs at 9:42 and 10:05. missed the second target by 2 ticks', 'taken long 9:42 | taken long 10:05'],
      ['two shorts today, 9:42 and 10:05. missed the first target by a tick', 'taken short 9:42 | taken short 10:05'],
      ['took the long at 9:42 and the short at 10:05. missed the last part of the move on both', 'taken long 9:42 | taken short 10:05'],
      ['took the 9:40 long and the 10:20 short. missed my second target on the short by a tick', 'taken long 9:40 | taken short 10:20'],
      ['took a long at 9:40 and a short at 10:20. missed the last target on the short by 2 ticks', 'taken long 9:40 | taken short 10:20'],
      ['two trades today, 9:40 long and 10:20 short. missed the last 20 points on the short', 'taken long 9:40 | taken short 10:20'],
      ['2 trades, 9:40 long and 10:20 short. missed the last target on the short by 2 ticks', 'taken long 9:40 | taken short 10:20'],
      ['long 9:40, short 10:20. both tp. missed the last 20 points on the short', 'taken long 9:40: ?win | taken short 10:20: ?win'],
      ['long 9:40 and short 10:20 today. missed the second target on the long by a point, short was tp', 'taken long 9:40 | taken short 10:20: ?win'],
      ['long at 9:40 and short at 10:20 today. missed my first target on the long by 2 ticks, the short hit', 'taken long 9:40 | taken short 10:20'],
      ['long at 9:40 and another at 10:20. missed the second half of the move on the first one, out too early', 'taken long 9:40 | taken long 10:20'],
      ['longs at 9:36 and 9:58. missed the first target by a tick, got stopped, second one hit', 'taken long 9:36: ?loss | taken long 9:58'],
      ['longs at 9:36 and 9:58. the first got away, took the second for 15', 'missed long 9:36 | taken long 9:58'],
      ['shorts at 9:41, 10:07. didnt take the first cause it was too early', 'missed short 9:41 | taken short 10:07'],
      ['two longs today, 9:27 and 10:36. missed the first, took the second', 'missed long 9:27 | taken long 10:36'],
      ['two longs today, 9:27 and 10:36. missed the first one', 'missed long 9:27 | taken long 10:36']
    ])('%s', says)
  })
  describe('with a price, a stop and a target', () => {
    it.each([
      ['6912 long at 9:38, stop 6904, target 6930. tp hit.\n6935 short at 10:20 no fill', 'taken long 9:38: win | missed short 10:20: noFill'],
      ['es 6912 long at 9:38, stop 6904, target 6930. tp hit.\n6935 short at 10:20 no fill', 'taken long 9:38: win | missed short 10:20: noFill'],
      ['es 6912 long at 9:38, stop 6904, target 6930\ntp hit 9:57\n6935 short at 10:20, didnt get filled, it dropped to 6915', 'taken long 9:38: win | missed short 10:20: noFill, ran 20'],
      ['7331 long at 9:41, stop 7324, target 7350. tp hit\n7352 short at 10:15, froze, dropped 18', 'taken long 9:41: win | missed short 10:15: froze, ran 18'],
      ['6912 long at 9:38, 8 point stop, target 6930. tp hit\n6935 short at 10:20 skipped it', 'taken long 9:38: win | missed short 10:20: choice'],
      ['6912 long 9:38, stop 6904, tp 6930, hit\n6935 short 10:20 no fill', 'taken long 9:38: ?win | missed short 10:20: noFill'],
      ['21410 long at 9:44, stop 21395, target 21450. got it\n21470 short at 10:12 never filled', 'taken long 9:44: ?win | missed short 10:12: noFill'],
      ['6912 long at 9:38, stop 6904, target 6930. stopped\n6908 long at 9:52 no fill', 'taken long 9:38: loss | missed long 9:52: noFill'],
      ['mes 6912 long at 9:38, stop 6904, target 6930, tp hit at 9:57. 6935 short at 10:20, too scared, dropped 20', 'taken long 9:38: win | missed short 10:20: fear, ran 20'],
      ['long 6912 at 9:38, stop 6904, target 6930, tp hit.\nmissed the 6935 short at 10:20', 'taken long 9:38: win | missed short 10:20']
    ])('%s', says)
  })
  describe('two things told at once', () => {
    it.each([
      ['a long at 9:36 and a short at 10:20, i missed both cause i was driving', 'missed long 9:36 | missed short 10:20: away'],
      ['three setups today, 9:27 long, 10:36 short, 11:02 long. missed the first two, took the last one, won', 'missed long 9:27 | missed short 10:36 | taken long 11:02: win'],
      ['9:36 long and 10:20 short, got the first, missed the second', 'taken long 9:36 | missed short 10:20'],
      ['clean long at 9:41, +30. i missed it', 'missed long 9:41: ran 30'],
      ['first one 9:36 long +5. second one 9:58 long +20. third one i didnt take', 'taken long 9:36: win | taken long 9:58: win'],
      ['shouldve been 3 for 3 but i skipped the last one\n9:36 short win\n9:59 long win\n10:27 short didnt take it, 30 points', 'taken short 9:36: win | taken long 9:59: win | missed short 10:27: ran 30'],
      ['great short at 9:50, got my 20 points and im done', 'taken short 9:50: win'],
      ['clean short at 9:50. tp. done for the day', 'taken short 9:50: win'],
      ['9:58 long again +12', 'taken long 9:58: win'],
      ['took the 9:39 long, target hit, 10:20 short, stop trailed to +8, tagged', 'taken long 9:39: win | taken short 10:20: win'],
      ['took the 9:49 long, target hit and 10:16 long, order never hit, ran 20', 'taken long 9:49: win | missed long 10:16: noFill, ran 20'],
      ['the 10:18 short worked, didnt take it then 5m gap short at 10:45, tp', 'missed short 10:18 | taken short 10:45: win'],
      ['9:50 long i just watched then took the 10:17 long, target hit', 'missed long 9:50 | taken long 10:17: win'],
      ['nice short at 10:11, tp and 10:35 short, too scared, ran 40', 'taken short 10:11: win | missed short 10:35: fear, ran 40'],
      ['10:01 long, had 12, gave it back, be and missed the 10:19 short', 'taken long 10:01: breakeven | missed short 10:19'],
      ['10:30 gap short, watched it go. good long at 10:48, hit target', 'missed short 10:30 | taken long 10:48: win'],
      ['let the 9:48 long run, never got in and another short at 9:58, stopped. 10:12 gap short +12', 'missed long 9:48 | taken short 9:58: loss | taken short 10:12: win'],
      ['wanted the 10:16 long but froze. the 10:24 long went 30 without me', 'missed long 10:16: froze | missed long 10:24: ran 30'],
      ['didnt take the 10:13 long, had my goal already', 'missed long 10:13: choice'],
      ['swept the low at 9:55\n10:16 short, froze', 'missed short 10:16: froze'],
      ['news at 9\n10:17 short i let go, wasnt sure', 'missed short 10:17: doubt'],
      ['short at 9:46, stopped out\n10:15 long, froze and 10:35 long again, +7', 'taken short 9:46: loss | missed long 10:15: froze | taken long 10:35: win'],
      ['missed the 10:42 short\nmissed the 10:57 short, on the phone', 'missed short 10:42 | missed short 10:57: away'],
      ['9:52 short missed\n10:02 short no fill', 'missed short 9:52 | missed short 10:02: noFill'],
      ['9:40 long no fill\nchickened out of the 9:52 long\n10:07 long, moved to be, tp', 'missed long 9:40: noFill | missed long 9:52: fear | taken long 10:07: win'],
      ['10:21 long. perfect entry. +20\nim done', 'taken long 10:21: win'],
      ['10:40 long, chased, -9, im done', 'taken long 10:40: loss'],
      ['saw the 10:13 long and froze. good long at 10:28, hit target', 'missed long 10:13: froze | taken long 10:28: win'],
      ['10:18 long i let go, wasnt sure\nswept the low at 10:29', 'missed long 10:18: doubt'],
      ['missed the long at 8:55. missed two longs today', 'missed long 8:55 | missed long'],
      ['two trades today, long 9:40, short 10:20. caught the last push on the short', 'taken long 9:40 | taken short 10:20'],
      ['9:40 long +12, 10:20 short -5, missed the last long of the day', 'taken long 9:40: win | taken short 10:20: loss | missed long'],
      ['plan is long at 9:40 and short at 10:20', 'nothing'],
      ['plan was long off pdl at 9:40, short off pdh at 10:20', 'nothing'],
      ['followed my plan. long at 9:40 and short at 10:20, both green', 'taken long 9:40: win | taken short 10:20: win'],
      ['plan was to short but took the 9:40 long, +12', 'taken long 9:40: win'],
      ['passed on the 9:40 long and the 10:20 short, news', 'missed long 9:40: choice | missed short 10:20: choice'],
      ['passed on both the long at 9:20 and the short at 10:05', 'missed long 9:20: choice | missed short 10:05: choice']
    ])('%s', says)
  })
  describe('said of several named right before', () => {
    it.each([
      ['pdh short 9:50 and gap long 10:15, both ran without me', 'missed short 9:50 | missed long 10:15'],
      ['two setups today, pdh short 9:50 and gap long 10:15, took neither', 'missed short 9:50 | missed long 10:15'],
      ['9:40 long\n10:20 short\nboth green', 'taken long 9:40: win | taken short 10:20: win'],
      ['9:40 long\n10:20 short\nboth stopped', 'taken long 9:40: loss | taken short 10:20: loss'],
      ['9:40 long\n10:20 short\nmissed both', 'missed long 9:40 | missed short 10:20'],
      ['9:40 long +12\n10:20 short\nboth green', 'taken long 9:40: win | taken short 10:20: win'],
      ['long at 9:40 and short at 10:20', 'taken long 9:40 | taken short 10:20'],
      ['long at 9:40 and short at 10:20, both stopped', 'taken long 9:40: loss | taken short 10:20: loss'],
      ['long at 9:40 and long at 10:20, both worked', 'taken long 9:40: win | taken long 10:20: win'],
      ['long at 9:40 and again at 10:20, both stopped', 'taken long 9:40: loss | taken long 10:20: loss'],
      ['long at 9:40, long at 9:52, long at 10:20, all stopped', 'taken long 9:40: loss | taken long 9:52: loss | taken long 10:20: loss'],
      ['long at 9:40, long at 9:52, long at 10:20, all stopped but the last', 'taken long 9:40: loss | taken long 9:52: loss | taken long 10:20'],
      ['what a day. 9:40 long, 10:05 long, 10:31 short, all green', 'taken long 9:40: win | taken long 10:05: win | taken short 10:31: win'],
      ['9:40 long, 10:20 short, both be', 'taken long 9:40: breakeven | taken short 10:20: breakeven'],
      ['9:36 long, 9:58 short. got stopped on both', 'taken long 9:36: loss | taken short 9:58: loss'],
      ['9:40 long and 10:20 short. lost both. done', 'taken long 9:40: loss | taken short 10:20: loss'],
      ['9:40 long and 10:20 short. took both, won both', 'taken long 9:40: win | taken short 10:20: win'],
      ['9:40 long and 10:20 short. took both', 'taken long 9:40 | taken short 10:20'],
      ['9:40 long and 10:20 short, froze on both', 'missed long 9:40: froze | missed short 10:20: froze'],
      ['9:40 long and 10:20 short. was too scared for both', 'missed long 9:40: fear | missed short 10:20: fear'],
      ['long at 9:40 and short at 10:20. both missed', 'missed long 9:40 | missed short 10:20'],
      ['9:36 long and 10:20 short, first a winner, second a loser', 'taken long 9:36: win | taken short 10:20: loss'],
      ['long at 9:40 and short at 10:20, first one green second one red', 'taken long 9:40: win | taken short 10:20: loss'],
      ['9:40 long and 10:20 short. first one +10, second one -5', 'taken long 9:40: win | taken short 10:20: loss'],
      ['two today, 9:36 long, 9:58 short. first one be, second one +20', 'taken long 9:36: breakeven | taken short 9:58: win'],
      ['9:40 long\n10:20 short\nsecond one was a winner, i skipped the first', 'missed long 9:40: ?choice | taken short 10:20: win'],
      ['long at 9:40 and short at 10:20, missed the short', 'taken long 9:40 | missed short 10:20'],
      ['long at 9:40 and short at 10:20, didnt take the short', 'taken long 9:40 | missed short 10:20'],
      ['9:36 long and 10:20 short, didnt take the second one', 'taken long 9:36 | missed short 10:20'],
      ['long 9:40, long 9:55, short 10:20. missed the last one', 'taken long 9:40 | taken long 9:55 | missed short 10:20'],
      ['took the long at 9:40 and the short at 10:20. missed the last one by a tick', 'taken long 9:40 | taken short 10:20'],
      ['9:40 long, 10:20 short. the second one worked but i wasnt in it', 'missed short 10:20'],
      ['took two. pdh short 9:50 and gap long 10:15, both worked', 'taken short 9:50: win | taken long 10:15: win'],
      ['took the 9:36 long and the 9:58 short. one winner one loser', 'taken long 9:36 | taken short 9:58'],
      ['9:36 long +10, 9:58 short +4, 10:15 long -5. 2 wins 1 loss', 'taken long 9:36: win | taken short 9:58: win | taken long 10:15: loss'],
      ['2 trades today. 9:36 long and 9:58 short', 'taken long 9:36 | taken short 9:58'],
      ['two losers today. 9:36 long and 9:58 short', 'taken long 9:36: loss | taken short 9:58: loss'],
      ['2 losers today\n9:36 long\n9:58 short\n10:40 long missed', 'taken long 9:36: loss | taken short 9:58: loss | missed long 10:40'],
      ['one loser today, 9:36 long', 'taken long 9:36: loss'],
      ['2 trades today. 9:36 long and 9:58 short, missed both', 'missed long 9:36 | missed short 9:58'],
      ['one trade today, 9:36 long, didnt take it', 'missed long 9:36']
    ])('%s', says)
  })
  describe('a count of the day, and the trades under it', () => {
    it.each([
      ['1 win 1 loss today\n9:36 long, tp\n9:58 short, stopped', 'taken long 9:36: win | taken short 9:58: loss'],
      ['2 wins 1 loss today\n9:36 long\n9:58 short\n10:40 long', 'taken long 9:36 | taken short 9:58 | taken long 10:40'],
      ['3 trades 2 wins\n9:36 long\n9:58 short\n10:40 long', 'taken long 9:36 | taken short 9:58 | taken long 10:40'],
      ['3 wins today\n9:36 long\n9:58 short\n10:40 long', 'taken long 9:36: win | taken short 9:58: win | taken long 10:40: win'],
      ['2 wins today\n9:36 long\n9:58 short\n10:40 long', 'taken long 9:36 | taken short 9:58 | taken long 10:40']
    ])('%s', says)
  })
  describe('scared or slow, and in it all the same', () => {
    it.each([
      ['9:42 long +6, got scared, shouldve held it', 'taken long 9:42: win'],
      ['9:42 long, got scared, couldnt hold it', 'taken long 9:42'],
      ['9:38 long +8\n10:05 short, got scared, shouldve held it, went 40\n10:40 long tp', 'taken long 9:38: win | taken short 10:05 | taken long 10:40: win'],
      ['9:42 long, was scared, wish i held it', 'taken long 9:42'],
      ['9:40 long, scared, kept holding', 'taken long 9:40'],
      ['9:40 long, hesitated, finally got a worse fill, +6', 'taken long 9:40: win'],
      ['9:40 long, froze at first, eventually got a bad fill', 'taken long 9:40']
    ])('%s', says)
  })
  describe('the first, the second, both', () => {
    it.each([
      ['longs at 9:36 and 9:58. missed the first one, took the second one +12', 'missed long 9:36 | taken long 9:58: win'],
      ['two longs today, 9:36 and 9:58. missed the first one entirely, took the second one', 'missed long 9:36 | taken long 9:58'],
      ['two longs today, 9:36 and 9:58. missed the first one, took the second one on the retest, +12', 'missed long 9:36 | taken long 9:58: win'],
      ['two shorts, 9:27 and 10:36. missed the second one afk', 'taken short 9:27 | missed short 10:36: away'],
      ['two longs today, 9:27 and 10:36. skipped the first one lol, took the second one +12', 'missed long 9:27 | taken long 10:36: win'],
      ['9:27 short and 10:36 long. took the first one small, missed the second one was in the bathroom', 'taken short 9:27 | missed long 10:36: away'],
      ['9:42 long and 10:05 short. first hit tp, second stopped', 'taken long 9:42: win | taken short 10:05: loss'],
      ['9:42 long and 10:05 short. stopped on the first, tp on the second', 'taken long 9:42: loss | taken short 10:05: win'],
      ['9:36 long and 9:58 short. made 10 on the long, lost 5 on the short', 'taken long 9:36: win | taken short 9:58: loss'],
      ['9:42 long\n10:05 short\nboth hit target', 'taken long 9:42: win | taken short 10:05: win']
    ])('%s', says)
  })
  describe('a list that is not of today, or not their own', () => {
    it.each([
      ['jakes trades today\n9:42 long win\n10:05 short loss', 'nothing'],
      ['yesterdays trades\n9:42 long win\n10:05 short loss', 'nothing'],
      ['didnt take any of these\n9:42 long tp\n10:05 short tp', 'missed long 9:42 | missed short 10:05']
    ])('%s', says)
  })
  describe('a leg, a push, a wave that was missed', () => {
    it.each([
      ['missed the whole push up at 9:41, long off pdl, went 35', 'missed long 9:41: ran 35'],
      ['missed the big leg down at 10:15, was scared', 'missed short 10:15: fear'],
      ['missed the second leg up at 10:30, hesitated', 'missed long 10:30: froze'],
      ['missed the last leg down, 30 points', 'missed short: ran 30'],
      ['missed the whole leg up from 9:45', 'missed long 9:45']
    ])('%s', says)
  })
  describe('a trade with its result, and a remark behind it', () => {
    it.each([
      ['the 9:45 short paid, +15. im done', 'taken short 9:45: win'],
      ['the 9:45 short worked, +15. done for the day', 'taken short 9:45: win'],
      ['the 9:45 short worked, +15. ran 30 more without me', 'taken short 9:45: win'],
      ['the 9:45 short worked, +15. got out too early, it went another 20 without me', 'taken short 9:45: win'],
      ['the 9:45 short worked, +15. sat out the rest', 'taken short 9:45: win'],
      ['the 9:45 short worked, +15, hesitated at first', 'taken short 9:45: win'],
      ['the 9:45 short worked, +15, was scared the whole time', 'taken short 9:45: win'],
      ['the 9:45 short worked, +15. hit my goal so im done', 'taken short 9:45: win'],
      ['the 9:45 short worked, +15. didnt take anything else', 'taken short 9:45: win'],
      ['the long worked, +15. done for the day', 'taken long: win'],
      ['the 9:45 long failed, -8. im done', 'taken long 9:45: loss'],
      ['the 10:04 short paid, +15\n10:30 short, didnt take it', 'taken short 10:04: win | missed short 10:30'],
      ['the 10:04 short worked, +15\n10:30 short, froze', 'taken short 10:04: win | missed short 10:30: froze'],
      ['the 10:04 short paid, +15\n10:30 short, watched it go', 'taken short 10:04: win | missed short 10:30'],
      ['the 10:04 short worked, +15\n10:30 short, no fill', 'taken short 10:04: win | missed short 10:30: noFill'],
      ['the 9:50 short paid, +15. nice short at 10:17, didnt take it', 'taken short 9:50: win | missed short 10:17'],
      ['9:40 long +12\n10:20 short +8\nhesitated on both', 'taken long 9:40: win | taken short 10:20: win'],
      ['9:40 long +12\n10:20 short +8\nhesitated on both but got them', 'taken long 9:40: win | taken short 10:20: win'],
      ['9:40 long +12\n10:20 short +8\nnervous on both', 'taken long 9:40: win | taken short 10:20: win'],
      ['9:40 long +12\n10:20 short -5\nmissed the last one by a tick', 'taken long 9:40: win | taken short 10:20: loss'],
      ['9:40 long +12\n10:20 short +8\nfroze on the last one', 'taken long 9:40: win | taken short 10:20: win'],
      ['9:40 long +12\n10:20 short +8\npassed on the long at lunch', 'taken long 9:40: win | taken short 10:20: win | missed long: choice']
    ])('%s', says)
  })
  describe('praised: one that was taken, or one let go', () => {
    it.each([
      ['perfect short at 9:50, +40, was in the shower', 'missed short 9:50: away, ran 40'],
      ['clean long at 10:13, +18, was in a meeting', 'missed long 10:13: away, ran 18'],
      ['easy long at 9:50, +20, too scared', 'missed long 9:50: fear, ran 20'],
      ['textbook short at 10:05, hit target, i was on the phone', 'missed short 10:05: away'],
      ['good long at 9:50, tp hit, not in it', 'missed long 9:50'],
      ['perfect short at 9:50, +40, just watched it', 'missed short 9:50: ?froze, ran 40']
    ])('%s', says)
  })
  describe('not scared, so taken, whatever else is said of it', () => {
    it.each([
      ['didnt hesitate on the 9:42 long, didnt get my target tho, out be', 'taken long 9:42: breakeven'],
      ['no hesitation on the 9:42 long, never came back to my entry, tp', 'taken long 9:42: win'],
      ['no hesitation on the 9:42 long, never came back to my entry, +18', 'taken long 9:42: win'],
      ['didnt miss the 9:42 long today, didnt get greedy, +12', 'taken long 9:42: win'],
      ['didnt hesitate on the 9:42 long, in right away, didnt want to miss it', 'taken long 9:42'],
      ['no hesitation on the 9:42 long today. didnt want to miss another one. tp', 'taken long 9:42'],
      ['didnt hesitate on the 9:42 long, didnt trust it fully but took it, +12', 'taken long 9:42: win'],
      ['wasnt scared of the 9:42 long today, didnt get stopped either, +12', 'taken long 9:42: win'],
      ['no hesitation on the 9:42 long, didnt chase', 'taken long 9:42'],
      ['no hesitation on the 9:42 long, didnt get out early either, +12', 'taken long 9:42: win'],
      ['didnt hesitate on the 9:42 long, never pulled back, 18 points', 'taken long 9:42: win'],
      ['no hesitation on the 10:05 short, price never came back, 20 points', 'taken short 10:05: win'],
      ['didnt hesitate to short it at 10:05, never retraced, +14', 'taken short 10:05: win'],
      ['didnt hesitate on the 9:42 long, didnt get scared, held to target', 'taken long 9:42: win'],
      ['didnt miss the 9:42 long today, 14 points, not watching anymore', 'taken long 9:42: win'],
      ['didnt hesitate on the 10:05 short, got a bit late fill', 'taken short 10:05'],
      ['didnt hesitate on the 10:05 short, was nervous the whole time', 'taken short 10:05'],
      ['didnt hesitate on the 10:05 short, was scared but clicked', 'taken short 10:05'],
      ['didnt hesitate on the 10:05 short, didnt get much, +4', 'taken short 10:05: win']
    ])('%s', says)
  })
  describe('done for the day when it came', () => {
    it.each([
      ['clean short at 11:05. i was done for the day', 'missed short 11:05: ?away'],
      ['nice short at 11:05, i was done', 'missed short 11:05: ?choice'],
      ['short at 11:05 worked, i was done for the day', 'missed short 11:05: ?choice'],
      ['11:05 short worked, was done for the day', 'missed short 11:05: ?choice'],
      ['11:05 short. i was done for the day', 'missed short 11:05: ?choice'],
      ['good short at 11:05, was flat', 'missed short 11:05'],
      ['saw a short at 11:05, was done for the day', 'missed short 11:05: ?away'],
      ['gap short at 11:05, was done trading', 'missed short 11:05'],
      ['another long at 11:20, i was done', 'missed long 11:20: ?choice'],
      ['10:44 long worked too, i was done by then', 'missed long 10:44: ?choice'],
      ['9:41 long, tp. i was done for the day', 'taken long 9:41: win'],
      ['9:41 long, +12. i was done for the day', 'taken long 9:41: win'],
      ['nice long at 9:42, +12, and i was done for the day', 'taken long 9:42: win']
    ])('%s', says)
  })
  describe('lists under a heading', () => {
    it.each([
      ['jakes trades today\n9:42 long +10\n10:05 short -5', 'nothing'],
      ['yesterdays trades\n9:42 long +10\n10:05 short -5', 'nothing'],
      ['yesterday\n9:42 long +10\n10:05 short -5\ntoday\n9:50 long +5', 'taken long 9:50: win'],
      ['discord calls\n9:42 long tp\n10:05 short sl', 'nothing'],
      ['shouldve taken these\n9:42 long tp\n10:05 short tp', 'missed long 9:42 | missed short 10:05'],
      ['sams trades: 9:42 long win, 10:05 short loss', 'nothing'],
      ['my buddys trades today\n9:42 long win\n10:05 short loss', 'nothing'],
      ['plan for tomorrow\n9:42 long tp\n10:05 short tp', 'nothing'],
      ['todays trades\n9:42 long win\n10:05 short loss', 'taken long 9:42: win | taken short 10:05: loss'],
      ['last week\n9:42 long win\n10:05 short loss', 'nothing'],
      ['my buddys log\n9:41 long win\n10:15 short be', 'nothing'],
      ['jake today: 9:42 long win, 10:05 short loss', 'nothing'],
      ['jake had a good day\n9:42 long\n10:05 short\nboth green', 'nothing'],
      ['jake 9:42 long tp, 10:05 short tp. me nothing', 'nothing'],
      ['jake sent me his trades, 9:41 long tp, 10:15 short tp', 'nothing'],
      ['jake took two today\n9:42 long win\n10:05 short loss', 'nothing'],
      ['the room called 2 today\n9:42 long win\n10:05 short loss', 'nothing'],
      ['went over yesterdays trades\n9:42 long win\n10:05 short loss', 'nothing'],
      ['copied from the discord\n9:41 long win\n10:15 short loss', 'nothing'],
      ['what i should have taken\n9:41 long win\n10:15 short win', 'missed long 9:41 | missed short 10:15'],
      ['setups that worked today, didnt take any\n9:41 long tp\n10:15 short tp', 'missed long 9:41 | missed short 10:15'],
      ['had a good day\n9:42 long\n10:05 short\nboth green', 'taken long 9:42: win | taken short 10:05: win'],
      ['today: 9:42 long win, 10:05 short loss', 'taken long 9:42: win | taken short 10:05: loss'],
      ['es today: 9:42 long win, 10:05 short loss', 'taken long 9:42: win | taken short 10:05: loss'],
      ['took two today\n9:42 long win\n10:05 short loss', 'taken long 9:42: win | taken short 10:05: loss'],
      ['went over my trades\n9:42 long win\n10:05 short loss', 'taken long 9:42: win | taken short 10:05: loss'],
      ['market had a good day\n9:42 long win\n10:05 short loss', 'taken long 9:42: win | taken short 10:05: loss']
    ])('%s', says)
  })
  describe('what the day came to, and no move', () => {
    it.each([
      ['missed the 9:42 long. still ended up 14 points', 'missed long 9:42'],
      ['missed the 9:42 long, ended up 20 points up', 'missed long 9:42'],
      ['missed the 9:42 long, day ended up 14 points', 'missed long 9:42'],
      ['missed the 9:42 long, still ended up 12 points', 'missed long 9:42'],
      ['missed the 9:42 long, still ended up 12 points green', 'missed long 9:42'],
      ['missed the 9:42 long, 2 trades after that, ended up 12 points', 'missed long 9:42'],
      ['missed the 9:41 long, was on the phone, ended up 12 points anyway', 'missed long 9:41: away, ?ran 12'],
      ['skipped the 10:05 short, ended up 20 points in the green', 'missed short 10:05: choice']
    ])('%s', says)
  })
  describe('what it made, behind a remark or with the stop in profit', () => {
    it.each([
      ['took the 9:41 long, didnt panic, 14 points', 'taken long 9:41: win'],
      ['took the 9:40 long, scared the whole time, 14 points', 'taken long 9:40: win'],
      ['took the 9:40 long, chopped a while, 14 points', 'taken long 9:40: win'],
      ['took the 9:40 long, sat through some chop, 14 points', 'taken long 9:40: win'],
      ['9:42 long, stop in profit, let it run, closed at pdh for 22', 'taken long 9:42: win'],
      ['9:42 long, stop in profit, closed at pdh for 22', 'taken long 9:42: win'],
      ['9:42 long, trailed it, closed at pdh for 22', 'taken long 9:42: win'],
      ['9:42 long, moved stop in profit, took it off at pdh, 22 points', 'taken long 9:42: win'],
      ['9:42 long, had my stop in profit so worst case +5, got stopped there', 'taken long 9:42: win'],
      ['9:42 long, stop in profit, sold at 6028 for 14', 'taken long 9:42: win'],
      ['9:42 long, had my stop in profit, let it run, 22 points', 'taken long 9:42: win'],
      ['9:42 long, had my stop in profit, never came close, out 22 points later', 'taken long 9:42: win'],
      ['missed the first half of the 9:42 long, chased it, +5', 'taken long 9:42: win']
    ])('%s', says)
  })
  describe('how each of two went, told behind them', () => {
    it.each([
      ['took a long at 9:36 and a short at 9:58. tp on the first, stopped on the second', 'taken long 9:36: win | taken short 9:58: loss'],
      ['took 2 today, 9:41 long and 10:15 short. won the long lost the short', 'taken long 9:41: win | taken short 10:15: loss'],
      ['9:42 long\n10:05 short\nfirst hit tp, second stopped', 'taken long 9:42: win | taken short 10:05: loss'],
      ['9:42 long and 10:05 short. lost the first, made it back on the second', 'taken long 9:42: loss | taken short 10:05: win'],
      ['9:42 long and 10:05 short. +10 on the long, -5 on the short', 'taken long 9:42: win | taken short 10:05: loss'],
      ['9:42 long and 10:05 short. first went straight to tp, second stopped me out', 'taken long 9:42: win | taken short 10:05: loss'],
      ['9:42 long and 10:05 short. both hit my stop', 'taken long 9:42: loss | taken short 10:05: loss'],
      ['9:42 long and 10:05 short. closed both green', 'taken long 9:42: win | taken short 10:05: win'],
      ['9:42 long and 10:05 short, both closed green', 'taken long 9:42: win | taken short 10:05: win'],
      ['9:42 long and 10:05 short, both closed at be', 'taken long 9:42: breakeven | taken short 10:05: breakeven'],
      ['9:42 long and 10:05 short, both went to target', 'taken long 9:42 | taken short 10:05'],
      ['9:36 long\n9:58 short\nfirst hit target, second got stopped', 'taken long 9:36: win | taken short 9:58: loss'],
      ['9:42 long +12 tp\n10:05 short tp\nboth hit target', 'taken long 9:42: win | taken short 10:05: win'],
      ['two setups today, 9:39 long and 10:26 short\nfroze on the first one completely, took the second one for +13', 'missed long 9:39: froze | taken short 10:26: win']
    ])('%s', says)
  })
  describe('finished ones that stay taken', () => {
    it.each([
      ['9:40 long +12\n10:20 short +8\nhesitated on the second one', 'taken long 9:40: win | taken short 10:20: win'],
      ['9:40 long +12\n10:20 short +8\nhesitated on the short', 'taken long 9:40: win | taken short 10:20: win'],
      ['9:40 long +12\n10:20 short +8\nfroze on the first one for a sec', 'taken long 9:40: win | taken short 10:20: win'],
      ['9:40 long +12\n10:20 short +8\nskipped the long at vwap', 'taken long 9:40: win | taken short 10:20: win | missed long: choice'],
      ['9:40 long +12\n10:20 short +8\nmissed the long at the lows', 'taken long 9:40: win | taken short 10:20: win | missed long'],
      ['pdl long 9:42 small size', 'taken long 9:42'],
      ['clean long at 10:13, +18, already hit my max loss', 'missed long 10:13: ?choice, ran 18']
    ])('%s', says)
  })
  describe('what is said of one, and not of the next', () => {
    it.each([
      ['9:56 gap long, watched it go\ngot in long at 10:23, held to target', 'missed long 9:56 | taken long 10:23: win'],
      ['9:56 long, watched it go. took the long at 10:23, held to target', 'missed long 9:56 | taken long 10:23: win'],
      ['skipped the 9:45 long, too choppy and the 9:56 long went 30 without me', 'missed long 9:45: choice | missed long 9:56: ran 30'],
      ['wanted the 9:55 short but froze and the 10:08 long went 30 without me', 'missed short 9:55: froze | missed long 10:08: ran 30'],
      ['chickened out of the 9:48 long, then the 9:55 long was perfect, missed it', 'missed long 9:48: fear | missed long 9:55'],
      ['too scared to take the 9:40 long and the 10:20 short', 'missed long 9:40: fear | missed short 10:20: fear'],
      ['missed the first 10 points of the 9:42 long, didnt chase the rest', 'missed long 9:42: ran 10'],
      ['missed the first part of the 9:42 long, didnt chase the rest', 'missed long 9:42'],
      ['missed the first 10 points of the 9:42 long, got in after, +8', 'taken long 9:42: win'],
      ['my buddy had a rough day\n9:42 long stopped\n10:05 short stopped', 'nothing'],
      ['had a good day\n9:42 long +10\n10:05 short +5', 'taken long 9:42: win | taken short 10:05: win'],
      ['copied my trades from tradovate\n9:42 long +10\n10:05 short -5', 'taken long 9:42: win | taken short 10:05: loss'],
      ['jake had two today\n9:42 long +10\n10:05 short -5\ni had one\n10:30 long +4', 'taken long 10:30: win']
    ])('%s', says)
  })
  describe('what is said of the next one', () => {
    it.each([
      ['no hesitation on the 9:42 long, 12 points. didnt take the 10:05 short', 'taken long 9:42: win | missed short 10:05'],
      ['didnt hesitate on the 9:42 long, froze on the 10:05 short', 'taken long 9:42 | missed short 10:05: froze'],
      ['no hesitation on the 9:42 long today\ntoo scared to take the 10:05 short', 'taken long 9:42 | missed short 10:05: fear'],
      ['no hesitation on the 9:42 long\nno fill on the 10:05 short', 'taken long 9:42 | missed short 10:05: noFill'],
      ['let the 9:42 long run to pdh\ndidnt take the 10:05 short', 'taken long 9:42 | missed short 10:05'],
      ['let the 9:42 long run to pdh. froze on the 10:05 short', 'taken long 9:42 | missed short 10:05: froze'],
      ['didnt miss the 9:42 long\ndidnt take the 10:05 short', 'taken long 9:42 | missed short 10:05'],
      ['glad i didnt skip the 9:42 long. didnt take the 10:05 short', 'taken long 9:42 | missed short 10:05'],
      ['missed the first 10 points of the 9:42 long, still got 20\nfroze on the 10:05 short', 'taken long 9:42: win | missed short 10:05: froze'],
      ['no hesitation on the long but froze on the short', 'taken long | missed short: froze']
    ])('%s', says)
  })
  describe('it worked, and they were in it or not', () => {
    it.each([
      ['the 9:42 long worked, +12, was scared but held', 'taken long 9:42: win'],
      ['the 9:42 long worked, +12, hesitated but took it', 'taken long 9:42: win'],
      ['the 9:42 long worked, +12, was late but got in', 'taken long 9:42: win'],
      ['the 10:05 short worked, +15, hesitated but clicked', 'taken short 10:05: win'],
      ['the 10:05 short paid, +15, too scared to take 2 cons', 'taken short 10:05: win'],
      ['the 10:05 short worked, +15, shouldve taken 2 contracts', 'taken short 10:05: win'],
      ['the 9:42 long worked, +12, would have been 24 with 2 cons', 'taken long 9:42: win'],
      ['the 9:42 long worked, +12, never took heat', 'taken long 9:42: win'],
      ['my 9:42 long worked, +12, hesitated on it tho', 'taken long 9:42: win']
    ])('%s', says)
  })
  describe('a perfect one, with what it ran', () => {
    it.each([
      ['perfect short at 10:05, +40, didnt see it', 'missed short 10:05: ?away, ran 40'],
      ['perfect short at 10:05, +40, didnt like it', 'missed short 10:05: ?choice, ran 40'],
      ['perfect short at 10:05, +40, second guessed it', 'missed short 10:05: ?doubt, ran 40'],
      ['clean short at 10:05, +30, hit my daily loss already', 'missed short 10:05: ?choice, ran 30'],
      ['clean short at 10:05, +30, i just sat there', 'missed short 10:05: froze, ran 30'],
      ['perfect short at 10:05, +40, jake took it', 'nothing'],
      ['clean short at 10:05, +30, my buddy took it', 'nothing']
    ])('%s', says)
  })
  describe('no hesitation, and so taken', () => {
    it.each([
      ['didnt hesitate on the 9:42 long, didnt take any heat, +20', 'taken long 9:42: win'],
      ['let the 9:42 long run to pdh, was in a meeting, +22', 'taken long 9:42: win'],
      ['let the 9:42 long run, didnt take any off, +22', 'taken long 9:42: win'],
      ['let the 9:42 long run to pdh, didnt give it back', 'taken long 9:42'],
      ['finally let the 9:42 long run, didnt touch it', 'taken long 9:42'],
      ['no hesitation on the 9:42 long, set and forget, was in a meeting when tp hit', 'taken long 9:42: win'],
      ['no hesitation on the 9:42 long, missed my target by 2 ticks, out at +14', 'taken long 9:42: win'],
      ['didnt hesitate on the 9:42 long. didnt take another trade', 'taken long 9:42'],
      ['didnt hesitate on the 9:42 long, just let it work, 16 points', 'taken long 9:42: win'],
      ['didnt hesitate on the 9:42 long, not sure why i cut it so early', 'taken long 9:42']
    ])('%s', says)
  })
  describe('said of both', () => {
    it.each([
      ['took two longs today, 9:42 and 10:05. hesitated on both', 'taken long 9:42 | taken long 10:05'],
      ['took a long at 9:42 and a short at 10:05. nervous on both but held', 'taken long 9:42 | taken short 10:05'],
      ['took longs at 9:42 and 10:05. was late on both', 'taken long 9:42 | taken long 10:05'],
      ['two trades today, long at 9:42 and short at 10:05. late on both', 'taken long 9:42 | taken short 10:05'],
      ['took two longs today, 9:42 and 10:05. scared on both, still green', 'taken long 9:42 | taken long 10:05'],
      ['took a long at 9:42 and a short at 10:05. hesitated on both, both worked', 'taken long 9:42: ?win | taken short 10:05: ?win'],
      ['took a long at 9:42 and a short at 10:05. got scared on both and closed early', 'taken long 9:42 | taken short 10:05']
    ])('%s', says)
  })
  describe('the first part of it missed, and the rest got or not', () => {
    it.each([
      ['missed the first part of the 9:42 long, was late, got the rest', 'taken long 9:42'],
      ['missed the first 10 points of the 9:42 long, hesitated, got the rest', 'taken long 9:42'],
      ['missed the first part of the 9:42 long, hesitated, still got 12 points', 'taken long 9:42: win'],
      ['missed the first 10 points of the 9:42 long, was on the phone, got the rest', 'taken long 9:42'],
      ['missed the last leg of the 9:42 long, got out too early', 'taken long 9:42'],
      ['missed the last part of the 9:42 long, got out at pdh', 'taken long 9:42'],
      ['missed the last part of the 9:42 long, took profit too early', 'taken long 9:42: win'],
      ['missed the last part of the 9:42 long, got out for 10 points', 'taken long 9:42: win'],
      ['missed the first part of the 9:42 long, got a late entry, tp', 'taken long 9:42: win'],
      ['missed the first part of the 9:42 long, got the second leg, +12', 'taken long 9:42: win']
    ])('%s', says)
  })
  describe('points with a word of praise', () => {
    it.each([
      ['took the 9:42 long, not bad, 14 points', 'taken long 9:42: win'],
      ['took the 9:42 long, damn nice, 14 points', 'taken long 9:42: win'],
      ['took the 9:42 long, didnt give it back, 14 points', 'taken long 9:42: win'],
      ['took the 9:42 long, didnt add, 14 points', 'taken long 9:42: win'],
      ['took the 9:42 long, went against me first, 14 points', 'taken long 9:42: win'],
      ['took the 9:42 long, was a little scared, 14 points', 'taken long 9:42: win'],
      ['took the 10:05 short, chased it a little, 18 points', 'taken short 10:05: win'],
      ['took the 10:05 short after a loser, 18 points', 'taken short 10:05: win'],
      ['took the 10:05 short, reversed right off pdh, 18 points', 'taken short 10:05: win']
    ])('%s', says)
  })
  describe('one trade, named by its setup', () => {
    it.each([
      ['one trade today, pdl long at 9:40', 'taken long 9:40'],
      ['pdh short 10:05, good fill', 'taken short 10:05'],
      ['pdl long at 9:40, 2 contracts', 'taken long 9:40'],
      ['gap long at 9:42, sold too early', 'taken long 9:42'],
      ['gap long at 9:42, cut it', 'taken long 9:42'],
      ['pdh short at 10:05, quick scalp', 'taken short 10:05'],
      ['2 trades today, pdl long 9:40 and gap short 10:20', 'taken long 9:40 | taken short 10:20'],
      ['took 2 trades today, london low long 9:42 and pdh short 10:15', 'taken long 9:42 | taken short 10:15'],
      ['9:42 long +8\npdh short 10:05, good fill', 'taken long 9:42: win | taken short 10:05'],
      ['pdl long at 9:40, gap short at 10:20. hit tp on both', 'taken long 9:40: win | taken short 10:20: win'],
      ['two setups today, pdl long at 9:40, gap short at 10:20. both green', 'taken long 9:40: win | taken short 10:20: win'],
      ['gap long at 9:42, loser', 'taken long 9:42: loss'],
      ['pdl long at 9:40, small winner', 'taken long 9:40: win'],
      ['pdh short 10:05, covered too early', 'taken short 10:05'],
      ['pdh short 10:05, got a bad fill', 'taken short 10:05'],
      ['judas short at 9:35, half size', 'taken short 9:35']
    ])('%s', says)
  })
  describe('two setups, and which of them was taken', () => {
    it.each([
      ['two setups today. pdl long 9:40 and gap short 10:20. missed the first, took the second', 'missed long 9:40 | taken short 10:20'],
      ['2 setups today. pdl long at 9:40, pdh short at 10:20. missed the first one, took the second one', 'missed long 9:40 | taken short 10:20'],
      ['two setups. london low long 9:42, pdh short 10:15. froze on the first, took the second', 'missed long 9:42: froze | taken short 10:15'],
      ['two setups. london low long 9:42, pdh short 10:15. took the first, froze on the second', 'taken long 9:42 | missed short 10:15: froze'],
      ['two setups today, 9:40 long and 10:20 short. took both, both green', 'taken long 9:40: win | taken short 10:20: win'],
      ['two setups today, 9:36 short and 10:09 short. took both, both tp', 'taken short 9:36: win | taken short 10:09: win'],
      ['two setups today, 9:40 long and 10:20 long. took both, first tp, second stopped', 'taken long 9:40: win | taken long 10:20: loss'],
      ['2 setups today. pdl long at 9:40 and gap short at 10:20. didnt take either', 'missed long 9:40 | missed short 10:20']
    ])('%s', says)
  })
  describe('two on the same side', () => {
    it.each([
      ['took the 9:40 long and 10:20 long. lost both', 'taken long 9:40: loss | taken long 10:20: loss'],
      ['caught the 9:40 short and 10:20 short. won both', 'taken short 9:40: win | taken short 10:20: win'],
      ['i took the 9:40 long and 10:20 long, stopped on both', 'taken long 9:40: loss | taken long 10:20: loss'],
      ['grabbed the 9:40 short and 10:20 short, hit target on both', 'taken short 9:40: win | taken short 10:20: win'],
      ['took the 9:40 long and 10:20 long, second one stopped', 'taken long 9:40 | taken long 10:20: loss'],
      ['took the 9:40 long and 10:20 long. one winner one loser', 'taken long 9:40 | taken long 10:20'],
      ['took the 9:40 long and 10:20 short. lost both', 'taken long 9:40: loss | taken short 10:20: loss']
    ])('%s', says)
  })
  describe('so much on the first, so much on the second', () => {
    it.each([
      ['9:40 long off pdl and 10:20 short off pdh, +8 on the first, -4 on the second', 'taken long 9:40: win | taken short 10:20: loss'],
      ['took the 9:40 long off pdl and 10:20 short off pdh. +8 on the first, -4 on the second', 'taken long 9:40: win | taken short 10:20: loss'],
      ['9:40 long off pdl and 10:20 short off the gap. +8 on the first one, -4 on the second one', 'taken long 9:40: win | taken short 10:20: loss'],
      ['took long at 9:43 and long at 10:00\n+29 on the first, -12 on the second', 'taken long 9:43: win | taken long 10:00: loss'],
      ['took the long at 9:40 and long at 10:20. +8 on the first, -4 on the second', 'taken long 9:40: win | taken long 10:20: loss'],
      ['took 9:33 long off asia low and 9:42 short off the sweep of the high, +24 on the first, -5 on the second', 'taken long 9:33: win | taken short 9:42: loss']
    ])('%s', says)
  })
  describe('two lines, and how each went', () => {
    it.each([
      ['9:40 long\n10:20 long, first won, second lost', 'taken long 9:40: win | taken long 10:20: loss'],
      ['9:40 long\n10:20 long, first one tp, second one stopped', 'taken long 9:40: win | taken long 10:20: loss'],
      ['9:33 short\n9:51 short, first stopped, second tp', 'taken short 9:33: loss | taken short 9:51: win'],
      ['9:33 long\n9:51 long, first one green, second one red', 'taken long 9:33: win | taken long 9:51: loss'],
      ['9:33 short\n9:51 short, first one lost, second one won', 'taken short 9:33: loss | taken short 9:51: win']
    ])('%s', says)
  })
  describe('away for both', () => {
    it.each([
      ['long at 9:40 and long at 10:20. was afk for both', 'missed long 9:40: away | missed long 10:20: away'],
      ['long at 9:40, long at 10:08. was afk for both', 'missed long 9:40: away | missed long 10:08: away'],
      ['two setups today, long at 9:40, long at 10:20\nwas afk for both', 'missed long 9:40: away | missed long 10:20: away'],
      ['long at 9:40 and long at 10:20. was at the store for both', 'missed long 9:40: away | missed long 10:20: away'],
      ['long at 9:40 and long at 10:20. was in a meeting for both', 'missed long 9:40: away | missed long 10:20: away'],
      ['long at 9:40 and long at 10:20. slept through both', 'missed long 9:40: away | missed long 10:20: away'],
      ['long at 9:40 and long at 10:20. wasnt at my desk for either', 'missed long 9:40: away | missed long 10:20: away'],
      ['long at 9:40 and short at 10:20. was afk for both', 'missed long 9:40: away | missed short 10:20: away']
    ])('%s', says)
  })
  describe('let go of it, let it go, let it run', () => {
    it.each([
      ['took the 9:42 long, let it go to pdh', 'taken long 9:42'],
      ['took the 9:42 long, let it run to pdh', 'taken long 9:42'],
      ['took the 9:42 long, let it go to pdh, +22', 'taken long 9:42: win'],
      ['took the 9:42 long. let it go to pdh', 'taken long 9:42'],
      ['took the 9:42 long, didnt take long, +12', 'taken long 9:42: win'],
      ['took the 9:42 long. didnt take long', 'taken long 9:42'],
      ['took the 9:42 long, tp. didnt take long', 'taken long 9:42: win'],
      ['9:42 long +12, missed the next one, was at lunch', 'taken long 9:42: win | missed long: away'],
      ['took the 9:42 long, tp, missed another long later', 'taken long 9:42: win | missed long'],
      ['no hesitation on the 9:42 long, was in a meeting, +22', 'taken long 9:42: win'],
      ['no hesitation on the 9:42 long, front ran my tp by 2 ticks, out at +14', 'taken long 9:42: win'],
      ['no hesitation on the 9:42 long, was never in doubt, tp', 'taken long 9:42: win'],
      ['no hesitation on the 9:42 long, 2 ticks from my target then reversed, out be', 'taken long 9:42: breakeven'],
      ['no hesitation on the 9:42 long, still mad i cut it at +8', 'taken long 9:42'],
      ['let my 9:42 long run to pdh, was on the phone the whole time', 'taken long 9:42'],
      ['no hesitation on the 9:42 long but shouldve taken it', 'missed long 9:42'],
      ['didnt hesitate on the 9:42 long, watched it go to my target', 'taken long 9:42']
    ])('%s', says)
  })
  describe('two trades told in one breath', () => {
    it.each([
      ['9:42 long and 10:05 short. held both to target', 'taken long 9:42: win | taken short 10:05: win'],
      ['9:42 long and 10:05 short, both off the 5m gap. first hit tp, second still on', 'taken long 9:42: win | taken short 10:05'],
      ['2 trades 1 win 1 loss. 9:36 long 9:58 short', 'taken long 9:36 | taken short 9:58'],
      ['9:36 long 9:58 short. both green', 'taken long 9:36: win | taken short 9:58: win'],
      ['2 trades today, 9:36 long 9:58 short', 'taken long 9:36 | taken short 9:58'],
      ['9:37 long, added at 9:41, both out at 6024\n10:08 short, stopped, small', 'taken long | taken short 10:08: loss'],
      ['let the 9:42 long run to pdh, didnt take another trade', 'taken long 9:42'],
      ['too scared for the 10:05 short', 'missed short 10:05: fear'],
      ['too scared on the 10:05 short', 'missed short 10:05: fear'],
      ['took the 9:42 long, +12, too scared for the 10:05 short', 'taken long 9:42: win | missed short 10:05: fear'],
      ['took the 9:42 long, too nervous for the next one', 'taken long 9:42 | missed long: fear'],
      ['9:42 long +12, 10:05 short -5. missed the long after', 'taken long 9:42: win | taken short 10:05: loss | missed long'],
      ['9:42 long\n10:05 short\nboth hit target and i was asleep', 'missed long 9:42 | missed short 10:05: away'],
      ['took a long at 9:42 and a short at 10:05. hesitated on the second one', 'taken long 9:42 | taken short 10:05'],
      ['took a long at 9:42 and a short at 10:05. was late on the second one', 'taken long 9:42 | taken short 10:05'],
      ['9:42 long, 10:05 short. was late on the second one', 'taken long 9:42 | missed short 10:05: ?away'],
      ['no hesitation on the 9:42 long, watched it the whole time, +12', 'taken long 9:42: win'],
      ['no hesitation on the 9:42 long, second contract never filled', 'taken long 9:42'],
      ['no hesitation on the 9:42 long, didnt get filled on the first try, got it on the second', 'taken long 9:42'],
      ['no hesitation on the 9:42 long, wasnt in it long, +4', 'taken long 9:42: win'],
      ['no hesitation on the 9:42 long. too tired to trade after that', 'taken long 9:42'],
      ['no hesitation on the 9:42 long. was too tired after that', 'taken long 9:42'],
      ['two trades today, long at 9:42 and short at 10:05. hesitated on both', 'taken long 9:42 | taken short 10:05'],
      ['two trades today. long at 9:42 and short at 10:05. got scared on both and cut them early', 'taken long 9:42 | taken short 10:05'],
      ['long at 9:42 and short at 10:05. late on both', 'missed long 9:42 | missed short 10:05']
    ])('%s', says)
  })
  describe('a plan or a bias, and the trades under it', () => {
    it.each([
      ['plan for today\nlong off 6902 sweep\nshort off 6935 sweep', 'nothing'],
      ['plan for today:\nlong off 6902 sweep\nshort off 6935 sweep', 'nothing'],
      ['plan\nlong off 6902 sweep\nshort off 6935 sweep', 'nothing'],
      ['todays plan\nlong off 6902 sweep\nshort off 6935 sweep\ntrades\n9:47 long off 6902, +20', 'taken long 9:47: win'],
      ['plan for today\nlong 6902\nshort 6940\ntook the 9:47 long, +20', 'taken long 9:47: win'],
      ['plan for tomorrow\nonly a+ setups\nlong 6902 short 6940', 'nothing'],
      ['plan for tomorrow\nlong 6902 short 6940', 'nothing'],
      ['only a+ setups\nlong 6902 short 6940', 'nothing'],
      ['game plan\nwait for the open\nlong off pdl sweep, target 6930\nshort off pdh sweep, target 6900\n9:47 long off pdl, +20\n10:20 short off pdh, didnt take it', 'taken long 9:47: win | missed short 10:20'],
      ['bias long today\n9:31 short off pdh, didnt take it', 'missed short 9:31'],
      ['bias long\n9:31 short off pdh, didnt take it', 'missed short 9:31'],
      ['watching for longs at 6902\n9:47 long, +20', 'taken long 9:47: win'],
      ['my plan was to long the 6902 sweep\n9:47 long, +20', 'taken long 9:47: win'],
      ['plan for tomorrow\nwait for 9:45\nshort pdh 6944 if it sweeps', 'nothing'],
      ['looking for a long off pdl\ndidnt get it', 'nothing'],
      ['scenarios\nif it sweeps pdl, long\nif it takes pdh, short\n9:42 short off pdh, +14', 'taken short 9:42: win'],
      ['plan for today:\n- long pdl sweep\n- short pdh sweep\n- max 2 trades\n9:42 short off pdh, +14\n10:05 long, missed it', 'taken short 9:42: win | missed long 10:05'],
      ['waiting for a short at 6940\ngot it 9:52, +12', 'taken short 9:52: win'],
      ['the plan was short pdh. took it at 9:52, +12', 'taken short 9:52: win'],
      ['no trades, plan for tomorrow\nlong 6902', 'nothing']
    ])('%s', says)
  })
  describe('what a friend called, half size, and what came after', () => {
    it.each([
      ['took my own 9:52 long, +11', 'taken long 9:52: win'],
      ['sams calls today\n9:40 long nq, hit\n10:15 short nq, stopped\ni didnt follow any of them\n9:52 long, +11', 'taken long 9:52: win'],
      ['sams calls today\n9:40 long nq, hit\n10:15 short nq, stopped\ni didnt follow any of them\ntook the 9:52 long, +11', 'taken long 9:52: win'],
      ['sams calls today\n9:40 long nq, hit\n10:15 short nq, stopped\ni didnt follow any of them', 'nothing'],
      ['10:35 vwap long, was scared, half size, -3', 'taken long 10:35: loss'],
      ['9:44 pdl long, was scared, took it anyway, +12\n10:35 vwap long, was scared, half size, -3', 'taken long 9:44: win | taken long 10:35: loss'],
      ['9:42 short off the 4h ob, beautiful, +26\nmissed whatever came after', 'taken short 9:42: win'],
      ['9:42 short off the 4h ob, +26\nmissed everything after 10', 'taken short 9:42: win'],
      ['9:53 long add, red, 4 points', 'taken long 9:53: loss'],
      ['9:53 long, red, 4 points\nmissed everything after 10', 'taken long 9:53: loss'],
      ['10:12 vwap long again, -3\n10:40 skipped the third one and it ran 22', 'taken long 10:12: loss | missed long 10:40: ran 22'],
      ['10:12 vwap long, -3\n10:40 skipped one', 'taken long 10:12: loss | missed 10:40'],
      ['9:42 long +12\n10:15 skipped the second one, ran 20', 'taken long 9:42: win | missed long 10:15: ran 20'],
      ['9:41 21380 long 2 mnq\n9:47 21410 sold one\n9:55 21432 sold the other', 'taken long 9:41: win'],
      ['long 21380 at 9:41\nsold half at 21410\nsold the rest at 21432', 'taken long 9:41'],
      ['9:46 judas, waited, didnt short the fake move', 'nothing'],
      ['didnt chase the fake move up at 9:35', 'nothing'],
      ['one a+ setup at 9:53, long 6909\ntarget 6925, got it 10:14', 'taken long 9:53: win'],
      ['the setup came at 9:57, short off the breaker\nclosed at 6908 for +11', 'taken short 9:57: win'],
      ['trade one 9:46 short, 1r loss\ntrade two 10:14 short, 2r win', 'taken short 9:46: loss | taken short 10:14: win'],
      ['9:46 short, 1r loss\n10:14 short, 2r win', 'taken short 9:46: loss | taken short 10:14: win']
    ])('%s', says)
  })
  describe('whole mornings, line by line', () => {
    it.each([
      ['i was long from 9:42, +15\n10:10 mike called a short, i skipped it cause my bias was up\nit lost so good', 'taken long 9:42: win'],
      ['trade two 10:14 short, 2r win\na third setup came at 10:52, long, i left it alone\nit was a loser so good', 'taken short 10:14: win | missed long 10:52: choice'],
      ['10:14 short, +20\n10:52 long setup, i left it alone\nit was a loser so good', 'taken short 10:14: win | missed long 10:52: choice'],
      ['9:41 21380 long 2 mnq\n9:47 21410 sold one\n9:55 21432 sold the other\n10:19 21460 short setup, had it, didnt click\n21400 now', 'taken long 9:41: win | missed short 10:19: froze'],
      ['9:45 consolidation 6918 6924\n9:57 fakeout up, short, 6926, tp 6915', 'taken short 9:57'],
      ['9:45 range 6918 6924\n9:57 short, 6926, tp 6915', 'taken short 9:57'],
      ['missed london cause of the alarm\nny open 9:42 short off the 4h ob, beautiful, +26', 'taken short 9:42: win'],
      ['missed london, overslept\n9:42 short +26', 'taken short 9:42: win'],
      ['pdh sweep and smt at 9:46, shorted it\n6934 entry 6940 stop 6912 target\ngot target', 'taken short 9:46: win'],
      ['9:46 short\n6934 entry, 6940 stop, 6912 target\nhit target', 'taken short 9:46: win'],
      ['9:37 long at 6900, stop 6894\n10:02 stopped at 6906, +6', 'taken long 9:37: win'],
      ['shouldve taken\n9:45 long, had it marked and everything', 'missed long 9:45'],
      ['9:45 long, had it marked and everything, didnt take it', 'missed long 9:45'],
      ['10:05 short at pdh, hesitated and it dropped 30', 'missed short 10:05: froze, ran 30'],
      ['10:05 short, hesitated, it dropped 30', 'missed short 10:05: froze, ran 30'],
      ['10:10 long off london low, +22', 'taken long 10:10: win'],
      ['9:50 same idea short again, be', 'taken short 9:50: breakeven'],
      ['9:33 short, chased it, -9\n9:50 same idea short again, be\n10:10 long off london low, +22', 'taken short 9:33: loss | taken short 9:50: breakeven | taken long 10:10: win'],
      ['9:42 long off london low sweep, +12', 'taken long 9:42: win'],
      ['9:42 long off asia low, +22', 'taken long 9:42: win'],
      ['9:41 long, got in late, +6\nskipped the 10:05 short, i had a call', 'taken long 9:41: win | missed short 10:05: away'],
      ['what i should have taken\n9:42 long\n10:08 long\nboth went 30', 'missed long 9:42: ran 30 | missed long 10:08: ran 30'],
      ['10:40 skipped the third one and it ran 22', 'missed 10:40: ran 22'],
      ['9:44 long, stopped, -5\ngot back in at 9:51, +18', 'taken long 9:44: loss | taken long 9:51: win'],
      ['9:44 long, stopped, -5\ngot back in at 9:51 same idea, +18', 'taken long 9:44: loss | taken long 9:51: win'],
      ['10:05 there was a short but i dont short on fridays\nit dropped 20', 'missed short 10:05: choice, ran 20'],
      ['9:40 long off vwap, tp\n10:05 there was a short but i dont short on fridays\nit dropped 20', 'taken long 9:40: win | missed short 10:05: choice, ran 20'],
      ['long at 9:58 for 8', 'taken long 9:58'],
      ['taken today\nlong at 9:58 for 8\nlong at 10:52 for -4', 'taken long 9:58 | taken long 10:52: loss'],
      ['10:15 ok one trade, short, +9', 'taken short 10:15: win'],
      ['came back, 11:05, long at the lows, took it, +5', 'taken long 11:05: win'],
      ['10:15 short, +9\nwent for a walk\ncame back, 11:05, long at the lows, took it, +5', 'taken short 10:15: win | taken long 11:05: win'],
      ['10:23 short setup, i waited for a candle close and it was gone', 'missed short 10:23: choice'],
      ['10:20 short, too tilted, let it go', 'missed short 10:20: choice'],
      ['9:41 long 6911 stop 6908, hit', 'taken long 9:41: loss'],
      ['9:58 long 6908 stop 6902, target 6925, there we go', 'taken long 9:58: win'],
      ['10:15 long. pdl sweep. in at 6904. sl 6899. ouch', 'taken long 10:15: loss'],
      ['theo short at 10:21 stopped, i was in the same one, stopped too', 'taken short 10:21: loss']
    ])('%s', says)
  })
  describe('a range, and the prices of a trade', () => {
    it.each([
      ['9:45 consolidation 6918 6924', 'nothing'],
      ['9:45 chop 6918 6924', 'nothing'],
      ['9:45 range 6918 6924', 'nothing'],
      ['9:45 consolidation between 6918 and 6924', 'nothing'],
      ['9:57 short, 6926, tp 6915', 'taken short 9:57'],
      ['9:45 consolidation 6918 6924\n9:57 short, 6926, tp 6915', 'taken short 9:57'],
      ['9:45 chopping 6918 to 6924\n9:57 short, 6926, tp 6915', 'taken short 9:57'],
      ['9:45 opening range 6918 6924\n9:57 short, 6926, tp 6915', 'taken short 9:57'],
      ['9:45 balance 6918 6924\n9:57 short, 6926, tp 6915', 'taken short 9:57'],
      ['9:46 short\n6934 entry 6940 stop 6912 target\ngot target', 'taken short 9:46: win'],
      ['entry 6934 stop 6940 target 6912, got target', 'taken: win'],
      ['9:46 short, entry 6934 stop 6940 target 6912, got target', 'taken short 9:46: win'],
      ['9:46 short\nentry 6934, stop 6940, target 6912\ngot target', 'taken short 9:46: win'],
      ['short 9:46, 6934 entry, 6940 sl, 6912 tp, hit tp', 'taken short 9:46: win'],
      ['9:46 short, 6934 in, 6912 out', 'taken short 9:46: win'],
      ['9:46 short\n6934 entry 6940 stop\nstopped', 'taken short 9:46: loss'],
      ['9:55 21432 sold the other\n10:19 21460 short setup, had it, didnt click', 'taken short 9:55 | missed short 10:19: froze'],
      ['9:41 21380 long 2 mnq\n9:55 21432 sold the other\n10:19 21460 short setup, had it, didnt click', 'taken long 9:41: win | missed short 10:19: froze'],
      ['9:41 21380 long 2 mnq\n9:47 21410 sold one\n9:55 21432 sold the other\n10:19 short setup, didnt click', 'taken long 9:41: win | missed short 10:19: froze'],
      ['9:41 long 21380, 2 mnq\nsold one at 21410\nsold the other at 21432', 'taken long 9:41: win'],
      ['9:41 21380 long 2 mnq\n9:47 21410 sold one\n9:55 21432 sold the other\n10:19 21460 short setup, had it, didnt click', 'taken long 9:41: win | missed short 10:19: froze']
    ])('%s', says)
  })
  describe('had it marked, waited for it, hit the target or the stop', () => {
    it.each([
      ['9:45 long, had it marked', 'nothing'],
      ['9:45 long, had it marked and everything', 'nothing'],
      ['9:45 long, had it and everything, didnt take it', 'missed long 9:45'],
      ['didnt take the 9:45 long, had it on my screen', 'missed long 9:45'],
      ['9:42 long, didnt take it\n10:08 long, didnt take it\nboth went 30', 'missed long 9:42: ran 30 | missed long 10:08: ran 30'],
      ['missed two longs, 9:42 and 10:08, both ran 30', 'missed long 9:42: ran 30 | missed long 10:08: ran 30'],
      ['missed the 9:42 long and the 10:08 long, both ran 30', 'missed long 9:42: ran 30 | missed long 10:08: ran 30'],
      ['9:42 long, missed it\n10:08 long, missed it\nboth ran 30', 'missed long 9:42: ran 30 | missed long 10:08: ran 30'],
      ['10:05 short at pdh, hesitated and it dropped 30\ngood day overall, followed the plan', 'missed short 10:05: froze, ran 30'],
      ['9:42 long off london low sweep, +12\n10:05 short at pdh, hesitated and it dropped 30', 'taken long 9:42: win | missed short 10:05: froze, ran 30'],
      ['9:42 long off london low sweep, +12\n10:05 short at pdh, hesitated and it dropped 30\ngood day overall, followed the plan\nrule for tomorrow: dont freeze on the second setup', 'taken long 9:42: win | missed short 10:05: froze, ran 30'],
      ['there was a short at 10:05 but i dont short on fridays', 'missed short 10:05: choice'],
      ['10:05 there was a short but i didnt want it', 'missed short 10:05: choice'],
      ['10:05 there was a short, i dont short on fridays\nit dropped 20', 'missed short 10:05: choice, ran 20'],
      ['long at 9:58 for 8 points', 'taken long 9:58: win'],
      ['long at 9:58 for 8 pts\nlong at 10:52 for -4 pts', 'taken long 9:58: win | taken long 10:52: loss'],
      ['9:42 short 6934, held to target, got my target', 'taken short 9:42: win'],
      ['9:42 short, got tp', 'taken short 9:42: win'],
      ['9:42 short, target hit', 'taken short 9:42: win'],
      ['9:42 short, almost got target', 'taken short 9:42'],
      ['9:42 short, didnt get target', 'taken short 9:42'],
      ['9:41 long 6911 stop 6908, stopped', 'taken long 9:41: loss'],
      ['9:41 long 6911, stop 6908 hit', 'taken long 9:41: loss'],
      ['9:41 long 6911, stop hit', 'taken long 9:41: loss'],
      ['9:58 long 6908, target 6925 hit', 'taken long 9:58: win'],
      ['short 6934 at 9:46, stop 6940, target 6912, hit', 'taken short 9:46: win'],
      ['9:46 short 6934, 6912 target hit', 'taken short 9:46: win']
    ])('%s', says)
  })
  describe('the same idea again', () => {
    it.each([
      ['9:50 same idea short, be', 'taken short 9:50: breakeven'],
      ['9:50 short again, be', 'taken short 9:50: breakeven'],
      ['9:50 same short again, be', 'taken short 9:50: breakeven'],
      ['9:33 short, chased it, -9\n9:50 same idea short again, be', 'taken short 9:33: loss | taken short 9:50: breakeven'],
      ['9:42 long, almost got target', 'taken long 9:42'],
      ['9:37 long, stop 6894\n10:02 stopped at 6906, +6', 'taken long 9:37: win'],
      ['9:37 tapped 6900, long\nclosed at 6906, +6', 'taken long 9:37: win'],
      ['9:37 tapped 6900, long, +6', 'taken long 9:37: win'],
      ['9:37 at 6900, long, +6', 'taken long 9:37: win'],
      ['9:37 swept the low, long, +6', 'taken long 9:37: win'],
      ['9:37 broke up, long, failed, -6', 'taken long 9:37: loss'],
      ['opening range 6910 6922\n9:46 broke up, long, failed, back in range, -6', 'taken long 9:46: loss']
    ])('%s', says)
  })
  describe('where the stop ended up, and trades that stand by themselves', () => {
    it.each([
      ['9:37 long, stop 6894\n9:50 at 6912, trailed to 6906\n10:02 stopped at 6906, +6', 'taken long 9:37: win'],
      ['9:37 long\n10:02 stopped at 6906, +6', 'taken long 9:37: win'],
      ['9:50 long, sl\ntook the 9:54 long, +20', 'taken long 9:50: loss | taken long 9:54: win'],
      ['9:50 long, sl\ngot back in at 9:54, +20', 'taken long 9:50: loss | taken long 9:54: win'],
      ['9:44 long, -5\ngot back in at 9:51 same idea, held it to pdh, +18', 'taken long 9:44: loss | taken long 9:51: win'],
      ['9:42 long\n10:05 short\none got stopped and the other hit tp', 'taken long 9:42 | taken short 10:05'],
      ['9:42 long\n10:05 short\n1 win 1 loss, +4 on the day', 'taken long 9:42 | taken short 10:05'],
      ['9:42 long\n10:05 short\n2 for 2', 'taken long 9:42: win | taken short 10:05: win'],
      ['took two longs at 9:42 and 10:05', 'taken long 9:42 | taken long 10:05'],
      ['jake short at 10:21, i took the same one, +8', 'taken short 10:21: win'],
      ['10:01 long win\ncut it too early', 'taken long 10:01: win'],
      ['10:01 long again, +15\nback to breakeven', 'taken long 10:01: win'],
      ['10:01 long again, +15\ntook the rest of the day off', 'taken long 10:01: win'],
      ['10:01 long again, +15\nyesterday i lost 2 in a row', 'taken long 10:01: win'],
      ['9:42 long, watched it go 30 points\n10:15 long tp', 'missed long 9:42: ran 30 | taken long 10:15: win'],
      ['9:36 short, +10\nthen a long at 10:01 for 15\ndone for the day', 'taken short 9:36: win | taken long 10:01'],
      ['took a long at 9:42, made 12. took a long at 10:15, lost 6', 'taken long 9:42: win | taken long 10:15: loss'],
      ['10:19 long there, i dont know, my bias was short, let it pass, 14 points', 'missed long 10:19: choice, ran 14'],
      ['9:42 long, moved stop to be after the second push, stopped out', 'taken long 9:42: breakeven'],
      ['9:42 long, let it round trip from +15 to be', 'taken long 9:42: breakeven'],
      ['long 7290 gap, stop 7284', 'taken long'],
      ['9:42 gap long\nscaled out\nrunner stopped be', 'taken long 9:42'],
      ['9:58 long, stopped be\nfirst win of the week', 'taken long 9:58: breakeven'],
      ['9:42 long\n10:05 short\ngreen day', 'taken short 10:05'],
      ['9:42 long\n10:05 short\nlong worked, short stopped', 'taken long 9:42: win | taken short 10:05: loss'],
      ['the 9:44 short went 30 without me\nim done', 'missed short 9:44: ran 30'],
      ['10:20 short, tp1 hit then stopped be on the runner', 'taken short 10:20']
    ])('%s', says)
  })
  describe('sold in parts, and never got to the target', () => {
    it.each([
      ['9:41 long 21380, 2 mnq\nsold one at 21410\nsold the other one at 21432', 'taken long 9:41: win'],
      ['9:41 long 21380\nsold half at 21410\nsold the rest at 21432', 'taken long 9:41'],
      ['long 21380\nsold one at 21410\nsold the other at 21432', 'taken long: win'],
      ['9:41 long 21380, sold one at 21410, sold the other at 21432', 'taken long 9:41: win'],
      ['short 21432 at 9:41\ncovered one at 21410\ncovered the other at 21380', 'taken short 9:41: win'],
      ['9:41 short 21432, 2 mnq\nbought one back at 21410\nbought the other back at 21380', 'taken short 9:41: win'],
      ['9:41 long 21380\nsold it at 21410', 'taken long 9:41: win'],
      ['9:42 short, didnt get to target, closed it at +6', 'taken short 9:42: win'],
      ['9:42 short, didnt hit target', 'taken short 9:42'],
      ['9:41 long 21380, 3 mnq\nsold one at 21410\nsold another at 21432\nsold the last at 21440', 'taken long 9:41: win'],
      ['9:41 long 6902\n9:50 sold half at 6912\n9:58 sold the rest at 6920\n10:20 sold the 6931 retest, +8', 'taken long 9:41 | taken short 10:20: win'],
      ['9:41 long 6902, tp at 6912\nsold 6931 at 10:20, tp', 'taken long 9:41: win | taken short 10:20: win'],
      ['9:41 long, sold one at +10, sold the other at +18', 'taken long 9:41: win'],
      ['long 6902, sold one 6910, other one 6918', 'taken long: win'],
      ['9:41 long 6902\nsold one at 6910\nother one stopped be', 'taken long 9:41: breakeven'],
      ['9:42 short, never got to my target, closed it at +6', 'taken short 9:42: win'],
      ['9:42 short, almost hit target, then stopped be', 'taken short 9:42: breakeven'],
      ['9:42 short, price never got to target', 'taken short 9:42'],
      ['9:41 long, +10\n10:05 sold one at 6931, +8', 'taken long 9:41: win | taken short 10:05: win'],
      ['9:41 long 6902, out at 6912\n10:05 sold another at 6931, stopped 6936', 'taken long 9:41: win | taken short 10:05: loss'],
      ['9:41 long 6902, sold half at 6910, stopped be on the rest', 'taken long 9:41'],
      ['9:41 long 6902\n9:44 bought another at 6899\n9:52 sold both at 6915', 'taken long 9:41: win'],
      ['9:41 long 6902\n9:50 sold 1 at 6912\n10:02 sold 1 at 6920', 'taken long 9:41: win'],
      ['long 2 at 6902, sold 1 at 6910, sold 1 at 6918', 'taken long: win'],
      ['9:41 long 6902\n9:50 sold it at 6912\n9:55 sold 6914, covered 6906', 'taken long 9:41: win | taken short 9:55: win']
    ])('%s', says)
  })
  describe('bought more of it, and sold it all', () => {
    it.each([
      ['9:41 long 6902\n9:44 added at 6899\n9:52 out of both at 6915', 'taken long 9:41: win'],
      ['9:41 long 6902, added at 6899, out at 6915', 'taken long 9:41: win'],
      ['9:41 short 6930, sold another at 6934, covered both at 6920', 'taken short 9:41: win'],
      ['9:41 short 6930\n9:45 sold one more at 6934\ncovered all at 6920', 'taken short 9:41: win'],
      ['9:41 long 6902\nbought more at 6899\nsold all at 6915', 'taken long 9:41: win'],
      ['bought 6902, bought 6899, sold both 6915', 'taken long: win'],
      ['9:41 long 6902\n9:50 sold 1 at 6912\n10:02 sold 1 at 6920, covered 6910', 'taken long 9:41: win | taken short 10:02: win'],
      ['9:41 long 6902, +10\n9:58 bought another at 6920, -4', 'taken long 9:41: win | taken long 9:58: loss'],
      ['9:41 long off pdl, bought another on the retest, tp', 'taken long 9:41: win'],
      ['9:41 short 6930, sold 1 at 6934, covered both 6920', 'taken short 9:41: win'],
      ['9:42 long, tp. got another at 9:58, stopped', 'taken long 9:42: win | taken long 9:58: loss']
    ])('%s', says)
  })
  describe('lost, green, failed and squeezed, said of the chart', () => {
    it.each([
      ['9:42 short off the failed breakout', 'taken short 9:42'],
      ['9:42 short off the failed breakout, tp', 'taken short 9:42: win'],
      ['9:42 short off the failed breakout, stopped', 'taken short 9:42: loss'],
      ['9:42 long off the green candle close, stopped', 'taken long 9:42: loss'],
      ['9:42 long, nq was green, stopped out', 'taken long 9:42: loss'],
      ['9:42 long after shorts got squeezed, tp', 'taken long 9:42: win'],
      ['9:42 long, never saw a green tick, -6', 'taken long 9:42: loss'],
      ['9:42 short after we lost 6900, tp', 'taken short 9:42: win'],
      ['9:42 short, sellers lost it, stopped', 'taken short 9:42: loss'],
      ['9:42 long, made back the loss, 14 points', 'taken long 9:42: win'],
      ['9:42 long, stopped out in profit', 'taken long 9:42: win'],
      ['9:42 long, buyers got trapped, stopped', 'taken long 9:42: loss'],
      ['9:42 long, paid up for it, stopped', 'taken long 9:42: loss'],
      ['missed the 9:42 long, sellers got stopped out, ran 30', 'missed long 9:42: ran 30']
    ])('%s', says)
  })
  describe('a stop hunt, a level that held, and a long let go there', () => {
    it.each([
      ['missed the 9:42 long off the stop hunt', 'missed long 9:42'],
      ['missed the 9:42 long off the stop run', 'missed long 9:42'],
      ['missed the 9:42 long after the stop raid, ran 40', 'missed long 9:42: ran 40'],
      ['missed the 9:42 long off the liquidity grab, hesitated', 'missed long 9:42: froze'],
      ['9:42 long off the stop hunt, tp', 'taken long 9:42: win'],
      ['9:42 long off the stop hunt, stopped', 'taken long 9:42: loss'],
      ['missed the 9:42 long when pdl held', 'missed long 9:42'],
      ['missed the 9:42 long once pdl held, ran 25', 'missed long 9:42: ran 25'],
      ['missed the 9:42 long after they ran the stops', 'missed long 9:42'],
      ['missed the 9:42 short after it failed to hold the low', 'missed short 9:42'],
      ['missed the 9:42 long after getting stopped on the short', 'missed long 9:42 | taken short: loss']
    ])('%s', says)
  })
  describe('whatever the setup is called, and a time that is part of its name', () => {
    it.each([
      ['9:42 long off the 10am macro, didnt take it', 'missed long 9:42'],
      ['10:12 10am reversal long, hesitated', 'missed long 10:12: froze'],
      ['10:12 long, 10am reversal, +12', 'taken long 10:12: win'],
      ['missed the 10am reversal long at 10:12', 'missed long 10:12'],
      ['missed the 10am reversal, long', 'missed long 10:00'],
      ['missed the 10am reversal', 'missed 10:00'],
      ['took the 10am reversal long, +20', 'taken long 10:00: win'],
      ['longed the 10am reversal at 10:12, tp', 'taken long 10:12: win'],
      ['10:05 long off the 9:30 low, didnt take it', 'missed long 10:05'],
      ['10:05 long, 9:30 low, +12', 'taken long 10:05: win'],
      ['9:30 candle low held, 9:42 long, +12', 'taken long 9:42: win'],
      ['9:42 long, market maker buy model, +12', 'taken long 9:42: win'],
      ['9:42 short pdh rejection +15', 'taken short 9:42: win'],
      ['9:42 short previous day high +15', 'taken short 9:42: win'],
      ['9:42 long sell side sweep, tp', 'taken long 9:42: win'],
      ['shorted the double top at 9:42 and got stopped', 'taken short 9:42: loss'],
      ['longed the double bottom at 9:42, tp', 'taken long 9:42: win'],
      ['9:42 short, failed breakout, i froze and it ran 35', 'missed short 9:42: froze, ran 35'],
      ['buy stops above pdh at 9:42. shouldve taken the short. ran 60 without me', 'missed short 9:42: ran 60'],
      ['9:42 short pdh rejection +15 if i took it', 'nothing'],
      ['9:42 short pdh rejection', 'nothing'],
      ['9:42 short pdh rejection tp', 'taken short 9:42: win'],
      ['9:42 short pdh rejection hit tp', 'taken short 9:42: win'],
      ['9:42 long double bottom tp\n10:05 short double top stopped', 'taken long 9:42: win | taken short 10:05: loss'],
      ['9:42 short breaker loss', 'taken short 9:42: loss'],
      ['9:42 long win\n10:05 short loss\n10:40 long miss', 'taken long 9:42: win | taken short 10:05: loss | missed long 10:40'],
      ['9:42 long skip +20', 'missed long 9:42: ran 20'],
      ['9:42 long too late +20', 'missed long 9:42: away, ran 20']
    ])('%s', says)
  })
  describe('what kind of trade it was, and its result', () => {
    it.each([
      ['9:42 long textbook +12, 10:05 short revenge -6', 'taken long 9:42: win | taken short 10:05: loss'],
      ['9:42 long fomo -5', 'taken long 9:42: loss'],
      ['9:42 long late entry +5', 'taken long 9:42: win'],
      ['9:42 long half size +5', 'taken long 9:42: win'],
      ['9:42 long half size, tp', 'taken long 9:42: win'],
      ['10:05 short full size stopped', 'taken short 10:05: loss'],
      ['9:42 long too early -5', 'taken long 9:42: loss'],
      ['9:42 long no confirmation -8', 'taken long 9:42: loss'],
      ['9:42 long perfect +20', 'taken long 9:42: win'],
      ['9:42 long alert at the low', 'nothing'],
      ['9:42 long level marked', 'nothing'],
      ['9:42 long total +20', 'nothing']
    ])('%s', says)
  })
  describe('if it holds, with a time', () => {
    it.each([
      ['if pdl holds im long at 9:42', 'nothing'],
      ['if we sweep pdl im long at 9:45', 'nothing'],
      ['if it holds i go long at 9:45', 'nothing'],
      ['if pdl holds im long. it held, took it at 9:42, tp', 'taken long 9:42: win'],
      ['im long at 9:42', 'taken long 9:42']
    ])('%s', says)
  })
})
