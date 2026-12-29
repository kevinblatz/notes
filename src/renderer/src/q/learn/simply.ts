/**
 * Every lesson once more in plain words, with one worked example in made-up MES prices. Written here
 * by hand: no model, and no market's data. Prices are on the quarter-point grid, one point is $5 a
 * contract, and times are Chicago (tests/unit/qClassroom.test.ts checks the sums).
 */
export interface Simply {
  /** The idea in one line. */
  plain: string
  /** What it looks like, step by step. */
  example: string[]
}

/** The levels he marks, each by its own name: no lesson is about one of them. */
export const levels: Readonly<Record<string, string>> = {
  pdh: 'The highest price of the day before.',
  pdl: 'The lowest price of the day before.',
  pwh: 'The highest price of the week before.',
  pwl: 'The lowest price of the week before.',
  onh: 'The highest price overnight, before the open at 8:30.',
  onl: 'The lowest price overnight, before the open at 8:30.',
  hod: 'The highest price of the day so far.',
  lod: 'The lowest price of the day so far.',
  eqh: 'Equal highs: two or more highs at about the same price.',
  eql: 'Equal lows: two or more lows at about the same price.',
  bsl: 'Buy-side liquidity: the orders resting above a high.',
  ssl: 'Sell-side liquidity: the orders resting below a low.',
  nwog: 'New week opening gap: from Friday’s close to Sunday’s open.',
  ndog: 'New day opening gap: from the 4:00 close to the 5:00 open.'
}
/** Names that a lesson speaks of among others: its own line is about the whole of it, these say what the one word means. */
export const parts: ReadonlyArray<readonly [name: string, said: RegExp, plain: string]> = [
  ['OTE', /\b(?:ote|optimal trade entry)\b/, 'Optimal trade entry: the deep part of a pullback, 62% to 79% of the move before it.'],
  ['PD array', /\bpd arrays?\b/, 'A spot price can turn from: a gap, an order block, a breaker, an old high or low.'],
  ['Equilibrium', /\bequilibrium\b|\beq\b/, 'The middle of a move, 50% of it.'],
  ['CE', /\bce\b|\bconsequent encroachment\b/, 'Consequent encroachment: the middle of a gap.'],
  ['Mean threshold', /\bmean threshold\b/, 'The middle of an order block.'],
  ['Judas swing', /\bjudas\b/, 'A fake move one way early in the session, before the real one the other way.'],
  ['Silver bullet', /\bsilver bullets?\b/, 'A gap entry taken inside one set hour, mostly 9 to 10 in the morning.']
]
/** The words of the first of these names that stands in what he says. */
export const partIn = (words: string): string[] | null => parts.map(([, said]) => said.exec(words.toLowerCase())?.[0].split(/\s+/)).find(Boolean) ?? null
/** "The Asia high": the level of one session, by the session's name. */
export const sessionLevel = (session: string, side: 'high' | 'low'): string => `The ${side === 'high' ? 'highest' : 'lowest'} price of the ${session} session.`

