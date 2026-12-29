/**
 * The ways he says he saw a setup and did not take it, each in three wordings, and beside each two
 * trades he did take whose words hold the same cue. The cue alone never decides: what is told
 * around it does. All of it is invented: words, prices, times and results.
 */
import type { PassWhy } from '@shared/reading/pass'

export interface Passed {
  text: string
  side: 'long' | 'short' | null
  /** The level he had for it, when he says one. */
  price?: number
}
export interface CueLines {
  cue: string
  why: PassWhy
  passed: [Passed, Passed, Passed]
  /** His own trades. Each names its side; the import may fill it. */
  trades: [string, string]
}

const p = (text: string, side: Passed['side'], price?: number): Passed => ({ text, side, ...(price === undefined ? {} : { price }) })

export const CUES: CueLines[] = [
  {
    cue: 'too scared to click', why: 'fear',
    passed: [p('too scared to click the 7318 long off the 5m gap', 'long', 7318), p('7341 short set up clean and i was too nervous to press it', 'short', 7341), p('saw the long at 7306.5, way too shook to click', 'long', 7306.5)],
    trades: ['short mes 7318 at 912, too scared to bank any profit so it came all the way back, out 7319', 'long 7304 out 7311, was too nervous to press for more']
  },
  {
    cue: 'chickened out', why: 'fear',
    passed: [p('chickened out of the 7327 short, onh had just been run', 'short', 7327), p('had the long at 7309 lined up and pussied out', 'long', 7309), p('short setup at 7335.5 off the breaker, bitched out like always', 'short', 7335.5)],
    trades: ['chickened out early on the 7322 short, out 7319.25', 'long 7308 at 938, chickened out of the last half, covered 7314']
  },
  {
    cue: 'too big of a coward', why: 'fear',
    passed: [p('that 7313 long was right there and im too big of a pussy', 'long', 7313), p('too big of a coward for the short at 7338', 'short', 7338), p('saw the long at 7305, too big of a chicken to do it', 'long', 7305)],
    trades: ['too big of a pussy to let it run, long 7306 out 7308.5', 'short 7332 out 7328, too big of a coward to add']
  },
  {
    cue: 'froze', why: 'froze',
    passed: [p('froze on the 7319 short, whole room could see it coming', 'short', 7319), p('the long at 7302.25 tapped, i only stared at it', 'long', 7302.25), p('frozen on a 7345 short setup off the 15m ob, froze up on it again', 'short', 7345)],
    trades: ['long 7311, it dumped and i only stared at it, stopped 7306', 'froze on the 7328 short once it went against me, stopped 7333']
  },
  {
    cue: 'could not click', why: 'froze',
    passed: [p('couldnt press the button on the 7326 short', 'short', 7326), p('the 7303 long tapped twice and i cannot click it to save my life', 'long', 7303), p('fingers wouldnt move on that 7337.5 short', 'short', 7337.5)],
    trades: ['couldnt click out in time, short 7326 stopped 7331', 'long 7303 and my hands wouldnt move to cut it, stopped 7298.5']
  },
  {
    cue: 'did not open the ticket', why: 'froze',
    passed: [p('7308 long, didnt even open the ticket', 'long', 7308), p('filled out a ticket for the 7331.25 short then closed the window', 'short', 7331.25), p('had the 7316 long on the ticket, size and all, and never sent it', 'long', 7316)],
    trades: ['typed 5 instead of 2, deleted it, long 2 mes at 7308 out 7313', 'short 7331 out 7324, never opened the ticket for the runner']
  },
  {
    // That it went without him is no reason: he gives none here.
    cue: 'without me', why: 'said',
    passed: [p('that 7324 short went 18 without me', 'short', 7324), p('had the long at 7299.5 marked, watched it go from the couch', 'long', 7299.5), p('the short at 7342 worked and i watched it from the sidelines', 'short', 7342)],
    trades: ['short 7324 out 7318, it went 12 more without me', 'long 7300 out 7306, back on the sidelines and watched it go to 7320']
  },
  {
    cue: 'talked out of it', why: 'doubt',
    passed: [p('talked myself outta the 7311.5 long', 'long', 7311.5), p('saw the short at 7329, talked me out of it', 'short', 7329), p('7340 short was textbook and i talked myself right out of it', 'short', 7340)],
    trades: ['short 7329 at 1012, talked myself outta it way too early at 7327', 'long 7311 out 7316, talked myself outta holding the runner']
  },
  {
    cue: 'did not trust it', why: 'doubt',
    passed: [p('had the long at 7301 off pdl but didnt trust it', 'long', 7301), p('second guessed the 7333 short, no trade', 'short', 7333), p('saw a short at 7344.75, second guessed it and it dropped 15', 'short', 7344.75)],
    trades: ['long 7301 out 7303, didnt trust it so i got rid of it quick', 'didnt trust it at first but shorted 7333, out 7327.5']
  },
  {
    cue: 'a skip', why: 'choice',
    passed: [p('7317 long was an easy skip, news coming up', 'long', 7317), p('called the 7336 short and didnt touch it', 'short', 7336), p('my alert went off for the 7310 long and i left it alone', 'long', 7310)],
    trades: ['second push was a skip, but i was already short 7336 out 7330', 'long 7310 at 1004, ignored the pullback, out 7318']
  },
  {
    cue: 'not taking it', why: 'choice',
    passed: [p('not taking the 7305.25 long, nothing swept', 'long', 7305.25), p('short at 7339, not taking that one', 'short', 7339), p('glad i skipped the 7321 long, it died right after', 'long', 7321)],
    trades: ['not taking profit till 7325, short 7339 out 7325', 'not taking it off yet. long 7305 out 7312']
  },
  {
    cue: 'never filled', why: 'noFill',
    passed: [p('my limit to short 7343 never got hit', 'short', 7343), p('bid for the long at 7296.75 never filled', 'long', 7296.75), p('missed the 7330 short by 2 ticks', 'short', 7330)],
    trades: ['short 7343 out 7337, limit for the last con never filled so i closed it by hand', 'long 7297 out 7304, missed my target by 2 ticks']
  },
  {
    cue: 'price never came', why: 'neverCame',
    passed: [p('waiting for the long at 7295, came within 5 ticks and left', 'long', 7295), p('wanted the 7346 short, never got my price', 'short', 7346), p('was looking for a long at 7298.5, never came', 'long', 7298.5)],
    trades: ['long 7302, target never came, out 7303', 'short 7340 out 7333, came within 2 ticks of my tp and left']
  },
  {
    cue: 'away from the desk', why: 'away',
    passed: [p('had to go right when the 7314 long set up', 'long', 7314), p('was at work when the short at 7334 hit', 'short', 7334), p('phone rang and the 7307 long left', 'long', 7307)],
    trades: ['phone rang while i was short 7334, came back and it was stopped 7338', 'long 7314 out 7317, had to go to a meeting']
  },
  {
    cue: 'no nerve for it', why: 'fear',
    passed: [p('didnt have the balls for the 7336 short', 'short', 7336), p('the 7309 long was perfect and i had zero nerve', 'long', 7309), p('7347 short, just didnt have it in me to press', 'short', 7347)],
    trades: ['long 7309 out 7312, didnt have the balls to hold it', 'short 7336 stopped 7340, no nerve left after that']
  },
  {
    cue: 'did nothing', why: 'froze',
    passed: [p('the 7306 long came right to me and i did nothing', 'long', 7306), p('saw the short at 7339, locked up', 'short', 7339), p('hesitated on the 7343 short and it was gone', 'short', 7343)],
    trades: ['long 7306 out 7311, hesitated on the entry and it was still fine', 'short 7339, did nothing wrong, stopped 7343']
  },
  {
    cue: 'overthought it', why: 'doubt',
    passed: [p('beautiful short at 7331, overthought it', 'short', 7331), p('way too in my head for the 7302 long', 'long', 7302), p('psyched myself out on the 7345 short', 'short', 7345)],
    trades: ['long 7302 out 7304, overthought the exit', 'short 7331 at 940 out 7325, was in my head the whole time']
  },
  {
    cue: 'decided against it', why: 'choice',
    passed: [p('decided against the 7315 long', 'long', 7315), p('7338 short was there, hard pass before fomc', 'short', 7338), p('ended up not taking the 7300 long', 'long', 7300)],
    trades: ['decided not to trail it, long 7315 out 7321', 'short 7338 out 7330, decided against adding']
  },
  {
    cue: 'let it go', why: 'choice',
    passed: [p('let the 7327 short go by', 'short', 7327), p('had the 7312 long lined up and let it slip', 'long', 7312), p('stayed away from the 7349 short', 'short', 7349)],
    trades: ['long 7312, let it go to 7318 and got out', 'short 7327 out 7321, let the runner go to 7310']
  },
  {
    cue: 'pulled the order', why: 'choice',
    passed: [p('pulled my limit on the 7299 long right before it tapped', 'long', 7299), p('had a limit at 7342 for the short, cancelled it', 'short', 7342), p('killed the order for the 7308 long', 'long', 7308)],
    trades: ['pulled my stop to be, long 7299 out 7306', 'short 7342 out 7336, cancelled the limit to cover and closed by hand']
  },
  {
    cue: 'said no to it', why: 'choice',
    passed: [p('said no to the 7307 long, tape was dead', 'long', 7307), p('turned down a 7343 short', 'short', 7343), p('took a pass on the 7301 long', 'long', 7301)],
    trades: ['long 7307 out 7312, said no to adding', 'short 7343 out 7337, turned down the runner idea']
  },
  {
    cue: 'its name and then no', why: 'choice',
    passed: [p('7338 short - nope', 'short', 7338), p('7305 long, passed', 'long', 7305), p('short at 7344 - skip', 'short', 7344)],
    trades: ['7338 short no heat at all, out 7331', '7305 long passed my first target, out 7312']
  },
  {
    cue: 'and just no', why: 'choice',
    passed: [p('had it lined up at 7306 long and just... no', 'long', 7306), p('7341 short, finger ready but just... nah', 'short', 7341), p('5 micros set for the 7299 long and just... nope', 'long', 7299)],
    trades: ['long 7306 out 7313 and just... wow', 'short 7341 stopped 7345 and just... no words']
  },
  {
    cue: 'but no shift', why: 'choice',
    passed: [p('eyed 7342 for a short but the mss never formed', 'short', 7342), p('was looking at the 7303 long but there was no sweep', 'long', 7303), p('lined up the 7347 short but got no confirmation', 'short', 7347)],
    trades: ['long 7303 out 7309, wanted more but no trigger after', 'short 7342 out 7336 but no sweep before it']
  },
  {
    cue: 'not brave enough', why: 'fear',
    passed: [p('wasnt brave enough for the 7340 short', 'short', 7340), p('7302 long tagged it, not brave enough to click', 'long', 7302), p('wasnt confident enough to take the 7335 short', 'short', 7335)],
    trades: ['long 7302 out 7306, wasnt brave enough to hold it', 'short 7340 out 7334, not confident enough to add']
  },
  {
    cue: 'backed out of the ticket', why: 'froze',
    passed: [p('typed in the 7337 short and backed out', 'short', 7337), p('typed up the 7298 long then backed out', 'long', 7298), p('typed the 7345 short in and backed out, ran 9', 'short', 7345)],
    trades: ['long 7298, typed the exit in and backed out at 7304', 'short 7337 out 7331, typed the note late']
  },
  {
    cue: 'sat there like an idiot', why: 'froze',
    passed: [p('the 7308 long tagged and i sat there like an idiot', 'long', 7308), p('7339 short all drawn up, me sitting here like a clown', 'short', 7339), p('had the 7300 long, stood there like a moron', 'long', 7300)],
    trades: ['long 7308 stopped 7304, sat there like an idiot and took all of it', 'short 7339 out 7332, sitting here like a clown for closing early']
  },
  {
    cue: 'was not even in', why: 'said',
    passed: [p('the 7311 long hit tp and i wasnt even in', 'long', 7311), p('7346 short paid 14 and i wasnt in', 'short', 7346), p('7297 long went straight to target, i was never in', 'long', 7297)],
    trades: ['long 7311 out 7318, lunch came and i wasnt in the mood', 'short 7346 out 7340, the tape wasnt in sync']
  },
  {
    cue: 'too late for it', why: 'away',
    passed: [p('was too late for the 7336 short', 'short', 7336), p('way too late for the 7304 long', 'long', 7304), p('got back, too late for that 7341 short', 'short', 7341)],
    trades: ['got in too late on the 7336 short, out 7333', 'long 7304 out 7308, too late for lunch now']
  },
  {
    cue: 'already gone', why: 'away',
    passed: [p('7335 short was gone by the time i looked up', 'short', 7335), p('the 7304 long was already gone when i sat down', 'long', 7304), p('7341 short was gone when i got back', 'short', 7341)],
    trades: ['short 7335 out 7331, the sellers were gone by lunch', 'long 7304 out 7308, was gone from the desk after that']
  },
  {
    cue: 'front run', why: 'noFill',
    passed: [p('got front run on the 7296 long', 'long', 7296), p('7341 short was one tick away from filling me', 'short', 7341), p('limit short 7337, price turned at 7336.50', 'short', 7337)],
    trades: ['long 7296 out 7303, got front run on my target', 'short 7341 out 7335, high was 7343']
  },
  {
    cue: 'gone before he could', why: 'neverCame',
    passed: [p('the 7313 long ran before i could get in', 'long', 7313), p('7335 short left before i could get in', 'short', 7335), p('waited for a better entry on the 7304 long, it left', 'long', 7304)],
    trades: ['long 7313, ran before i could move my stop, out 7319', 'short 7335, waited for a better exit, out 7331']
  },
  {
    cue: 'busy elsewhere', why: 'away',
    passed: [p('busy cooking right as the 7326 short tapped', 'short', 7326), p('slept through the 7298 long', 'long', 7298), p('in the shower, 7344 short came and left', 'short', 7344)],
    trades: ['short 7326 out 7320, busy cooking right as it paid', 'long 7298, was in the car, stopped 7293']
  },
  {
    cue: 'should have', why: 'said',
    passed: [p('shouldve taken the 7310 long', 'long', 7310), p('wish i had taken the 7333 short', 'short', 7333), p('the 7305 long wouldve paid 20', 'long', 7305)],
    trades: ['long 7310 out 7307, shouldve taken the long earlier', 'short 7333 out 7329, shouldve taken more size on the short']
  },
  {
    cue: 'never got in', why: 'said',
    passed: [p('7318 long, never got in', 'long', 7318), p('wasnt in the 7340 short', 'short', 7340), p('long 7303 never happened', 'long', 7303)],
    trades: ['never got in at my price so i took the long at 7320, out 7325', 'short 7340 out 7334, wasnt in it more than 5 min']
  }
]
export const PASSED = CUES.flatMap((cue) => cue.passed.map((line) => ({ ...line, cue: cue.cue, why: cue.why })))
export const TAKEN = CUES.flatMap((cue) => cue.trades.map((text) => ({ text, cue: cue.cue })))

