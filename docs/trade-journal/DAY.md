# The day rebuild (0.3.0)

The contract for version 0.3.0, written after the owner logged his first real days in 0.2.0. It
sits on top of SPEC.md (the journal) and IMPORT.md (the file import and the chart drawing); where
this file and those disagree, this file wins. Section numbers are referred to by the build briefs.

## 1. What changed, and why

He typed a whole day as one paragraph (eleven trades with their times, prices, sizes and what he
felt) and got one entry with no numbers and no money. What he wants, in his order of importance:

1. **Days, then trades.** A month of days, each with what it made. A day opens to its trades in
   time order, each marked win or loss, each with its numbers, its chart and what he wrote about it.
2. **One minute to log a day.** The copier's file gives every trade exactly. He writes about the
   day once, trade by trade or all in one go, and the journal puts each part on its trade.
3. **A trade page with everything in front of him**: the chart of that one trade, large, with real
   zoom; the numbers; his words with the key ideas marked; what he tagged.
4. **Tags that make trades findable**: a few words naming the trade, confluences ticked on or off,
   a star for the ones to come back to. Later: "show me every trade with these three together".
5. **Nothing he does not use.** No rows of offers under the box, no counts that say nothing, no
   plan and mood chips he did not ask for.

## 2. Principles (added to SPEC.md 1 and IMPORT.md 1)

1. His words are never lost and never reworded. A write-up is kept whole on the day; pieces of it
   are copied onto trades exactly as typed.
2. The file is a fact: words never change a number that came from a file.
3. Nothing is placed silently: what the journal put somewhere it shows there, and one Undo takes
   the whole step back.
4. Gain and loss are clear at a glance. A trade carries a W, L or BE mark and its money is
   coloured (this replaces "figures stay in ink"); still no judging words, no alarm.
5. One place per thing: the day page is where a day is logged; the trade page is where a trade is
   studied. Nothing else asks him to type.
6. What can be worked out is never asked: the time gives the session and killzone, the file gives
   side, size, prices, result, duration and accounts, his words give confluences and state of mind.

## 3. Data (all additions optional: a 0.2.0 journal opens unchanged)

```ts
export type EntryKind = 'trade' | 'run' | 'day'

// EntryData
starredAt?: number | null          // when he starred it (ms); missing or null: not starred
label?: string                     // a few words of his naming the trade, at most 80 characters
dayNotes?: DayNotes | null         // on a day record only

export interface DayNotes {
  /** Before the open: his plan or bias, free text. */
  morning: string
  /** Every write-up of the day exactly as typed, oldest first. Never edited by the journal. */
  writeUps: Array<{ id: string; at: number; text: string }>
}

export type ShotRole = 'htf' | 'before' | 'entry' | 'exit' | 'after' | 'morning' | 'chart'
// Shot
chart?: ChartFit | null            // IMPORT.md 4: how the picture's pixels map to prices and moments

// Profile
feePerSide?: Partial<Record<InstrumentKey, Cents>>   // commission and fees for one contract, one side
trackRules?: boolean               // false or missing: the plan (rules) is not shown anywhere
clockChecked?: boolean             // the journal's clock was compared with this computer's once

// Dimension gains 'starred' ('yes' | 'no'), 'direction' and 'outcome' if not there yet.
// ImportMark.source: 'tradovate' | 'tradesyncer'
```

**The day record.** A trading day has at most one entry of kind `'day'`: its `day`, `rawText` (his
words about the day as a whole), `shots` (role `'morning'` for before the open, `'chart'` for the
day's chart with its fit, any other role as before) and `dayNotes`. Every other field keeps its
empty default. A day record is never a trade: the window's store keeps day records apart from
`entries` (as it does the draft), so no list, count, figure, look-alike, study set or export ever
holds one; the pure functions that take entries skip kind `'day'` as a second guard. It is made
the first time something is put on the day and is not shown when everything on it is empty. When a
backup brings a second record for a day, the older one is kept and the newer one's words and
pictures are added to it.

**The day's chart lives on the day**, not on each trade (this replaces IMPORT.md 5.2 "attached to
every covered trade"): a trade's page finds the day's chart pictures whose fit covers the trade's
time and shows the trade drawn on them. Nothing is copied, so trades imported later are drawn at
once and removing the chart is one change.

**The journal's clock is his chart's clock.** A new journal starts on this computer's time zone
(not New York), with the default sessions and killzones moved so they stay at their New York
hours. An existing journal whose clock differs from the computer's is asked once (5.11).

**Fees.** A file's leg keeps the money of its fills. When the file gives no fees, his `feePerSide`
for the market is taken off each time the money is read (every contract bought and sold, `math.ts`
`usualFee`), never written down: setting, changing or clearing it corrects every day at once, the
ones already here too. Fees the file gives, and fees he types on an account, stay as they are.
Without a setting the money says "before fees", once for the page; "some before fees" when only
some of it is. A `feesFrom: 'setting'` that an earlier version wrote on a leg is put back first and
worked out again.

**How a trade went** is its money (`math.ts` `outcomeOf`): the money shown, over the accounts in
view, after the fees when they are known. Up is a win, down a loss; inside one small band it is a
breakeven (his breakeven band of the money at risk, and never less than what the trade cost him:
its fees, else about a tick on each contract). So no W ever stands beside money lost. What he sets
by hand stands unless the money says the opposite; his words never decide it. The import sheet, the
day, the calendar, the list, Stats, Study and Q all ask this one function
(`tests/unit/trades/figures-agree.test.ts`).

**R** comes from the stop he said or typed for the trade, else the first stop when the file tells
it, else his usual stop (shown dim), else there is none. Where a stop he moved ended is never the
risk he took; the trade's page says "moved to 6899.50". A total in R over only some of the trades
says so ("4 of 8 trades have R") and takes no colour: a day's colour is its money's, in $ and in R.

## 4. Pure logic

### 4.1 Tradesyncer's file (`src/shared/trades/import/tradesyncer.ts`)

He exports "Orders history" from Tradesyncer, his copier. Header (verified on his file):

`id,account,leaderOrderId,contract,symbol,side,type,price,stopPrice,status,notifyType,currency,quantity,openTime,modifyTime,closingTime,fillTime,fillPrice,fillSize,ssboe,note,connectionId,connectionName,accountName`

- One file holds **every account**: `accountName` names the account, `account` is a number. The
  leader's rows have an empty `leaderOrderId`; a follower's rows usually carry the leader's order
  id, but not always: copies are matched as trades (IMPORT.md 3: same root, direction and opening
  time), never by this column alone.
- Rows are **newest first**. One export was seen to stop at exactly **100 rows** (its name ended
  `_1`), others held more: a file of exactly 100 may be cut there, any other
  is whole unless its orders say otherwise. When it is cut, the oldest rows are the end of a trade
  whose entry is missing. Several files may be given together; an order id seen twice counts once.
- Times are **UTC** with no zone mark (`2026-11-18 14:35:40`).
- `side` is the order's side: `long` buys, `short` sells. `type`: `market`, `limit`, `stop`.
  `status`: `Filled`, `Canceled` (anything else: read as not filled, and named in a warning).
- A Filled order is one fill of `quantity` at `fillPrice` at `fillTime`. An order filled in several
  pieces is still one row: `fillPrice` is the average of the pieces, with nine decimals
  (6902.527777778), and `fillSize` is the size of one piece, never to be taken for the quantity.
- **The average proves the quantity.** Every piece was on a tick, so the average times the contracts
  is a whole number of ticks. For orders seen it is with `quantity`, and is not with `fillSize`. A
  `fillPrice` finer than 1/10,000 is read only when it fits `quantity`, and its money is then that
  whole sum: exact, never rounded to a tick, with no pieces made up. The export does not list the
  pieces, so it is no ledger of them. An average that does not fit is left out and named.
- A Canceled order with a `fillSize` above 0 filled at least that much: read as that much, and he is
  told it can be the last piece alone (unless its average proves it).
- **A filled order that cannot be read is a hole**, not only a missing row: what its account does
  in that contract afterwards would be paired wrongly. The trade open at that moment and the ones
  after it are left out and named (never shown with a result, nor called "still open"); what was over
  before it, and the other accounts, stand. A later file that tells the order closes the hole.
- `price` and `stopPrice` count only where the order's type uses them (a limit's price, a stop's
  level). On a filled order they can hold the average again: then it has no level to tell.
