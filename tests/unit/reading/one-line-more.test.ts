/**
 * More of the ways a line of a day is really written (one-line.test.ts), one group for each kind that was once read wrong: the setup's name
 * ahead of its side, what the day made behind one that was let go, "didnt hesitate", "shouldve skipped it", "missed the first, took the second".
 */
import { describe, it } from 'vitest'
import { says } from './as-told'

describe('more lines of a day, as Q tells them', () => {
  describe('a list with a setup before the side', () => {
    it.each([
      ['pdh short 9:50 +10\ngap long 10:15 missed', 'taken short 9:50: win | missed long 10:15'],
      ['pdh short 9:50 win\ngap long 10:15 missed', 'taken short 9:50: win | missed long 10:15'],
      ['took pdh short 9:50 +10\ngap long 10:15 missed', 'taken short 9:50: win | missed long 10:15'],
      ['london long 9:42 +8\nbreaker short 10:10 hesitated, ran 20', 'taken long 9:42: win | missed short 10:10: froze, ran 20'],
      ['9:50 pdh short, +10\n10:15 gap long, missed it, ran 20', 'taken short 9:50: win | missed long 10:15: ran 20'],
      ['9:42 long +8\n10:10 short hesitated', 'taken long 9:42: win | missed short 10:10: froze'],
      ['pdh short 9:50 +10, gap long 10:15 missed', 'taken short 9:50: win | missed long 10:15'],
      ['pdh short 9:50 +10\ngap long 10:15 no fill', 'taken short 9:50: win | missed long 10:15: noFill'],
      ['pdh short 9:50 +10\ngap long 10:15 scared', 'taken short 9:50: win | missed long 10:15: fear'],
      ['pdh short 9:50 -6\ngap long 10:15 skipped', 'taken short 9:50: loss | missed long 10:15: ?choice'],
      ['pdh short 9:50\ngap long 10:15', 'taken short 9:50 | taken long 10:15'],
      ['pdh short 9:50 +10\ngap long 10:15 +12', 'taken short 9:50: win | taken long 10:15: win'],
      ['pdh short 9:50 missed\ngap long 10:15 +12', 'missed short 9:50 | taken long 10:15: win']
    ])('%s', says)
  })
  describe('up or down on the day is no side', () => {
    it.each([
      ['missed the order block at 9:52, already down 200 on the day', 'missed 9:52'],
      ['missed the breaker at 10:12, was down on the day', 'missed 10:12'],
      ['missed the 5m gap at 10:05, was up 300 and didnt want to give it back', 'missed 10:05: ?choice'],
      ['missed the london low sweep at 9:42, was down 300 already', 'missed long 9:42'],
      ['skipped the order block at 10:12. already up 400', 'missed 10:12: ?choice'],
      ['didnt take the equal highs at 10:20, down 2R and scared', 'missed short 10:20: fear'],
      ['missed the order block at 9:52, was up on the day', 'missed 9:52'],
      ['missed the order block at 9:52, went up 20', 'missed long 9:52: ran 20'],
      ['missed the breaker at 10:12, dropped 20', 'missed short 10:12: ran 20'],
      ['missed the order block at 9:52, it was up 20 in a minute', 'missed long 9:52: ran 20'],
      ['missed the breaker at 10:12, was already down two trades', 'missed 10:12']
    ])('%s', says)
  })
  describe('be stop hit', () => {
    it.each([
      ['9:44 long, be stop hit, went to pdh without me', 'taken long 9:44: breakeven'],
      ['short 9:50, be stop hit, then dropped 20', 'taken short 9:50: breakeven'],
      ['long 9:42 be stop hit', 'taken long 9:42: breakeven'],
      ['long 9:42, be stop got tagged', 'taken long 9:42: ?breakeven'],
      ['long 9:42, stop hit', 'taken long 9:42: loss'],
      ['long 9:42, breakeven stop hit', 'taken long 9:42: breakeven'],
      ['long 9:42, stopped at be', 'taken long 9:42: breakeven'],
      ['long 9:42, be stop was hit', 'taken long 9:42: breakeven']
    ])('%s', says)
  })
  describe('scared but held it', () => {
    it.each([
      ['long 9:42, was scared but held it, +12', 'taken long 9:42: win'],
      ['short 9:50 pdh, was nervous but stayed in, +10', 'taken short 9:50: win'],
      ['short pdh 9:50\ni was so nervous but held\n+16', 'taken short 9:50: win'],
      ['long 9:42, was scared but took it, +12', 'taken long 9:42: win'],
      ['long 9:42, scared so i didnt hold it', 'taken long 9:42'],
      ['long 9:42, was scared, ran 12', 'missed long 9:42: fear, ran 12'],
      ['long 9:42, nervous but stuck with it, +9', 'taken long 9:42: win']
    ])('%s', says)
  })
  describe('didnt hesitate', () => {
    it.each([
      ['didnt hesitate on the 9:42 long, +12', 'taken long 9:42: win'],
      ['9:42 long, didnt hesitate, +12', 'taken long 9:42: win'],
      ['no hesitation on the 9:50 short, +10', 'taken short 9:50: win'],
      ['didnt hesitate on the breaker short at 10:12. stopped tho', 'taken short 10:12: loss'],
      ['didnt chicken out on the 9:42 long, +12', 'taken long 9:42: win'],
      ['9:42 long, no hesitation, +12', 'taken long 9:42: win'],
      ['hesitated on the 9:42 long, ran 12', 'missed long 9:42: froze, ran 12'],
      ['9:42 long, wasnt scared this time, +12', 'taken long 9:42: win']
    ])('%s', says)
  })
  describe('didnt miss it', () => {
    it.each([
      ['didnt miss the 9:42 long today, +12', 'taken long 9:42: win'],
      ['didnt miss the pdh short this time, 9:50, +12', 'taken short 9:50: win'],
      ['not missing the london low sweep today. in long 9:42', 'taken long 9:42'],
      ['didnt miss the london low sweep today, in at 9:43, +18', 'taken long 9:43: win'],
      ['finally didnt miss one. long 9:42, +15', 'taken long 9:42: win'],
      ['didnt miss much today', 'nothing']
    ])('%s', says)
  })
  describe('a regretted one was taken', () => {
    it.each([
      ['i shouldve skipped the 10:12 short, -5', 'taken short 10:12: loss'],
      ['shouldve passed on the 9:30 open long, stopped', 'taken long 9:30: loss'],
      ['shouldnt have taken the 9:42 long, scared money, -6', 'taken long 9:42: loss'],
      ['shouldve skipped the 9:42 long', 'taken long 9:42'],
      ['shouldnt have taken the 9:42 long, -6', 'taken long 9:42: loss'],
      ['shouldnt have skipped the 9:42 long', 'missed long 9:42: ?choice'],
      ['shouldve taken the 9:42 long', 'missed long 9:42'],
      ['glad i skipped the 9:42 long', 'missed long 9:42: ?choice']
    ])('%s', says)
  })
  describe('hesitated on the way in', () => {
    it.each([
      ['short off equal highs 10:20, hesitated so got a worse entry, +9', 'taken short 10:20: win'],
      ['short off equal highs 10:20\nhesitated a bit on entry\n+9', 'taken short 10:20: win'],
      ['long 9:42, hesitated then got in, +9', 'taken long 9:42: win'],
      ['long 9:42, hesitated, got in late, +9', 'taken long 9:42: win'],
      ['long 9:42, hesitated, ran 9', 'missed long 9:42: froze, ran 9']
    ])('%s', says)
  })
  describe('against', () => {
    it.each([
      ['glad i passed on the 9:46 short, went 12 against', 'missed short 9:46: ?choice, ran -12'],
      ['almost took the short at 9:46, glad i passed, it went 12 against', 'missed short 9:46: ?choice, ran -12'],
      ['skipped the short at 9:46, went 12 against', 'missed short 9:46: ?choice, ran -12'],
      ['short at 9:46 skipped, glad, it went 12 against', 'missed short 9:46: ?choice, ran -12'],
      ['skipped the 10:05 gap long, it failed and went 10 the other way', 'missed long 10:05: ?choice, ran -10'],
      ['skipped the short at 9:46, went 12 against me', 'missed short 9:46: ?choice, ran -12']
    ])('%s', says)
  })
  describe('out before in', () => {
    it.each([
      ['bailed on the 9:44 long before entry, didnt like the candle', 'missed long 9:44: choice'],
      ['bailed on the 10:05 short before it filled, looked weak', 'missed short 10:05: ?choice'],
      ['bailed on the 10:05 short before i got filled', 'missed short 10:05: ?choice'],
      ['bailed on the 9:44 long before target', 'taken long 9:44']
    ])('%s', says)
  })
  describe('took a loss', () => {
    it.each([
      ['i was short at 9:51 at the low, bad location, took a 7 point loss.', 'taken short 9:51: loss'],
      ['went long at 9:52 off the 15m gap and took a 5 point loss', 'taken long 9:52: loss'],
      ['shorted at 9:51 and took a 5 pt loss on it', 'taken short 9:51: loss'],
      ['took the long at 9:51, took a 7 point loss', 'taken long 9:51: loss'],
      ['forced a short at 11 and took a 6 point loss on that', 'taken short 11:00: loss'],
      ['long at 9:51, took the 5 point loss', 'taken long 9:51: loss'],
      ['long at 9:51, cut it for a 4 point loss', 'taken long 9:51: loss'],
      ['long at 9:51, took an 8 point hit', 'taken long 9:51: loss'],
      ['long at 9:51, took a loss of 7 points', 'taken long 9:51: loss'],
      ['long at 9:51, took a small loss', 'taken long 9:51: loss'],
      ['long at 9:51, was a 5 point loss', 'taken long 9:51: loss'],
      ['long at 9:51, took 7 points', 'taken long 9:51: win'],
      ['long at 9:51, took a 7 point win', 'taken long 9:51: win'],
      ['long at 9:51, took 7 points off the table', 'taken long 9:51: win']
    ])('%s', says)
  })
  describe('the day\'s points are no distance', () => {
    it.each([
      ['missed the long at 11:20, was scared. finished the day +10 points', 'missed long 11:20: fear'],
      ['missed the long at 11:20, was scared. overall green day, +10 points', 'missed long 11:20: fear'],
      ['missed the long at 11:20. green day anyway, +15', 'missed long 11:20'],
      ['missed the long at 11:20. ended the day up 12 points', 'missed long 11:20'],
      ['missed the long at 11:20, ended the day +12 points', 'missed long 11:20'],
      ['missed the long at 11:20. still made 20 points today so im happy', 'missed long 11:20'],
      ['missed the long at 11:20. finished +15 points, good day', 'missed long 11:20'],
      ['missed the long at 11:20. total for today +15 points', 'missed long 11:20'],
      ['missed the long at 11:20\nday: +14 points, 2 wins 1 loss', 'missed long 11:20'],
      ['missed the long at 11:20. range of the day was 60 points', 'missed long 11:20'],
      ['missed the long at 11:20. up 12 points on the day', 'missed long 11:20'],
      ['missed the long at 11:20, ran 30 the rest of the day', 'missed long 11:20: ran 30'],
      ['missed the long at 11:20. went 30 points', 'missed long 11:20: ran 30']
    ])('%s', says)
  })
  describe('the sweep\'s time and the setup\'s', () => {
    it.each([
      ['swept the low at 9:26, long at 9:28, i hesitated and missed it', 'missed long 9:28: froze'],
      ['we tagged the monthly high at 10 and the short at 10:02 was textbook. i didnt take it, i was afraid', 'missed short 10:02: fear'],
      ['asia high got taken at 9:42 and the short at 9:47 was right there and i missed it', 'missed short 9:47'],
      ['sweep at 9:31 and then i went long at 9:40. target hit', 'taken long 9:40: win'],
      ['swept the pdl at 9:31, took the long at 9:40', 'taken long 9:40'],
      ['we took the pdh at 9:38, i shorted at 9:42', 'taken short 9:42'],
      ['ran the pdh at 9:31. the short at 9:40 was clean, i missed it', 'missed short 9:40'],
      ['swept the low at 9:26, missed the long', 'missed long 9:26']
    ])('%s', says)
  })
  describe('another one of the same side', () => {
    it.each([
      ['9:30 short after the sweep, 21 points, that made the day.\n11:10 there was one more short but i sat that one out, lunch time setups dont work for me.', 'taken short 9:30: win | missed short 11:10: choice'],
      ['that was a short at 9:48, breaker plus fvg on the 2m, got 11 points out of it. there was another short at 10:35 but i let it go on purpose, i had my goal', 'taken short 9:48: win | missed short 10:35: choice'],
      ['9:48 long off the fvg, 11 points\n10:35 another long, i was scared and let it go', 'taken long 9:48: ?win | missed long 10:35: fear'],
      ['9:48 short after the sweep, 21 points, great trade\n10:35 second short but i skipped it', 'taken short 9:48: win | missed short 10:35: ?choice'],
      ['took the short at 9:48. there was another short at 10:35 but i skipped it', 'taken short 9:48 | missed short 10:35: ?choice'],
      ['9:48 short, lost 6\n10:35 another short, skipped it', 'taken short 9:48: loss | missed short 10:35: ?choice']
    ])('%s', says)
  })
  describe('a friend took it', () => {
    it.each([
      ['there was talk in the group of a long at 11:30 but i was done by then. jake took that and lost.', 'nothing'],
      ['there was a long at 11:30 in the group. jake took it and won 20 points', 'nothing'],
      ['there was a long at 11:30 but i didnt take it. jake took that and lost.', 'missed long 11:30'],
      ['long at 9:22, made 13 points.\njake took the short at 10:15 and lost, i stayed out', 'taken long 9:22: win'],
      ['there was a long at 11:30 but i didnt take it. mike took that and lost.', 'missed long 11:30'],
      ['missed the long at 11:30. sarah took it and made 20', 'missed long 11:30: ?ran 20'],
      ['missed the long at 11:30. my buddy took it and made 20', 'missed long 11:30: ?ran 20']
    ])('%s', says)
  })
  describe('already gone', () => {
    it.each([
      ['missed the short at 11:05, came back from lunch and it was already gone', 'missed short 11:05: away'],
      ['came back and saw the short at 11:05 already gone, was away from the desk for it', 'missed short 11:05: away'],
      ['sat down at 9:30 and the long at 9:15 was already gone', 'missed long 9:15: away'],
      ['missed the long at 9:15, it was already gone when i got to the desk', 'missed long 9:15: away'],
      ['missed the long at 9:15, already gone by the time i saw it', 'missed long 9:15: away'],
      ['missed the long at 9:15, it was gone', 'missed long 9:15: ?away'],
      ['missed the long at 9:15, price never came back', 'missed long 9:15: neverCame']
    ])('%s', says)
  })
  describe('finally got one', () => {
    it.each([
      ['in the afternoon i finally got one, long at 1:05 off the 1h order block, 14 points.', 'taken long 13:05: win'],
      ['the short at 10:33 happened while i was in a meeting. in the afternoon i finally got one, long at 1:05 off the 1h order block, 14 points.', 'missed short 10:33: away | taken long 13:05: win'],
      ['finally got one, long at 10:40, 14 points', 'taken long 10:40: win']
    ])('%s', says)
  })
  describe('first, second', () => {
    it.each([
      ['three longs in total at 9:27, 9:59 and 10:36.\nfirst one i missed, second one didnt fill, third one i got and made 15 points on it.', 'missed long 9:27 | missed long 9:59: noFill | taken long 10:36: win'],
      ['two shorts today, 9:27 and 10:36. missed the first, took the second', 'missed short 9:27 | taken short 10:36'],
      ['longs at 9:27 and 10:36. missed the first one, got the second one for 12 points', 'missed long 9:27 | taken long 10:36: win'],
      ['two longs, 9:27 and 10:36. missed both, was scared', 'missed long 9:27: fear | missed long 10:36: fear'],
      ['two setups today, long at 9:27 and short at 10:36. took the long for 10, missed the short', 'taken long 9:27: ?win | missed short 10:36']
    ])('%s', says)
  })
  describe('a good setup that did not work', () => {
    it.each([
      ['short at 9:40 at the top of the fvg, stop above it, lost 6 points. good setup, just didnt work.\ni looked for a long later but there was never a real setup.', 'taken short 9:40: loss'],
      ['short at 9:40 at the top of the fvg, stop above it, lost 6 points. good setup, just didnt work.', 'taken short 9:40: loss'],
      ['one trade, one loss, following the rules. short at 9:40 at the top of the fvg, stop above it, lost 6 points. good setup, just didnt work.', 'taken short 9:40: loss']
    ])('%s', says)
  })
  describe('a limit that did not fill', () => {
    it.each([
      ['had a limit for the long at 9:31 at 6010.25, it turned at 6010.50 and my order was not filled. didnt chase. price came back at 10:05 and i got in long at 6014, stop 6008, out at 6030. 16 points.', 'missed long 9:31: noFill | taken long 10:05: win'],
      ['had a limit for the long at 9:31 at 6010.25, it turned at 6010.50 and my order was not filled.', 'missed long 9:31: noFill']
    ])('%s', says)
  })
  describe('the two more', () => {
    it.each([
      ['short 9:50 at pdh, was +10 and gave it all back', 'taken short 9:50: ?breakeven'],
      ['scared to click on the 10:05 gap long, then took the 10:20 one for +9', 'missed long 10:05: fear | taken long 10:20: win']
    ])('%s', says)
  })
  describe('what the stop came to', () => {
    it.each([
      ['took the 9:44 long, moved to be, stop hit', 'taken long 9:44: breakeven'],
      ['took the 9:44 long, trailed the stop, stop hit +6', 'taken long 9:44: win'],
      ['long 9:44, stopped at -4', 'taken long 9:44: loss'],
      ['long 9:44, moved to be at +8, target hit', 'taken long 9:44: win'],
      ['long 9:44, moved stop to be, came back and took me out, then ran 30', 'taken long 9:44: breakeven'],
      ['short 6930 at 9:50, moved to be, stop hit', 'taken short 9:50: breakeven']
    ])('%s', says)
  })
  describe('done by then, or too scared to turn around', () => {
    it.each([
      ['there was a long at 11:30 but i was done by then. jake took it and lost.', 'missed long 11:30: choice'],
      ['there was a long at 11:20 and i was too scared to flip after being short all morning', 'missed long 11:20: fear'],
      ['there was talk in the group of a long at 11:30 but i was done by then', 'nothing'],
      ['long at 9:22, 13 points. i was done by then', 'taken long 9:22: win']
    ])('%s', says)
  })
  describe('a list of those let go ends where one is taken', () => {
    it.each([
      ['i let two go. the long at 9:18 looked weak to me so i stayed out. the short at 10:33 i was in a meeting.\nin the afternoon i finally got one, long at 1:05 off the 1h order block, 14 points.', 'missed long 9:18: choice | missed short 10:33: away | taken long 13:05: win'],
      ['missed two longs at 9:18 and 10:02. then i got one, long at 1:05, 14 points', 'missed long 9:18 | missed long 10:02 | taken long 13:05: win'],
      ['pdh short 9:50 +10\ngap long 10:15 scared\nbreaker 10:40 -5', 'taken short 9:50: win | missed long 10:15: fear | taken 10:40: loss']
    ])('%s', says)
  })
  describe('let run, and let go', () => {
    it.each([
      ['let the 9:42 long run to pdh, +22', 'taken long 9:42: win'],
      ['let the 9:42 long run without me', 'missed long 9:42'],
      ['watched the 9:42 long run without me', 'missed long 9:42'],
      ['let the 9:52 order block go, was already down 2 trades', 'missed 9:52'],
      ['missed the first 10 points of the long at 9:42 but got the rest', 'taken long 9:42'],
      ['long at 9:05 and short at 9:40. took the first off early, let the second run', 'taken long 9:05 | taken short 9:40']
    ])('%s', says)
  })
  describe('what it made, and what it would have', () => {
    it.each([
      ['the long at 9:05 worked, +10. there was a short later but i was done', 'taken long 9:05: win | missed short: choice'],
      ['the short at 9:05 failed, -6. the long at 9:20 paid, +15', 'taken short 9:05: loss | taken long 9:20: win'],
      ['the long at 9:05 would have worked, +10', 'missed long 9:05: ran 10'],
      ['the long at 9:05 worked but i wasnt in it, +10', 'missed long 9:05: ran 10']
    ])('%s', says)
  })
  describe('with prices as well as times', () => {
    it.each([
      ['long 6912 at 9:42, was scared but held it, +12', 'taken long 9:42: win'],
      ['long 6912 at 9:42 +8, short 6930 at 10:10 missed', 'taken long 9:42: win | missed short 10:10'],
      ['long 6912 at 9:42 +8\nshort 6930 at 10:10 missed, ran 20', 'taken long 9:42: win | missed short 10:10: ran 20'],
      ['didnt hesitate on the 6912 long, +12', 'taken long: win'],
      ['scared to click the 6912 long, then took the 6918 one for +9', 'missed long: fear | taken: win'],
      ['took a 7 point loss on the 6912 long', 'taken long: loss']
    ])('%s', says)
  })
  describe('a stop at breakeven, or at a win, where it was moved there', () => {
    it.each([
      ['long 9:44, moved to be, it came back a bit then hit target', 'taken long 9:44: win'],
      ['long 9:44, moved to be, target hit, stopped for the day', 'taken long 9:44: win'],
      ['long 9:44, moved to be, price came back, held it, +20', 'taken long 9:44: win'],
      ['long 9:44 stop -8 tp +20, hit tp', 'taken long 9:44: win'],
      ['long 9:44, stop at -8, target +20. stopped', 'taken long 9:44: loss'],
      ['long 9:44, forgot to move my stop to be, stopped out', 'taken long 9:44: loss'],
      ['long 9:44, shouldve moved to be, stopped', 'taken long 9:44: loss'],
      ['long 9:44, didnt move to be, got stopped', 'taken long 9:44: loss'],
      ['long 9:44, stopped out before i could move to be', 'taken long 9:44: loss'],
      ['long 9:44, didnt hesitate and moved to be, stop hit', 'taken long 9:44: breakeven'],
      ['long 9:44, moved to be. stop hit. then it ran 30', 'taken long 9:44: breakeven'],
      ['long 9:44, moved to be, wicked out by a tick', 'taken long 9:44: breakeven'],
      ['long 9:44, moved to be too early, stopped, then it ran 40', 'taken long 9:44: breakeven'],
      ['long 9:44, moved stop to +5, got tagged', 'taken long 9:44: win'],
      ['short 9:50, trailed stop to +5, stopped', 'taken short 9:50: win'],
      ['long 9:44, stopped in the green', 'taken long 9:44: win'],
      ['long 9:44, trailed, stop hit at +12', 'taken long 9:44: win']
    ])('%s', says)
  })
  describe('"took" is taken, whatever list it stands in', () => {
    it.each([
      ['missed the first setup. took pdh short 9:50 +10', 'taken short 9:50: win'],
      ['missed the 9:05 long. took the pdh short 9:50 +10', 'missed long 9:05 | taken short 9:50: win'],
      ['missed both of my setups. pdh sweep short at 8:45, gap long at 10:10', 'missed short 8:45 | missed long 10:10'],
      ['missed both of my setups. pdh sweep short at 8:45, gap long at 10:10. then took the 10:40 short, +8', 'missed short 8:45 | missed long 10:10 | taken short 10:40: win'],
      ['missed 2 trades this morning and took one. pdh short 9:50 +10', 'missed | missed | taken short 9:50: win'],
      ['took 2 setups today. pdh short 9:50 +10, gap long 10:15 -4', 'taken short 9:50: win | taken long 10:15: loss']
    ])('%s', says)
  })
  describe('a doubt says more than that it was let go', () => {
    it.each([
      ['skipped the 9:40 short, wasnt sure', 'missed short 9:40: doubt'],
      ['there was a long at 10:15 and i let it go, didnt trust it', 'missed long 10:15: doubt'],
      ['skipped the 9:40 short on purpose', 'missed short 9:40: choice']
    ])('%s', says)
  })
})