/** Setups he let go, told by the market alone or in words that count only because no trade is told anywhere near them. */
export const QUIET: Array<{ text: string; side: Passed['side']; price: number | null; why: PassWhy }> = [
  { text: 'eqls run straight to a 5m ifvg, perfect, and i froze', side: null, price: null, why: 'froze' },
  { text: 'onl swept, 1m shift, all of it. stood aside', side: null, price: null, why: 'choice' },
  { text: '7322 was the entry. too scared after the first one', side: null, price: 7322, why: 'fear' },
  { text: 'longs from 7306, my whole plan, and when it got there i was like nah', side: 'long', price: 7306, why: 'choice' },
  { text: 'was watching 7348 for a short. price came in, swept the high, gave me the shift. and i just sat there', side: 'short', price: 7348, why: 'froze' },
  { text: 'had my buy limit at 7297, price bottomed at 7297.50', side: 'long', price: 7297, why: 'noFill' },
  { text: 'missed trade: long mes 7316, 15m ob, asia low sweep', side: 'long', price: 7316, why: 'said' },
  { text: 'not taken. short 7343 off the breaker', side: 'short', price: 7343, why: 'said' }
]
/** The same words, where a trade of his is told beside them: his nerves in that trade, no setup of its own. */
export const NOT_QUIET: string[] = [
  'eqls run straight to a 5m ifvg, long 7311 out 7306, froze',
  'long mes 7311 off the 5m ifvg, too scared after the first one, out 7313',
  'short 7343 off the breaker out 7338, stood aside after',
  'missed it, long 7316 on the retest'
]
/** What price did or left behind, told with the words of a pass and nothing of himself. */
export const OF_THE_MARKET: string[] = [
  'nq never came back to the gap at 26140, still open',
  'the 1h gap never got filled today',
  'the fvg at 7322 never got filled',
  'the 7351 level was too close to cpi to matter',
  'price froze at 7351 for like 20 min',
  'my mentor passed on the 7351 short too'
]

