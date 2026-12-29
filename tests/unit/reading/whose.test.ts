/**
 * Whose words they are, and what in them is a trade of his (shared/reading/whose.ts, correction.ts):
 * a friend's trade, a room's, an indicator's call, a replay, a rating, a goal, a tally of the week,
 * a joke, and a line that puts an earlier one right. Every line here is invented.
 *
 * `keeps` is the whole of what a box may keep of a line, as doors.ts writes it. Each line is read by
 * both boxes, and what neither keeps the next import cannot fill.
 */
import { describe, expect, it } from 'vitest'
import { readWhose } from '@shared/reading/whose'
import { correctionsIn } from '@shared/reading/correction'
import type { NoteEntry } from '@shared/noteEntries'
import { dayContextFor, dayTradesFor, planDay, readDay } from '@shared/trades/dayreader'
import { newEntryData } from '@shared/trades/reader/apply'
import type { Entry, EntryData } from '@shared/trades/types'
import { readsOf } from '../../../src/renderer/src/q/notes/reads'
import { planReading } from '../../../src/renderer/src/trades/box/reading'
import { ratingOf } from '../../../src/renderer/src/q/behavior/report'
import { boxes, CT, DAY, fits, fullLineOf, importFills, journalConfig, lineOf, NOW, read, speller, withPass, type Door } from './doors'

interface Line {
  text: string
  keeps: string[]
  never?: string[]
  /** One box only, where the other has no such words. */
  door?: Door
}

