# Trades from the platform, and trades drawn on the chart (0.3.0)

This is the build contract for two additions to the trade journal. It adds to `SPEC.md`; where the two differ about these features, this file wins. `src/shared/trades/types.ts` is the data contract.

| Reference | What it is |
|---|---|
| `tradovate-formats.md` | The columns of Tradovate's CSV exports, from research (no real file was at hand), with what is verified and what is not. |
| `SPEC.md` | The journal itself. Sections 1 (principles), 3 (data), 7 (look) hold here too. |

## 1. What it is for

He trades ten or more times on a bad day, on several prop accounts through a copier. Typing every trade after such a day is the thing he will not do. So:

1. **The numbers come from the platform.** After the session he exports one CSV from Tradovate (his lead account) and gives it to the journal. Every trade is there with its exact times, prices, size and money. No typing.
2. **The picture comes from one screenshot.** He pastes one TradingView picture of the day. The journal reads the chart's own price and time scales and draws every trade on it (entry, exit, stop and target as a position box on the candles), on the day's chart and, cropped, on each trade's page.
3. **His words are the only thing left to him.** A walk-through shows one trade at a time, drawn on his chart, with one line to type ("silver bullet, sweep + 5m fvg, calm"). Enter goes to the next. Skipping is fine: a trade without words still counts in every money figure.

The whole evening routine is: export, import, paste, a line where it matters. About a minute for ten trades.

Principles (as SPEC 1, sharpened for this):

- **The file is a fact, his words are his.** Numbers from a file are never changed by the paragraph reader, and a file never changes his words, setups, feelings, rules or pictures.
- **Only the file makes a trade.** A trade he typed himself, with no file behind it, is said only until an import confirms its fill, exactly like a trade he tells Q (SPEC 1.5, math.ts `isSaidOnly`): in no count, money, win rate or R. The import's `fills` gives his entry the file's numbers and its mark, and from then on it counts, once. A trade he types once its day's file is in is never filled (the file's trade is `same` by its key): it says so, and **Link** on its page puts his words on the file's trade. A run he typed ("took 4-5 trades in the hour") is never filled: the file's trades of those minutes are the ones counted, and the run stays said only, so they never count twice. An R only read from his words never stands against the file's numbers: "+2r" on a trade the file closed 5.5 points down is a loss with no R (math.ts `realizedR`).
- **Nothing is saved before he has seen it.** An import shows what it will do (new, adds numbers to an entry of his, already here) and is one Undo.
- **Never draw a guess.** A chart is drawn on only when its scales were read with certainty and the trades sit on its candles; otherwise the journal says so and offers to set the scales by hand.
- **Estimates say so.** What the other copied accounts made is worked out from the lead account's trade and their size, and reads "worked out" until that account's own file is imported.
- Everything stays on this computer: no connection to Tradovate, no account login, nothing sent anywhere.

## 2. Data (additions; all optional, so nothing stored by 0.2.0 changes)

```ts
// Leg
netFrom: 'typed' | 'split' | 'file' | null
//   'file': what the platform's file says this account made on this trade (the fills add up to it),
//           less feesCents when the file gave fees; when it did not, math.ts takes his fee setting off as it reads.

// Account
platformIds?: string[]        // the names this account has in the platform's files ("APEX-123456-07")

// Shot
chart?: ChartFit | null       // a chart picture whose scales are known (chart/types.ts): trades are drawn on it

// EntryData
imported?: ImportMark | null

interface ImportMark {
  source: 'tradovate'
  at: number                  // when a file last supplied it (ms)
  contract: string            // as the file names it: "MESZ6"
  /** One per account whose own file supplied this trade. */
  trades: Array<{ account: string; key: string }>
  /** The trade's own moments from the file (ms UTC): exact where entryMin / exitMin are whole minutes. */
  tIn: number
  tOut: number | null
  /** The first stop was moved, by an order changed or taken back and placed again. `first`: where it was, when the file says; `last`: where it ended (no risk of his). */
  stopMoved?: { first: Hundredths | null; last?: Hundredths | null }
  /** On an entry in Trash: an Undo of its import put it there, he did not. */
  undone?: true
}

// Profile
usualStop?: { sp: Hundredths | null; nq: Hundredths | null }   // "my usual stop" for ES/MES and NQ/MNQ, in points

// JournalConfig
importing?: {
  copyTo: string | null       // a group id: imported trades are also put on its other accounts, by size
  zone: string | null         // the clock of a file's times when the file does not say; null: this computer's
  chartOffsets: number[]      // the chart clocks that worked before (minutes ahead of UTC), most recent first
  dismissed: string[]         // files in Downloads he said "not now" to ("name|size|mtime"), newest 40
}

// Dimension
| 'noted'                     // 'yes' | 'no': has words, a setup, a confluence, a state or a mistake
```