/** Real trades with the words of a pass in them, his state of mind on them where the reader knows the word. */
export const IN_THE_TRADE: Array<{ text: string; side: 'long' | 'short'; in?: number; out?: number; felt?: string }> = [
  { text: 'long mes 7309, it dropped and i froze, stopped 7304', side: 'long', in: 7309, out: 7304 },
  { text: 'short mes 7327 at 911, was way too scared to bank it and it came back, out be', side: 'short', in: 7327, felt: 'fearful' },
  { text: 'chickened out early on the 7316 long, out 7319.5', side: 'long', out: 7319.5 },
  { text: 'froze for a sec then took the short at 7332 out 7321', side: 'short', out: 7321 },
  { text: 'told my buddy long at 7305, long mes 7306 out 7313', side: 'long', out: 7313 },
  { text: 'hesitated but got in, short 7336 out 7329', side: 'short', in: 7336, out: 7329, felt: 'hesitant' },
  { text: 'was nervous the whole time, long 7311 out 7320', side: 'long', in: 7311, out: 7320, felt: 'anxious' },
  { text: 'scared of giving back what i had, closed it, short 7326 out 7322.5', side: 'short', in: 7326, out: 7322.5, felt: 'fearful' },
  { text: 'long 7303, couldnt pull my stop fast enough, stopped 7299', side: 'long', in: 7303, out: 7299 },
  { text: 'watched it run without me after i covered, short 7340 out 7335', side: 'short', in: 7340, out: 7335 },
  { text: 'didnt trust it, took it anyway, long 7307 out 7302.75', side: 'long', in: 7307, out: 7302.75 }
]