const OTHERS: Line[] = [
  { text: 'my buddy shorted 7324 and covered 7315, i just watched', keeps: [] },
  { text: 'she went long mnq at 26210, sold it 26255', keeps: [] },
  { text: 'someone in chat longed 7308 and got stopped at 7303', keeps: [] },
  { text: 'the discord was short from 7331 all morning', keeps: [] },
  { text: 'guy on a stream took 2r out of that 7319 long', keeps: [] },
  { text: 'my mentor says 7327 is the short', keeps: [] },
  { text: 'a trader i follow bought 7302 and sold 7316 for +14', keeps: [] },
  { text: 'the room was long into 7330, what a mess', keeps: [] },
  { text: 'they shorted the open and lost 3 grand', keeps: [] },
  { text: 'my friend got stopped out at 7298 for a full loss', keeps: [] },
  { text: 'some dude on x was short from 7340 and made 900', keeps: [] },
  { text: 'he shorted 7324. got smoked for 6 points', keeps: [] },
  { text: 'she was so scared after that loss', keeps: [], never: ['felt'] },
  { text: 'everybody longed 7308 and everybody lost', keeps: [] },
  { text: 'the boys in the server grabbed the 7311 long', keeps: [] },
  { text: 'him short 7327 out 7320, me nothing', keeps: [] },
  { text: 'my cousin killed it, short 7327 out 7319', keeps: [] },
  { text: 'coworker did good, long 7309 out 7318', keeps: [] },
  { text: 'a friend: short 7327 out 7319', keeps: [], door: 'day' },
  { text: 'my cousins trade: long 7309 out 7318', keeps: [], door: 'day' },
  { text: 'him: short 7327 out 7319\nme: long 7309 out 7306', keeps: ['took MES long in 7309 out 7306 lost'], door: 'day' },
  { text: 'my cousins short 7327, my long 7309 out 7318', keeps: ['took MES long in 7309 out 7318 won'], door: 'day' },
  { text: 'their longs got squeezed at 7302, i shorted it 7300, out 7294', keeps: ['took MES short in 7300 out 7294 won'], door: 'day' },
]
const TOOLS: Line[] = [
  { text: 'the signal flashed long at 7309 and ran to 7320', keeps: [] },
  { text: 'indicator goes short 7333, ran for 12 points', keeps: [] },
  { text: 'the bot called a long 7305, target got hit', keeps: [] },
  { text: 'chatgpt said to go long at 7311 stop 7306', keeps: [] },
  { text: 'oracle showed a short at 7326.5, it won', keeps: [] },
  { text: 'the indiactor called a short at 7327, out 7319', keeps: [] },
  { text: 'oracle short at 7327 tp 7319 hit', keeps: [] },
  { text: 'my script had it, model c short 7327, tp hit 7319', keeps: [] },
  { text: 'signal: short 7327\nme: waited, short 7329 out 7321', keeps: ['took MES short in 7329 out 7321 won'], door: 'day' }
]
/** His all the same: he took someone's trade, or someone else is only spoken to or stands beside his. */
const HIS: Line[] = [
  { text: 'copied the room short 7326 out 7319', keeps: ['took MES short in 7326 out 7319 won'] },
  { text: 'took the signal long 7304, out 7311', keeps: ['took MES long in 7304 out 7311 won'] },
  { text: 'followed my friend into a long 7307, stopped 7302', keeps: ['took MES long in 7307 out 7302 … lost'] },
  { text: 'both evals took it, long 7313 out 7320', keeps: ['took MES long in 7313 out 7320 won'] },
  { text: 'dude i shorted 7330 and covered 7322', keeps: ['took MES short in 7330 out 7322 won'] },
  { text: 'bro i longed 7306 and got out 7312', keeps: ['took MES long in 7306 out 7312 won'] },
  { text: 'my buddy told me to wait but i longed 7306 anyway, out 7312', keeps: ['took MES long in 7306 out 7312 won'] },
  { text: 'the indicator said short so i shorted 7329, covered 7321', keeps: ['took MES short in 7329 out 7321 won'] },
  { text: 'alert went off so i went long 7314, out 7319.5', keeps: ['took MES long in 7314 out 7319.5 won'] },
  { text: 'they ran my stop. long 7305 out 7301', keeps: ['took MES long in 7305 out 7301 … lost'] },
  { text: 'long 7306, my buddy hated the idea, out 7314', keeps: ['took MES long in 7306 out 7314 won'] },
  { text: 'an alert went off at onl, long 7306 out 7313', keeps: ['took MES long in 7306 out 7313 won'] },
  { text: 'retail got smoked up there, short 7332 out 7325', keeps: ['took MES short in 7332 out 7325 won'] },
  { text: 'long 7306. he who chases pays lol. out 7313', keeps: ['took MES long in 7306 out 7313 won'] },
  // Someone or something only rang, wrote or went off, and then he tells his trade.
  { text: 'dad called halfway through, long 7309 out 7313', keeps: ['took MES long in 7309 out 7313 won'] },
  { text: 'boss texted, short 7327 out 7320', keeps: ['took MES short in 7327 out 7320 won'] },
  { text: 'my girlfriend called during the short from 7327, out 7320', keeps: ['took MES short in 7327 out 7320 won'] },
  { text: 'gf called during the 7327 short, out 7320', keeps: ['took MES short in 7327 out 7320 won'], door: 'day' },
  { text: 'alert popped, long 7309 out 7316', keeps: ['took MES long in 7309 out 7316 won'] },
  { text: 'signal fired, short 7327, out 7320', keeps: ['took MES short in 7327 out 7320 won'] },
  { text: 'alert hit at 7309, longed it, out 7316', keeps: ['took MES long in 7309 out 7316 won'] },
  { text: 'the bot triggered, short 7327 stop 7332 out 7320', keeps: ['took MES short in 7327 out 7320 stop 7332 won'] },
  { text: 'she said it would rip, long 7309 out 7316', keeps: ['took MES long in 7309 out 7316 won'] },
  { text: 'somebody dumped it, long 7309 out 7303', keeps: ['took MES long in 7309 out 7303 lost'] },
  { text: 'bro short 7327 out 7320 we eat', keeps: ['took MES short in 7327 out 7320 won'] },
  // Called by someone, and taken by him: the side and the price of the call are his.
  { text: 'she said long 7309 and i took it, out 7318', keeps: ['took MES long in 7309 out 7318 won'] },
  { text: 'alert popped for a long 7309, took it, out 7318', keeps: ['took MES long in 7309 out 7318 won'] },
  { text: 'the script gave a 7327 short and i took it out 7320', keeps: ['took MES short in 7327 out 7320 won'] },
  { text: 'some dude on x said long 7309. i did. out 7318', keeps: ['took MES long in 7309 out 7318 won'] },
  { text: 'she longed 7309 so i did too, out 7318', keeps: ['took MES long in 7309 out 7318 won'] },
  { text: 'took the oracle short 7327, out 7320', keeps: ['took MES short in 7327 out 7320 won'] }
]
/** Two people in one sentence: only his part is his. */
const PAIRS: Line[] = [
  { text: 'my buddy sold it while i was long, what a joke', keeps: ['took MES long'], never: ['short'], door: 'quick' },
  { text: 'she longed 7305 while i shorted 7317 and covered 7309', keeps: ['took MES short in 7317 out 7309 won'] },
  { text: 'my buddy covered 7308 but i held my short from 7321 to 7304', keeps: ['took MES short in 7321 out 7304 won'] },
  { text: 'i shorted 7331 out 7325, he longed right there, painful for him', keeps: ['took MES short in 7331 out 7325 won'] },
  { text: 'i was long 7303 out 7312 and my friend was short the whole way', keeps: ['took MES long in 7303 out 7312 won'] },
  { text: 'he took the long at 7310, i took the short at 7322 and got out 7316', keeps: ['took MES short in 7322 out 7316 won'] },
  { text: 'the bot went short 7328 and i went long 7316, out 7323', keeps: ['took MES long in 7316 out 7323 won'] },
  { text: 'everyone in the room was long, i shorted 7329, covered 7320', keeps: ['took MES short in 7329 out 7320 won'] },
  { text: 'he made 3r i made 1r', keeps: ['took … +1R'], never: ['3R'], door: 'quick' },
  { text: 'the server was yelling long at 7327 so i sold it, out 7320', keeps: ['took MES short in 7327 out 7320 won'] },
  { text: 'the chat was calling for 7290 but i took profit at 7303, short from 7315', keeps: ['took MES short in 7315 out 7303 won'], door: 'day' },
  { text: 'the ribbon thing said short, i longed 7309, out 7316', keeps: ['took MES long in 7309 out 7316 won'], door: 'day' }
]
const WE: Line[] = [
  { text: 'we swept 7298 and ran, i went long 7301 out 7310', keeps: ['took MES long in 7301 out 7310 won'] },
  { text: 'we broke 7320 and never looked back', keeps: [] },
  { text: 'we longed 7304 out 7312', keeps: [] },
  { text: 'we took the short at 7333 and got paid', keeps: [] }
]
const PRACTICE: Line[] = [
  { text: 'replay: long 7304 out 7316', keeps: [] },
  { text: 'took this one on the sim, short 7325 out 7318', keeps: [] },
  { text: 'paper traded a long at 7302, out 7311', keeps: [] },
  { text: 'demo account, short 7330 covered 7324', keeps: [] },
  { text: 'backtested the judas short, 7331 to 7319', keeps: [] },
  { text: 'short gold in the sim for fun. mes long 7306 is the live one, stop 7301', keeps: ['took MES long in 7306 stop 7301'] },
  { text: 'on paper it looked good. long 7304 out 7299', keeps: ['took MES long in 7304 out 7299 lost'] },
  { text: 'paper hands again, long 7304 out 7305.5', keeps: ['took MES long in 7304 out 7305.5 won'] },
  { text: 'sim went great yesterday. live i shorted 7327 and covered 7319', keeps: ['took MES short in 7327 out 7319 won'] },
  // Practice only held beside his trade. The one-trade box keeps these as words, as it always has: a missed one, never a wrong one.
  { text: 'long 7306 out 7313 just like in my backtest', keeps: ['took MES long in 7306 out 7313 won'], door: 'day' },
  { text: 'same entry as the replay last night, long 7306 out 7313', keeps: ['took MES long in 7306 out 7313 won'], door: 'day' },
  // Practice he is done with, did before, or only names: the trade of today is real.
  { text: 'no sim anymore. long 7309 out 7315', keeps: ['took MES long in 7309 out 7315 won'] },
  { text: 'done with demo, short 7327 out 7320', keeps: ['took MES short in 7327 out 7320 won'] },
  { text: 'second week off the sim, long 7309 out 7315', keeps: ['took MES long in 7309 out 7315 won'] },
  { text: 'live not sim. short 7327 out 7320', keeps: ['took MES short in 7327 out 7320 won'] },
  { text: 'backtested this one all month. long 7309 out 7315', keeps: ['took MES long in 7309 out 7315 won'] },
  { text: 'demo day at school so just one, long 7309 out 7315', keeps: ['took MES long in 7309 out 7315 won'] },
  { text: 'no replay today\nlong 7309 out 7315\nshort 7327 out 7331', keeps: ['took MES long in 7309 out 7315 won', 'took MES short in 7327 out 7331 lost'], door: 'day' },
  { text: 'did replay all sunday, today long 7309 out 7315', keeps: ['took MES long in 7309 out 7315 won'], door: 'day' },
  { text: 'rewatched the replay after, long 7309 out 7315 was clean', keeps: ['took MES long in 7309 out 7315 won'], door: 'day' },
  { text: 'long 7309 out 7315, picture perfect backtest of the breaker', keeps: ['took MES long in 7309 out 7315 won'], door: 'day' },
  { text: 'replay of this morning, long 7309 out 7315', keeps: [] },
  { text: 'sim today, short 7327 out 7320', keeps: [] },
  { text: 'practiced this on replay saturday, short 7327 out 7320', keeps: [] },
  { text: 'backtest of the silver bullet long, 7309 to 7321', keeps: [] }
]
/** Words that look like a result and are none. */
const NO_RESULT: Line[] = [
  { text: 'one more win and im done for the week', keeps: [] },
  { text: 'need a green day so bad', keeps: [] },
  { text: 'after a loss i always want it back', keeps: [] },
  { text: 'after a loss i calmed down. long 7308 out 7315', keeps: ['took MES long in 7308 out 7315 won'] },
  { text: 'since the first loss ive been careful, short 7326', keeps: ['took MES short in 7326'], door: 'quick' },
  { text: 'lost focus around lunch', keeps: [] },
  { text: 'lost count of how many times it tagged 7310', keeps: [] },
  { text: 'lost my patience and just watched', keeps: [] },
  { text: 'shorts went 3 for 4 this week', keeps: [] },
  { text: 'every short this week paid', keeps: [] },
  { text: 'took profits on half, still in the rest of my long 7306', keeps: ['took MES long in 7306 …'], never: ['out'] },
  // A count beside a trade he tells: the trade is kept, no run in its place.
  { text: '2 for 5 so far. the winner was long 7308 out 7314', keeps: ['took MES long in 7308 out 7314 won'], door: 'quick' },
  { text: '4 for 4 on shorts this week, today 7324 to 7317', keeps: [], door: 'quick' },
  { text: 'since monday im 3 for 7. short 7324 out 7317', keeps: ['took MES short in 7324 out 7317 won'], door: 'quick' },
  { text: 'correction: 3 trades today not 4', keeps: [], door: 'quick' },
  { text: 'not 7308 its 7311, the short i had at 1020', keeps: [], door: 'quick' }
]
const RATINGS_AND_JOKES: Line[] = [
  { text: '2/5 confidence. long 7309 out 7304', keeps: ['took MES long in 7309 out 7304 lost … confidence 2'], never: ['confident'], door: 'quick' },
  { text: 'confidence 1/5, short 7322 out 7317', keeps: ['took MES short in 7322 out 7317 won … confidence 1'], never: ['confident'] },
  { text: '10/10 patience lol. long 7319 out 7312', keeps: ['took MES long in 7319 out 7312 lost'], never: ['patient', 'on 2026-'] },
  { text: 'great read genius, short 7301 out 7308', keeps: ['took MES short in 7301 out 7308 lost'], never: ['proud', 'confident'] },
  { text: 'stayed calm. long 7319 out 7312', keeps: ['took MES long in 7319 out 7312 lost felt calm'], door: 'quick' }
]
const ASKED: Line[] = [
  { text: 'did i short 7320 today or was that monday', keeps: [] },
  { text: 'was i long from 7304 or 7308?', keeps: [] },
  { text: 'long 7306, why did i get out at 7313?', keeps: ['took MES long in 7306 out 7313 won'], door: 'day' },
  { text: 'if i shorted 7330 out 7318 id be done for the month', keeps: [] },
  { text: 'if i remember right i shorted 7330, out 7324', keeps: ['took MES short in 7330 out 7324 won'] },
  // The question comes after the trade, or beside it.
  { text: 'short 7327 out 7320, couldve held?', keeps: ['took MES short in 7327 out 7320 won'] },
  { text: 'short 7327 out 7320, skill or luck?', keeps: ['took MES short in 7327 out 7320 won'] },
  { text: 'long 7309 at 1012 out 7304, revenge?', keeps: ['took MES long in 7309 out 7304 from 10:12 lost'] },
  { text: 'long 7309 out 7304, a+ setup? nope', keeps: ['took MES long in 7309 out 7304 lost'] },
  { text: 'long 7309 out 7304 like seriously?', keeps: ['took MES long in 7309 out 7304 lost'] },
  { text: 'short 7327, cpi today? no\n7320 out', keeps: ['took MES short in 7327 out 7320 won'], door: 'day' },
  { text: 'was i crazy for the 7309 long? stopped 7304', keeps: ['took MES long in 7309 out 7304 lost'] },
  { text: 'if im right this goes to 7290, short 7327 stop 7332', keeps: ['took MES short in 7327 stop 7332'] },
  { text: 'did i long 7309 or was it thursday?', keeps: [] },
  { text: 'what if i shorted 7327 there', keeps: [], door: 'quick' }
]
/** Lines that put another one right. Alone they are no trade; beside it they are its new value. */
const CORRECTIONS: Line[] = [
  { text: 'wrong, the target was 7318.5 not 7381.5', keeps: [] },
  { text: 'sorry that was mnq not mes', keeps: [] },
  { text: 'correction: 3 contracts not 2', keeps: [] },
  { text: 'i meant short not long', keeps: [] },
  { text: 'stop was at 7306 not 7360', keeps: [] },
  { text: 'long 7304 out 7311. typo, out 7317', keeps: ['took MES long in 7304 out 7317 won'] },
  { text: 'short 7326 out 7319. scratch that, was a long', keeps: ['took MES long in 7326 out 7319 lost'] },
  { text: 'long 7304 stop 7298 out 7311. sorry stop was 7299 not 7298', keeps: ['took MES long in 7304 out 7311 stop 7299 won'] },
  { text: 'long 7340 out 7347. wait no, short 7331 out 7325', keeps: ['took MES short in 7331 out 7325 won'] },
  { text: 'short 7331 out 7325, not mad about it', keeps: ['took MES short in 7331 out 7325 won'] },
  { text: 'scratched it. long 7304 out 7304', keeps: ['took MES long in 7304 out 7304 even'] },
  { text: 'long 7304 out 7311. scrtach that, short', keeps: ['took MES short in 7304 out 7311 lost'] },
  { text: 'long 7309 out 7316. wait no thats from tuesday', keeps: [], door: 'day' },
  // Not one of these puts anything right: the trade is told, and nothing of it is lost.
  { text: 'long 7306 not 7301 like i wanted, out 7313', keeps: ['took MES long in 7306 out 7313 won'] },
  { text: 'short 7332 out 7325 not 7319 smh', keeps: ['took MES short in 7332 out 7325 won'] },
  { text: 'actually no stop on that one, long 7306 out 7313', keeps: ['took MES long in 7306 out 7313 won'] },
  { text: 'i meant to hold but got out 7313, long 7306', keeps: ['took MES long in 7306 out 7313 won'], door: 'quick' },
  // "X not Y" of what he wishes, thinks, sees or plans: the trade stays as he told it.
  { text: 'long 7312 out 7306. shouldve been short not long', keeps: ['took MES long in 7312 out 7306 lost'] },
  { text: 'short 7324 out 7317. still thinking long not short for the day', keeps: ['took MES short in 7324 out 7317 won'] },
  { text: 'long 7308 out 7314, tmrw shorts not longs', keeps: ['took MES long in 7308 out 7314 won'] },
  { text: 'long 7308 out 7314. the onh was 7321 not 7314', keeps: ['took MES long in 7308 out 7314 won'] },
  { text: 'short 7324 out 7329. entry shouldve been 7331 not 7324', keeps: ['took MES short in 7324 out 7329 lost'] },
  { text: 'long 7308 out 7314. couldve been 7322 not 7314 with some patience', keeps: ['took MES long in 7308 out 7314 won'] },
  { text: 'long 7308 3 cons out 7314. shouldve been 1 con not 3', keeps: ['took MES long x3 in 7308 out 7314 won'] },
  { text: 'long mes 7308 out 7314. shouldve been mnq not mes, it flew', keeps: ['took MES long in 7308 out 7314 won'] },
  { text: 'long 7308 out 7314. tp was 7325 not 7314 but i got out early', keeps: ['took MES long in 7308 out 7314 target 7325 won'] },
  { text: 'long 7308 out 7314. out was 7316 not 7314 lol', keeps: ['took MES long in 7308 out 7316 won'] },
  { text: 'long 7308 out 7314. shouldve said 7316 not 7314', keeps: ['took MES long in 7308 out 7316 won'] },
  // A "no" that answers, or says what did not come, puts no price right.
  { text: 'took the 7308 long. nervous? no\n7314 out', keeps: ['took MES long in 7308 out 7314 won'], door: 'day' },
  { text: '7324 short? no. 7308 long? yes. out 7314', keeps: ['took MES long in 7308 out 7314 won'], door: 'day' },
  { text: 'short 7324 out 7317, no 7328 stop run', keeps: ['took MES short in 7324 out 7317 won'] },
  { text: 'long 7308 out 7314. no 7322 today', keeps: ['took MES long in 7308 out 7314 won'] },
  { text: 'long 7308, no 7322 target this time, out 7314', keeps: ['took MES long in 7308 out 7314 won'] },
  { text: 'long 7308 out 7314.. no 7316', keeps: ['took MES long in 7308 out 7316 won'] },
  // What another price did after he said "nvm" or "oops".
  { text: 'long 7308 out 7314. nvm 7322 got tagged too', keeps: ['took MES long in 7308 out 7314 won'] },
  { text: 'long 7308 out 7314. oops 7322 traded', keeps: ['took MES long in 7308 out 7314 won'] },
  { text: 'long 7308 out 7314. nvm 7316', keeps: ['took MES long in 7308 out 7316 won'] },
  // A trade told to its end is not taken back by one he only looks at, and words of a bad entry take nothing back.
  { text: 'short 7324 out 7317. i mean the 7302 long was staring at me', keeps: ['took MES short in 7324 out 7317 won'] },
  { text: 'short 7324 out 7317. nvm the 7335 short was nicer', keeps: ['took MES short in 7324 out 7317 won'] },
  { text: 'wrong size, long 7308 out 7303', keeps: ['took MES long in 7308 out 7303 lost'] },
  { text: 'my bad exit, long 7308 out 7310, short 7324 out 7317', keeps: ['took MES long in 7308 out 7310 won', 'took MES short in 7324 out 7317 won'], door: 'day' },
  { text: 'oops, long 7308 out 7303', keeps: ['took MES long in 7308 out 7303 lost'] }
]
/** A trade he is still in has no way out and no result, and when he writes is no time of his trade. */
const STILL_ON: Line[] = [
  { text: 'still in the long from 7312, half came off at 7320', keeps: ['took MES long in 7312'], never: ['out ', 'won'], door: 'day' },
  { text: 'runner is still on, long 7312, first one off 7319', keeps: ['took MES long in 7312'], never: ['out ', 'won'], door: 'day' },
  { text: 'short 7330 out 7322. logging this at 1:15', keeps: ['took MES short in 7330 out 7322 won'], never: ['13:15', '1:15'] },
  { text: 'long 7304 out 7311. price is still on the highs', keeps: ['took MES long in 7304 out 7311 won'] },
  { text: '7324 short - no\n7308 long - yes, out 7314', keeps: ['passed MES short in 7324', 'took MES long in 7308 out 7314 won'], door: 'day' }
]
/** The day box is one day's: a trade he says was another day's stays in its words. */
const OTHER_DAY: Line[] = [
  { text: 'forgot to write. yesterday i had one long, 7304 to 7311. today i stayed out', keeps: [], door: 'day' },
  { text: 'yesterday i shorted 7330 and covered 7322', keeps: [], door: 'day' },
  { text: 'better than yesterday. long 7304 out 7311', keeps: ['took MES long in 7304 out 7311 won'] },
  { text: 'same level as yesterday, short 7330 out 7322', keeps: ['took MES short in 7330 out 7322 won'] },
  { text: 'yesterday was rough, long 7306 out 7313', keeps: ['took MES long in 7306 out 7313 won'], door: 'day' },
  { text: '12/2 was ugly but today was better, short 7324 out 7317', keeps: ['took MES short in 7324 out 7317 won'] },
  { text: 'yesterday id have sized up. long 7308 out 7314', keeps: ['took MES long in 7308 out 7314 won'] },
  { text: '9/10 eval days done. short 7324 out 7317', keeps: ['took MES short in 7324 out 7317 won'] },
  { text: 'monday to friday grind lol. short 7324 out 7317', keeps: ['took MES short in 7324 out 7317 won'] },
  { text: 'last thursday i wouldve bailed. short 7324 out 7317', keeps: ['took MES short in 7324 out 7317 won'] },
  { text: '12/1 long 7288 out 7295', keeps: [], door: 'day' },
  { text: 'from wednesday, long 7308 out 7314', keeps: [], door: 'day' },
  { text: 'forgot to log this from tuesday, short 7291 out 7284', keeps: [], door: 'day' },
  { text: 'short 7324 on dec 1 out 7317', keeps: [], door: 'day' },
  { text: 'ugh wrong day. short 7324 out 7317 is from wednesday', keeps: [], door: 'day' },
  { text: 'logging this today, 12/2 short 7324 out 7317', keeps: ['took MES short in 7324 out 7317 won on 2026-12-02'], door: 'quick' }
]