- A trade runs from flat to flat, whatever its orders were: added to, taken off in parts, turned
  round. A bracket is a stop (`stopPrice` is its level) and a limit target opened in the entry's
  second; the one that filled is the exit, the canceled one still tells the stop or the target he
  had. A stop or a target placed by hand while exactly one trade was open on that account and
  contract is that trade's. `modifyTime` set while he was in the trade, or a stop taken back and
  placed again elsewhere: he moved it (`stopMoved`, with where it was first when the file says, and
  where it ended). The stop is then the first one, or none.
- **A file that starts in the middle of a trade** (`import/position.ts`): the file is read from flat
  unless something says it is cut (its oldest page is full, or an account's oldest orders are exits
  tied to an entry that is not in it). Then the orders say what was held: which side a stop or a
  bracket protects, the copier's other accounts, the hour the market is shut. The fills that end
  the trade cut off are left out, never turned into a trade, and one warning says from what time the
  file is complete and, when it is not every account, on which (and that an export can stop at 100
  when the file has exactly 100 rows). No warning when that trade is in the journal already.
- **Flat at the end decides nothing**: he may export with a trade open. When only that would tell
  where a full page starts, the account is left out whole and named, never guessed.
- No fees in the file (3: `feePerSide`).

`parseFile(text, { name, zone })` reads any known export (Tradesyncer's orders history; Tradovate's
reports where built) by its header names, whatever their order, ignoring columns it does not know;
a file it cannot read says which columns are missing. `looksLikeExport(firstLine)` is the cheap
check for the Downloads scan.

### 4.2 The day reader (`src/shared/trades/dayreader/`)

One write-up of a day, typed fast with typos and no line breaks, becomes pieces, each belonging to
one trade or to the day. Deterministic, local, no service.

```ts
/** A trade the journal already has that day (from a file, or typed), as the reader needs it. */
export interface DayTrade {
  id: string
  tIn: number | null            // ms UTC
  tOut: number | null
  direction: Direction | null
  contracts: number | null
  entry: Hundredths | null
  exit: Hundredths | null
  outcome: 'win' | 'loss' | 'breakeven' | null
  hasWords: boolean
}
export interface DayContext {
  day: DayKey
  zone: string                              // the journal's clock
  offsets: readonly number[]                // clocks he may be writing in, minutes ahead of UTC, most likely first
  instrument: InstrumentKey | null          // the last market he traded: it stands in when the words do not say
  usual?: { ES?: InstrumentKey; NQ?: InstrumentKey }  // the contract of each family he trades most by that day
  config: JournalConfig
}
export interface DayPiece {
  spans: Array<{ start: number; end: number }>   // of the write-up as typed, in order
  text: string                                   // those spans joined by one space; never reworded
  to: { type: 'trade'; id: string } | { type: 'new'; index: number } | { type: 'day' }
  why: Array<'ordinal' | 'time' | 'price' | 'side' | 'size' | 'cue' | 'order' | 'carry'>
  sure: boolean
}
/** A trade read from the words alone. Times on the journal's clock. */
export interface WordTrade {
  index: number
  direction: Direction | null
  contracts: number | null
  entry: Hundredths | null
  exit: Hundredths | null
  entryMin: ClockMinutes | null
  exitMin: ClockMinutes | null
  outcome: Outcome | null       // only when said ("for a loss"); otherwise the numbers tell
  r: R100 | null                // only when a list says it of each ("+2r -1r")
  market: { key: InstrumentKey; from: 'words' | 'default' } | null   // null: a price that fits none of his markets
  group: { count: number; winners: number | null; losers: number | null; from: ClockMinutes | null; to: ClockMinutes | null } | null
}
export interface DayReading {
  pieces: DayPiece[]
  made: WordTrade[]
  clock: number | null          // the clock his times are on, when the known trades tell it
  silent: string[]              // known trades the write-up never speaks of
}
export function readDay(text: string, trades: readonly DayTrade[], context: DayContext): DayReading

export type MarkKind = 'confluence' | 'setup' | 'state' | 'mistake' | 'why'
export interface TextMark { start: number; end: number; kind: MarkKind; id: string | null }
/** The words worth marking in a piece of his writing: his list items by their spellings, and the clause that says why. */
export function marksOf(text: string, config: JournalConfig): TextMark[]

/** What a reading asks of the journal: words onto trades, trades from words, the day's own words. Pure. */
export function planDay(reading: DayReading, text: string, input: { entries: readonly Entry[]; dayRecord: Entry | null; config: JournalConfig }, options: { now: number; newId: () => string }): DayPlan
```

