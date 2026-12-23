/**
 * Did it happen? The ways he says of a setup that nothing was done, by family and not by phrase, each beside trades of
 * his that hold the same words. `keeps` lists every trade and every setup he passed on, in the order told, as doors.ts
 * `lineOf` writes them; "…" stands for anything. All of it is invented: words, prices, times and results.
 */
import type { Door } from './doors'

export interface Told {
  door: Door
  text: string
  /** Everything the app keeps of it but words. An empty list: no trade and no setup. */
  keeps: string[]
}
const day = (text: string, ...keeps: string[]): Told => ({ door: 'day', text, keeps })
const quick = (text: string, ...keeps: string[]): Told => ({ door: 'quick', text, keeps })

export const HAPPENED: Record<string, Told[]> = {
  // ---- One statement about the whole day.
  'he took none: what he names is what he saw': [
    day('zero trades, two decent looks.\nshort at onh 7338 -> dropped 17\nlong at 7312, the 5m ob -> ran 11\nwatched every one of them', 'passed … short in 7338', 'passed … long in 7312'),
    day('took nothing today. the 7327 long was there at 910 and then a short off 7344 at 1030', 'passed … long in 7327 from 9:10', 'passed … short in 7344 from 10:30'),
    day('trades taken: none. had a short at 7341 that paid 15', 'passed … short in 7341'),
    day('not one click today. the 7305 long was the one', 'passed … long in 7305'),
    day('0 trades. 7316 long off the gap wouldve got me 9', 'passed … long in 7316'),
    day('trades: 0\nprice chopped between 7316 and 7325 the whole session'),
    day('flat all day, price sat in 7308-7319 and i sat on the couch'),
    day('no trades today, we opened 7322 and closed 7351'),
    day('zero trades. cpi, no thanks'),
    day('didnt trade today. opened 7316, ran to 7339, closed at 7331 or so'),
    // Of a part of the day, or of something else than trades: his trade stays.
    day('no trades before 9. long mes 7306 at 915 out 7312', 'took MES long in 7306 out 7312 from 9:15 won'),
    day('short mes 7331 at 1012 out 7325.5. no trades after lunch', 'took MES short in 7331 out 7325.5 from 10:12 won'),
    day('0 losers today, long mes 7304 out 7311', 'took MES long in 7304 out 7311 won'),
    day('no other trades. short mes 7331 out 7325', 'took MES short in 7331 out 7325 won'),
    day('nothing all morning, then long mes 7304 at 1040 out 7311', 'took MES long in 7304 out 7311 from 10:40 won')
  ],
  'one word for all of them': [
    day('had a short at 7339 and a long at 7314 and passed on both', 'passed … short in 7339', 'passed … long in 7314'),
    day('7308 long, 7327 short, 7342 short. hesitated on all three', 'passed … long in 7308', 'passed … short in 7327', 'passed … short in 7342'),
    day('saw a 7318 long and a 7340 short, clicked neither. both paid', 'passed … long in 7318', 'passed … short in 7340'),
    day('long mes 7308 out 7314, short 7327 out 7321. both worked', 'took MES long in 7308 out 7314 won', 'took MES short in 7327 out 7321 won')
  ],

  // ---- He did not do it: the deed, whatever it is called, and a no before it.
  'a deed denied': [
    quick('7316 long tapped to the tick, never fired', 'passed … long in 7316'),
    quick('had the 7334 short and couldnt get myself to send it', 'passed … short in 7334'),
    quick('so i didnt sell the 7341 breaker. it dropped to 7322', 'passed … in 7341'),
    quick('no i did not short 7337. yes it paid 20', 'passed … short in 7337'),
    quick('7309 order block, stop 7304.5, button never got pressed. wouldve been 3r', 'passed … in 7309'),
    quick('saw the long at asia low, 7303.5, mouse on buy and i just... didnt', 'passed … long in 7303.5'),
    quick('the 7326 short came and went, zero size on', 'passed … short in 7326'),
    quick('7313 long, held to the tick, i had nothing on', 'passed … long in 7313'),
    day('930 long mes 7306 out 7312.\n1004 short 7331, never put it on, dropped 14', 'took MES long in 7306 out 7312 from 9:30 won', 'passed … short in 7331 from 10:04'),
    // The same no, of something in his trade.
    quick('long 7306, never touched my stop, out 7314', 'took MES long in 7306 out 7314 won'),
    quick('didnt sell the top but out at 7319, long from 7307', 'took MES long in 7307 out 7319 won'),
    quick('long mes 7308, didnt buy more on the dip, out 7316', 'took MES long in 7308 out 7316 won'),
    quick('short 7331, didnt click out in time, out 7334', 'took MES short in 7331 out 7334 lost')
  ],
  'he turned it down': [
    day('3 looks today\n1) short 7332 off pdh, sat that out, it paid 12\n2) long at 7315, meh, left it\n3) another long at 7312, felt forced so nope', 'passed … short in 7332', 'passed … long in 7315', 'passed … long in 7312'),
    quick('7/10 look and i gave it a pass. onh swept into the 1h gap, 7345, short', 'passed … short in 7345'),
    quick('short 7336, way too extended, no thanks', 'passed … short in 7336'),
    quick('short 7336 was there but the stop was 12 points so no', 'passed … short in 7336'),
    quick('was gonna sell 7341 but max stop is 8 and this one needed 13. no trade. it paid anyway', 'passed … in 7341'),
    quick('alert said long 7309 target 7326. waved it off like a fool and it hit target', 'passed … long in 7309'),
    day('9:05 short signal - ignored\n9:48 long signal - took it, 7312\nout 7320 at 9:57\n10:31 short signal - didnt see it, was in the kitchen', 'passed … short from 9:05', 'took … long in 7312 out 7320 from 9:48 to 9:57 won', 'passed … short from 10:31'),
    // Of more size, of the runner, of the next trade.
    quick('short 7336 out 7330, said no to a second one', 'took MES short in 7336 out 7330 won'),
    quick('long 7309 out 7318. no thanks to the chop after', 'took MES long in 7309 out 7318 won')
  ],

  // ---- He was not there, or not in time.
  'he was somewhere else': [
    quick('the 7311 alert rang for the long while i was busy with dinner', 'passed … long in 7311'),
    quick('7340 rejected to the tick for the short while i was walking the dog', 'passed … short in 7340'),
    quick('a clean long couldve come off the 1h fvg at 10:15, i sat in the school hall', 'passed … long … from 10:15'),
    day('836 short mes 7338 out 7331. then my wifi dropped for half an hour and of course thats when the long came, 7318, ran 15', 'took MES short in 7338 out 7331 from 8:36 won', 'passed … long in 7318'),
    day('short mes 7325 at 840 stopped 7328. shut it down for the day. next one was a long 7311 and it went 18', 'took MES short in 7325 out 7328 … from 8:40 lost', 'passed … long in 7311'),
    quick('was gonna take the 7322 short, then the baby woke up', 'passed … short in 7322'),
    // In a trade he did take.
    quick('long 7304, was on the phone the whole time, out 7311', 'took MES long in 7304 out 7311 won'),
    quick('short 7331 out 7324, made lunch after', 'took MES short in 7331 out 7324 won'),
    day('long mes 7304 at 850 out 7311, then i was at the gym till noon', 'took MES long in 7304 out 7311 from 8:50 won')
  ],
  'it was gone': [
    quick('wanted the 7318 long, was at 7333 before i even sat down', 'passed … long in 7318'),
    quick('by the time i had the chart open the 7324 short was done', 'passed … short in 7324'),
    quick('only noticed the 7312 long once it was over', 'passed … long in 7312'),
    day('long mes 7306 out 7312.\nshort 7340, only seen when it was all over', 'took MES long in 7306 out 7312 won', 'passed … short in 7340'),
    quick('got in late on the 7312 long, out 7316', 'took MES long … out 7316 …')
  ],

  // ---- An order the market never reached, told by where it turned.
  'price never got there': [
    quick('had the sell at 7344.5, high was 7343.75, then 7320', 'passed … short in 7344.5'),
    quick('bid was 7303 and it bottomed at 7303.25. one lousy tick. then straight up 25', 'passed … long in 7303'),
    quick('was waiting on 7298 for a long, low was 7302.5', 'passed … long in 7298'),
    day('my limit 7306.25 didnt get filled, it turned at 7306.5. then 7329. no other trades', 'passed … in 7306.25'),
    quick('long 7303 out 7311, high was 7311.5', 'took MES long in 7303 out 7311 won')
  ],

  // ---- What he would have done, and what he only wished, marked or planned.
  'would have, should have': [
    quick('the one i shouldve been in was the short, 7342, had it drawn since last night', 'passed … short in 7342'),
    quick('wouldve been 3r. breaker at 7317, stop 7313', 'passed … in 7317'),
    quick('that skip this morning was smart, it tagged 7343 and wouldve stopped me out', 'passed …'),
    day('no trades today. there was a long early off the daily fvg and there was a short 10:20 off the 1h ob. id have taken both any other day', 'passed … long', 'passed … short from 10:20'),
    quick('long 7306 out 7312, it wouldve made 20 had i held', 'took MES long in 7306 out 7312 won')
  ],
  'a wish, a mark, a plan is no trade': [
    quick('wanted to long 7308 so bad. price 7326 now', 'passed … long in 7308'),
    day('need 7350 for the highs to go, im flat n happy'),
    day('flat. 7305 was marked for a buy and 7341 for a sell, never came close to either'),
    day('bias bear, 4h gap holding 7331-7336'),
    day('long mes 7304 out 7311. now watching 7296 for tomorrow', 'took MES long in 7304 out 7311 won')
  ],
  'his own rule kept him out': [
    quick('rule says nothing after 10:30. clean breaker short at 10:41. oh well', 'passed … short from 10:41'),
    quick('2 losses already so i was done, the 7315 long was right there', 'passed … long in 7315'),
    quick('broke my rule, nothing after 11 and i took the 11:08 short, out 7319 from 7324', 'took MES short … out 7319 …')
  ],

  // ---- The setup is named by the one before it, or by what it came from.
  'the same one again': [
    day('905 short mes 7333 out 7326. came right back to that same level and i passed, another 10', 'took MES short in 7333 out 7326 from 9:05 won', 'passed … short in 7333'),
    day('the first i took, long mes 7311 to 7318. then the better one showed up off the pdl sweep 1010 and i was up so i left it alone', 'took MES long in 7311 out 7318 won', 'passed … from 10:10'),
    day('one trade and one i let go. the trade: short mes 7329 out 7322. the other: same short 20 min later', 'took MES short in 7329 out 7322 won', 'passed … short …')
  ],

  // ---- Practice, until he says "live".
  'practice is not his day': [
    day('did some replay tonight, went 3 for 5, best was a long 7288 to 7301. live i did nothing'),
    day('live: nothing. sim: short 7333, 2r. long 7315, 1r. easy when its fake'),
    day('replayed it after. live: long mes 7304 out 7310', 'took MES long in 7304 out 7310 won')
  ],
  'told a second time is told once': [
    day('two trades. short mes 7336 out 7330, and a long 7318.. wait no the long was first. long 7318 stopped 7314, then the short', 'took MES short in 7336 out 7330 won', 'took MES long in 7318 out 7314 lost')
  ]
}