const KINDS: Array<[string, Line[]]> = [
  ['someone else’s trade is not his', OTHERS],
  ['nor is what a tool calls', TOOLS],
  ['his, whoever had it first', HIS],
  ['two people in one sentence', PAIRS],
  ['“we” is the market, or only a maybe', WE],
  ['practice counts in nothing', PRACTICE],
  ['a goal, an earlier trade, a tally or a lost plot is no result', NO_RESULT],
  ['a rating is a rating, and a joke says nothing', RATINGS_AND_JOKES],
  ['asked or only supposed', ASKED],
  ['a line that puts another right', CORRECTIONS],
  ['a trade that is still on', STILL_ON],
  ['another day’s trade', OTHER_DAY]
]

describe('whose trade it is', () => {
  for (const [name, lines] of KINDS) {
    describe(name, () => {
      for (const line of lines) {
        it(line.text, () => {
          for (const door of line.door ? [line.door] : (['quick', 'day'] as const)) {
            const kept = read(line.text, door).kept.map(withPass)
            const told = kept.filter((one) => one.as !== 'words')
            const lineKept = told.map((one) => fullLineOf({ ...one, offered: [], tags: [], mistakes: [] }).replaceAll('?', '').replaceAll(' |', ''))
            const good = lineKept.length === line.keeps.length && line.keeps.every((pattern, i) => fits(pattern, lineKept[i]!) || fits(pattern, lineOf(told[i]!).replaceAll('?', '')))
            expect(good, `${door}: keeps [${lineKept.join(' + ')}], not [${line.keeps.join(' + ')}]`).toBe(true)
            for (const word of line.never ?? []) expect(kept.map(fullLineOf).join(' + '), `${door}: ${word}`).not.toContain(word)
            // What is not kept as his trade is never given a fill by the next import.
            for (const one of kept) if (one.as !== 'took') expect(importFills(one), `${door}: the next import fills it`).toBe(false)
          }
        })
      }
    })
  }
  it('has sixty lines and more, and pairs in one sentence among them', () => {
    expect(KINDS.flatMap(([, lines]) => lines).length).toBeGreaterThanOrEqual(60)
    expect(PAIRS.length).toBeGreaterThanOrEqual(8)
  })
})