export const simply: Record<string, Simply> = {
  // ICT
  rejection: {
    plain: 'A long wick shows prices the market tried and gave back.',
    example: [
      'A candle opens at 5010.00, spikes to 5020.00 and closes at 5008.00.',
      'The wick above its body, 5010.00 to 5020.00: 10 points. That is the rejection block.',
      'Later price is at 5012.00 again, inside the wick. Watch if it turns down there.',
      'A close above 5020.00 ends the idea.'
    ]
  },
  order: {
    plain: 'The last candle the other way before a strong move is a spot price can come back to.',
    example: [
      'The last swing high is 5012.00. A red candle opens at 5004.00 and closes at 5001.00. Its low is 5000.25.',
      'The next candles run up and one closes at 5015.00, above that high. The red candle is now a bullish order block.',
      'Mark its body, 5001.00 to 5004.00: 3 points ($15 a contract). The middle is 5002.50.',
      'Price coming back to 5003.00 is the return. A close below 5000.25 ends the idea.'
    ]
  },
  gap: {
    plain: 'Price moved so fast that the candle before and the candle after do not touch. The space between them is the gap.',
    example: [
      'Candle 1 has its high at 5003.00. Candle 2 runs up. Candle 3 has its low at 5007.00.',
      'The gap is 5003.00 to 5007.00: 4 points ($20 a contract). Its middle, the CE, is 5005.00.',
      'If candle 3 dips to 5003.00, there is no gap.'
    ]
  },
  inverse: {
    plain: 'A gap that price closed through. It flips: what held price up can now hold it down.',
    example: [
      'A bullish gap sits at 5003.00 to 5007.00.',
      'A candle closes at 5001.50, below all of it. It failed as support, so it is an inversion gap now.',
      'Price rises to 5004.00, into it from below. Watch if it turns down there.',
      'A close above 5007.00 ends the idea.'
    ]
  },
  sweep: {
    plain: 'Price pokes through an obvious high or low, then closes back inside.',
    example: [
      'Two highs sit at 5020.00. Stops often wait just above a spot like that.',
      'A candle trades 5022.50 and closes at 5018.00, back below 5020.00. That is a sweep of the highs.',
      'A close at 5021.00 instead is a break, not a sweep.'
    ]
  },
  displacement: {
    plain: 'A big, fast candle, clearly larger than the ones before it.',
    example: [
      'The last ten candles had bodies of about 2 points.',
      'Now one opens at 5002.00 and closes at 5009.00. Its body, 5002.00 to 5009.00: 7 points ($35 a contract).',
      'It also closes above the last swing high at 5006.00. That is displacement.',
      'A long wick with a small body does not count.'
    ]
  },
  structure: {
    plain: 'Price kept making higher lows, then it closes below the last one: the trend may be turning.',
    example: [
      'Price goes up. The lows are 5000.00, 5004.00 and 5010.00, each one higher.',
      'A candle closes at 5008.50, below the last low. That is a market structure shift (MSS).',
      'A close above the last high instead goes with the trend. That is a break of structure (BOS).',
      'A wick to 5009.00 that closes back at 5011.00 is no shift.'
    ]
  },
  cisd: {
    plain: 'Price closes back past the spot where the last push began: the other side may be in control now.',
    example: [
      'Three red candles in a row push down to a new low at 5003.00. The first of them opened at 5012.00.',
      'Price turns up, and a candle closes at 5012.75, above that first open. That is the CISD.',
      'A wick through 5012.00 that closes below it does not count.'
    ]
  },
  breaker: {
    plain: 'An order block that failed, used from the other side.',
    example: [
      'A bullish order block sits at 5001.00 to 5004.00.',
      'Price closes at 4998.50, below it, and breaks the last swing low. The block failed.',
      'When price rises back into 5001.00 to 5004.00, that is a bearish breaker.',
      'A close above 5004.00 ends the idea.'
    ]
  },
  mitigation: {
    plain: 'Price fails to make a new high, then breaks down. The candle at that failed high is the spot to watch.',
    example: [
      'The high is 5020.00. Price drops to 5012.00, then only gets back to 5018.00: a lower high.',
      'It closes at 5010.50, below the 5012.00 low.',
      'The last green candle before the drop, 5016.00 to 5017.50, is the mitigation block.',
      'Had the second push gone above 5020.00, it would not be one.'
    ]
  },
  range: {
    plain: 'Cut a move in half. The top half is expensive, the bottom half is cheap.',
    example: [
      'The swing, 5000.00 to 5040.00: 40 points. The middle is 5020.00.',
      '5030.00 is premium, where you look for shorts. 5010.00 is discount, where you look for longs.',
      'The OTE for a long is a pullback of 62% to 79%: from 5015.25 down to 5008.50.'
    ]
  },
  balanced: {
    plain: 'A gap down and a gap up that overlap: mark only the part they share.',
    example: [
      'A bearish gap sits at 5004.00 to 5009.00. Then a bullish gap forms at 5006.00 to 5011.00.',
      'They share 5006.00 to 5009.00: 3 points ($15 a contract). That is the balanced price range.'
    ]
  },
  draw: {
    plain: 'Price goes from one obvious spot to the next: a gap inside the range, or a high or low outside it.',
    example: [
      'The range is 5000.00 to 5040.00 and price is at 5022.00.',
      'Inside it sits an open gap at 5012.00, internal liquidity. From 5022.00 to 5012.00: 10 points.',
      'Outside it is yesterday’s high, external liquidity. From 5022.00 to 5046.00: 24 points ($120 a contract).',
      'Say which one you expect first, and what would change your mind.'
    ]
  },
  smt: {
    plain: 'Two markets that move together stop agreeing.',
    example: [
      'MES takes its morning high of 5020.00 and trades 5022.00.',
      'MNQ has its morning high at 18050.00 and only gets to 18038.00.',
      'One made a new high, the other did not. That is SMT, a warning if you are long.',
      'Once MNQ trades above 18050.00 too, it is gone.'
    ]
  },
  po3: {
    plain: 'First a quiet range, then a fake move one way, then the real move the other way.',
    example: [
      'Overnight MES stays between 5005.00 and 5012.00.',
      'At the London open it drops to 5001.00 and closes back inside at 5007.00. That was the fake move.',
      'Then it runs to 5026.00, the real one.',
      'If it stays below 5005.00, the drop was no fake.'
    ]
  },
  sessions: {
    plain: 'Look for your setup only in the hours when the market really moves.',
    example: [
      'The Silver Bullet hour is 10:00 to 11:00 AM in New York. In Chicago that is 9:00 to 10:00 AM.',
      'A sweep and a gap at 9:12 AM are inside the window.',
      'The same thing at 11:40 AM is outside it, so you leave it.'
    ]
  },
  overnight: {
    plain: 'The space between where trading stopped and where it started again.',
    example: [
      'MES stops on Friday at 5010.00 and starts on Sunday at 5016.00.',
      'The new week opening gap, 5010.00 to 5016.00: 6 points ($30 a contract). Its middle is 5013.00.',
      'At 5013.00 half of it is filled, at 5010.00 all of it.'
    ]
  },
  turtle: {
    plain: 'Price breaks an old high, nobody follows, and it snaps back.',
    example: [
      'The highest price of the last 20 bars is 5030.00.',
      'A candle trades 5031.25 and closes at 5028.50, back below it. That failed break is the setup.',
      'If price still closes above 5030.00 two bars later, there is none.'
    ]
  },
  unicorn: {
    plain: 'A breaker and a gap in the same place: two reasons for one price.',
    example: [
      'A bearish breaker sits at 5001.00 to 5004.00.',
      'The drop left a bearish gap at 5002.50 to 5006.00.',
      'They share 5002.50 to 5004.00: 1.5 points ($7.50 a contract). Price coming back up into that part is the unicorn.'
    ]
  },
  model2022: {
    plain: 'A sweep, then a hard turn that leaves a gap, then the entry when price comes back to the gap.',
    example: [
      'MES sweeps the low at 5000.00: it trades 4997.50 and closes back at 5002.00.',
      'It runs up and closes at 5010.00, above the last swing high of 5008.00. The run leaves a gap at 5004.00 to 5006.50.',
      'Price comes back to 5006.00, into the gap. That is the entry this setup waits for.',
      'With the stop under the sweep, 5006.00 to 4997.00: 9 points of risk ($45 a contract).'
    ]
  },
  void: {
    plain: 'A stretch where price only went one way and hardly traded.',
    example: [
      'Four green candles in a row run up, 5005.00 to 5025.00: 20 points ($100 a contract) with almost no pullback. That stretch is the void.',
      'A volume imbalance is smaller. One candle closes at 5008.00, the next opens at 5008.75, and only their wicks fill the space.'
    ]
  },
  propulsion: {
    plain: 'A second small pause inside an order block, right before price takes off again.',
    example: [
      'A bullish order block sits at 5001.00 to 5004.00. Price leaves it and makes a high at 5012.00.',
      'It comes back, and a new red candle dips to 5003.50, into the block.',
      'Then price closes at 5014.00, above that high. The second red candle is the propulsion block.',
      'A close below the first block before that ends the idea.'
    ]
  },
  // Price action
  opening: {
    plain: 'The first minutes show if price runs, tests first, or turns around.',
    example: [
      'MES opens at 5010.00 at 8:30 AM.',
      'Drive: it goes straight to 5022.00 and does not come back.',
      'Test drive: it dips to 5006.00, a low from yesterday, and then runs to 5022.00.',
      'Rejection reversal: it pushes to 5016.00, gives all of that back and trades 5003.00.'
    ]
  },
  relative: {
    plain: 'Is it busier than usual for this time of day?',
    example: [
      'From 8:30 to 8:35 AM 60,000 contracts trade. On a usual day it is 40,000 in those five minutes.',
      '60,000 ÷ 40,000 is 1.5: one and a half times as busy as usual.',
      'Always compare the same minutes. Lunch against the open says nothing.'
    ]
  },
  internals: {
    plain: 'Are most stocks moving with the index, or only a few big ones?',
    example: [
      'The S&P 500 is up, but only 180 of its 500 stocks are. That is 36%: a few big names carry it.',
      'With 380 of 500 up it is 76%: most of them agree.',
      'A TICK of +600 means that 600 more stocks last traded up than down.'
    ]
  },
  intraday: {
    plain: 'Mark the first range after the open, then see which side breaks and holds.',
    example: [
      'The range from 8:30 to 8:45 AM, 5004.00 to 5014.00: 10 points ($50 a contract).',
      'A five-minute candle closes at 5016.50, above it. The next one closes at 5018.00. The break holds so far.',
      'A close back at 5012.00 instead is a failed break.'
    ]
  },
  patterns: {
    plain: 'A shape only counts once price breaks the line that proves it.',
    example: [
      'Two highs, at 5020.00 and 5019.50, two ticks apart. The low between them is 5010.00.',
      'So far that is a maybe. A close below 5010.00 makes it a double top.',
      'A new high at 5021.50 first, and the shape is gone.'
    ]
  },
  higher: {
    plain: 'The big chart shows where you are. The small chart shows when.',
    example: [
      'On the 1-hour chart MES sits between 5000.00 and 5060.00. Price is 5012.00, near the bottom.',
      'Up there is room, 5012.00 to 5060.00: 48 points. Down there is less, 5012.00 to 5000.00: 12 points.',
      'So on a 1-minute chart you wait for a long.',
      'Go by the last hour that closed. The one still running can change.'
    ]
  },
  expansion: {
    plain: 'Price gets quiet, then it moves. Quiet does not say which way.',
    example: [
      'Three candles get smaller: 12 points, 8 points, 5 points. The last one is 5010.00 to 5015.00.',
      'Then one closes at 5021.00. That is expansion up.',
      'A wick to 5021.00 that closes back at 5013.00 gives no direction.'
    ]
  },
  vwap: {
    plain: 'The average price paid so far today. Prices with more contracts count more.',
    example: [
      '100 contracts trade at 5000.00 and 300 at 5004.00.',
      'VWAP is 5003.00, closer to where more traded. The plain middle is 5002.00.',
      'Price at 5008.00 is above it: the average buyer of today is ahead.'
    ]
  },
  wyckoff: {
    plain: 'Price dips out of the bottom of a range, finds few sellers and comes back in.',
    example: [
      'MES stays between 5000.00 and 5020.00 for an hour.',
      'It drops to 4996.50 and closes back at 5003.00. That is a spring.',
      'Later it dips to 5001.00 on less volume and holds. That test backs it up.',
      'At the top the same thing is an upthrust: 5023.00, then back below 5020.00.'
    ]
  },
  // Auction theory
  rotation: {
    plain: 'Every candle holds above the low of the one before: one side stays in control.',
    example: [
      'On the 30-minute chart the lows are 5000.00, 5003.00, 5005.50 and 5009.00, each one higher. That is one-timeframing up.',
      'The next candle trades 5008.25, below the last low. The count ends there.',
      'That alone does not say the trend is over.'
    ]
  },
  amt: {
    plain: 'Price moves until it finds a place where buyers and sellers both want to trade.',
    example: [
      'All morning MES trades between 5000.00 and 5015.00. Both sides are fine there: balance.',
      'News comes out, price leaves and goes to 5030.00: imbalance.',
      'Then it stays between 5028.00 and 5040.00. It found a new balance.'
    ]
  },
  acceptance: {
    plain: 'Does price stay past the level, or come right back?',
    example: [
      'The level is yesterday’s high, 5020.00.',
      'Four five-minute candles close at 5022.00, 5023.50, 5021.75 and 5024.00, all above it: accepted.',
      'One wick to 5023.00 and a close at 5017.50: rejected.'
    ]
  },
  participants: {
    plain: 'Buying above yesterday’s busy area pushes price away. Buying below it brings price back.',
    example: [
      'Yesterday’s value area is 5000.00 to 5020.00.',
      'Buyers push from 5021.00 to 5030.00 and hold it: initiative buying.',
      'Price drops to 4994.00 and buyers bring it back to 5005.00: responsive buying.'
    ]
  },
  inventory: {
    plain: 'Did the night trade mostly above or mostly below yesterday’s close?',
    example: [
      'MES closed at 5010.00. Overnight 200,000 contracts trade, 170,000 of them above that price.',
      '170,000 ÷ 200,000 is 85%. Traders call that a long inventory.',
      'After the open price may drop back toward 5010.00, or keep going. The number does not tell you which.'
    ]
  },
  initial: {
    plain: 'The high and low of the first hour, and what price does outside of them.',
    example: [
      'From 8:30 to 9:30 AM MES trades 5002.00 to 5018.00: 16 points ($80 a contract). That is the initial balance.',
      'At 10:10 AM it trades 5026.00. From 5018.00 to 5026.00: 8 points, half the first hour. That is a range extension up.',
      'The first hour’s box stays where it is.'
    ]
  },
  days: {
    plain: 'At the close the day has a shape: one way all day, or back and forth.',
    example: [
      'The first hour is 5002.00 to 5018.00.',
      'Trend day: it breaks the top, does not come back and closes near its high at 5055.00.',
      'Normal day: it stays inside the first hour nearly all day.',
      'Neutral day: it breaks the top and the bottom and closes in the middle.'
    ]
  },
  // Profiles
  volume: {
    plain: 'How many contracts traded at each price. The longest row is the busiest price.',
    example: [
      'Today 4,000 contracts trade at 5009.00, 9,000 at 5010.00 and 5,000 at 5011.00.',
      '5010.00 has the most. That is the point of control (POC).',
      'It shows where the business was done, not where price goes next.'
    ]
  },
  value: {
    plain: 'The prices where about 70% of the day’s trading happened.',
    example: [
      '100,000 contracts trade in a day. The busiest price is 5010.00.',
      'Go up and down from there until you have 70,000. Say that takes you from 5004.00 to 5017.00.',
      '5017.00 is the value area high (VAH), 5004.00 the value area low (VAL).'
    ]
  },
  migration: {
    plain: 'The busiest price of the day moves while the day goes on.',
    example: [
      'At 9:00 AM the busiest price is 5010.00 with 8,000 contracts.',
      'At 10:00 AM 5018.00 has 9,500 and 5010.00 has 8,200. The point of control moved up, 5010.00 to 5018.00: 8 points.',
      'If 5010.00 is ahead again at the next look, the move did not last.'
    ]
  },
  nodes: {
    plain: 'Fat spots are prices where a lot traded. Thin spots are prices it went through quickly.',
    example: [
      '5010.00 traded 9,000 contracts, 5014.00 only 900 and 5018.00 again 8,000.',
      '5010.00 and 5018.00 are high volume nodes (HVN). 5014.00 is a low volume node (LVN).',
      'Next time price can be quick through 5014.00. It can also stop there, so watch.'
    ]
  },
  tpo: {
    plain: 'One letter for every half hour that price was at a level. More letters, more time there.',
    example: [
      '8:30 to 9:00 AM is A, 9:00 to 9:30 is B, 9:30 to 10:00 is C.',
      '5010.00 trades in all three: 3 letters. 5020.00 trades in C only: 1 letter.',
      'So more time was spent at 5010.00.'
    ]
  },
  excess: {
    plain: 'A thin tail at the end of a move: price went there once and left at once.',
    example: [
      'The low of the day is 5000.00. Each price from 5000.00 to 5004.00 has a single letter: a buying tail of 4 points.',
      'If price is at 5000.00 in three half hours instead, the low is flat: a poor low.'
    ]
  },
  shape: {
    plain: 'Where the fat part of the day’s profile sits: at the top, in the middle or at the bottom.',
    example: [
      'The day is 5000.00 to 5030.00.',
      'Fat around 5025.00 and thin below: a P. Fat around 5005.00 and thin above: a b. Fat around 5015.00: a D.',
      'It shows where the business was done, not why.'
    ]
  },
  // Order flow
  flow: {
    plain: 'Who was in a hurry: the buyer who paid the offer, or the seller who hit the bid?',
    example: [
      'The bid is 5010.00 and the offer 5010.25.',
      '500 contracts trade at 5010.25: buyers paid up. 200 trade at 5010.00: sellers hit the bid.',
      'Buyers were in more of a hurry. If price still does not go up, someone is selling to them.'
    ]
  },
  delta: {
    plain: 'Buyers in a hurry minus sellers in a hurry, added up candle by candle.',
    example: [
      'Candle 1: 800 bought, 500 sold: +300.',
      'Candle 2: 400 bought, 650 sold: -250.',
      'Candle 3: 900 bought, 600 sold: +300.',
      'Added up: 300, then 50, then 350. That line is the CVD.'
    ]
  },
  divergence: {
    plain: 'Price goes one way while the buying and selling goes the other.',
    example: [
      'MES makes a low at 5005.00 while the CVD is at -4,000.',
      'It makes a lower low at 5002.00, but the CVD is only at -2,500.',
      'Price is lower, the selling is not. That is a delta divergence.',
      'Price can still go lower. Wait for it to turn.'
    ]
  },
  ratio: {
    plain: 'How one-sided the trading was, in percent.',
    example: [
      '2,000 contracts trade in a candle: 1,300 bought, 700 sold. The delta is +600.',
      '600 ÷ 2,000 is 30%.',
      'In a slow candle of 20 contracts, 13 against 7 is 30% as well. That one says very little.'
    ]
  },
  unfinished: {
    plain: 'At the very top of a candle both sides still traded, so some traders expect price back there.',
    example: [
      'A candle’s high is 5020.00. There 35 contracts trade at the bid and 60 at the offer.',
      'Both sides traded at the top: unfinished.',
      'With 0 at the bid and 60 at the offer it counts as finished.'
    ]
  },
  footprint: {
    plain: 'A look inside the candle: how much was sold and bought at each price.',
    example: [
      'At 5010.00 it says 120 x 340: 120 sold at the bid, 340 bought at the offer.',
      '340 minus 120 is +220 at that price.',
      'Add up all its prices and you have the candle’s delta.'
    ]
  },
  stacked: {
    plain: 'Three prices in a row where one side was much stronger.',
    example: [
      'Compare what was bought at a price with what was sold one tick lower.',
      '5010.25: 300 against 80. 5010.50: 330 against 100. 5010.75: 280 against 70.',
      'Each is more than 3 to 1, three in a row: a buying stack from 5010.25 to 5010.75.'
    ]
  },
  absorption: {
    plain: 'They buy and buy, and price does not move: someone sells it all to them.',
    example: [
      'At 5020.00 buyers take 3,000 contracts in a minute. Usual is 600.',
      'Price only goes from 5019.75 to 5020.25, two ticks. That can be absorption.',
      'If price then falls, those buyers are trapped. If it holds above 5020.25, they were right.'
    ]
  },
  exhaustion: {
    plain: 'The push runs out of people: fewer buyers at every new high.',
    example: [
      'MES makes highs at 5018.00, 5020.00 and 5021.00.',
      'The buying at each of them: 2,400, 1,300 and 500 contracts.',
      'Price is higher, the buyers are fewer. In absorption there are many buyers and price does not get higher.'
    ]
  },
  depth: {
    plain: 'The orders waiting at each price. They can be taken away before price gets there.',
    example: [
      '900 contracts wait to be sold at 5015.00, about 100 at every other price. That is a wall.',
      'Price gets to 5014.50 and the 900 are 150 now, but only 40 traded.',
      'The wall was pulled, not bought.'
    ]
  },
  iceberg: {
    plain: 'A big order that shows only a small piece of itself.',
    example: [
      'The offer at 5015.00 shows 50 contracts. Buyers take them, and 50 are there again.',
      'After 20 times 1,000 contracts traded, and it still shows 50. That can be an iceberg.',
      'It can also be many small sellers.'
    ]
  },
  sweepbook: {
    plain: 'One big order takes several prices at once and pays more for it.',
    example: [
      'The offers: 20 contracts at 5010.25, 20 at 5010.50 and 20 at 5010.75.',
      'An order for 60 at the market takes them all. Its average price is 5010.50.',
      'That is one tick more than the first offer: $1.25 a contract, $75 for all 60. That is slippage.'
    ]
  },
  // Process
  sample: {
    plain: 'A few trades say little. Count the same setup at least 30 times before you trust the number.',
    example: [
      'You take a setup 10 times and win 7. That looks like 70%.',
      'After 10 trades the real number can be anywhere from 39% to 90%.',
      'With 70 wins in 100 it is from 60% to 79%.',
      'One trade copied to three accounts is one trade.'
    ]
  },
  risk: {
    plain: 'R is what you planned to lose. Every result is counted in it.',
    example: [
      'You buy 2 contracts at 5010.00 with the stop at 5002.00: 8 points. 8 × $5 × 2 is $80. That is 1R.',
      'Out at 5026.00 is 16 points, $160: +2R.',
      'You move the stop to 4998.00 and it is hit: 12 points, $120. That is -1.5R, not -1R.'
    ]
  },
  review: {
    plain: 'First what you did, then why. Those are two things.',
    example: [
      'Stopped out at 9:42:10 AM, back in at 9:42:50 AM. 40 seconds: that is what you did.',
      'Was a second try in the plan before the first trade? Then it was the plan.',
      'It was not? Then write down what you felt, in your own words.'
    ]
  }
}