`sanitize.ts` keeps all of these (allow-lists and caps as for their neighbours; `ImportMark.trades` at most 64; `platformIds` at most 8 of 80 characters; `Shot.chart` through `chart/cleanFit`). Backups carry them as part of entries and config (format version stays 2).

**A trade's key** names it in one account's files, the same on every import: `account | contract root | direction | the second it opened`. Two files of one account that hold the same trade (the Orders report today, the Fills report tomorrow) give the same key.

**One trade is on one live entry** (`import/once.ts`). Whatever path writes an entry asks the same rule, in the store itself (`store/db.ts`): a second live entry that holds a key of another is never written. What happens instead: an entry restored from Trash while its file brought the trade again takes the place of a copy with nothing of his on it, with that copy's numbers (the copy goes to Trash, one Undo); when the copy has words of his, or neither has, the restored one stays in Trash and one line says so. A backup's copy gives the one here what only it has (his words, an account's numbers); words on both: the backup's goes to Trash. A journal an older version left with a trade twice is put right at the next start, the extra copy in Trash, and one line says how many. Nothing of his is ever deleted by this.

**Built-in view** `needs-notes`: "Needs your notes" = `noted: no`, oldest first.

## 3. Reading the files (`src/shared/trades/import/`, pure, unit-tested)

| Module | Does |
|---|---|
| `csv.ts` | `parseCsv(text)`: rows of cells. Quotes, doubled quotes, CR LF, a BOM, a trailing blank line. Nothing is trimmed here. |
| `tradovate.ts` | `parseTradovate(text, {zone})`: tells the report by its header (`tradovate-formats.md`: Orders, Fills, Performance, Position History; anything else is refused with the header shown), and gives `ParsedFile {kind, accounts, fills, orders, pairs, skipped, warnings, needsZone}`. Cells are trimmed; money like `$(50.00)`; prices as exact decimals (integers of 1/10,000 inside the import); times to ms UTC (a UTC column when the report has one, otherwise wall-clock times on `zone`). Rows it cannot read are counted, never guessed. |
| `products.ts` | Contract symbol to root (`MESZ6` to `MES`) and the root's point value and tick for the common CME products; `InstrumentKey` for the four markets the journal knows. An unknown root keeps its fills and gets no money unless the file states the P&L. |
| `build.ts` | `buildTrades(files)`: per account and contract, fills become round trips (flat to flat; a reversal through zero closes one trade and opens the next; scale-ins and scale-outs belong to their trade; a position still open at the end of the file is a trade without an exit, and `plan.ts` does not import it). Each `FileTrade` has direction, largest size, average entry and exit, first and last moment, gross money (fills times point value), fees when the file gave them, and from the Orders report the protective stop and the target: resting stop and limit orders on the closing side placed while the trade was open. A stop on the wrong side of the entry (moved to breakeven or beyond) is not the first stop: it is left out. A stop that was moved is remembered (`stopMoved`) and is not the risk he took: the stop is the first one when the file still tells it, else none. `exitBy`: stop, target or market, by the order that closed it. Reports of the same account complement each other (Orders for stops and targets, Fills for fees, Performance for a P&L to check against: a difference of more than a cent per contract is a warning). |
| `plan.ts` | `planImport(trades, journal, {now, copyTo, zone})`: what each trade becomes, without changing anything. `same` (this account's key is already on an entry and nothing differs), `refresh` (it is, and numbers differ), `joins` (another account's file already made an entry of the same trade: same root, same direction, opened within 90 seconds, overlapping, or the family's other contract, ES for MES, within 5: this account's leg gets its exact numbers), `fills` (an entry he typed himself the same trading day, said only until now: same market family, direction equal or unsaid, his time within 5 minutes, or no time typed and it is the only candidate either way: his entry gets the numbers and the file's mark, and counts from then on; when an entry he typed and one he told Q fit one trade equally, the typed one is filled and the told one is left said only for Link, so the trade counts once; never an entry he did not take: one marked missed, or one whose own words tell a setup he saw and did not take, "missed the short off the eqh sweep, didnt take it", unless he said it was a trade after all; a quick-box thought with such words that he did say he took is a trade's only when the markets they name are that trade's), `back` (it is in Trash: 3.3), `new`. Trades of several accounts in one import that are one copied trade become one entry: the ones opened by the same order of the leader; where the file links none, the nearest of the same root within 90 seconds, or of the family's other contract within 5. A leg in the other contract keeps its own (`leg.instrument`). What a file cannot say, and what an earlier import got wrong: 3.3. Gives `ImportPlan {entries: PlannedEntry[], accounts, days, counts, warnings}`; each planned entry carries the `EntryData` it will have and, for an existing entry, the data before. |
| `entry.ts` | `entryFromTrades` / `mergeTrades`: the `EntryData`. See 3.1. |

### 3.1 What an imported trade puts on an entry

- `day` (the trading day of the opening moment on the journal's clock), `entryMin`, `exitMin`, `instrument` (null for a market the journal does not know: the headline then shows the contract's root), `direction`, `entryPrice`, `exitPrice` (averages, rounded to the cent of a point), `contracts` (the largest size), `imported`. None of these has an origin: they are facts, and the paragraph reader never overwrites a value without one.
- **Legs.** One per account whose file supplied the trade: `contracts`, `netCents` (gross less fees when known), `feesCents`, `netFrom: 'file'`. When the files hold one account, `importing.copyTo` is set and that account is a member of the group, one leg for each other member that is not archived (files of two or more accounts are the whole truth: no leg is worked out beside them): `contracts` from the member's size or the lead's, no net (math.ts works it out from the prices and the size, and says "worked out"). Legs have no origin.
- **Stop and target** from the Orders report when it has them. Otherwise `stopDistance` from `profile.usualStop` with origin `default` (dim, replaced by anything typed or read). R is then worked out as everywhere (math.ts).
- **Rules**: the active rules, unanswered, as a new entry gets them (the app's own answers for time-window and with-bias rules as usual).
- **Merging into his own entry (`fills`)**: his words, setup, confluences, timeframes, feelings, mistakes, rule answers, pictures, review and typed R stay exactly as they are. Times, prices, size and legs become the file's. What he typed about accounts that the file does not contradict (a copier-missed account) stays.
- **`joins` and `refresh`** replace only that account's leg and, when it is the entry's first account, the numbers above.

### 3.2 The paragraph reader on an imported entry (`reader/apply.ts`)

An entry with `imported` is read like any other (setup, confluences, timeframes, bias, session, feelings, mistakes, rules, a stop or a target the file did not have), with these guards, each with tests:

1. It never becomes a run, a missed trade or another day, and no count of trades is put on it. The same is refused when set by hand (`setByHand`), so neither the page's menu nor Q can do it.
2. Its legs are never added to, removed, resized or given money by words, with one exception: an account said to be skipped or missed by the copier gets that status on its leg when that leg is not from a file (and is taken again when the words go); an account said so that has no leg here gets a status leg.
3. `outcome`, `resultPoints` and money are never filled from words; `r` only when it cannot be worked out from the file's prices and a stop.
4. Defaults from "last time" (accounts, size, market) are never put on it or taken off it.

### 3.3 Trades still open, trades read wrong, trades in Trash

- **Still open at the end of the file**: not imported, on any account; one line says how many ("1 trade is still open: import again after it closes."; "on Eval 2" when only some accounts are in it). An entry of his it may be about is never given to another trade meanwhile. The next file brings it whole. An older file dropped again, that shows a trade open the journal has closed, changes and says nothing.
- **Read wrong by an earlier import** (`again.ts`): an entry an import made on a stretch the file holds whole, whose trade is not in it, becomes the trade the file has there, with every word of his; so does the same trade a few seconds apart in another platform's file. One that matches nothing is left as it is and named ("Your 9:00 MES short from an earlier import is not in this file. If it is wrong, move it to Trash."). A part worked out by size goes when a file holding that account's own orders shows it did not take the trade.
- **In Trash**: a trade he threw away is not new. Its line says "In Trash" and starts unticked; ticked, it says "Back from Trash" and returns with his words and the file's numbers. One his own Undo of an import put there comes in as new, or, with something of his on it, back and ticked.
- **What the sheet says is what is stored**: the large figure, each line and each account's row are asked of the entries as Import would leave them, through the sums the day's page uses (`flow.ts`; `import-sheet-stored.test.ts` holds it over every example file and made-up days).

### 3.4 Eval | Funded: whose calendar each part is

(`book.ts`; what he sees: DAY.md 5.10 and 5.12.) Decided once, when an account's part first comes in, by that account's kind: `evaluation` Eval, `funded` Funded; `personal`, `sim` and an account with no name yet, the calendar showing (`kindBook`, `bookOfKind`). A part that is on an entry already keeps its calendar on every later file, whatever its account's kind says by then. An entry is one trade whatever calendars its parts are in: `joins`, `same` and `refresh` find it wherever it stands, and a part worked out by size for a copy account goes by that account's kind. `fills` looks for his typed trade in the calendars the file's accounts are in, then in the other; the entry then stands where its parts are.

## 4. Reading a chart (`src/shared/trades/chart/`, pure, unit-tested)

`readChart(image, hints)` finds the price scale (a column of equally stepped numbers right of the plot) and the time scale (a row of times under it), reads the labels with digit shapes baked from open fonts, decodes each scale as one arithmetic progression (so single misread labels do not matter), picks the chart's clock by which one puts the trades' fills on candles, and returns a `ChartFit` only when it is sure (confidence 0.9 or more); otherwise the reason. `geometry.ts` maps moments and prices to pixels and back, snaps a moment to its candle, gives the boxes to draw (`tradeBoxes`) and the crop for one trade (`viewOf`). The contract is in `chart/types.ts`.

The fit is stored on the picture (`Shot.chart`), so drawing is live: correct a stop and the box moves. The picture file is never changed.

## 5. The window

### 5.1 Importing (`trades/import/`)

- **Ways in:** drop a `.csv` anywhere on the Trades tab; `⋯` then "Import trades…"; the empty Log's second line ("or drop your Tradovate export here"); and **Downloads**: when the Trades tab comes to the front the main process looks once (no polling) in the Downloads folder for `.csv` files of the last two days whose first line is a Tradovate header and that were not imported or dismissed. One quiet line above the Log offers them: "New in Downloads: Orders.csv, 2 min ago · Import · Not now".
- **The review sheet** (`import-sheet`), before anything is saved:
  - what the file is: "Tradovate orders · account APEX-123456-07 · Wed Nov 18 · 6 trades";
  - **whose account** this is, asked once per platform account: one of his accounts, or "Add it" (name prefilled); remembered in `platformIds`;
  - **Also on**: a copy group, or "Only this account" (remembered in `importing.copyTo`); the line says what that means: "Apex Eval 2 and Apex PA get the same trades, worked out by size". The large figure is then all of their money, and the line under it says "on 3 accounts, 2 worked out by size". Only for a file of one account;
  - the clock of the file's times when the file does not say it (this computer's by default, remembered);
  - the trades, in time order: time, market, direction, size, in and out, money, and what happens to each: New, "Adds numbers to your 9:42 MES long", "Confirms what you told Q: your 9:42 MES long" (a trade said to Q, kept said only until this file confirms it; when the same trade was also typed, the typed one is filled and the said-only one is left for Link, so it counts once), "Already here", "In Trash", "Adds Apex Eval 2's numbers"; a trade can be left out with a tick box;
  - totals for the day, of the trades ticked and the ones here already, each account with a box when the file has two or more (unticked, all of its trades are left out: Eval | Funded, DAY.md 5.10), and any warning in plain words (rows not read, a trade still open, a P&L that does not agree with the fills);
  - **Import 6 trades** (Enter) and Cancel (Esc).
- **After:** a toast "6 trades imported for Wed Nov 18 · Undo" (Undo takes back the whole import: new entries go, changed ones return to what they were) and the day's page opens, where the day's chart and the walk-through are offered (5.3).
- Files are never kept: only the numbers go onto entries.
- **Journal setup:** Accounts shows each account's platform names (removable); You gains "My usual stop" (points for ES/MES and for NQ/MNQ, empty by default) with one line on what it does. It gives an R to a trade whose file does not show the stop he took, on trades already here too (math.ts `riskStopOf`).

### 5.2 Trades drawn on a chart (`trades/chart/`)

- **`<TradeChart>`** is the one component that shows a picture with trades drawn: the picture, and over it an SVG in picture coordinates. Per trade: the target zone (gain wash) and the stop zone (loss wash) from the entry line, the part of the move he held, an entry marker (a triangle pointing the trade's way) at the entry candle, an exit marker, and small tags ("In 6,203.00 · 9:38", "Out 6,231.00 · 9:57", "+3.1R", "Stop 6,194.00") that move aside when they would cover each other. Colours come from the tokens (`--gain`, `--loss`, ink); the overlay stays legible on light and dark chart pictures (a hairline halo). Views: `day` (every trade of the picture, numbered, tags only for the one pointed at or focused), `trade` (cropped around one trade by `viewOf`, full tags), `before` (cropped as `trade` but cut at the entry candle, with only the entry marker: what he saw when he took it).
- Wherever a picture with a fit is shown, it is shown through it: the entry page's pictures, the zoom (with the trade drawn, `day` and `trade` switchable), the Log's picture tiles, compare, the day page, and Study, where the picture is shown in the `before` view until the reveal and in the `trade` view after.
- **The day's chart** (the day page, above the entries): "Paste the day's chart" (Ctrl+V), drop, a file, or Ctrl+Alt+S while the day page is in front. The picture is read at once (a moment of "Reading the chart's scales…"), attached to every trade of that day it covers (as a picture with role After and the fit) and shown in the `day` view with one line under it: "Read from the chart: 6,176 to 6,236 · 8:30 to 10:45 · chart clock UTC−6 · 6 of 6 trades on their candles · Adjust". Trades it does not cover are named ("2 trades are before this chart begins"). More than one chart a day is fine (morning and afternoon, ES and NQ): a trade goes with each chart that covers it.
- **Draw my trades on it:** any picture on a trade's page that has no fit offers "Draw this trade on it" (and, on the day page, "Draw the day's trades on it"); one click reads it and draws.
- **When it cannot be read for sure:** the picture is kept as an ordinary picture and one calm line says why ("I could not find this chart's price scale", "These trades are not on this chart: its prices run from 21,400 to 21,700") with **Set the scales by hand**: he clicks two price labels' lines and types their prices, two time labels' ticks and types their times; the boxes move as he does; Done stores a fit `by: 'hand'`.
- **Adjust** on a read chart: the same panel, prefilled, plus the chart clock.
- A trade's numbers changed (a stop typed, a correction) redraws at once. A trade deleted leaves the others' pictures alone. Removing the day's chart takes it off every trade of the day (one Undo).
- A day page imported later (another account, more trades) puts existing day charts onto the new trades they cover.

### 5.3 Going through the day (`trades/import/WalkPage.tsx`)

"Go through them" on the day page (and from the import toast) opens the first trade of the day that needs notes. One trade at a time: its place ("3 of 6"), the trade drawn on the day's chart when there is one (`trade` view), its facts in one line (9:38 · MES long · 2 · In 6,203.00 → Out 6,231.00 · +$280 · +3.1R), the look-alike line when it has one, and one text box in the note font: "What was this one? Setup, why, how you felt." **Enter** saves the line, reads it as the box does (same receipt of what was filled, same Not sure row), and goes to the next after a beat; **Enter on an empty box**, or **Tab**, skips; **Shift+Tab** goes back; Esc leaves. Pictures pasted here go onto this trade. At the end: "That is the day. 4 with notes, 2 without." with the day's review prompts one click away.

## 6. Tests

- **Unit:** every module of sections 3 and 4. CSV edge cases; each report's parser on fixtures built from `tradovate-formats.md`; round trips with scale-ins, scale-outs, a reversal, an open position, two contracts interleaved, two accounts; stops and targets from orders, a moved stop left out; cents exact against hand arithmetic; keys stable across reports; the plan for every action; merging keeps every word of his; the reader's four guards; sanitising; the chart reader on its fixtures and its refusals.
- **Desktop:** drop a file, the review sheet's lines and totals, account asked once, copy group, Import and what is stored, Undo, importing the same file again (all "Already here"), a second account's file joining, a typed entry getting numbers; Downloads offered once and dismissed; the day's chart pasted (a chart drawn in a canvas in the test with known scales), boxes at the right pixels, a chart of other prices refused, set by hand; the walk-through by keyboard; Study's before and after; three themes; 420 px; idle.
- **Budgets:** reading a 1920 × 1080 chart under 150 ms; importing 500 trades under a second; nothing running at rest.