describe('where someone else’s words start and end', () => {
  const spans = (text: string): Array<[string, string]> => readWhose(text, { speller }).map((span) => [span.who, text.slice(span.from, span.to)])

  it('from the one it speaks of to where it turns back to him', () => {
    expect(spans('he sold it i went long')).toEqual([['other', 'he sold it']])
    expect(spans('my buddy covered 7308 but i held')).toEqual([['other', 'my buddy covered 7308 but']])
    expect(spans('the signal printed long at 7309. i skipped it')).toEqual([['tool', 'the signal printed long at 7309.']])
  })
  it('his own sentence after it, with no “i”, is his when it opens with what he did', () => {
    expect(spans('my friend was short. longed 7304 out 7311')).toEqual([['other', 'my friend was short.']])
    expect(spans('he was short. shorted it too at 7318')).toEqual([['other', 'he was short.']])
  })
  it('nothing of someone he only names beside what he did', () => {
    for (const text of ['copied the discord on a long', 'took the signal', 'both evals took it', 'told my friend i was out', 'same long as my buddy, 7304 out 7311', 'dude i shorted it', 'they swept the lows and i longed', 'the chart room is cold today', 'traders were trapped above 7320']) expect(spans(text), text).toEqual([])
  })
  it('practice is its own kind, and paper hands are none', () => {
    expect(spans('replay: long 7304 out 7316')).toEqual([['practice', 'replay: long 7304 out 7316']])
    expect(spans('paper hands on that long')).toEqual([])
    expect(spans('looked great on paper')).toEqual([])
  })
  it('a new line is his again', () => {
    expect(spans('he shorted 7324\n7304 to 7311 long')).toEqual([['other', 'he shorted 7324']])
  })
})