/** A setup he let go and, in the same breath, a trade he took: the pass takes neither the trade's numbers nor its mistake. */
export const BESIDE: Array<{ text: string; passed: [Passed['side'], number]; took: ['long' | 'short' | null, number, number | null]; mistake?: string }> = [
  { text: 'limit at 7303 never filled so i chased it at 7309, stopped 7304', passed: [null, 7303], took: [null, 7309, 7304], mistake: 'chased' },
  { text: 'bid at 7303 never got hit so i forced a long at 7308, out 7306', passed: [null, 7303], took: ['long', 7308, 7306], mistake: 'no-plan' },
  { text: 'froze on the 7341 short, then fomod in at 7334, out 7338', passed: ['short', 7341], took: [null, 7334, 7338], mistake: 'fomo-entry' },
  { text: 'froze on the 7341 short then jumped in short at 7334, out 7338', passed: ['short', 7341], took: ['short', 7334, 7338], mistake: 'early-entry' },
  { text: 'long 7311, chased it after i missed the 7303 entry', passed: [null, 7303], took: ['long', 7311, null], mistake: 'chased' },
  { text: 'long 7311, got in late once i froze on that 7303 long', passed: ['long', 7303], took: ['long', 7311, null], mistake: 'late-entry' },
  { text: 'long 7311 out 7306. revenge after i missed the 7330 short', passed: ['short', 7330], took: ['long', 7311, 7306], mistake: 'revenge' },
  { text: 'long 7302 out 7308. limit at 7290 never filled', passed: [null, 7290], took: ['long', 7302, 7308] }
]

