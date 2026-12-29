/**
 * One line of a day as Q tells it: taken or let go, which side and when, why, how far it went and how it ended. In the
 * words a day is really written in, where one word turns it: "closed too early, ran 30 without me" is one that was taken.
 * Behind a "?": said so, or nothing said of it, and never something else.
 */
import { describe, it } from 'vitest'
import { says } from './as-told'

describe('one line of a day, as Q tells it', () => {
  describe('being done for the day is no stop', () => {
    it.each([
      ['took the long at 9:05, got 15 points and stopped', 'taken long 9:05: ?win'],
      ['took the long at 9:05 for 10 points, then stopped', 'taken long 9:05: ?win'],
      ['took the long at 9:05, made 15 points. then stopped', 'taken long 9:05: ?win'],
      ['took the long at 9:05, +10 and stopped for the day', 'taken long 9:05: win'],
      ['long at 9:05 +10pts then stopped for the day', 'taken long 9:05: win'],
      ['took the long at 9:05, +10 points, then stopped for the day', 'taken long 9:05: win'],
      ['took the long at 9:05, made 10 points then stopped trading', 'taken long 9:05: ?win'],
      ['took the short at 9:05 for 12, stopped there', 'taken short 9:05: ?win'],
      ['took the long at 9:05, stopped for 8 points', 'taken long 9:05: loss'],
      ['took the long at 9:05, stopped for a loss', 'taken long 9:05: loss'],
      ['took the long at 9:05, stopped for 8', 'taken long 9:05: loss'],
      ['took the long at 9:05, stopped', 'taken long 9:05: loss'],
      ['took the long at 9:05, then stopped', 'taken long 9:05: loss'],
      ['took the long at 9:05, was up 10 points, then stopped', 'taken long 9:05: ?loss'],
      ['took the long at 9:05, was up 10 then got stopped', 'taken long 9:05: ?loss'],
      ['took the long at 9:05, got stopped for the 2nd time today', 'taken long 9:05: loss'],
      ['took the long at 9:05, lost 8 points and stopped for the day', 'taken long 9:05: loss'],
      ['took the long at 9:05, lost 8 points, then stopped', 'taken long 9:05: loss'],
      ['took the long at 9:05, stopped out for the day', 'taken long 9:05: ?loss']
    ])('%s', says)
  })
  describe('a reason is of then, and not of now or of the next one', () => {
    it.each([
      ['missed the long at 9:12, ran 30. too choppy now', 'missed long 9:12: ran 30'],
      ['missed the long at 9:12 ran 30. waiting for a pullback', 'missed long 9:12: ran 30'],
      ['missed the long at 9:12, ran 30\nwaiting for a pullback now', 'missed long 9:12: ran 30'],
      ['missed the short at 9:40. waiting for the 10am candle close', 'missed short 9:40'],
      ['missed the short at 9:40. now im nervous for the next one', 'missed short 9:40'],
      ['missed the short at 9:40. too choppy after that', 'missed short 9:40'],
      ['missed the short at 9:40. forgot to eat', 'missed short 9:40'],
      ['missed the short at 9:40. not sure what to do next', 'missed short 9:40'],
      ['missed the short at 9:40. dont trust this market now', 'missed short 9:40'],
      ['missed the short at 9:40. im done for the day', 'missed short 9:40'],
      ['missed the short at 9:40. gonna be late to work', 'missed short 9:40'],
      ['missed the short at 9:40. waiting on news at 10', 'missed short 9:40'],
      ['missed the short at 9:40. not sure about the next one', 'missed short 9:40'],
      ['missed the short at 9:40. stop was too big', 'missed short 9:40: choice'],
      ['missed the short at 9:40. too scared', 'missed short 9:40: fear'],
      ['missed the short at 9:40. was scared', 'missed short 9:40: fear'],
      ['missed the short at 9:40. hesitated', 'missed short 9:40: froze'],
      ['missed the short at 9:40. was late', 'missed short 9:40: away'],
      ['missed the short at 9:40. too choppy', 'missed short 9:40: choice'],
      ['missed the short at 9:40. wasnt sure', 'missed short 9:40: doubt'],
      ['missed the short at 9:40. didnt trust it', 'missed short 9:40: doubt'],
      ['missed the short at 9:40. was waiting for a pullback', 'missed short 9:40: ?neverCame'],
      ['missed the short at 9:40 waiting for a pullback', 'missed short 9:40: ?neverCame'],
      ['missed the short at 9:40, waiting for the candle close', 'missed short 9:40: ?choice'],
      ['missed the short at 9:40. forgot to set my alert', 'missed short 9:40: ?away'],
      ['missed the short at 9:40. overslept', 'missed short 9:40: away'],
      ['missed the short at 9:40. wasnt sure again', 'missed short 9:40: doubt'],
      ['missed the short at 9:40. got distracted again', 'missed short 9:40: away'],
      ['missed the short at 9:40. waiting for it to set up again', 'missed short 9:40'],
      ['missed the short at 9:40. next time dont hesitate', 'missed short 9:40'],
      ['missed the short at 9:40. im always too late', 'missed short 9:40: away']
    ])('%s', says)
  })
  describe('how far it went, and not what was made, wanted or left to a target', () => {
    it.each([
      ['missed the long at 9:12, was already up 12 points', 'missed long 9:12'],
      ['missed the short at 9:40, already made 12 points', 'missed short 9:40'],
      ['missed the long at 9:12, had just lost 8 points', 'missed long 9:12'],
      ['missed the long at 9:12, was looking for 30 points', 'missed long 9:12'],
      ['missed the short at 9:40, wanted 20 points', 'missed short 9:40'],
      ['missed the long at 9:12, 30 points to target', 'missed long 9:12: ?ran 30'],
      ['missed the long at 9:12, was down 20 points already', 'missed long 9:12'],
      ['missed the long at 9:12, up 15 already on the day', 'missed long 9:12'],
      ['missed the long at 9:12, had already banked 20', 'missed long 9:12'],
      ['missed the long at 9:12, wouldve made 30 points', 'missed long 9:12: ran 30'],
      ['missed the long at 9:12, would have been 30 points', 'missed long 9:12: ran 30'],
      ['missed the long at 9:12, couldve made 30', 'missed long 9:12: ?ran 30'],
      ['missed the long at 9:12, ran 30 points to target', 'missed long 9:12: ran 30'],
      ['missed the long at 9:12, went 30', 'missed long 9:12: ran 30'],
      ['missed the long at 9:12, up 30 points', 'missed long 9:12: ran 30'],
      ['missed the long at 9:12, it went up 30', 'missed long 9:12: ran 30'],
      ['missed the short at 9:40, dropped 22', 'missed short 9:40: ran 22'],
      ['missed the short at 9:40, down 22 points', 'missed short 9:40: ?ran 22'],
      ['missed the short at 9:40, 22 points', 'missed short 9:40: ran 22'],
      ['missed the short at 9:40, missed out on 22 points', 'missed short 9:40: ran 22'],
      ['missed the short at 9:40, lost out on 22 points', 'missed short 9:40: ?ran 22'],
      ['missed the short at 9:40, left 22 points on the table', 'missed short 9:40: ran 22'],
      ['missed the long at 9:12, it was already up 12 when i sat down', 'missed long 9:12: ran 12'],
      ['missed the long at 9:12, i was up 20 points already', 'missed long 9:12'],
      ['missed the long at 9:12, price was up 12 already', 'missed long 9:12: ran 12']
    ])('%s', says)
  })
  describe('one closed too early was taken, however far it ran after', () => {
    it.each([
      ['short at 9:05 closed too early, ran 30 without me', 'taken short 9:05'],
      ['closed the 9:05 short too early at +5, dropped 30 without me', 'taken short 9:05: ?win'],
      ['exited the 9:05 long early, went 30 without me', 'taken long 9:05'],
      ['long at 9:05 +5, was scared so i closed it early', 'taken long 9:05: win'],
      ['long at 9:05 made 5, hesitated on the exit', 'taken long 9:05: win'],
      ['took the long at 9:05 closed too early at +5 then ran 30 without me', 'taken long 9:05: win'],
      ['long at 9:05 out at +5, ran another 30 without me', 'taken long 9:05: win'],
      ['long at 9:05, got out too early, went 30 without me', 'taken long 9:05'],
      ['long at 9:05 cut it early cause i was scared, ran 30', 'taken long 9:05'],
      ['sold the 9:05 long way too early, ran another 40 without me', 'taken long 9:05'],
      ['covered the 9:05 short early, dumped 30 more without me', 'taken short 9:05'],
      ['long at 9:05 went without me, ran 30', 'missed long 9:05: ran 30'],
      ['long at 9:05, was too scared, ran 30', 'missed long 9:05: fear, ran 30'],
      ['long at 9:05 hesitated, ran 30 without me', 'missed long 9:05: froze, ran 30'],
      ['short at 9:05 ran 30 without me', 'missed short 9:05: ran 30'],
      ['missed the long at 9:05, closed my charts too early, ran 30 without me', 'missed long 9:05: ran 30'],
      ['long at 9:05, was scared to hold it, ran 30 without me', 'taken long 9:05'],
      ['bailed on the 9:05 long, ran 40 after', 'taken long 9:05'],
      ['got out of the 9:05 long at be', 'taken long 9:05: breakeven'],
      ['sold the 9:05 long at 9:20 for 12 points', 'taken long 9:05: win'],
      ['bought back my short at 9:20', 'taken short 9:20'],
      ['long at 9:05, closed it at -5', 'taken long 9:05: loss'],
      ['short at 9:05, covered it up 6', 'taken short 9:05: win'],
      ['long at 9:05, out way too soon at +3', 'taken long 9:05: win'],
      ['market closed early, missed the long at 9:05', 'missed long 9:05'],
      ['left early for work, missed the long at 9:05, ran 40 without me', 'missed long 9:05: ran 40']
    ])('%s', says)
  })
  describe('how the trade ended, and not the colour of the market or how it stood at first', () => {
    it.each([
      ['took the long at 9:05, was green at first, lost 6', 'taken long 9:05: loss'],
      ['took the long at 9:05, was green but lost 6', 'taken long 9:05: loss'],
      ['long at 9:05 lost 6, market was green', 'taken long 9:05: loss'],
      ['took the long at 9:05, was red at first, made 10', 'taken long 9:05: win'],
      ['took the long at 9:05, market was red all morning, +20', 'taken long 9:05: win'],
      ['short at 10:05, candle closed red, held to target', 'taken short 10:05: ?win'],
      ['took the long at 9:05, ES was red', 'taken long 9:05'],
      ['took the long at 9:05, nq was green', 'taken long 9:05'],
      ['took the long at 9:05, closed green', 'taken long 9:05: win'],
      ['took the long at 9:05, green', 'taken long 9:05: win'],
      ['took the long at 9:05, closed it red', 'taken long 9:05: ?loss'],
      ['took the long at 9:05, ended green', 'taken long 9:05: win'],
      ['took the long at 9:05, finished red', 'taken long 9:05: ?loss']
    ])('%s', says)
  })
  describe('of two in one breath each has its own ending', () => {
    it.each([
      ['long at 9:05 stopped, took it again at 9:15 and it worked', 'taken long 9:05: loss | taken long 9:15: ?win'],
      ['long at 9:05 failed, took it again at 9:15 and it worked', 'taken long 9:05: ?loss | taken long 9:15: ?win'],
      ['long at 9:05 lost. took it again at 9:15 and won', 'taken long 9:05: loss | taken long 9:15: win'],
      ['long at 9:05 stopped, long again at 9:15, +20', 'taken long 9:05: loss | taken long 9:15: win'],
      ['took the long at 9:05 and it worked, took the short at 9:40 and got stopped', 'taken long 9:05: win | taken short 9:40: loss'],
      ['long at 9:05. short at 9:15', 'taken long 9:05 | taken short 9:15'],
      ['long at 9:05. short at 9:15, stopped', 'taken long 9:05 | taken short 9:15: loss'],
      ['long at 9:05, short at 9:15, long at 9:40', 'taken long 9:05 | taken short 9:15 | taken long 9:40'],
      ['took the long at 9:05. took the short at 9:15 and it worked', 'taken long 9:05 | taken short 9:15: win'],
      ['9:05 long, hesitated. then took the short at 9:20, stopped out', 'missed long 9:05: froze | taken short 9:20: loss'],
      ['long at 9:05, froze. then shorted 9:20 and closed it too early', 'missed long 9:05: froze | taken short 9:20']
    ])('%s', says)
  })
  describe('both are two, and not three', () => {
    it.each([
      ['didnt take both the short at 9:20 and the long at 10:05', 'missed short 9:20 | missed long 10:05'],
      ['missed both the 9:20 long and the 10:05 short', 'missed long 9:20 | missed short 10:05'],
      ['missed both longs at 9:20 and 10:05', 'missed long 9:20 | missed long 10:05'],
      ['missed both, long at 9:20 and short at 10:05', 'missed long 9:20 | missed short 10:05'],
      ['missed both longs today', 'missed long | missed long'],
      ['missed both the long and the short today', 'missed long | missed short']
    ])('%s', says)
  })
  describe('minutes are no points', () => {
    it.each([
      ['missed the short at 9:40, went 20 min later', 'missed short 9:40'],
      ['missed the long at 9:12, went 5 min later', 'missed long 9:12'],
      ['missed the long at 9:12, went 30 min straight up', 'missed long 9:12'],
      ['missed the long at 9:12, went 30 in 5 min', 'missed long 9:12: ran 30'],
      ['missed the long at 9:12, ran 30 points in 20 minutes', 'missed long 9:12: ran 30'],
      ['missed the long at 9:12, took 20 min to go 40', 'missed long 9:12: ?ran 40'],
      ['missed the long at 9:12, ran 2 hours straight', 'missed long 9:12']
    ])('%s', says)
  })
  describe('another one that was better, or should have been taken, is that one', () => {
    it.each([
      ['long at 9:05. short at 9:15 would have been better', 'taken long 9:05 | missed short 9:15'],
      ['long at 9:05. short at 9:15 was cleaner', 'taken long 9:05'],
      ['took the long at 9:05. short at 9:15 was the real move', 'taken long 9:05'],
      ['took the long at 9:05, shouldve taken the short at 9:15', 'taken long 9:05 | missed short 9:15'],
      ['took the long at 9:05, shouldve skipped it', 'taken long 9:05'],
      ['long at 9:05, shouldve held it', 'taken long 9:05'],
      ['long at 9:05. was looking for a short at 9:15', 'taken long 9:05'],
      ['long at 9:05, watched the short at 9:15 play out', 'taken long 9:05'],
      ['long at 9:05, shorts got squeezed at 9:15', 'taken long 9:05']
    ])('%s', says)
  })
})