describe('a number out of five or ten', () => {
  const CUE = ['', 'conf ', 'setup ', 'a ', 'like ', 'honestly ', 'that was ', 'patience ', 'the read was a ', 'gave it ', 'solid ']
  const TAIL = ['', ' long 7304 out 7311', '. short 7326', ' lol', ' on that one', ', stopped 7302', ' setup', ' trade', ' ngl']
  it('is never a date, whatever stands around it and whenever it is typed', () => {
    const days = [NOW, Date.UTC(2026, 3, 6, 15), Date.UTC(2026, 0, 6, 15), Date.UTC(2026, 9, 11, 15), Date.UTC(2026, 4, 11, 15)]
    for (const of of [5, 10]) {
      for (let n = 1; n <= of; n++) {
        const text = `${CUE[(n * 3 + of) % CUE.length]}${n}/${of}${TAIL[(n * 5 + of) % TAIL.length]}`
        for (const cue of CUE) for (const now of days) {
          const kept = read(`${cue}${n}/${of}${TAIL[(n + of) % TAIL.length]}`, 'quick', now).kept[0]!
          expect(kept.data.origins.day?.from, `${cue}${n}/${of}`).not.toBe('words')
        }
        expect(read(text, 'quick').kept[0]!.data.day, text).toBe(DAY)
      }
    }
  }, 60_000)
  it('says how sure he was when it is his confidence, once', () => {
    for (const [text, value] of [['confidence 4/5', 4], ['4/5 confidence', 4], ['conf 7/10', 3.5], ['conf was like a 6 outta 10', 3], ['had 2/5 confidence in it', 2], ['confidence level: 3 out of 5', 3]] as const) expect(ratingOf(text), text).toBe(value)
    for (const text of ['execution 3/5', '4/5 setup', 'confidence 3/5 then 4/5 confidence', 'no confidence 4/5 days in a row', 'shouldve been 5/5 confidence', 'confidence 6/5', 'low confidence']) expect(ratingOf(text), text).toBeUndefined()
    // The one he says he should have had is no second rating.
    expect(ratingOf('2/5 confidence on the long. could have been 5/5')).toBe(2)
    // One word to a number: the execution is not the confidence.
    expect(ratingOf('confidence 4/5, discipline 2/5')).toBe(4)
    expect(ratingOf('execution 2/5 confidence 4/5')).toBe(4)
  })
})

