/**
 * Whole days as he writes them, one to six paragraphs: no capitals, slips of the fingers, times anywhere, some tidy. Beside each
 * what is true in it, by hand: the trades he took and the setups he let go, and nothing for all the rest (a plan, talk of the
 * market, a rule to himself, a friend's trade). Every word is made up; the shapes are his.
 */
export interface Took {
  side: 'long' | 'short' | null
  how?: 'win' | 'loss' | 'breakeven'
  /** As the day's clock shows it, and '' where he names none. */
  at?: string
  in?: number
}
export interface LetGo {
  side: 'long' | 'short' | null
  /** The time he names for it; none when left out. */
  at?: string
  /** How far it went by his own words; none when left out. */
  ran?: number
  in?: number
}
export interface Paragraphs {
  name: string
  text: string
  took?: Took[]
  passed?: LetGo[]
  /** When each paragraph was written, where the notes know it. */
  written?: string[]
}

const day = (...paragraphs: string[]): string => paragraphs.join('\n\n')

export const PARAGRAPHS: readonly Paragraphs[] = [
  // ---- a plan, a trade he took, and one he missed told over and over
  {
    name: 'a plan, a long lost, the missed short three times, a rule',
    text: day(
      'neutral to bullish this morning, dxy weak. if we lose ny high, watch if we go down to the ny open and maybe grab a long from there. otherwise nothing',
      'lost one forcing a long that never set up, tried catching the 10am drop, gotta quit fighting the tape when im annoyed. it dumped all the way to the premarket low so yeah that short i skipped worked out',
      'a wide stop is fine when the idea is good',
      'setup i missed was the raid on asia high with the pdh right above it and then the 10am turn but there was a 1hr gap overhead still open and i figured it gets tagged first before heading down, and that wouldve put us in premium of the whole range'
    ),
    took: [{ side: 'long', how: 'loss', at: '10:00' }],
    passed: [{ side: 'short', at: '10:00' }]
  },
  {
    name: 'the same shape with times in front',
    text: day(
      '8:41 AM, plan: more of a long day for me. once the ny high goes i want to see the open, and id be fine with a long from there.',
      '9:17 AM: Lost a trade forcing a long that never set up. I was catching the drop.',
      '9:48 AM, the short I skipped: it raided asia high and went back down. I didn\'t take it because there was an open 1H gap above and I figured it fills first.'
    ),
    took: [{ side: 'long', how: 'loss', at: '9:17' }],
    passed: [{ side: 'short', at: '9:48' }]
  },
  {
    name: 'missed trade was, with how far it went',
    text: 'missed setup was a raid on ny high then a drop down to the open, 35 points',
    passed: [{ side: 'short', ran: 35 }]
  },
  { name: 'that long i missed, alone', text: 'that long i missed ran 70 points smh', passed: [{ side: 'long', ran: 70 }] },
  { name: 'lost on a short, chased it', text: 'lost on a short, chased it. done for the day', took: [{ side: 'short', how: 'loss' }] },
  { name: 'took a short and lost, as ever', text: 'took a short at 9:20 and lost', took: [{ side: 'short', how: 'loss', at: '9:20' }] },
  {
    name: 'stopped on a long that was not there',
    text: day('got stopped on a long with no setup at all, 9:41, just fomo', 'gonna sit on my hands till 10'),
    took: [{ side: 'long', how: 'loss', at: '9:41' }]
  },
  {
    name: 'a long without me beside a trade he took',
    text: 'lost a short at 9:15 fighting the trend and then it just ran up 30 points without me',
    took: [{ side: 'short', how: 'loss', at: '9:15' }]
  },
  {
    name: 'won one, missed one',
    text: day('won a long off the pdl sweep at 8:50, clean', 'then missed the short at 9:40 off pdh, it dropped 35 points'),
    took: [{ side: 'long', how: 'win', at: '8:50' }],
    passed: [{ side: 'short', at: '9:40', ran: 35 }]
  },
  {
    name: 'the missed one first, then back to it at the end',
    text: day(
      'missed a long at 8:52, pdl got swept and i was waiting for a better price',
      'market is so choppy now, not doing anything here',
      'that long i missed went 55 points btw'
    ),
    passed: [{ side: 'long', at: '8:52', ran: 55 }]
  },

  // ---- plans, rules and talk: none
  { name: 'only a plan', text: day('bias is bullish, want to see ny low get swept then gonna look for longs', 'if we lose the 4h gap id short it to pdl'), passed: [] },
  { name: 'a plan with times', text: '8:32 am watching for a short off onh. if it rejects at 9:30 ill take it to the open', passed: [] },
  { name: 'a tidy plan', text: day('Plan for today:', '- Long if we sweep the Asia low and get a shift.', '- Short only from the previous day high.', '- Two trades max.'), passed: [] },
  { name: 'a rule about missed trades', text: day('rule for myself. a missed trade is better than a bad trade', 'dont chase the long after you miss it'), passed: [] },
  { name: 'talk of the market', text: day('we swept london low at 9 and ran right back into the range, typical monday', 'vix is dead, volume is dead. expecting chop til lunch'), passed: [] },
  { name: 'how he feels', text: day('slept like shit, head hurts', 'im frustrated from friday still so half size only today and no trades before 9'), passed: [] },
  { name: 'a wish to be in shorts', text: 'i want to be short so bad but no setup. maybe we get a pop into the 15m fvg and ill look for it there', passed: [] },
  { name: 'a lesson from a video', text: day('watched a video last night. the setup most people miss is the retest after the sweep, they chase the long and get trapped', 'need to add that to my playbook'), passed: [] },
  { name: 'yesterday', text: day('yesterday i missed a long off the pdl sweep that ran 80 points, still annoyed', 'today im just watching till the open'), passed: [] },
  { name: 'a friend', text: day('my buddy lost a short at 9:10 and then missed the long lol', 'i havent done anything yet, waiting on cpi'), passed: [] },
  { name: 'a replay', text: day('replay session tonight', 'missed the long at 9:12 on the replay, took the short at 9:40 and lost. good practice tho'), passed: [] },
  { name: 'a room', text: 'everyone in the room missed the long today, we all got faked out by the low', passed: [] },
  { name: 'a bot', text: 'the bot called a short at 9:25 and it lost, glad i dont follow that thing', passed: [] },

  // ---- one setup told several times
  {
    name: 'twice, the second with what the first left out',
    text: day('missed trade today: long off the 15m fvg at 9:18', 'the long i missed was a+ too, ran 40 without me'),
    passed: [{ side: 'long', at: '9:18', ran: 40 }]
  },
  {
    name: 'three times, side only in the last',
    text: day('cant believe i missed that setup', 'the one i let go was the ny low sweep with the 5m shift, textbook', 'anyway the missed long ended up paying 3 to 1'),
    passed: [{ side: 'long' }]
  },
  {
    name: 'told, then the reason in a paragraph of its own',
    text: day('missed the short off asia high at 9:05', 'didnt take it cause there was an open 1h gap above and i wanted that filled first before going down'),
    passed: [{ side: 'short', at: '9:05' }]
  },
  {
    name: 'the reason names a level and another chart',
    text: 'the one i missed was the sweep of pdl then a 9:32 reversal, but we were in the middle of the daily range and the 30m gap was still open so i thought it goes lower first',
    passed: [{ side: 'long', at: '9:32' }]
  },
  {
    name: 'the short i let go, the gap below it',
    text: day('the short i let go was off the sweep of london high', 'i was scared cause of the bullish gap right below, thought it would hold and bounce. it went 25 points straight down'),
    passed: [{ side: 'short', ran: 25 }]
  },
  {
    name: 'a trade he took and the one he kept thinking of',
    text: day('took a long at 10:02 off the breaker, won', 'still thinking about the short i missed at 9:28', 'that short i missed wouldve covered the whole week'),
    took: [{ side: 'long', how: 'win', at: '10:02' }],
    passed: [{ side: 'short', at: '9:28' }]
  },
  {
    name: 'the same level told twice with other words',
    text: day('sat out the long from 7304, wasnt sure', 'so 7304 was the low of the day. the long i skipped at 7304 went 28 points'),
    passed: [{ side: 'long', in: 7304, ran: 28 }]
  },
  {
    name: 'the same minute told twice',
    text: day('9:14 missed the long, pdl swept', 'replaying it in my head, that 9:14 long was perfect and i missed it'),
    passed: [{ side: 'long', at: '9:14' }]
  },

  // ---- two are two
  {
    name: 'another one, another level',
    text: day('missed long at 8:41, sweep of london low', 'missed another long at 9:12, swept asia low'),
    passed: [{ side: 'long', at: '8:41' }, { side: 'long', at: '9:12' }]
  },
  {
    name: 'one of each side',
    text: day('missed a long off pdl at 8:55', 'and missed the short off pdh after lunch at 12:40'),
    passed: [{ side: 'long', at: '8:55' }, { side: 'short', at: '12:40' }]
  },
  {
    name: 'missed one, then missed one, in one breath',
    text: 'missed a long off the 5m fvg then missed a long off ny low, both ran',
    passed: [{ side: 'long' }, { side: 'long' }]
  },
  {
    name: 'also missed',
    text: day('missed a short off asia high sweep', 'also missed a short off the 1h breaker, went 20 points'),
    passed: [{ side: 'short' }, { side: 'short', ran: 20 }]
  },
  {
    name: 'two times far apart, both the same thing',
    text: day('didnt take the long at 9:03, pdl sweep', 'didnt take the long at 10:45 either, same pdl sweep'),
    passed: [{ side: 'long', at: '9:03' }, { side: 'long', at: '10:45' }]
  },
  {
    name: 'two prices',
    text: day('passed on the long at 7304', 'passed on the long at 7341'),
    passed: [{ side: 'long', in: 7304 }, { side: 'long', in: 7341 }]
  },
  {
    name: 'a second one hours on, by when it was written',
    text: day('missed a long, wasnt at the desk', 'missed a long again, hesitated'),
    written: ['8:40', '11:55'],
    passed: [{ side: 'long' }, { side: 'long' }]
  },
  {
    name: 'one more',
    text: day('let the 9:35 long go, was still mad about the last one', 'missed one more after that, short off eqh at 10:20'),
    passed: [{ side: 'long', at: '9:35' }, { side: 'short', at: '10:20' }]
  },

  // ---- the side, said any way
  { name: 'going back up', text: 'setup i missed was a sweep of ny low and going back up to pdh', passed: [{ side: 'long' }] },
  { name: 'calls', text: 'missed calls off the asia low sweep at 9:08, 38 points', passed: [{ side: 'long', at: '9:08', ran: 38 }] },
  { name: 'down', text: 'setup i missed was a raid of asia high and then the ride down to the open, 42 points', passed: [{ side: 'short', ran: 42 }] },
  { name: 'sells', text: 'i missed sells from pdh this morning. price dumped 60 points', passed: [{ side: 'short', ran: 60 }] },
  { name: 'no side at all', text: 'missed the 5m fvg setup at 9:17, was on the phone', passed: [{ side: null, at: '9:17' }] },
  { name: 'the gap below does not flip it', text: 'missed trade: swept asia low and bounced. i was waiting on the 1h gap below to fill so i thought we go down more', passed: [{ side: 'long' }] },

  // ---- how far
  { name: 'his stop is no run', text: 'missed the long at 9:22, wouldve needed a 12 point stop. went 40 without me', passed: [{ side: 'long', at: '9:22', ran: 40 }] },
  { name: 'only a target he hoped for', text: 'missed the short at 9:44, was gonna target 30 points on it', passed: [{ side: 'short', at: '9:44' }] },

  // ---- mixed days
  {
    name: 'five paragraphs, two trades and nothing let go',
    text: day(
      'bias long today, asia low is still sitting there. want it swept before anything',
      'took a long at 8:47 and won, sweep of asia low like i said',
      'gave some back. shorted at 9:31 and lost, stupid, no setup at all',
      'if we reclaim the open i might look for one more long there',
      'done. good day besides that second one'
    ),
    took: [{ side: 'long', how: 'win', at: '8:47' }, { side: 'short', how: 'loss', at: '9:31' }]
  },
  {
    name: 'six paragraphs, all of it',
    text: day(
      'pre: mixed. dont want to trade before 9',
      '9:06 lost a quick long, chased it right into the 15m fvg',
      'ok calm down',
      'the short off that fvg was the trade, i missed it because i was still tilted from the long',
      'price went right to the open, 33 points on that short i missed',
      'tomorrow i wait for the shift, no matter what'
    ),
    took: [{ side: 'long', how: 'loss', at: '9:06' }],
    passed: [{ side: 'short', ran: 33 }]
  },
  {
    name: 'a loss on nothing and a plan behind it',
    text: day('lost a long that made no sense, revenge after nothing even happened lol', 'if it comes back to vwap ill look for a short there'),
    took: [{ side: 'long', how: 'loss' }]
  },
  {
    name: 'numbers in full, nothing changes',
    text: day('long mes 7304 out 7311, 9:12 to 9:20', 'short 7331.5 stopped 7334 at 10:05'),
    took: [{ side: 'long', how: 'win', at: '9:12', in: 7304 }, { side: 'short', how: 'loss', at: '10:05', in: 7331.5 }]
  },
  {
    name: 'run on, both in one sentence',
    text: 'so i lost a short at 9:10 cause i was fading it and then i missed the long at 9:26 that ran 50 points because i was scared after the loss',
    took: [{ side: 'short', how: 'loss', at: '9:10' }],
    passed: [{ side: 'long', at: '9:26', ran: 50 }]
  },
  {
    name: 'typos all over',
    text: day('missd the long off lodnon low at 9:03, hesitatd', 'that long i missed ran 48 ponts'),
    passed: [{ side: 'long', at: '9:03', ran: 48 }]
  },
  {
    name: 'nothing missed, nothing taken, a question to himself',
    text: day('did i miss a long today? no. there was nothing', 'staying flat into the news'),
    passed: []
  },
  { name: 'missed his alarm, his entry, his target', text: day('missed my alarm so i sat down at 9', 'took a long at 9:25, missed my target by a tick and got out even'), took: [{ side: 'long', how: 'breakeven', at: '9:25' }] },
  { name: 'missed the move, no setup', text: 'market already made its move, no point in chasing. see what the afternoon brings', passed: [] },
  {
    name: 'a tidy recap',
    text: day('Recap', 'Trades taken: one short at 9:18, lost.', 'Trades missed: the long after the sweep of the previous day low, about 9:50. It ran 65 points.', 'What to work on: patience.'),
    took: [{ side: 'short', how: 'loss', at: '9:18' }],
    passed: [{ side: 'long', at: '9:50', ran: 65 }]
  },
  {
    name: 'a trade and what he should have done',
    text: day('stopped out on a short at 9:27', 'shouldve waited for the retest, i was too early. idea was right tho'),
    took: [{ side: 'short', how: 'loss', at: '9:27' }]
  },
  {
    name: 'missed the long he wanted all morning',
    text: day('want a long off ny low if we get there', 'we got there at 9:33 and i froze. missed the long. bounced 36 points'),
    passed: [{ side: 'long', at: '9:33', ran: 36 }]
  },
  {
    name: 'the opposite of what he took',
    text: day('faded the open with a short, lost', 'the right trade was the long and i missed it, sweep of pdl then straight up 44 points'),
    took: [{ side: 'short', how: 'loss' }],
    passed: [{ side: 'long', ran: 44 }]
  },
  {
    name: 'a missed one from last week beside one of today',
    text: day('last week i missed a short off pwh and it still bugs me', 'today i missed the long off onl at 8:39'),
    passed: [{ side: 'long', at: '8:39' }]
  },

  // ---- the same rules in other words
  {
    name: 'a loss with no side in its sentence',
    text: day('lost a trade at 9:16. it was a short', 'then won one at 9:58, long off the retest'),
    took: [{ side: 'short', how: 'loss', at: '9:16' }, { side: 'long', how: 'win', at: '9:58' }]
  },
  {
    name: 'two trades in one breath, no price anywhere',
    text: 'took a long at 8:49 and won. shorted at 9:33 and lost. fine',
    took: [{ side: 'long', how: 'win', at: '8:49' }, { side: 'short', how: 'loss', at: '9:33' }]
  },
  {
    name: 'a list with a heading',
    text: day('Trades I missed\n1. Long at 9:03, sweep of PDL, 42 points\n2. Short at 10:12, 15m breaker, 26 points', 'Slept badly.'),
    passed: [{ side: 'long', at: '9:03', ran: 42 }, { side: 'short', at: '10:12', ran: 26 }]
  },
  {
    name: 'missed another, with no side',
    text: 'missed a long at 9:04. missed another at 9:41. both off the lows',
    passed: [{ side: 'long', at: '9:04' }, { side: 'long', at: '9:41' }]
  },
  {
    name: 'the same short that stopped him, missed later',
    text: 'took a short at 9:21 and lost it, then missed the same short at 9:52 when it actually worked, 34 points',
    took: [{ side: 'short', how: 'loss', at: '9:21' }],
    passed: [{ side: 'short', at: '9:52', ran: 34 }]
  },
  {
    name: 'yesterday and today in one sentence',
    text: 'yesterday i missed a long, today i missed the short at 9:23',
    passed: [{ side: 'short', at: '9:23' }]
  },
  {
    name: 'only ever a plan, and it did not come',
    text: day('im gonna take a short at 9:45 if we sweep the high', 'ok we swept the high but no shift so no trade'),
    passed: []
  },
  {
    name: 'shorts he was looking for are not what he missed',
    text: 'in hindsight the long at 9:22 was the play. i was looking for shorts all morning so i missed it. 43 points',
    passed: [{ side: 'long', at: '9:22', ran: 43 }]
  },
  {
    name: 'what he left on the table is no setup',
    text: day('sold too early on my long, missed another 30 points', 'closed a short at 9:47 and missed the rest of the move'),
    took: [{ side: 'long' }, { side: 'short', at: '9:47' }]
  },
  {
    name: 'a level in the plan is not the level of the one he let go',
    text: day('want longs only. if we get below 7300 ill wait', '8:46 we swept london low and i didnt take the long cause cpi was in 15 min. it ran 39 points before the number'),
    passed: [{ side: 'long', at: '8:46', ran: 39 }]
  },
  {
    name: 'a wish and a worry',
    text: day('what if i miss the long. what if it goes without me', 'could we get a short here? maybe', 'i would short this if it wasnt fomc day. sitting out'),
    passed: []
  },
  {
    name: 'missed it, then got in late',
    text: day('missed a long at 9:05, 20 points. chased it at 9:15 and lost'),
    took: [{ side: 'long', how: 'loss', at: '9:15' }],
    passed: [{ side: 'long', at: '9:05', ran: 20 }]
  },
  {
    name: 'how many first, and then which',
    text: day('let two go today. long at 9:40, short at 10:20'),
    passed: [{ side: 'long', at: '9:40' }, { side: 'short', at: '10:20' }]
  },
  {
    name: 'a day in two columns',
    text: day('Lost: short 9:10. Missed: long 9:42, ran 61.'),
    took: [{ side: 'short', how: 'loss', at: '9:10' }],
    passed: [{ side: 'long', at: '9:42', ran: 61 }]
  },
  {
    name: 'three told by their number',
    text: day('my first trade was a loss, short 9:18. my second was a win, long 9:55. there was a third i didnt take, short at 10:30'),
    took: [{ side: 'short', how: 'loss', at: '9:18' }, { side: 'long', how: 'win', at: '9:55' }],
    passed: [{ side: 'short', at: '10:30' }]
  },
  {
    name: 'what he should have been in, beside what he was in',
    text: day('i was short at 9:31 and got ran over. shouldve been long from 9:36, it did 66'),
    took: [{ side: 'short', how: 'loss', at: '9:31' }],
    passed: [{ side: 'long', at: '9:36', ran: 66 }]
  },
  {
    name: 'it worked, and he was not in it',
    text: day('long at 9:36 worked perfect but i wasnt in it'),
    passed: [{ side: 'long', at: '9:36' }]
  },
  {
    name: 'one he took and one he did not, side by side',
    text: day('the short at 9:20 that i took was fine. the long at 9:50 that i didnt take was better, 70 points'),
    took: [{ side: 'short', at: '9:20' }],
    passed: [{ side: 'long', at: '9:50', ran: 70 }]
  },
  {
    name: 'a small one taken, the real one missed',
    text: day('scalped a long for 6 points at 9:35 then missed the real move, long again at 9:50, 45 points'),
    took: [{ side: 'long', how: 'win', at: '9:35' }],
    passed: [{ side: 'long', at: '9:50', ran: 45 }]
  },
  {
    name: 'the same setup again after a stop',
    text: day('The plan was longs only. Price swept the Asia low at 8:50 and I entered long, but I got stopped out at 8:58. Ten minutes later the same setup came again and I hesitated. That one ran 60 points.'),
    took: [{ side: 'long', how: 'loss' }],
    passed: [{ side: 'long', ran: 60 }]
  },
  {
    name: 'updates through the morning',
    text: day('Good morning. I am waiting for London high to be taken. If it is, I will look for shorts back to the open.', 'Update 9:30: it was taken. I shorted at 9:33 and won.', 'Update 10:30: I missed the continuation short at 10:12. It went another 28 points.'),
    took: [{ side: 'short', how: 'win', at: '9:33' }],
    passed: [{ side: 'short', at: '10:12', ran: 28 }]
  },
  {
    name: 'how far it went, by the price it went to',
    text: day('9:05 didnt trust the second leg. passed on a long at 7318. it went to 7340', 'so 12 points on the day, couldve been 34'),
    passed: [{ side: 'long', at: '9:05', in: 7318, ran: 22 }]
  },
  {
    name: 'what he was looking for instead is not its side',
    text: day('missed a short this morning. missed it bc i was looking for longs. it was off the 15m breaker at 9:39 and it went 33'),
    passed: [{ side: 'short', at: '9:39', ran: 33 }]
  },
  {
    name: 'the words of a trade about something else',
    text: day('jumped on a call with my mom. missed the open', 'lost my patience, long day. won the long game by not trading', 'i stopped taking longs at resistance and it helps'),
    passed: []
  },
  {
    name: 'everyone’s shorts, not his',
    text: day('shorts got smoked today, i was flat', 'longs won that one'),
    passed: []
  },
  {
    name: 'what he was after all morning, and how he trades',
    text: day('whole morning i wanted shorts and whole morning we went up. never took one. no trades', 'i only take longs above vwap. today we were below all day so nothing'),
    passed: []
  },
  {
    name: 'another day under review',
    text: day('Reviewing Tuesday: I missed the long at 9:20. Today I did not trade.'),
    passed: []
  }
]