Rules:
- **With known trades** the write-up is aligned to them in time order. Evidence, strongest first:
  a price equal to a trade's In or Out; a time equal to its In or Out minute on one of the clocks
  in `offsets` (the clock that fits most trades is the day's: `clock`); "first trade", "second",
  "trade 3", "last one"; side and size; the order of writing. Sentences with no evidence stay
  with the trade being told (`carry`), except that words of a new start ("then", "re entered",
  "yet another short", "after that i") open the next piece.
- A piece that tells a trade the journal does not have (an entry and an exit of its own) is
  `new`: its numbers are read into `made`. With no known trades at all every trade is `new`.
- Words about no trade in particular (how he slept, the plan, the lesson) go to the day.
- Never the same words twice: a write-up already placed (same text on the day) changes nothing.
- A trade's words are appended to what it already has, as a new paragraph, in the order written.
- Numbers that are not a trade's are not taken for one: "9am highs", "15 min candle", "30s fvg",
  "50 ticks", "2 minutes later" (which moves the clock on from the trade before).
- A trade he only thought of, or saw and did not take, is no trade: nothing after "wanted to",
  "should have", "missed", "didnt take", "sat out", "passed on" or "skipped" (to the next comma,
  "but" or the sentence's end) is a fill, a side or a time, and neither is what a "didnt take it",
  "passed on it" or "sat it out" points back at ("saw a long at 7390 but passed on it"), unless
  those words tell a trade he took or what the copier did ("the copier skipped the short on PA2").
- The other ways he says it ("froze on the 7319 short", "too scared to click the long", "chickened
  out", "was a skip", "my limit never filled", "never came back", "had to go") are read by one
  shared reader, `shared/reading/pass.ts`, for both boxes, the import and Q. No cue decides alone: a
  setup has to be named in the same sentence or the one before, with no trade he took told in it, not
  the managing of one ("too scared to bank it", "limit for the runner never filled"), and no "then
  took it". Another person's, a question, practice, another day, or what price did ("never came back
  to the gap") is no setup of his. Where it cannot tell, a trade stays a trade.
- The words that fit a trade as well ("froze", "stood aside", "i passed") count only where nothing up
  to the next blank line is a trade. There the setup may also be told by the market alone ("1m shift
  after the sweep, froze") or a few sentences back, when those go on about price.
- Beside one named with its side the words say it of that one only: "7319 short - passed", "7304 long
  yes, 7319 short no", a line each in a list. Of two he names, "only took the short" lets the other go,
  and so does "but i was still in my mnq short".
- What stands with such a word and tells a trade that was on keeps it one: where he got out ("chickened
  out of the 7319 short at 7316", "3 pts in"), what he did not do with it ("shouldve cut it", "never
  moved to be", "gave it all back"), an exit that would not fill, "wish i never took it", "almost passed
  on it". "Stayed out of the chop, one short 7329 to 7320" is a trade: a side with where it went to.
- "Missed the tap at 7316 but got long 7314.5", "froze on it at 855, then got it at 902": one trade, and
  the price and time of the first try are none of it (`PassReading.first`). Named with its own side and
  another price after it ("passed on the 7320 short, then shorted 7326") they are two.
- Where the day already has the trade such words fit (its side, with its price, its time or as the only
  one of that side), "froze on", "in my head", "wasnt feeling it" are said of that trade and let nothing
  go. "Passed on", "didnt take" and "a third one" still do.
- A trade told by his words alone he can take back in a later box, when exactly one fits
  (`shared/reading/undone.ts`): "that was replay", "delete that, didnt happen" remove it and keep the
  words on the day; "never got filled on that", "i didnt take the 902 short" make it a missed setup. "Ok
  took it. 7318 out 7311" lifts the one setup he had let go there. A trade of a file is never touched.
- "Shouldve taken the 7310 long" is a setup he let go only with no trade of his on that side told;
  "should have shorted 7310" never is.
- "No trades today" holds: the prices beside it are the market's, and make no trade.
- A setup he let go is a piece of its own: its words leave the trade told before it, and neither its
  price nor its side can move one. With a side, a level or a name it is kept as a missed setup with
  only what he said (`missed: true`: side, level, time, market, tags, his state of mind; never an Out,
  a result, a size, an account), in the same batch and the same Undo. "Had one more, didnt take it"
  names nothing and stays with the day. Told twice, or already on the day, it is one. "It ran 20 after"
  is kept in his words and worked out when asked, never stored as a result.
- A missed setup on the day is no trade to this reader: it takes no In, no Out and no words of one.
  Edited words are read again as one's (`readPassAgain`), so its tags stay.
- Whose words they are is read by one shared reader too, `shared/reading/whose.ts`. A friend's
  trade, a room's or a streamer's, an indicator's or a bot's call, a replay, a backtest or a sim,
  "we" with a trade verb, a question and an "if i had ..." stay with the day: no trade, no In, no
  Out, no result, no feeling. Such words end where he turns back to himself ("he sold it, i went
  long from 7304"). His all the same: "copied the room", "took the signal", "both evals took it",
  and what he took after a call, with its side and its price ("he said short 7304 and i took it").
  Naming someone, a call or an alert is not enough: a trade told after it with no words of theirs is
  his ("my wife called, long 7304", "alert fired at 7304, longed it"). So is one he asks about
  ("long 7304 out 7311, shouldve held?"), and one beside practice he is done with ("no more sim.
  ...", "did replay last night, short 7330 today"). Words added to a trade that name someone never
  clear what it holds (`reader/apply.ts` `withdrawn`).
- No result (`shared/reading/noResult.ts`): a goal ("one more win"), an earlier trade ("after a
  loss"), "lost the plot", and a tally ("3 for 4 this week"). A trade that is still on has no Out and
  no result yet; "logging this at 1:15" is no time of it.
- Another day's trade ("yesterday i shorted 7330", "oops, that was yesterday") is no trade of this
  day and stays in the day's words, and so is one under another date or weekday ("12/1 short 7288",
  "from thursday, long 7309"). "Better than yesterday" is not one, nor a day he only speaks of
  before he tells today's ("12/3 was a mess but today was fine, long 7306").
- A line that puts another right (`shared/reading/correction.ts`: it opens with "wrong", "sorry",
  "correction", "i meant", "scratch that", or says "X not Y" of two of a kind) never makes a trade.
  "X not Y" puts right only what it is said of: a wish, a level, the bias or a plan ("pdh is 7318 not
  7311", "should be short not long tmrw") changes nothing, and neither does an opener with a trade of
  its own after it ("oops, short 7324 out 7329" beside a long).
  Its new value goes onto the one trade that holds the old one, whose words get the line as well.
  With no such trade, or two, it stays with the day. A number the file brought is never moved.
- A rating ("4/5", "10/10 patience") is no date, no price and no state of mind.
- His verbs follow the money, not the grammar: "sold 8 at X and bought at Y" is a short from X to
  Y; "bought shorts" went short; "sold 10 at Z" at the end of a short is its exit. The first
  price of a piece is the In, the last the Out; the direction is the word said (short, long),
  else the first verb.
- **The market** (`market.ts`), the first of these that applies: the one named in the piece; the one
  named for the whole day ("all longs on mnq today"); the family its price fits (3,000 to 9,999 the
  S&P, 10,000 to 49,999 the Nasdaq), in the contract he names that day or trades most. A market he only
  holds his own beside ("smt with nq", "nq was lagging") is not named for it (`shared/reading/beside.ts`),
  nor is one the prices cannot be of. Then the day's own
  market, else the last one he traded. The first three are read from his words. The last only stands
  in: dim, and the file puts its own there (also on a trade that has a time and no price). A price
  that fits none, or gold, leaves the market empty.
- **Rows**: `[1)] [time] side price (> to - out) price [result]`, one a line or a sentence, with at
  least two of: a time, a side, two prices, a signed result. "s" and "L" are a side only there,
  straight before a price.
- **What the market did makes no trade** (`moves.ts`): "it dropped 7334 to 7318", "we ran from 7304 to
  7331", "7320 tagged after" are the market's prices, however many of them look like an In and an Out.
  So are levels named one by one ("7304 hold, 7331 fade") and where stops rest ("stops lined up at
  7302"). "No clicks til 8:45" is a rule's time.
- **Which way a price goes** (`ways.ts`) is read from the words at it before the order counts: "in at",
  "from" and a side lead an In; "out", "covered", "closed the long at" and "stopped" an Out; "7315 out"
  and "out 7315" are the same, and "7304 and a half" is one price. "7302 was my stop", "7315 7302 stop"
  name the stop after its price. A price he didn't get, one of an earlier trade beside this one's ("was in
  at 7304 before that") and one of the market's between the two are neither. "Closed manually" says how it ended and not which way it
  went: the prices say that, and with none there is no result.
- **A list of ways out is one trade's**: "out 7308 7311 and 7316", "half 7308, rest 7315", "trimmed 2/3 at
  7321, rest out 7326" end at the last one. What he added is no second In and no trade of its own, on
  the side he is in.
- **A new trade starts** at a side or a verb of entering with a price of its own once the trade
  before it has an In, and at "back in", "again", "flipped", "second", "third time". One trade never
  takes a second In: "added 6928.50" is an add. Told from the end ("closed both at 6937, long from
  6922") it is one trade.
- **A number belongs to its own story.** "For the long i had one account on, 7001 to 7009": the side
  before the comma goes with the prices after it. Where a gap was, the edges of a range and when the
  market did something are no In, no Out and no time of his. "Hit it 9:44" is when it ended. One
  time after both prices ("6951 to 6944, 9:12") is when he took it. Once he is out, a price in a
  later sentence is his only when it is a way out ("runner 6941"): "it went 6950 after" is the market's.
- **Told together** (`together.ts`). Lists of the same length are one trade each: "+8 -3 -3 +12. 834
  902 921 1010", "won the first two, lost the third. short short long", "the 1st and 3rd hit, the
  2nd didnt". The money's unit is not taken unless he says it. A tally ("6 trades, 2w 4l, 9:00 to
  9:45") is one entry of several trades (`kind: 'run'`), said only, with the count, who won, who lost
  and the window. A list or a tally of trades he also tells one by one, or that the file has, makes
  none: it says how each went, or stays with the day. One of yesterday, a weekday or the week makes none.
  Told first and its trades after, in a later box or by the file: once the day has as many one by one,
  the tally's entry goes in the same step and its words stay on the day (`tally.ts`), unless he put
  anything else on it. A file counts with what is on the day already, each calendar by itself (5.12); a
  trade of it in Trash counts only when he ticks it back. One Undo of the import brings the tally's entry back.
- **What he only means to do is no trade** (`ahead.ts`): a day to come ("tmrw: short 6953 to 6941"), his
  levels or his plan under their heading ("key levels: ...", "watchlist:" and the lines below it), "if we
  open above 6953 long to 6967" and the other side of it after. The words are the day's, but for a part
  that names a price of a trade he has. A sentence that tells something done ("took one", "out 6943",
  "+9.5") is never one of these, and "same again tomorrow" after a trade takes nothing from it.
- **Words for all**: "3 micros on both", "all shorts on mes", "mnq, 2 micros" at the head, "1 nq 3 es"
  go on every trade that says nothing else of it. "3 lots, then 1" goes in order.
- **Day totals are the day's** ("so up 4.25 on the day", "peaked at +410, ended +55"), never the
  last trade's, nor is how an account stands ("still up 1100 on the bigger account").
- **Pointing back**: "the 958 one" is the trade within five minutes of it, "the long" the only long
  of the day or the one being told, "#3" by order, "that last one" the last told. With none, or two
  that fit alike, the words are the day's. Two pointed at in one sentence each get their own part of it.
- **A later box** goes to the trade of its side that fits, and is another trade when it says so: "again",
  "another", "next" with a side and how it went, or a time more than 15 minutes from the one he told
  (30 from every trade of a file, on any clock he may write in; with a file he gets no trade the file
  does not have, and the words are the day's). An Out alone ("stopped 7303", "covered the short at
  7327") goes to the one trade still on, on that side; with none or two it is the day's.
- **A mood does not travel.** It stays on a trade in the same sentence, or in the next one when that
  names nothing else. After a setup he passed on it is that one's. Further on it is the day's.
- **`sure`** needs evidence of the piece's own: a price, a time, a number, a size, or the only trade
  of that side. The order of writing and words carried along are not enough.
- Slips of the fingers in the words above are read ("scond", "shrt", "stp 6948"), never one that is a
  word of its own (`words.ts`).
- `planDay`: pieces for a trade are appended to its `rawText` and the trade reader then reads
  that entry as it does any entry (IMPORT.md 3.2 guards apply to imported ones); a `new` trade
  becomes an entry with the numbers from `made` set as his own (no origin: never overwritten),
  the market with where it is from (his words, or a default), the copy accounts of the day's other trades; the day's pieces and
  the whole write-up go onto the day record. One batch, one Undo.

### 4.3 The chart reader

IMPORT.md 4, unchanged, except that the fit is stored on the day record's picture (3).

## 5. The window

Look and feel for everything below: calm and exact, but with presence. Money is the largest thing
on a day and on a trade, in tabular figures. Gain and loss colours come from the tokens and are
used on money, on the W / L mark and on a card's left edge. Cards have room; nothing is boxed
twice. Three themes; nothing scrolls sideways from 420 px; keyboard throughout.

### 5.1 The strip

`Calendar | Trades | Stats | Study` — Calendar is first and is where the Trades tab opens.
Since 0.4.0 a fifth tab, `Bias`, follows Study: one live page for the morning (the calendar,
headlines, markets, the session levels and a rule-based lean) with the session map behind its
Map button. It is about the market, not about his trades, so the accounts scope, the period and
`$ | R` are not shown there, and it is the one view that goes online (README, "The Bias view and
the session map").
"Log" is renamed "Trades" and no longer holds a box. The accounts scope, the period and `$ | R`
stay on the right. `⋯`: Import trades…, Journal setup, Export.

**Eval | Funded.** Before the tabs, at the start of the strip: `[ Eval | Funded ]`, one switch
for which of his two calendars the whole tab shows (trades/BookSwitch.tsx). One click flips it,
anywhere on it; Space and Enter too (once each, however long held), ← / Home choose Eval and → / End
Funded; **Ctrl+Shift+E**
does the same from anywhere in Trades (not while he types in a field, nor under a menu or a sheet
or with the hotkey's box open, the rule of Ctrl+N and Ctrl+Z). The choice is remembered across
restarts (`ui.book` in the config). Screen readers hear "Funded calendar, switch, on/off", and each
flip says "Funded calendar." or "Eval calendar.".

It is minuscule (96 by 24 px, shorter than the tabs beside it) and Funded is the step up: Eval is a
plain knob in the app's calm accent; Funded is gold turning to money green, on the knob and the
track, with a soft glow (the theme's own amber and green made a little richer: `trades.css`). The
strip's lower edge and the tags on the pages carry the same colours, so it is always plain which
calendar is showing; they never colour a figure or a wash. The knob squishes a little under the
press and slides across in 380 ms, a touch too far, then settles. Flipping to Funded lights the pill
once: a shimmer crosses it and six tiny glints pop and fade, all inside 600 ms, and then they are
out of the page. Flipping to Eval is only the slide, and the metal fading out as gold and green (it
never passes through the accent). The flourish belongs to the flip: never on
opening the app or coming back to the tab with Funded showing, nor when opening a Funded trade from
Q or Find flips the switch under its page. CSS and inline SVG only, no picture and no sound. With
Reduce motion nothing slides, squishes, shimmers or pops; the colours change at once.

A flip changes what the tab shows and nothing else: every entry, day page, the box's draft and the
undo stack stay exactly as they are (Q reads both calendars, section 5.12). A day's page left open
opens as that date's page in the other calendar; any other page (a trade, Study, side by side)
closes, because it was about the calendar he left.

That is for his own flip. When something he opens is in the other calendar (a look-alike, a trade
found from Q), the switch follows it, and Back brings back the pages he came from with the switch as
it was. Undo is one stack over both calendars: a step taken back in the one not showing says so in a
toast ("Import 8 trades for Wed Nov 18 undone, in Eval").

### 5.2 Calendar (home)

- The month's own line: its name, ‹ ›, Today, and what the month made: "+$4,210 · 38 trades · 61 %".
  A month whose trades his accounts or filters hide never says it has nothing: "Nothing here for Evals
  in November. Show all accounts", "Nothing matches your filters in November. Clear filters" (the lens
  is shared by both calendars, so "Evals" left on over Funded hides every trade there).
- A cell of a day with trades: the day's money, large and coloured; "6 trades · 3 W 2 L"; a star
  when a trade of the day is starred. The wash behind follows the amount. No rule marks, no legend.
- A day with no trade that he wrote on (a plan, a write-up, or a line in his notes with q on) says one
  dim word where the trades' line stands: "No trades" when he wrote that he took none, else "Notes".
- The week column: the week's money and trades.
- Click or Enter opens the day page. Today with nothing yet says "Log today". A `.csv` dropped
  here starts the import.
- The tint switch and everything about the plan are shown only when `trackRules` is on.
- The calendar is the one the switch shows (5.1), and so are Trades, Stats and Study: every figure,
  count and wash, the per-account figures, "Trade 3 of 11". On a flip the view fades up once
  (260 ms, opacity only; never with Reduce motion, never on coming back to the tab), and a second
  click during it flips back at once.

### 5.3 The day page

Bar: back to the calendar, the date with its calendar's tag (`Eval` or `Funded`), ‹ › to the
trading days before and after that have anything in that calendar.

Each calendar has its own page of a date: the plan, About the day, the pictures, the chart and the
write-ups of a date in Eval and in Funded are two pages that never merge (stored as two day
records; only the Funded one carries `book: 'funded'`). Everything typed on a page lands in that
page's calendar, also when it is saved as the page closes on a flip. Nothing is asked for twice:
where the other calendar's page of the date holds the trades, the plan, his words about the day or the
day's chart, and this one has none, the empty prompt is one dim line that opens that page ("Your trades
are in Eval", "Your plan is in Eval", "Your words about the day are in Eval", "The day's chart is in
Eval"), and Back returns; the box
asks for more instead of the whole story, and does not take the keyboard by itself. What he adds here
all the same (a picture pasted or dropped, words in the box) is this page's. The box keeps what he typed
and has not placed per page, in the notes file as he types (settings rows `draft.day.eval.<day>` and
`draft.day.funded.<day>`), so a crash loses at most the last second of it. Local Storage still gets a copy under the
old names (`tn.day.draft.<day>`, `tn.day.draft.funded.<day>`), where an older version looks.

The page is in the order he looks at it: the money (1), the trades (5), what he planned before the open
(3), the box (2), one place for pictures (4), About the day (6), Your notes (8).

1. **The day's line**: the money, large and coloured; "6 trades · 3 W 2 L 1 BE · on 4 accounts"
   (the accounts open to each account's own figure). Wins and losses are written this one way
   everywhere, never with a zero part. On the right: Import trades
   (the main action while the day has no trades), `⋯`.
2. **The box**: one clean writing area. Empty: "Tell me about the day. Go trade by trade or put it
   all down at once: I put each part on its trade." Enter places it (Shift+Enter: a new line) and
   one line answers: "Your words are on 8 trades. 3 trades were not in the file and were made from
   your words. Undo". With setups he let go it counts them apart: "2 trades, 1 you didn’t take.
   Undo". Nothing else lives under the box.
3. **Plan**: his few lines from before the open. When he typed none, what he wrote in his notes before
   8:30 stands there as "Before the open". With neither, one quiet line on the day itself until 8:30
   and nothing after: a plan is not asked for once the day is on.
4. **Pictures** (IMPORT.md 5.2): the day's chart with every trade drawn and numbered, and any other
   picture he put on the day, in one place. A picture pasted or dropped anywhere on the page goes there.
   The dashed box that says so stands only on a day with no picture and no trade; else a quiet "Add
   picture". No word on the page asks for a picture from before anything.
   With no chart of his, the day is drawn from the one-minute prices kept of it (src/shared/candles):
   only when every fill of the day lies inside its own minute's candle within one tick, with a gap in
   the prices drawn as a gap, and with one dim word, "Drawn from the free feed". When they do not fit,
   there is no drawn chart and no message. A chart of his always wins.
5. **The trades**, numbered in time order, one card each: number, time, side with an arrow, size
   and market, In → Out, points, money (coloured), the W / L / BE mark, the star. Under it, when
   he wrote about it: the first lines of his words with the marks, and its confluences as small
   chips. "From your words" on a trade no file brought. Missed trades say so and carry no mark.
   The whole card opens the trade. Above the list, when some have no words: "5 trades have no
   notes yet · Go through them"; when he wrote about one of them in his notes, only the way through
   them. Beside the money its picture, small: its own, or the one from his notes (5.4).
6. **About the day**: the words that belonged to no trade (his to edit), and "What you typed":
   every write-up as typed.
7. A day that holds an old "several trades" entry with words offers once: "Split this into its
   trades" (the day reader over its words; the old entry goes to the Trash; one Undo).
8. **Your notes**: the lines and pictures of his notes with q on that he wrote on that trading day,
   by the time he put them there, and what he told Q at the chart among them ("to Q"). Faint times, a
   minute said once. A picture and the words under it are one row, at the picture's time (shared/
   pictureWords.ts; q/notes/items.ts makes the rows last, after the folding, so a line on a trade's
   page folds without its picture, and one beside a picture from another day has a row of its own). A
   line opens its note there; a picture opens large. The first five, then "Show all". Lines that stand on the page of a trade out of his file fold into "6 lines on your trades".
   It is read each time and never copied, so q off, or a line deleted, takes it away at once, and
   nothing here makes or changes a trade. Q marks, tags and figures do not read it.
   A setup he passes on, told to Q at the chart ("I'm passing on the short, no shift yet"), is no line
   but the "Didn't take it" entry 4.2 makes of one, there at once (q/capture/pass.ts); told again in
   the box in the evening, his words go onto it. What an entry holds as its own words is never listed
   beside it (q/notes/around.ts `toldApart`).
   The day of a line is the day he wrote it: Monday to Friday the date itself, evening included; a
   Saturday's, and a Sunday's before 5 PM, is Friday's; a Sunday evening's is Monday's (shared/
   sessionLog.ts `dayOfWriting`; the quick note's session log goes by the same).
   "Nothing on this day yet." shows only when none of this is there and the other calendar has no
   trade of the day either; when it has, "Your trades are in Funded" stands in its place and opens them.

### 5.4 The trade page

Bar: back to the day, "Trade 3 of 6", ‹ › (Alt+Left / Alt+Right), the calendar's tag (`Eval` or
`Funded`), the star (S), `⋯`. In a narrow window the words of the position make room ("3 of 6"), so
`⋯` is always in it. The count, ‹ › and "Same as last time" are of the trade's own calendar. The day's
chart behind the trade is its own page's when that chart holds the trade, else the one on the same
date's page in the other calendar: a trade moved after the chart was pasted is still drawn. `⋯` has one quiet item, **Move to Funded** (or Move to
Eval): one undo step (Ctrl+Z, or the toast's Undo); its words, pictures, marks and links go with
it, its day's own page stays; when it leaves the calendar showing, its page closes onto that
calendar. A trade that stands in both calendars (5.12) shows the accounts, the size and the money of
the one showing, and has no Move: it is there already. Opening a trade of the other calendar from
anywhere (Q, Find, a look-alike) flips the
switch to it first, and Back flips it back (5.1). Side by side is the one page that can show both
calendars at once: then each side carries its tag. The menu of a trade from a file has nothing
that would make it something else (no "Several", "Didn't take it" or "Log time…": the file said
what it was); its times are still his to change on the page.

- **The stage** (left, two thirds at 900 px and wider; on top when narrower): the trade drawn on
  his chart of the day, else its own first picture, else the one he put in his notes nearest its entry
  (from while it was open, else before, else after, within the minutes of "Notes around a trade"; never
  one of another trade's), else his chart of the day as it is, else the day drawn from the kept prices,
  else an inviting empty stage ("Paste a chart, Ctrl+V"). One from his notes says "From your notes,
  8:40", which opens it there: a link and never a copy, gone with q off. Real zoom: the wheel zooms at the pointer, drag pans, double click switches between
  fit and close; buttons for out, in, Fit, 1:1 and Full window, under the picture, shown while he points
  at it or the keyboard is on it; arrow keys pan. More pictures sit as a strip under it; each can be made the stage, given a role or a caption, or removed.
- **The numbers** (right): the money, large and coloured, with the mark; points and R; side, size,
  market; In and Out with their times and how long it was held; stop and target (dim when they
  are his usual ones); session and killzone; the accounts (opening to each account). Each is
  changed in place as on the 0.2.0 page; nothing asks to be filled.
- **Name**: one line, "Name this trade".
- **Confluences**: his list as chips he ticks on and off, the ones on first; `+` adds to his list.
  **Setup** the same way, one of. A list with nothing of it on the trade (Setup, State of mind, Mistakes) is its name and "+", side by side; its first chip makes it a row.
- **What I wrote**: his words on this trade with the marks; a click edits them; the trade reader
  reads them on save as before. A click on a marked word: "FVG · 14 trades · 9 W 5 L · +$1,240 ·
  Show them".
- **More like this**: the look-alike line.
- **Going through the day**: opened from the day page, the words are in focus; Enter saves and
  goes to the next trade without words, an empty Enter skips, Esc returns to the day.
- Not shown unless `trackRules`: the plan. Not shown at all: "Add a detail", the "Not sure" row
  (one quiet question remains when a trade made from words does not say micro or mini).

### 5.5 Trades (the list)

No box. One line of tools: search, Filter, table or pictures, `⋯`. Under it **his tags as a row
of chips**: confluences and setups, most used first; picking several shows the trades that have
all of them, and the line beside it says what they made ("10 trades · 7 W 3 L · +$2,300"). Default
columns: star, day, time, side, size, In, Out, money, R, confluences, name. Grouped by day, each
day's heading with its money. Plan, mind, mistakes and accounts are columns he can add.

### 5.6 The quick box (the hotkey)

For a thought while trading: the words and Enter. It answers with one line ("Saved to today ·
Open the day") instead of the fact sheet. What it saved is a trade "from your words" on the day;
the file later fills in its numbers (IMPORT.md 3: `fills`).

A quiet tag in its corner (`Eval` or `Funded`) says which calendar Enter saves to: the one showing
in Trades when he sends it. The unsent words are in no calendar until then. "Open the day" opens
the day in the calendar the trade is in.

Words of a setup he saw and did not take ("missed the short off the eqh sweep, didnt take it",
"wanted to short 6890 but didnt take it", "sat out the london long", "froze on the 7319 short", "my
limit to short 7343 never got hit": 4.2) are kept as a missed setup,
never as a trade, and no file's trade fills them. The reader's not-taken reading, only offered
elsewhere, is filled here, since the box has no row to offer it in: when the words say what was
not taken (a side, a market, a price or a result, a trade, an entry or a move, one of his setups
or confluences) or the cue is about trading by itself ("didnt take it", "sat out", "passed on
it"). The line says so: "Kept as a missed setup · I took it · Open the day · Undo". "I took it"
makes it a trade from his words again and turns the reading down for good. Words that only look
like it ("missed my alarm", "missed lunch") stay a thought, as before.

### 5.7 Study

A shelf on top: **Starred**, every starred trade on its own (its picture or its numbers, name,
date, mark, money), newest star first; a click opens the trade. Empty: "Star a trade you want to
come back to. It waits here."

### 5.8 Stats

The breakdown on the Edge page says what it does: "Break my results down by"; what each row is,
how the rows are ordered and from when a figure shows is on hover of that heading. It gains:
Confluence, Confluences together (pairs and triples seen on at least 3 trades), Direction, Hour,
Starred.

Under 10 trades the Overview is one row: what he made, "4 W 3 L 1 BE", and "Win rate shows from 30
won or lost: 23 to go". How many trades a page rests on is said once, at its top right ("40 trades ·
2 not taken"). A few trades logged as one count as the trades they were, here and everywhere.

### 5.9 Notes (the other tab)

A card on the board shows a note without its gaps: empty lines are left out and paragraphs sit
close; a long note is cut after about nine lines with a soft fade. A click opens the whole note
exactly as written. Settings has "Compact cards" (on).

### 5.10 Import (IMPORT.md 5.1, changed)

- The file names its accounts: ones the journal does not know are listed once, "4 accounts in
  this file are new", each in one line with a name it can be given and its kind, and the firm for all;
  Import adds them. The kind says which calendar the account's trades go to (below). It is set
  beforehand: as the platform's own name for the account plainly says it, else as the calendar showing
  (Evaluation on Eval, Funded on Funded), and it is his to change there. Each account's trades are its
  own, exact.
- A file with one account keeps "Also on" (IMPORT.md 5.1) as boxes of his accounts to tick. A file
  with two or more is the whole truth: what was ticked for a file of one adds nothing to it.
- Warnings in his words: "This file starts at 9:36. It has exactly 100 orders, where a Tradesyncer
  export can stop: export the earlier orders too and drop them here."
- After Import the day page opens with the box in focus.
- Each new account in the file can instead be tied to one of his ("This is my Eval 1"): the platform
  name is stored on that account and no new account is made.
- The import's toast ends when the day page it opens is shown (the day page says what happened;
  Ctrl+Z still undoes the import).
- His trades on the day that the file does not hold (made from his words before the file came)
  take the file's accounts, so the day ends on the file's accounts whatever order he did things in.
  Each calendar by itself: an evaluation file never puts its accounts on a Funded trade of that day.
- Eval | Funded: each account's part of a trade goes to the calendar of that account's kind: an
  evaluation's to Eval, a funded one's to Funded. His own money, sim, and an account with no name yet
  say neither: the calendar showing. One copied trade is one trade whatever accounts are on it, so a
  file with his evals and his funded account in it brings trades that stand in both calendars (5.12).
  When that is not simply the calendar showing, one line at the sheet's foot says where they go: "8
  trades to Eval, 8 to Funded". The sheet's money is the calendar showing's, with the other's under it,
  each by its tag; the two are never added. No question, no extra step.
- A trade already on file is found in either calendar. An account's part that is on it already stays in
  the calendar it is in, whatever the account's kind says by now; another account's joins it, in its own
  calendar ("Adds Eval 1's numbers"). A trade he typed or told Q is filled by the file and stands where
  its accounts are: when none of them is in the calendar he typed it in, its line says so (", now in
  Eval"). With everything here already and in the other calendar, the foot says that: "All 8 are in your
  Funded calendar." The day that opens after is in the calendar showing when any of its trades is, else
  in the other.
- With two or more accounts in the file, each has a box beside its total: an account he unticks is left
  out whole (its part of every trade, its money, its name among the new accounts). The boxes are for one
  import and nothing is remembered: the same file dropped again brings what was left out.

### 5.11 Setup

You: "My clock" (the zone; "Use this computer's clock"), moving the sessions and killzones so
they keep their New York hours; fees per contract per side for each market; my usual stop;
"Track my rules" (off). Asked once, on the day page or the import sheet, when the journal's clock
is not the computer's: "This journal runs on New York time. Your computer is on Chicago time.
Use Chicago time".

Accounts: a changed kind counts from now on, and a line under the account says so with Undo: "From now
on its trades go to Funded." With days in the other calendar it offers once to take them along: "The 3
days it has in Eval stay there. Move them to Funded". That moves this account's part of every trade a
file brought, and nothing else, in one undo step; nothing moves by itself. Archive says so in a message
with Undo.

### 5.12 Eval | Funded: what is one, what is two

Two calendars: everything he sees on the Calendar, Trades, Stats and Study, on a day's page and a
trade's page, is the calendar showing. Shared and unchanged: his notes; Q (memory, reads, chat, and
Q's stats, which read the trades and day pages of both calendars, so Q still knows everything); the
accounts list; Journal setup (rules, setups, lists, times); the lens (period, filters, `$ | R`,
saved views); research. There are no per-calendar settings: an evaluation account and a funded
account are different accounts, and per-account figures follow the calendar because they are worked
out from its trades.

**One trade, seen from both.** He takes a trade once and the copier puts it on all his accounts, so on
the day he has evals and a funded account it is one trade that stands in both calendars. Its words,
tags, star, pictures, times and prices are one set, the same on both; its accounts are not: each
calendar counts its own, so its money, size, fees, wins and per-account figures are those of the
accounts in it, and nothing he changes in one can touch the accounts of the other. Put in the Trash, it
leaves both. A trade without accounts (typed, or said only) is in the calendar he made it in.

Data (SPEC.md 3): a Funded trade, run or day page carries `book: 'funded'`. A trade that stands in both
does not: there the Funded accounts' parts (legs) carry it themselves. Nothing else carries the key, so
everything from before the calendars is Eval exactly as stored, a journal with one kind of account is
stored as it always was, and nothing was migrated. A version that does not know the marks drops them
when it saves; they are kept beside the entries (settings rows `fundedEntries` and `fundedParts`) and
put back by the next start of this one. `shared/trades/book.ts` holds the rule: `seenIn` is the trade as
one calendar sees it, which is what every list, figure and page is given (`trades/select.ts`), and
`changedIn` puts a change made there back on the whole trade.

What he types is in the calendar showing (the box, the day's write-up, Q's "Log a trade", "Log as a
trade" from a note), except a trade told to Q in words that name one ("on my funded"), which is in that
one; what a file brings goes by its accounts (5.10). A change never moves an entry: only Move to …, the
one offer in Journal setup (5.11) and an Undo do. Whether a trade is the first of its day or comes after
a loss is worked out within its own calendar, on its page and in every list and export. Backups,
restores and More › Export CSV carry both calendars, the spreadsheet with a row for each account saying
its own; a restore puts each back, the switch included.

Q counts a decision once, whatever number of accounts and calendars it was on, also in a journal that
holds the same trade twice (a copy in each calendar, as an import before 1.0 left it): the journal keeps
both, Q reads them as the one trade (`shared/trades/twins.ts`). It never adds the dollars of the two
calendars: its pages that show dollars follow the calendar showing and carry its tag, and an answer
names the calendar its dollars are of. Q answers for one calendar when his question names it (Q.md).

## 6. Tests

Unit: the Tradesyncer parser on synthetic files of the same layout (made-up names and ids) and,
when `IMPORT_REAL` names his file, on that; the day reader on a synthetic corpus in his voice and,
when `DAY_REAL` names his write-up and `IMPORT_REAL` his file, on those; marks; day records in the
sanitiser and the store. Desktop: a day from a dropped file to the day page to words placed to a
trade page, by keyboard; the calendar's money equal to the pure figures; star, name, chips,
filter by several tags; the viewer's zoom and pan; the notes cards; 420 and 680 px, three themes,
nothing left running.

Eval | Funded: unit, `tests/unit/trades/book.test.ts` (the key through the sanitiser, old data
unchanged, a trade as each calendar sees it and a change put back on the whole), `twins.test.ts` (the
same trade kept twice), `book-store.test.ts` (day pages by calendar, where new entries land, the carry
rule, Move and its Undo, an account's days moved in one step, the way back from the other calendar, the
flip changing nothing Q reads, every selector per calendar, the write-up and its drafts),
`tests/unit/q-book.test.ts` (Q reads both), `tests/unit/q-named-calendar.test.ts` (Q answers for the one
he names, counts a decision once and never adds the dollars of the two), and cases in import-plan,
importview-flow, importview-ties, import-sheet-stored and figures-agree (each account's part, and which
calendar), chartview-pure, dayview-model, csv, q-log, backup, add-to-notes, db, upgrade and
upgrade-profiles. Desktop, `tests/e2e/trades-funded.spec.ts`: his first funded days from the file to the
spreadsheet, with Undo at each step. `tests/e2e/trades-book.spec.ts`: one click flips the whole
tab; the keyboard; remembered across a restart; day pages per calendar; new trades where he is
looking; Move from the trade page; opening a trade of the other calendar; an Undo in the other
calendar; Side by side across them and Back; a month his lens hides; Q and the import across
calendars; two files of one copied day, one on each; one file with an account left out; trades he told
in Funded filled by a file; Export carries both; the switch's size and colours; its motion, the flourish once
and only on a flip to Funded, the metal on the way back, and Reduce motion; widths (the trade's bar at
420 px too), themes and cursors. And backups of both calendars and of a trade in both, replaced and
added, in `tests/e2e/backup.spec.ts`, and a moved trade on its day's chart in `tests/e2e/trades-chart.spec.ts`.