describe('what a line puts right', () => {
  const told = (text: string) => correctionsIn(text, { speller }).map((one) => [one.kind, one.role, one.was, one.now])
  it('the new value, and the one it takes the place of when he says it', () => {
    expect(told('wrong, the stop was 7304.5 not 7340.5')).toEqual([['price', 'stop', 734050, 730450]])
    expect(told('sorry it was mnq not mes')).toEqual([['market', null, 'MES', 'MNQ']])
    expect(told('i meant short not long')).toEqual([['side', null, 'long', 'short']])
    expect(told('correction: 3 cons not 2')).toEqual([['size', null, 2, 3]])
    expect(told('in was 9:42 not 9:24')).toEqual([['time', 'entry', 564, 582]])
  })
  it('nothing in words that only look like one', () => {
    for (const text of ['long 7304 not mad about it', 'took 2 not bad', 'es not moving, nq is', 'sorry excuse for a trade. long 7304 out 7299', 'wrong side again. short 7304 out 7311', 'went short, not my best one', 'shorted 7331 not chasing at 7320']) expect(told(text), text).toEqual([])
  })
})

describe('a correction in the day box', () => {
  const config = journalConfig()
  let serial = 0
  const newId = (): string => `fix-${++serial}`
  const said = (id: string, patch: Partial<EntryData>): Entry => ({ id, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: { ...newEntryData(NOW, config), draft: false, day: DAY, legs: [], origins: {}, contracts: null, ...patch } })
  const filed = (id: string, patch: Partial<EntryData>): Entry =>
    said(id, { imported: { source: 'tradesyncer', at: NOW, contract: 'MESZ6', trades: [{ account: 'DEMO-000000-01', key: id }], tIn: NOW - 3_600_000, tOut: NOW - 3_000_000 }, ...patch })
  /** The day after his words: the entries as they then are, what is new, and the day's own words. */
  const after = (text: string, entries: Entry[]) => {
    const context = dayContextFor(DAY, entries, config, { computerZone: CT, speller })
    const plan = planDay(readDay(text, dayTradesFor(entries, DAY, config), context), text, { entries, dayRecord: null, config, context }, { now: NOW, newId, speller })
    const by = (id: string): EntryData => plan.update.find((item) => item.id === id)?.data ?? entries.find((entry) => entry.id === id)!.data
    return { by, made: plan.create.filter((data) => data.kind !== 'day'), day: plan.dayRecord.data.rawText, changed: plan.update.map((item) => item.id) }
  }
  const first = said('a', { rawText: 'long mes 7304 stop 7289 out 7311', instrument: 'MES', direction: 'long', entryPrice: 730_400, exitPrice: 731_100, stopPrice: 728_900, origins: { stopPrice: { from: 'words', key: 'stopPrice:728900' } }, reader: { applied: ['stopPrice:728900'], dismissed: [], spans: {} } })
  const second = said('b', { rawText: 'short mes 7326 out 7319', instrument: 'MES', direction: 'short', entryPrice: 732_600, exitPrice: 731_900 })

  it('goes to the one trade that holds the old value, which then reads as the new one', () => {
    const { by, made, day, changed } = after('wrong, stop was 7298 not 7289', [first, second])
    expect([made, day, changed]).toEqual([[], '', ['a']])
    expect(by('a').stopPrice).toBe(729_800)
    expect(by('a').rawText).toContain('wrong, stop was 7298 not 7289')
    expect(by('b')).toEqual(second.data)
  })
  it('a price he typed as the way out, a side and a size too', () => {
    expect(after('out was 7317 not 7319', [first, second]).by('b').exitPrice).toBe(731_700)
    const sized = said('c', { rawText: 'long 7304 2 cons', direction: 'long', entryPrice: 730_400, contracts: 2, instrument: 'MES' })
    expect(after('sorry 3 cons not 2', [sized, second]).by('c').contracts).toBe(3)
  })
  it('never moves a number the file brought', () => {
    const file = filed('f', { instrument: 'MES', direction: 'long', entryPrice: 730_400, exitPrice: 731_100, contracts: 1 })
    const { by, made } = after('wrong, out was 7313 not 7311', [file, second])
    expect(made).toEqual([])
    expect([by('f').exitPrice, by('f').entryPrice, by('f').contracts]).toEqual([731_100, 730_400, 1])
  })
  it('stays with the day when no trade holds the old value, or two do', () => {
    const none = after('wrong, stop was 7298 not 7288', [first, second])
    expect([none.made, none.changed, none.day]).toEqual([[], [], 'wrong, stop was 7298 not 7288'])
    const twin = said('t', { rawText: 'long mes 7305 stop 7289', instrument: 'MES', direction: 'long', entryPrice: 730_500, stopPrice: 728_900, origins: { stopPrice: { from: 'words', key: 'stopPrice:728900' } } })
    const two = after('wrong, stop was 7298 not 7289', [first, second, twin])
    expect([two.made, two.changed, two.day]).toEqual([[], [], 'wrong, stop was 7298 not 7289'])
  })
  it('puts right a trade told earlier in the same words', () => {
    const { made } = after('long 7304 out 7311. then short 7326 out 7319. wrong, out was 7317 not 7319', [])
    expect(made.map((data) => [data.direction, data.entryPrice, data.exitPrice])).toEqual([['long', 730_400, 731_100], ['short', 732_600, 731_700]])
  })
})