/** All he tells is a setup he let go: the loss in his words is of a trade before it. */
export const AFTER_A_LOSS: Passed[] = [
  p('froze on the 7303 long after the last loss', 'long', 7303),
  p('couldnt pull the trigger on the 7303 long, still tilted from the loss before', 'long', 7303),
  p('long at 7303 off the pdl, didnt take it. fear after the last loss', 'long', 7303),
  p('skipped the 7341 short, scared after 2 losses', 'short', 7341)
]

/** Trades he took, with a cue beside them that is another person's, or about the order he would have left by: no pass, and no false Out. */
export const STILL_HIS: Array<{ text: string; side: 'long' | 'short'; in: number; out: number | null }> = [
  { text: 'short mes 7302, limit for the runner never filled', side: 'short', in: 7302, out: null },
  { text: 'short mes 7302, my order to cover never got hit', side: 'short', in: 7302, out: null },
  { text: 'was long 7302, limit at 7310 never filled', side: 'long', in: 7302, out: null },
  { text: 'long 7302, limit at 7298 never filled', side: 'long', in: 7302, out: null },
  { text: 'short 7302 out 7296. limit at 7294 never filled', side: 'short', in: 7302, out: 7296 },
  { text: 'short mes 7302, my buddy never got filled', side: 'short', in: 7302, out: null },
  { text: 'short mes 7302, a guy in the room chickened out', side: 'short', in: 7302, out: null }
]

/** Words that hold a cue and tell of no setup of his: another thing froze, another person, another day, a question, practice, nearly. */
export const NO_PASS: string[] = [
  'my screen froze again',
  'chart froze during cpi, restarted it',
  'scared to lose it all honestly',
  'hands wouldnt stop shaking this morning',
  'talked myself outta going to the gym',
  'phone rang twice during lunch',
  'my buddy chickened out of the 7318 long',
  'he froze on a short at 7331',
  'my buddy had the long at 7318 and chickened out',
  'she was all over a short up at 7331, chickened out',
  'last tuesday was this exact spot, froze on the 7318 long',
  'almost chickened out of the 7318 long',
  'if i chicken out of the 7318 long again im done',
  'the fvg at 7318 never filled',
  'too nervous to sleep',
  'i always freeze on shorts'
]