describe('the next box, after a trade he told', () => {
  it('leaves it as it is when the pair is a thought, a level or a plan', () => {
    for (const text of ['should be short not long tmrw', 'still feel short not long', 'mnq says short not long', 'onh is 7319 not 7311', 'gotta trade mnq not mes', 'the trend was short not long']) {
      const { kept } = boxes(['long 7304 at 842 out 7311', text])
      expect(kept, text).toEqual(['took MES long in 7304 out 7311 from 8:42 won'])
    }
  })
  it('puts it right when that is what he says', () => {
    expect(boxes(['long 7304 at 842 out 7311', 'out was 7313 not 7311']).kept).toEqual(['took MES long in 7304 out 7313 from 8:42 won'])
    expect(boxes(['long 7304 at 842 out 7311', 'oops, long 7304 out 7313']).kept).toEqual(['took MES long in 7304 out 7313 from 8:42 won'])
  })
  it('an “oops” before a trade told in full takes nothing back that it shares no price with', () => {
    expect(boxes(['long 7304 at 842 out 7311', 'oops, short 7324 out 7329']).kept).toEqual(['took MES long in 7304 out 7311 from 8:42 won', 'took MES short in 7324 out 7329 lost'])
  })
})

describe('a count of the day, and then its trades', () => {
  const COUNT = '2 trades so far 1w 1l'
  const FILE = 'file: L 7304 7311 8:42 8:48; S 7326 7330 9:40 9:44'
  it('goes when the day has them one by one, told or from the file, and its words stay on the day', () => {
    for (const steps of [[COUNT, FILE], [COUNT, 'long 7304 at 842 out 7311', FILE], [COUNT, 'long 7304 at 842 out 7311', 'short 7326 at 940 out 7330']]) {
      const { entries, page } = boxes(steps)
      expect([entries.map((entry) => [entry.data.kind, entry.data.direction, entry.data.entryPrice]), page.includes(COUNT)], steps.join(' | ')).toEqual([[['trade', 'long', 730_400], ['trade', 'short', 732_600]], true])
    }
  })
  it('stays while the day has fewer, and when he typed it himself', () => {
    expect(boxes([COUNT, 'long 7304 at 842 out 7311']).entries.map((entry) => entry.data.kind)).toEqual(['run', 'trade'])
    expect(boxes([`quick: ${COUNT}`, FILE]).entries.map((entry) => entry.data.kind)).toEqual(['run', 'trade', 'trade'])
  })
})

describe('words added to a trade that name someone else', () => {
  const edited = (before: string, after: string): EntryData => {
    const config = journalConfig()
    const data = read(before, 'quick').kept[0]!.data
    return planReading({ id: 'x', data: { ...data, rawText: after } }, config, [], speller, { newId: () => `leg-${Math.random()}` }).data
  }
  it('never clear what he told of it', () => {
    for (const more of ['. my buddy took it too', '. the bot fired it later', '\nmy cousin was in the same one', '. we all took it']) {
      const { direction, entryPrice, exitPrice, stopPrice } = edited('long 7304 stop 7299 out 7311', `long 7304 stop 7299 out 7311${more}`)
      expect([direction, entryPrice, exitPrice, stopPrice], more).toEqual(['long', 730_400, 731_100, 729_900])
    }
    const { direction, entryPrice } = edited('long 7304 out 7311', 'my buddy took it too, long 7304 out 7311')
    expect([direction, entryPrice]).toEqual(['long', 730_400])
  })
  it('a number he takes out himself still goes', () => {
    expect(edited('long 7304 stop 7299 out 7311', 'long 7304 out 7311. my buddy was long too').stopPrice).toBeNull()
  })
})

describe('a trade he put on the wrong day', () => {
  const one = (text: string) => read(text, 'quick').kept[0]!
  it('is that day’s, and what he then tells of today is not mixed into it', () => {
    const yesterday = one('longed 7309, out 7317. oops, that was yesterday')
    expect([lineOf(yesterday), yesterday.data.day]).toEqual(['took MES? long in 7309 out 7317 won on 2026-12-03', '2026-12-03'])
    const both = one('short 7331 at 9:12 for +7. scratch that, thats yesterdays trade. this one was 7318 to 7312')
    expect([both.data.day, both.data.direction, both.data.entryPrice, both.data.exitPrice]).toEqual(['2026-12-03', 'short', 733_100, null])
  })
  it('any sentence that says only that does it, and no other', () => {
    for (const text of ['hold on, that one was yesterday', 'my bad, thats from yesterday', 'that was yesterday']) {
      expect(one(`longed 7309, out 7317. ${text}`).data.day, text).toBe('2026-12-03')
      expect(read(`longed 7309, out 7317. ${text}`, 'day').kept, text).toEqual([])
    }
    // Today is a Friday.
    for (const text of ['that was friday', 'best day since yesterday', 'actually that was yesterdays high', 'that was last weeks high']) {
      expect(one(`longed 7309, out 7317. ${text}`).data.day ?? '2026-12-04', text).toBe('2026-12-04')
      expect(read(`longed 7309, out 7317. ${text}`, 'day').kept, text).toHaveLength(1)
    }
  })
  it('with no day said, it is no trade of today', () => {
    expect(one('short 7331 out 7324. scratch that, wrong day').as).toBe('words')
  })
})

describe('the same thing said of two', () => {
  const r = (text: string): Array<number | null> => {
    const { data } = read(text, 'quick').kept[0]!
    return [data.r, data.resultPoints]
  }
  it('his number takes what theirs was counted in', () => {
    expect(r('my buddy made 3r i made 1.2')).toEqual([120, null])
    expect(r('he got 20 points, i got 9')).toEqual([null, 900])
    expect(r('she lost 2r and i lost 0.5')).toEqual([-50, null])
  })
  it('only straight after, with nothing of its own', () => {
    expect(r('he made 4r i got 7312')).toEqual([null, null])
    expect(r('she booked 3r. i have 2 micros left on')).toEqual([null, null])
  })
})

describe('what a note only asks or wishes', () => {
  const swept = (text: string): string[] => readsOf('n', [{ index: 0, kind: 'text', at: NOW, atSource: 'written', end: 0, text } as NoteEntry], NOW).flatMap((found) => found.features.filter((feature) => feature.mode === 'seen').map((feature) => feature.key).filter((key) => /^(?:sweep|breaker|ob)/.test(key)))
  it('is nothing he saw', () => {
    for (const text of ['did we sweep pdh yet or not?', 'is that a breaker or an order block', 'wanted pdl swept first, never got it', 'my buddy says onh got swept', 'long 7304, took it off 7311']) expect(swept(text), text).toEqual([])
    for (const text of ['nearly swept onl', 'onl almost got swept', 'wish onl got swept already', 'need onl swept before i click', 'is onh swept yet', 'did it sweep onh or only tap it', 'same as the replay on sunday, onl swept then ripped']) expect(swept(text), text).toEqual([])
  })
  it('what he says there still is', () => {
    expect(swept('pdh got swept, is that the high?')).toContain('sweep:level:pdh')
    expect(swept('we swept pdl then ran')).toContain('sweep:level:pdl')
    expect(swept('wanted pdl swept but price took pdh first')).toContain('sweep:level:pdh')
    // Asked, and answered.
    for (const text of ['onl swept? yes', 'was onl swept? yep']) expect(swept(text), text).toContain('sweep:level:onl')
  })
  it('of two, the one that was, not the one that was not', () => {
    for (const text of ['onl swept not onh', 'wrong, onl swept not onh', 'swept onl not onh']) expect(swept(text), text).toEqual(['sweep', 'sweep:level:onl'])
  })
})

describe('practice in a note', () => {
  const at = NOW
  const note = (...lines: Array<[number, string]>): string[] => {
    const entries = lines.map(([minutes, text], index) => ({ index, kind: 'text', at: at + minutes * 60_000, atSource: 'written', end: 0, text }) as NoteEntry)
    return readsOf('n', entries, at).flatMap((found) => found.features.map((feature) => feature.key).filter((key) => key.startsWith('sweep:')))
  }
  it('a replay’s line and the lines after it are no read of his', () => {
    expect(note([0, 'replay time, back on a tuesday'], [6, 'pdh swept, 5m fvg below'], [12, 'mss down'])).toEqual([])
  })
  it('until he says it is real, or an hour goes by', () => {
    expect(note([0, 'doing some replay'], [5, 'pdl swept'], [9, 'ok real now'], [12, 'onh swept'])).toEqual(['sweep:level:onh'])
    expect(note([0, 'replay first'], [5, 'pdl swept'], [70, 'onh swept'])).toEqual(['sweep:level:onh'])
    expect(note([0, 'replay first'], [5, 'pdl swept'], [20, 'live i took the onh sweep'])).toContain('sweep:level:onh')
  })
  it('a replay of another day runs on, till he says that he is back', () => {
    expect(note([0, 'going back over last week on replay.'], [5, 'pdl swept'], [9, 'onh swept'])).toEqual([])
    expect(note([0, 'replay of last tuesday.'], [5, 'pdl swept'], [9, 'ok back to today, onh swept'])).toEqual(['sweep:level:onh'])
  })
  it('practice he is done with, or that only made him better, holds nothing back', () => {
    expect(note([0, 'all that replay is paying off'], [4, 'onl swept'])).toEqual(['sweep:level:onl'])
    expect(note([0, 'no more replay, onl just got swept'])).toEqual(['sweep:level:onl'])
    expect(note([0, 'price backtested the ob'], [3, 'onl swept'])).toEqual(['sweep:level:onl'])
  })
  it('a note with none of it reads as before', () => {
    expect(note([0, 'pdl swept'], [4, 'looks good on paper'], [6, 'onh swept'])).toEqual(['sweep:level:pdl', 'sweep:level:onh'])
  })
})

describe('a write-up that opens with another day on replay', () => {
  const marked = (text: string): string => readWhose(text, {}).filter((span) => span.who === 'practice').map((span) => text.slice(span.from, span.to)).join(' ')
  it('is practice from there on, over empty lines too', () => {
    for (const head of ['replay of last tuesday.', 'going back over last week on replay.', 'replaying last thursday.', 'backtesting on last friday.']) {
      const said = marked(`${head}\n\n8:50 long 5012 out 5020\n\n9:10 short 5031, stopped 5035`)
      expect(said, head).toContain('5012')
      expect(said, head).toContain('5035')
    }
  })
  it('until he is back at today, or live', () => {
    for (const back of ['ok back to today. short 5044 out 5030', 'today i shorted 5044 out 5030', 'live now, short 5044 out 5030']) {
      const said = marked(`replay of last tuesday. long 5012 out 5020.\n\n${back}`)
      expect(said, back).toContain('5012')
      expect(said, back).not.toContain('5044')
    }
  })
  it('one he did before, or only speaks of, is no heading', () => {
    for (const text of ['did replay of last week before the open. short 5044 out 5030', 'like the replay of last tuesday. short 5044 out 5030', 'replayed last week. short 5044 out 5030']) expect(marked(text), text).not.toContain('5044')
  })
})
