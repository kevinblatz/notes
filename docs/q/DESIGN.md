# q: the market historian and trade keeper inside Trading Notes (design 2, built on Q 0.8.1)

q is the part of Trading Notes that remembers the market and his trading. Every session it writes
down, by itself, what the market did from one-minute candles: session opens, session and day highs and
lows taken and won back, displacement, gaps formed and retraced, structure shifts, equal highs and
lows taken. His confirmed executions, his notes and his screenshots sit on the same timeline. While he
trades, a quiet strip says how many earlier mornings started the same way and what he did on them. In
review, the same search runs at any minute of any day, using only what was known at that minute.

q is built on Q 0.8.1 (`codex/q-coach` at 095c4ae, merged into `claude/trading-notes-app`), not beside
it. Q's voice and typed logging, Decisions, session replay, trade matching, Similar setups, Stats, What
if, Behavior, Learn and its CSV protections all stay. Section 1 names every Q module this design
extends and every module it adds.

This file is the build contract for q. It replaces design 1 (commit 9986f51) entirely. Build briefs
cite its section numbers. Where `docs/Q.md`, `docs/LAB.md`, `docs/trade-journal/SPEC.md`, `IMPORT.md`
or `DAY.md` disagree with it about q, this file wins. **Every price, count, date and time in an example
here is made up.** Weekdays and bar counts in examples are checked.

| Reference | What it is |
|---|---|
| `docs/Q.md`, `docs/LAB.md` | Q as he uses it (with the merge's said-only and no-key changes) |
| `docs/q/HANDOFF.md` | The shared page with Codex: branches, the owner's rules, the review asks |
| `docs/trade-journal/SPEC.md`, `IMPORT.md`, `DAY.md` | The journal, the copier import and chart reader, the day page and the readers |
| `src/shared/q/types.ts` | The data contract, written from sections 3 to 6 and 10 in stage 1. Once it exists it wins over this text; report any disagreement |
| ORACLE's knowledge base (ids such as `KB-LIQUIDITY-07`) and ORACLE's v0.2 spec (`V0.2 §6`) | Kept outside this repo. Section 4.3 restates every definition q uses, with its id, so this file stands alone |

## 0. The target, the rules, and what changed

### 0.1 An ordinary morning (the target)

**The day's timeline.** A made-up Wednesday, Mar 10, 2027, on MES, with about four months of mornings
kept. By that evening q's timeline for the NY AM session reads as below (Chicago time; source: free
feed). q wrote every market line by itself, each at the close of the bar that settles it; his three
lines come from his own snapshot, quick note and 4:20 PM import, and nothing else was typed or clicked:

| Time | What | From |
|---|---|---|
| 7:30 | NY AM killzone opens | his killzones |
| 8:30 | NY cash open | bars |
| 8:38 | London low taken | bars |
| 8:40 | His snapshot: 1-minute and 15-minute side by side | snapshot hotkey, written 8:40:12 |
| 8:42 | Back above the London low | bars |
| 8:44 | London low swept (the 15-minute candle closed back above it) | bars |
| 8:47 | Strong candle up (displacement) | bars |
| 8:48 | Gap up formed (8:46 to 8:48 candles) | bars |
| 8:50 | Came back into the gap | bars |
| 8:51 | The gap held | bars |
| 8:52 | His quick note | his session log, written 8:52:03 |
| 8:53 | His long, 2 contracts, filled at 8:53:20 | his Tradesyncer file, imported at 4:20 PM: **confirmed** |

**Live.** When the free feed's 8:51 candle is in (about 9:04 on the wall clock: the feed runs behind),
the strip at the top of the app reads, in one quiet line ("as of" is that candle's close, 5.7):

> q · as of 8:52 (free feed, 12 min behind your chart) · London low taken 8:38 → back above 8:42 →
> strong candle up 8:47 → gap retraced 8:50, held 8:51 · 23 earlier mornings like this (of 84) · you
> traded 9

Nothing pops up, nothing speaks, and the strip never names a side to take.

**The same evening, or months later in review.** He opens that morning in Q's Today screen, or asks Q
"have we seen this before?", and reads:

> 23 earlier mornings had these steps in this order, at about this time (of 84 kept MES mornings).
> You traded 9 of them, passed on 4, watched 6, were away for 3, and the app has no record of 1.
> What came next, within an hour, on the 23: 30 ticks up first on 14, 30 ticks down first on 6,
> neither on 2, both in one minute on 1.
> Your 9 trades: 6 entered after the gap was retraced (4 won), 3 before it (1 won). Not enough yet to
> compare: 30 are needed on each side.
> The five closest: Tue Dec 1, Wed Jan 27, Thu Jan 14, Mon Feb 8, Tue Nov 24.

Each example opens that day's timeline at the matching minute, with his notes, pictures and trades of
that hour, and its chart as of that minute.

### 0.2 Principles

1. **Three shelves that never mix.** Seen: what the market did, and what he noticed. Signalled:
   ORACLE's calls, from its alert log. Taken: his real trades, only from a broker or copier import. No
   figure adds across them.
2. **q writes and organizes by itself; only an import makes a trade, and only he changes his words.**
   - q writes its own records without asking: events, the timeline, day files, links, its own tags,
     the setups it spots in the bars, matches, the profile and its questions. They live in q's tables.
   - Into his notes and journal, q writes only what he starts: a trade he tells Q (kept said only,
     Contract C); his missed key (a snapshot and an optional line into the session log, and a missed
     entry with `missed: true` that `isCounted` keeps out of every figure, with no money, result or
     legs); pictures and text files he gives q; an "I took it", a link or an answer he chooses.
     `missedKind` is set by his toggles, or by the journal's reader from his words when he saves them,
     never by q at the roll.
   - Two limits nothing overrides. A trade counts as executed only once a broker or copier import
     confirms it: said only, missed setups, Decisions, observations and q's spotted setups are in no
     money, win-rate or R figure. q never rewrites or deletes his words (a note's text, a line, a
     caption, a write-up) without asking him first, in a card that shows the change.
3. **As of the moment, always.** Every fact carries `at` (when it happened) and `knownAt` (the first
   moment it could be known: the close of the bar that settled it). Anything asked "as of t" uses only
   facts with `knownAt` at or before t. Every detector and every comparison has a future-blinding test.
4. **Same bar, no guess.** Two deciding events inside one 1-minute bar give `AMBIGUOUS_SAME_BAR`. A
   question of before or after inside one bar gives "same minute: can't tell".
5. **Exact numbers come from bars.** Picture readings say "approx". His words say "you said".
   Hypothetical results come only from bars, say so, and are never money.
6. **Counts with their n; shares only when earned** (7.1). Until then: "unmeasured". No odds, grades,
   chances or win rates before the sample allows. Results on the free feed say "free feed (unofficial)".
7. **Frozen rules.** Every rule set has a name and version (section 15), stored on everything it made.
   A change is a new version, a line in section 15 and in the decision log. Counts never mix versions.
8. **Quiet during the session.** One strip line, no pop-ups, no sounds, no focus changes. Questions
   wait for the 5 PM roll. Heavy work runs only in the quiet window (9.3).
9. **Fully automatic; ask only when entirely unsure,** and only when the answer changes a count. His
   answer always wins and teaches a rule.
10. **Local and private, no API key** (Contract D). No upload, no telemetry, no paid data. Of the window
    in front at a hotkey q keeps only its kind and, when it is his TradingView chart, the symbol and
    price its title shows (as the snapshot caption does today); never the title itself. The weekly
    exchange is a folder he carries himself.
11. **Nothing lost on upgrade.** The safety copy comes first (Contract B), every byte survives, and a
    written restore path exists (section 10).
12. **Plain words** in everything he sees (9.6).

### 0.3 What this design builds on

Four contracts are being built in parallel. This design uses them exactly as written and does not
redesign them.

| Contract | Exact shape | Built by | How this design uses it |
|---|---|---|---|
| **A. The q switch** | Per note `note.extra.q = { on: boolean, at: number }`, written only when he sets it by hand; absent means the default. Default on for session logs (`extra.sessionLog`) and for notes whose title reads as a trading-day note (a date or weekday with trade, trades, trading, session or journal, such as "3/9 Trade notes"); off for every other note. One predicate, `qReads(note)` with `qDefault(note)` in `src/shared/qSwitch.ts`; every q path that reads a note's words or pictures calls it; off means q reads nothing of the note; switching off removes whatever q derived from it. UI: a small switch labelled "q" at the top of each note, with "q keeps this note in its logs" / "q leaves this note alone"; session logs and journal pages are on by default and can be switched off | the q-switch team (`tmp/q-switch`) | 2.7, 6.6, 10.4. That team's tree switches notes only; the journal-page part is built in stage 2, the same way (2.7) |
| **B. The upgrade safety copy** | On the first launch of a new app version (against a stored last-run version), before anything writes: `backups/upgrade-<from>-to-<to>-<time>/` with a manifest, holding `notes.db` after a WAL checkpoint, the Local Storage and IndexedDB folders, `q-provider.json` and `trade-videos.sqlite`; replay videos listed in the manifest, not copied; the last 3 copies kept. Restore from Settings, or documented steps when the app cannot restore while running. Tests: a seeded 0.8.1 profile and a seeded 0.6.x profile both open in 0.9.0 with nothing lost | the upgrade team (`tmp/q-upgrade`, version 0.9.0) | 10.5 to 10.7. Every later schema or storage change runs after it |
| **C. Said only** | `EntryData.said?: SaidMark \| null`, `SaidMark { at, via: 'voice' \| 'typed' }`. A said-only entry (`isSaidOnly`: said, not imported, not missed) is in no figure (`inNoFigure`) until a file confirms the fill, then it is linked and counted once | done in the merge tree (`tmp/q-merge`, 91acbd9 and 50e0c3f) | 6.2. Nothing is added to the shape: anything q needs to remember about a said entry lives in q's tables |
| **D. No API key** | Q offers `off` and `ollama`. `openai` appears only in a developer's `npm run dev` started with `TRADING_NOTES_Q_OPENAI=1`; a build has no code for it (since 1.0.0). The app never asks for a key | done in the merge tree (a10c486) | Nothing in this design needs any model. The weekly exchange (11) is a folder, not a service |

Two more teams are at work and this design leans on their results:

- **The acceptance fix** (`tmp/q-accept`) owns the journal's readers and `src/shared/trades/import/plan.ts`:
  one list of not-taken words read by both readers (`LX.LET_GO`, `LX.LET_GO_BACK`), the words' named
  markets and sides (`readEntry(...).named`), the import's `nameIt` rule, and the 14 acceptance tests from
  the review of Q 0.8.1. Section 6.4 states the rules q relies on.
- **Q's rule breaks and privacy** (`tmp/q-rules`): shares printed at any n, the as-of leak in
  `src/shared/qCandles.ts`, real market data in the repository, replay bookmarks with no written time, and
  two private items. Section 1.7 says what this design needs from each fix. That team's tree brings one
  sample rule for all of Q (`src/renderer/src/q/sample.ts`: `MIN_SAMPLE` = 30 and the 95% Wilson range;
  `scenarios/holdout.ts`: the held-out latest 30% of days, which Q's `scope()` now uses), which 7.1
  adopts as written, and seeded made-up practice bars (`learn/practice.ts`) in place of the bundled real
  ones.

### 0.4 What changed from design 1

From the owner's north star (the review by Codex, relayed by the owner):

| Design 1 | Design 2 |
|---|---|
| Built from Trading Notes 0.6.1, before Q 0.8.1 existed | Built on Q 0.8.1: section 1 names the modules it extends |
| q never writes trades or notes | q writes and organizes by itself; two limits remain (principle 2) |
| Analysis waited for the 5 PM roll | Live, as-of recognition during the session in a quiet strip; only questions wait for 5 PM (5.7, 9.1) |
| Pictures and CSV files came in separately | One intake for pictures, multi-timeframe screenshots, text and every CSV kind (2) |
| Exact candles from screenshots postponed | Exact candles from data first (3); approximate candles from a screenshot early, as the fallback (2.6, stage 3) |
| Asking about past days came last | Early: Q's chat answers questions about market events and sequences (8, stage 4) |

From the review of design 1 (findings F2 to F9 of the safety review, as the verdicts corrected them):

| Finding | Fixed here |
|---|---|
| F2: design 1 read every note | Contract A: q reads only notes whose switch is on (2.7). Switching off deletes everything q made from the note: its items, q's links to it and its line receipts. A capture into it (a quick note, a snapshot) keeps only a receipt of the key press (kind, time, owner, picture id), so a note switched on later keeps its quick notes' and snapshots' proof of when (6.6, 10.4). A stage-2 test proves an off note's words, pictures and line hashes are in no q table and in no backup's q part. No paid AI layer is listed anywhere: the owner dropped it (no API key) |
| F3: "hindsight" was shown from the line sorter's timing | Hindsight is the receipt verdict (6.6), shown in three rows (9.6); timing stays inside the line sorter; the "seen live against hindsight" group uses the verdict (7.1) |
| F4: the cut list could drop what he asked for | The cut list holds only extras he did not ask for; the look, split layouts, Ask and order blocks are not on it; anything recorded as his decision is cut only with his OK (12) |
| F5: principle 2 forbade the missed key | Principle 2 is reworded around what he starts, the missed key first; `missedKind` is never set by q at the roll; the risk row reads "q has no path into counted trades" (13) |
| F6: stage 0a was described as future and too broad | 0a is written as done, with what it really covers, and the late and wanted words are a later stage with their cases (12) |
| F7: a wrong weekday and bar count | Every example date and bar count is checked: Dec 1, 2026 is a Tuesday; Mon Nov 30 5:00 PM to Wed Dec 2 4:00 PM is 2,760 one-minute bars over 2 trading days (2.5) |
| F8: "nothing while the market is open" contradicted the roll | The quiet window is defined once (9.3). Kept bars are fetched only at the roll and at the catch-up after start-up or wake; the only fetch during the session is the strip's light one-minute request, which the north star requires. Stage tests say "nothing heavy outside the quiet window, except Read now" |
| F9: the size estimate was low | About 70 KB per contract, source and day; MES and MNQ from both sources about 70 MB a year (about 35 MB from one source), a fifth of that zipped in a backup (3.8) |

## 1. Architecture on Q 0.8.1

### 1.1 Where things run

| Place | What runs there | Why |
|---|---|---|
| Pure shared code, `src/shared/q/` | Every rule: the trading day, the bar merge, the event detector, steps and matching, hypothetical results, receipt verdicts, the file sniffers and readers, the question parser, the profile, the exchange's file contents | Unit-tested without Electron; the same code runs in main, in a worker and in tests |
| Main, `src/main/q/` | `QStore` (q's tables on the notes connection), the bar keeper, the live loop, the 5 PM roll and its catch-up, receipts, the exchange writer, the receiver for Q's browser stores (stage 8) | Main owns the database, the clock and the network allow-list |
| A worker thread in main, `src/main/q/rebuild.worker.ts` (a new worker entry in the main build) | Rebuilding events, steps and day files over many days (after a rule change, a restore, or chart data for an old day). It opens its own read-only `node:sqlite` connection to `notes.db` (WAL lets it read while main writes) and posts its results back; only main writes | Main must stay free for the hotkeys; one connection cannot be shared between threads |
| The chart-reader worker, `src/renderer/src/trades/chart/read.worker.ts` | Reading pictures: every pane, its timeframe, approximate candles | Already where pictures are read |
| The window, `src/renderer/src/q/` | Q's screens, the strip, the intake cards, the question cards | As Q 0.8.1 |

The live loop's work each minute is small (a few new bars through the detector, a search over an index
held in memory); it runs in main. Anything that touches more than one day runs in the rebuild worker.

### 1.2 Q 0.8.1 modules this design extends

Paths are under `src/renderer/src/q/` unless they start with `src/`.

| Module | Today | Change | Stage |
|---|---|---|---|
| `coach.ts` (`send()`, the one router) | Decision words, log, follow-up, remember, then local answers, then the optional model | A market-history lane before Q's other answers (8.1); words that only observe ("watching MNQ") become a Decision note, never a said-only trade (6.3) | 4, 2 |
| `capture/log.ts`, `thought.ts`, `spoken.ts` | "Log a trade" kept said only (Contract C) | The not-taken and observation readings come from the journal's reader only (6.4); done: `explicitlySkipped` is gone, `notTaken` asks `reading/pass.ts` | 2 |
| `research/moments.ts`, `decisions.ts` (Decisions) | Moments in IndexedDB, `at` only | `writtenAt` (the rule-breaks team adds it; 6.6); each Moment writes a `moment` receipt; moved into `notes.db` in stage 8 | 2, 8 |
| `research/series.ts`, `data.ts`, `PriceLibrary.tsx` (Price history) | One active set, up to 300k bars, in IndexedDB, not backed up | The parsers stay. Price history shows the kept days per contract (3) and keeps the old sets readable; "the active series" becomes the kept bars of the chosen market | 1 |
| `research/watch.tsx` (LabWatch), `QWatch.tsx` | Toasts during the session; the daily review at 4:05 PM | During market hours their notices become strip lines (9.1); the daily review becomes the 5 PM questions (9.3) | 6 |
| `QRoot.tsx` | Log, Stats, Lab, Learn | Adds Today and Days (9.2) and "Give q a file" on the Log home (2.1) | 2, 3 |
| `insights/model.ts`, `evidence.ts`, `patterns.ts` | Stats about his trades; shares at any n; a trade typed with no file counts as taken | The count rules of 7.1 (the rule-breaks team brings shares under them first). From stage 2b its figures count confirmed trades only and list said-only and typed-with-no-file trades apart, with their counts (1.4); the profile (7.2) reads them | 0, 2b |
| `matches/*` (Similar setups) | One trade against earlier trades: picture, candles, tags | Kept as it is, labelled "looks alike". Gains a Sequence mode: earlier trades ranked by the step chain before each entry, as of that entry (5.8). `Compare.tsx` also draws matched mornings side by side, as-of bars only | 5 |
| `machine/timeline.ts`, `grade.ts` (the Time Machine engine; its screen was removed in 095c4ae) | Tested, unused | Revived as "Replay a day" on kept bars (5.8): levels and structure come from q's detector, `rollup` stays, `grade.evaluate` counts a target only when traded one tick through (V0.2 §6). The screen comes back from `eb24f4f` | 5 |
| `behavior/report.ts`, `checkins.ts` | Behavior groups, check-ins in localStorage | Its groups feed the profile (7.2); check-ins move into `notes.db` in stage 8 | 2b, 8 |
| `memory.ts` | Facts, 400 chat lines, prefs in localStorage | Moves into `notes.db` in stage 8, with no 400-line cap | 8 |
| `tape/Player.tsx` | A bookmark's `at` is the video's time, nothing else | `writtenAt` = when he pressed it (rule-breaks team), so a review bookmark reads as hindsight | 0 |
| `candles/CandleReview.tsx` + `src/shared/qCandles.ts` | The candle CSV check | Stays a check that saves nothing. Its as-of leak is fixed first (rule-breaks team). In stage 5 its markers are drawn from q's detector, so one set of definitions serves both | 0, 5 |
| `src/renderer/src/trades/import/*`, `src/main/importFiles.ts` | The Trades import: drop on Trades, the Downloads check | Become the copier route of the one intake (2.3); the Downloads check offers every kind of file q knows | 3 |
| `src/renderer/src/trades/said/*` | Said only: linking by hand | Used by the 5 PM question about an unconfirmed said trade (9.3) | 6 |
| `src/shared/trades/chart/*` (the chart reader) | One pane, its scales and candle spacing | Every pane of a split layout, each pane's timeframe, the newest candle, approximate candles (2.6) | 3 |
| `src/shared/bias/sources.ts`, `src/main/bias.ts` | One-minute bars of the continuous symbol, five days, in memory | A request builder for dated contracts over a 7-day span; the keeper and the live loop share the News service's pacing and cooldown (3.3) | 1 |
| `src/main/store/db.ts`, `backup.ts` | Schema 2, backup format 2 | Schema 3 (10.2), backup format 3 (10.3) | 1 |
| `src/shared/hotkeys.ts`, `src/main/hotkeys.ts`, `src/main/snapshot.ts` | Nine hotkeys | The missed key (9.5); receipts at every capture (6.6) | 2 |

Kept as they are: `tape/*` and `clip/*` (session replay and trade videos), `voice/*`, `learn/*`,
`orderflow/*`, `scenarios/*` (What if), `QProvider.tsx` (Contract D), `activation.ts`,
`localRecorder.ts` and the bundled dictation.

### 1.3 New modules

| Module | Holds |
|---|---|
| `src/shared/q/types.ts`, `day.ts`, `order.ts` | The data contract; the trading day (1.6); the timeline's order (1.5) |
| `src/shared/q/sample.ts` | The rule-breaks team's `q/sample.ts` and `scenarios/holdout.ts`, moved into shared code unchanged (the renderer files re-export them), so the window, main and the worker count by one rule (7.1). Stage 2b |
| `src/shared/q/bars/*` | Contracts and the roll, merging sources, holes, backfill plans (3) |
| `src/shared/q/events/*` | The detector (4): bars to higher timeframes, swings and tiers, structure, displacement, gaps, blocks, pools, named levels, sessions |
| `src/shared/q/seq/*` | Steps, the chain, the match test, closeness, his part, what came next (5) |
| `src/shared/q/outcome.ts`, `verdict.ts`, `spot.ts` | Hypothetical results, receipt verdicts, q's spotted setups (6.5, 6.6) |
| `src/shared/q/intake/*` | The sniffers and readers: chart data, ORACLE's alert log, broker files, picture times (2) |
| `src/shared/q/ask/*` | The question fields and the answers (8) |
| `src/shared/q/sort/*` | The line and picture sorters, learned rules, the questions (2.6, 9.3) |
| `src/shared/q/profile/*` | "How you trade" (7) |
| `src/shared/q/exchange/*` | The weekly bundle's files (11) |
| `src/main/q/store.ts`, `keeper.ts`, `live.ts`, `roll.ts`, `receipts.ts`, `exchange.ts`, `move.ts`, `rebuild.worker.ts` | Section 1.1 |
| `src/renderer/src/q/today/**`, `days/**`, `intake/**`, `strip/**`, `questions/**`, `profile/**` | The screens of section 9 |
| `tests/helpers/synthBars.ts` | A seeded maker of synthetic one-minute bars around made-up prices, with planted patterns and holes (it may reuse `seeded()` from `learn/practice.ts`). Every new test uses it; no test reads real market data. Tests only: app screens never import from `tests/` |

### 1.4 Shelves and records

| Shelf or record | Holds | Comes from | Counted as |
|---|---|---|---|
| **Seen: the market** | Events (4), steps (5), sessions and levels | Kept bars | Market counts (7.3), never his |
| **Seen: what he noticed** | Lines and pictures in notes with q on, Decisions (ideas, notes, passes), snapshots, quick notes, observations | His captures and notes | His activity; never a trade |
| **Signalled** | ORACLE's lines | ORACLE's alert log only (2.8) | Per ORACLE version and model; hypothetical |
| **Taken** | Confirmed trades | Journal entries with an import mark | His results |
| Said only | Trades he told Q, no file yet | Contract C | Nowhere until confirmed |
| Typed, no file | Trades typed in the journal's boxes with no import | The journal | Nowhere in q's figures, Q's Stats included from stage 2b (listed apart, with their count); the journal's own Stats keep counting them as today (question 14.13) |
| Missed setups, his | Setups he saw and did not take | The missed key, the quick box, "Didn't take it", a pass Decision with a side, missed lines in notes with q on | Apart; hypothetical results only |
| Spotted by q | Setups q reads in the bars (6.5) | Events | Apart; never his, never ORACLE's |

A **confirmed trade** is a live journal entry with an import's mark (`imported`) that is not missed. It
is the only thing any figure of his results counts, in q and in Q's Stats; a trade in the Trash is in
none (as `isCounted` says).

### 1.5 One timeline: clocks, order and ties

Every item keeps the clock it came with. q never moves an item to another clock.

| Item | Its time | Precision | `knownAt` |
|---|---|---|---|
| A market event | the start of the one-minute bar where it happened (4.1) | minute | the close of the bar that settled it |
| A fill | the broker's or copier's time (`imported.tIn`, `tOut`) | second | the same |
| A Decision | `at`, and `writtenAt` | millisecond | `writtenAt` |
| A capture (quick note, snapshot, box, missed key, said trade) | its receipt, on main's clock | millisecond | the same |
| A line in a note with q on | its line receipt (6.6) | the save | the same |
| A time he typed in an entry | `momentOf(day, minutes, zone)` | minute ("typed") | when the entry was saved |
| An ORACLE line | the log's own time; the bar it belongs to (2.8) | second or minute | the log's time |
| Replay video | the segment's wall time | millisecond | the same |
| What a picture shows | its newest candle, read off the picture | approx | the picture's receipt |

**Order on the timeline**: by time; then by `knownAt`; then exact times before minute-only times; then
clock events, market events, signals, his words and pictures, his fills; then by id.

**Before or after.** To say whether his item came before or after a market event, q compares the item's
time with the event's bar. Before the bar starts: before. At or after `knownAt`: after. Inside the bar:
"same minute: can't tell". A minute-only time (typed) inside the event's minute: can't tell. His
computer's clock and a broker's clock can differ by seconds, so a fill and a capture less than 5 seconds
apart read "about the same moment".

### 1.6 The trading day and time zones (`q-day-1`)

- Everything is stored as milliseconds UTC and shown in Chicago time (America/Chicago, with daylight
  saving).
- A moment belongs to `tradingDayAt(ms, 'America/Chicago')` (`src/shared/trades/time.ts`, as merged:
  `dayRollMinutes` is 5:00 PM for a Chicago-clock journal, 6:00 PM for a New York one, the same instant):
  - the next calendar date from 5:00 PM on (Sunday 7:30 PM is Monday's day);
  - the Friday before, on Saturday or on Sunday before 5:00 PM;
  - Friday itself from Friday 5:00 PM on (Friday evening and the weekend file under Friday).
- Session windows are wall-clock Chicago times, so a clock change never moves a session. The clock
  changes at 2:00 AM on a Sunday, when the market is shut, so no session spans one. A typed time that
  does not exist or exists twice on a change day is refused, as Q's `decisionTime()` does.
- Market holidays and early closes come from `holidaysOf` (`src/shared/bias/dates.ts`). A holiday files
  under its own date and says so.

### 1.7 The map's conflict flags, decided

The survey of Q 0.8.1 raised twelve flags. Each has one decision.

| Flag | Decision | Where |
|---|---|---|
| **F1.** A voice or typed report saved straight into Trades as a taken trade | Said only (Contract C), done in the merge. A said entry that no file ever confirms stays said only and counts nowhere; at the roll after the day's import it becomes a 5 PM question (9.3). "I just went long MES" with no command is said only too, which counts nothing. The tests that asserted "Saved in Trades" were updated in the merge | 6.2 |
| **F2.** Cloud provider paths | Contract D, done in the merge. No part of this design needs a model. The developer setting stays only so the old code stays testable | 0.3 |
| **F3.** Shares printed at any sample size | The rule-breaks team brings Q's four places under the rule now; every number in this design follows 7.1 | 7.1 |
| **F4.** Real market data in the repository | The rule-breaks team removes the bundled bars (`learn/recordings.ts`) and the pictures with real prices (`docs/q/mnq-open.png`, `time-machine.png`); `practiceBars()`, the Classroom and the candle check's examples draw seeded made-up sessions from `learn/practice.ts`; every new test uses synthetic bars (`tests/helpers/synthBars.ts`); the revived replay screen (5.8) runs only on his kept bars, and its tests on made-up ones | 1.3, 12 |
| **F5.** Q's records outside the backup, in small stores | Stage 1 puts a copy of Q's browser stores into every backup at once; stage 8 moves them into `notes.db` with validation; nothing is deleted | 10.3, 10.5 |
| **F6.** Hindsight not told apart from live | Every Decision gets `writtenAt` (the rule-breaks team's `receiptOf`: live, hindsight or unknown) and a receipt; a bookmark added in review is hindsight; Decisions from before have no `writtenAt`, read "written time unknown" and never count as seen live | 6.6 |
| **F7.** Pop-ups during the session | QWatch's and LabWatch's toasts become strip lines in market hours; the daily review moves from 4:05 PM to the 5 PM questions; nothing of q's pops up | 9.1, 9.3 |
| **F8.** The microphone opens when Q opens | Kept: it needs an explicit Q press and stays local. The owner is asked to confirm that his press counts as his OK (14.7); if not, it starts off | 14 |
| **F9.** Duplicate engines | One detector (`q-events-1`) for everything q stores, counts or draws. Q's candle check draws from it (stage 5); the revived replay uses it; `matches/structure.ts` stays as the "looks alike" shape layer of trade similarity; the News tab keeps its own day-session levels as a display of its own, named apart (4.3). The journal's "Looks like" line on a trade page gives way to Similar setups in stage 5. Q's two What if screens become one: the Lab's (the chat's simple What if opens it) | 4.3, 5.8 |
| **F10.** The Time Machine engine without a screen | Revived as "Replay a day" (the "a day like today" replay) | 5.8 |
| **F11.** Both branches changed `typedFor()` in `plan.ts` | Both rules survive (Claude's not-taken backstop and Codex's first-minute cutoff, unmatched warnings and held-open protection); the acceptance fix owns the file and adds `nameIt`; tests from both sides stay green. This design only reads `plan.ts` | 6.4 |
| **F12.** As-of leak in reused code (`qCandles` changes a zone's status up to the last bar) | q's detector never changes an event: it appends, each with `knownAt`. Nothing q stores or counts reads `qCandles`' status. Future-blinding tests for every detector | 4.1, 4.6 |

## 2. One intake: "Give q a file", the q switch and his captures

Everything reaches q by one of four roads: a file he gives it, a note with q on, a capture at a hotkey or
in Q's chat, and the bars q fetches itself (section 3). This section covers the first three.

### 2.1 Ways in

- **One button, "Give q a file"**, on Q's Log home (it replaces the "Import CSV" quick action) and in
  the Trades strip; the Trades menu's "Import…" opens the same thing. It takes any number of files at
  once.
- **Drop anywhere** on the Q tab or the Trades tab. A picture dropped onto an open note still goes into
  that note, as today; if the note has q on, q reads it there.
- **Q's composer**: its **+** menu gains "Give q a file". Pictures pasted into Q's chat stay chat
  attachments, as today, and are not filed.
- **Downloads.** `src/main/importFiles.ts` reads the first 4 KB of each recent `.csv` and offers every
  file a sniffer recognizes, not only copier exports. The offer is one line on Q's Log home and on the
  Trades strip, there whenever he looks. While the market is open it makes no toast and no q strip line
  (LabWatch's toast stays only outside market hours, 9.1). Nothing from Downloads is filed until he
  clicks it.
- **Captures** (6.6): the quick note, the snapshot, the quick box, the day box, the missed key, a trade
  or a Decision told to Q. They already have homes; q adds a receipt to each.
- **Notes with q on** (2.7): q reads them at the roll, and session-log lines as they arrive.

### 2.2 What a file is (`q-intake-1`)

Each file is recognized by its bytes, never by its name alone. The sniffers run in this order; the first
that matches decides.

| # | Kind | Recognized by | Reader |
|---|---|---|---|
| 1 | Picture (PNG, JPEG, WebP) | magic bytes | the journal's `importImageFile` (SHA-256), then 2.6 |
| 2 | Video (MP4, MOV, M4V, MKV, WebM) | container magic bytes | none: "Link it from a trade page" (Trade videos, as today) |
| 3 | A Trading Notes backup (`.tnbackup`) | its manifest | the existing backup import (Merge or Replace) |
| 4 | Q's Memory or Behavior export (JSON) | its schema | the existing restore flows |
| 5 | Copier export (Tradesyncer orders history) | `looksLikeExport` on the first line, then `parseFile` | the Trades import plan, unchanged (2.10) |
| 6 | ORACLE alert log | a row in the first 4 KB whose message starts with `ORACLE v` and a digit | 2.8 |
| 7 | TradingView chart data | a header whose first five names are time, open, high, low, close (any case), times strictly rising | 2.9 |
| 8 | Another candle file | a time or date column and open, high, low, close, not 7 | Q's `readBars` and `parseDataset` (2.9) |
| 9 | Tick file | time, price and size columns, optional side | Q's order-flow check (nothing stored) |
| 10 | Another platform's fills or trades | a header with a time, a symbol, a side or buy/sell, a quantity and a price column, matching no reader yet | kept unread (2.10) |
| 11 | Text (`.txt`, `.md`) | text with no CSV header | a new note (2.7) |
| 12 | Anything else | none of the above | nothing: "q doesn't know this kind of file" |

### 2.3 Where each kind goes

| Kind | Goes to | Shelf | Filed by itself when |
|---|---|---|---|
| Picture | the session log of the local date its time gives (2.6), as a picture with a caption "Given to q · 8:41 CT (time from the file name)"; a `given` receipt. When that session log is switched off, the picture is still filed there, q leaves it alone, and the card says so with "Switch Tue Dec 1's log on" | Seen (his) | always (Undo on the card) |
| Copier export | the Trades import plan with Codex's safeguards and the not-taken backstop | Taken | every planned action is new, already here, or "Confirms what you told Q" fitting one said trade only, with no warning and no question; otherwise the Trades import review opens (Import or Cancel) |
| ORACLE alert log | the Signals shelf (`q_signals`) | Signalled | its clock is known (2.8) and no line is unreadable |
| Chart data | the bar store as source `tv` (3.4) | bars | its market and contract are clear and it is not back-adjusted |
| Another candle file | the bar store as source `csv` (3.4) | bars | the card has no question (the market is asked once) |
| Text file | a new note titled from the file name and tagged "from file", placed where a new note goes (notes have no folders), with `extra.q = { on: true, at }` set through `createNote`'s `q` because he gave it to q (the card says so and offers "q leaves it alone") | Seen (his) | always |
| Backup, Memory or Behavior export | their existing flows, which ask as they do today | — | never by itself |
| Tick file | Q's order-flow check | — | nothing is stored |
| Unknown trades file | q's inbox, unread: its header is kept, its rows are not | — | never |

Files filed by themselves still show their card (2.5) with Undo. One Undo takes back a whole batch: the
pictures leave the session logs, the bars and signals it added go, and the import rows stay marked undone
so the same files can come in again.

### 2.4 Duplicates

- The same file twice (its SHA-256): "Already given to q on Wed Dec 2". Nothing happens.
- A picture already in the attachment store (its SHA-256): "Already in Tue Dec 1's log". It is not added
  twice.
- Copier rows: by the import plan's trade keys, as today ("Already here").
- ORACLE lines: by each line's id (2.8), so a line in several downloads is kept once.
- Bars: by contract, minute and source (3.4).

### 2.5 What it shows back

One card per file, in the journal's import-sheet look, in plain words: what the file is, how many rows,
which trading days, which market and contract, which clock its times were read on, what q did or will
do, warnings in one sentence each, and a question only when q cannot tell. Made-up examples:

- "Chart data · MES (December contract, matched to the free feed) · 1-minute · Mon Nov 30 5:00 PM to
  Wed Dec 2 4:00 PM · 2,760 bars · 2 trading days (Tue Dec 1, Wed Dec 2) · now your chart's bars for
  those days · 9 indicator columns not kept · Undo"
- "ORACLE alert log · 41 lines · 9 signals (6 confirmed, 2 armed, 1 cancelled) · 28 level lines · 4
  not read (shown) · 3 already here · Tue Dec 1 to Wed Dec 2 · Undo"
- "Copier orders · 4 accounts · 8 trades on Tue Dec 1 · 1 confirms what you told Q (your 8:53 MES long)
  · 7 new · Undo"
- "3 pictures · 2 charts (one with a 1-minute and a 15-minute pane side by side; one 5-minute) · 1 not a
  chart · filed in Tue Dec 1's session log at 8:41, 9:02 and 9:30 (times from the file names) · Undo"
- "orders.csv · a trades file from another platform q can't read yet. Its header is kept (no rows), and
  the weekly exchange carries it so a reader can be written for it."

A chart-data file spanning Mon Nov 30 5:00 PM to Tue Dec 1 4:00 PM would read "1,380 bars · 1 trading
day (Tue Dec 1)": a trading day runs 5:00 PM to 4:00 PM, 23 hours of one-minute bars.

### 2.6 Pictures and split layouts

**When a picture was taken.** In this order: a time in its file name in a known pattern (TradingView's
saved-image name, Windows' "Screenshot YYYY-MM-DD HHMMSS", the Snipping Tool's and ShareX's), read on
this computer's zone; else the file's modified time; else the moment he gave it to q. The card names
which. A snapshot from the hotkey has its receipt, which is better than all three.

**Every pane.** In the chart-reader worker, `readPanes(image, hints)` finds every price scale (the reader
already finds them all), the rows of each pane (`paneRows`) and the time scale under it, and reads each
pane with the existing reader. Each pane gives:

- its **timeframe**: the candle spacing against the time labels' minutes per pixel, checked against the
  interval written at the pane's top left when the label reader can read it;
- the time span it shows and its **newest candle** (`candleTest().lastCandle`, now returned as
  `lastCandleAt`);
- the price span; and a confidence. Only panes read at 0.9 or more count (`MIN_CONFIDENCE`).

**What kind of picture it is** (`q-sort-1`, picture part). The first rule that gives a kind decides.

| # | Rule | Gives |
|---|---|---|
| 1 | Drawn in the app (the image node's drawing mark) | Not a chart (sketch), certain |
| 2 | His answer for this picture, or a learned rule that matches it (9.3) | that kind |
| 3 | A snapshot whose caption names a symbol other than MES, ES, MNQ or NQ | Other chart, certain |
| 4 | No pane has a price and a time scale | Not a chart when its look is not his (sure under 3 number labels found); his look, a snapshot with the market open: Live, likely ("scales not read"); else Unsure |
| 5 | Each pane's price span against the day's kept MES and MNQ bars at the pane's times | neither: Other chart, sure; one: that market, go on |
| 6 | Against his learned looks (`q-look-1`): background, price-label colour, candle colours, the digit font and glyph height the label reader matched | far from all: Other chart, likely; else go on |
| 7 | **Live check** on the pane with the shortest candles: (a) the newest candle holds the capture moment, allowing for his chart's delay; (b) the market was open then; (c) the pane's prices hold the caption's price, or the bars' price at that minute | all three: **Live**; (a) fails: **Look-back** (scrolled back, replayed or another day); (a) passes and (c) fails: **Look-back** |
| 8 | Nothing settled it | Unsure |

- **His chart's delay**: learned from certain snapshots (TradingView caption, market open) as the median
  of the capture moment minus the newest candle's end, once 5 agree within a minute.
- **His looks**: up to 5, each the median of at least 3 certain snapshots. A picture matches a look when
  its background is within 8 per colour channel and either the font or both candle colours (within 16)
  agree. A new theme makes a new look after 3 certain examples.
- **What each kind feeds**: Live goes on the day's timeline as "what he saw then"; Look-back of the same
  day goes on the timeline only, marked look-back; Look-back of another day is linked to that day
  ("shows Tue Dec 1, given Thu"); Other chart and Not a chart are study and stay out of every market
  count.
- **Approximate candles (the fallback; one pane first, then every pane).** When no kept bars cover a
  pane's minutes (before the store began, or a market q does not keep), q reads approximate candles off
  that pane: the candle columns from `candleLattice`, each column's body and wick extents from its ink,
  mapped through the fit (`tOf`, `priceOf`) and rounded to the tick. They are "approx": shown on the
  timeline ("approx, from your 8:41 picture: the 5-minute took a low near 5,032 around 9:10"), never
  stored as bars, never scored, never steps, never counted.
- Picture-read numbers never confirm a fill, never overwrite a bar, and never score anything.

### 2.7 Notes and the q switch (Contract A)

- **The switch** is Contract A's, as the q-switch team builds it in `src/shared/qSwitch.ts`:
  `note.extra.q = { on, at }` when he sets it (`setQ`), the default when absent (`qDefault`: a session
  log, or a heading, the title or else the first line, that names a date or a weekday with trade,
  trades, trading, session or journal and no study word such as lecture or course), `qReads(note)`
  deciding, `qNotes(notes)` giving the live notes q may read, and the switch drawn at the top of each
  note with "q keeps this note in its logs" or "q leaves this note alone". Flipping it is not an edit:
  it changes none of his words and moves no Edited stamp.
- **Every q path that reads a note calls `qReads`** (or takes its notes from `qNotes`): the roll's
  indexer, the line and picture sorters, receipts for lines (6.6), Ask's search of his words (8), the
  profile's words and feelings (7.2) and the exchange (11). What he does on purpose himself is his own
  act and is never asked: opening a note, copying it into Q's Memory, linking it to a trade, "Log as a
  trade". The team's `tests/unit/q-switch-gates.test.ts` fails when a new file reads notes without
  `qReads`, so every reader in this design is gated, or named there as his own act. (In that tree a
  session log switched off also leaves that day's page in Trades: `trades/sessionLogs.ts`.)
- **Off**: q reads nothing of the note: not its words, not its pictures. Switching a note off deletes
  everything q made from it in one transaction: its items, q's links to it and its line receipts; its
  capture receipts keep only their kind, time, owner and picture id (6.6, 10.4). A capture he makes into
  a note that is off (a quick note or a snapshot into a session log he switched off) leaves only such a
  receipt of his key press.
- **Switched on later**: q reads it at the next roll (or at once when he presses Read now) with its
  original times. A quick-note line and a snapshot keep their capture receipts (the line's own time stamp
  and the picture's id match them). Any other line keeps the time of its earliest line receipt from while
  the note was on; a line with none (written while the note was off, before receipts existed, or before it
  was last switched off) reads "written before <the day q was switched on>: time not known" and never
  counts as seen live. A picture keeps its attachment's own import time.
- **In the Trash**: a note in the Trash is not read (`qNotes` leaves it out). What q made from it is kept,
  out of every count, search and match, until he restores it or purges it (10.4).
- **Journal pages** (trade entries and day records). Contract A's UI line says they are on by default and
  can be switched off. The q-switch team's tree switches notes only, so stage 2 builds the journal-page
  switch the same way: `EntryData.q?: { on, at } | null`, kept by `sanitize.ts` like its neighbours,
  read by `qReadsEntry(entry)` (absent means on) beside `qReads` in `src/shared/qSwitch.ts`, and drawn at
  the top of the trade page and the day page with the same two lines. Off means q leaves the page's words
  and pictures alone; a confirmed trade's numbers still count, because they come from the import, not
  from the page (question 14.8).
- Inside a note with q on, sorting is automatic (lines 9.3, pictures 2.6); q asks only when it is
  entirely unsure and the answer would change a count.

### 2.8 ORACLE's alert log

TradingView's alert log downloads as a CSV. It keeps 30 days and the newest 100 triggers per alert, so he
downloads it after each session (ORACLE's guide says so). Its exact columns are not known until a real
file is seen, so the reader (`src/shared/q/intake/alerts.ts`, pure) finds what it needs and says what it
could not.

**Reading.**

1. Cells by the journal's `parseCsv` (quotes, doubled quotes, CR LF, a BOM).
2. The header: the first row with two or more non-empty cells and no `ORACLE v` in it.
3. The message column: by name (description, message, text, alert message; any case); else the column
   where most rows start with `ORACLE v` and a digit.
4. The time column: by name (time, date, fired, triggered, timestamp); else the column where most cells
   read as a moment. ISO 8601 with Z or an offset (exact); `YYYY-MM-DD HH:MM[:SS]` and
   `M/D/YYYY h:mm[:ss] AM` (no zone); Unix seconds or milliseconds.
5. Optional: ticker, name, id.
6. **The clock of zoneless times**: the one remembered; else the one under which the log's times agree
   with the times written inside the level lines ("taken at 07:42 CT") to the minute for at least 80% of
   those lines (tried: UTC, Chicago, New York, this computer's zone); else asked once on the card, and
   remembered.
7. A row whose message does not start with `ORACLE v` is another script's: skipped and counted.

**The message.** ORACLE v0.1.5 writes these; parts are found by their words, not their places:

```
ORACLE v<version> CONFIRMED · <ticker> <tf> · <model> <LONG|SHORT> · entry <price> · stop <price> · target <name> <price> (<r>R) · <n> contracts [· NO TRADE: <why>]
ORACLE v<version> ARMED · <ticker> <tf> · <same body as above> [· NO TRADE: <why>]
ORACLE v<version> ARMED cancelled · <ticker> · <model> <side> · entry ... (<r>R)
ORACLE v<version> · <ticker> · <name> <price>[, <name> <price> ...] taken at <HH:MM> CT
ORACLE v<version> · <ticker> · <profile> <POC|VAH|VAL> <price> touched at <HH:MM> CT
```

- Statuses: `confirmed` (signalled, scored and counted), `armed` and `cancelled` (signalled, not
  counted), `held-back` (a later version's kept-back setups, counted apart), `level` and `profile` (seen:
  ORACLE's own lines about levels), `other` (a line q could not read: kept and shown, never counted).
- "stop too wide for my risk" in place of the contracts leaves the contracts empty. A status word q does
  not know gives `other` unless the reader's version table knows it; its body is still read. Any part q
  does not know is kept as written and shown under the line. Prices off the 0.25 grid: read as partial,
  flagged, not scored.
- **Times.** A confirmed line fires at its bar's close, so its bar is the minute before the minute of the
  log's time; an armed line's bar is the minute holding the log's time; level and profile lines keep the
  minute they name, on the day of the log's time. Day: `q-day-1` of the bar.
- **Id**: the hash of version, status, body and logged second (with the file's alert id when it has
  one). A later import that holds the line adds itself to the line's list of imports. Undo of an import
  takes away only the lines no other import holds.
- **Warnings** in plain words: lines not read (each shown), lines from other scripts, "One alert has 100
  lines in this file: TradingView keeps only the newest 100, so older ones may be gone", a ticker other
  than MES or MNQ (kept, scored only with its bars).
- **Asks of ORACLE** for its next version (each needs the owner's go and a line in ORACLE's own log): keep
  the frame `ORACLE v<version> <STATUS> · <ticker> <tf> · <body>` and add new facts as `· KEY: value`
  parts; write the bar's own time in signal lines (`· bar 09:31 CT`); send kept-back setups as `HELD
  BACK` lines with the check that failed. ORACLE v0.2 is parked; nothing here waits for it.

### 2.9 TradingView chart data and other candle files

On his plan, "Download chart data…" in the chart's top menu saves a CSV of what the chart has loaded
(about 10,000 bars: about a week of one-minute bars). Expected, to be verified on his first file: a
header, one row per bar, `time` (ISO 8601 with the chart's offset, or Unix, as chosen in the download's
options), `open`, `high`, `low`, `close`, then one column per indicator plot (Volume among them when the
volume indicator is on). Drawings are not in it. The symbol is not in the rows; the file name should
carry it.

**Reading** (`src/shared/q/intake/chartData.ts`, pure, on top of Q's `readBars`):

- Header names in any case; time, open, high, low and close are needed; a volume column is kept; every
  other column is listed on the card as "not kept", by name.
- **Timeframe**: the most common step between rows. Only one-minute files are kept as bars. Another
  timeframe opens Q's candle check (nothing saved) with one line: "q keeps 1-minute bars. Download from
  the 1-minute chart to keep them."
- **The last row**: when it starts within 2 minutes of the file's modified time it may still have been
  forming; it is dropped and the card says so (Q's "skip the last row").
- **Market**: from the file name when it names MES, ES, MNQ or NQ (continuous `1!` or a dated contract);
  else from the prices against the free feed's bars at the same minutes; else asked once on the card.
- **Contract** for a continuous file: per trading day, the dated contract whose kept free-feed bars match
  at least 95% of the shared minutes to the tick. No free bars that day: the front contract by date
  (3.2), marked "contract by date: no free bars to check".
- **Back-adjusted charts**: when the shared minutes all differ from the free feed's by one constant of a
  point or more, the card says "These prices look moved by 40.25 points, as a chart with back adjustment
  shows them. Turn it off and download again." Such a file is not kept.
- **Zone**: ISO times with an offset and Unix times are exact; ISO times with none are read on the zone
  asked once on the card and remembered.
- **Another candle file** (a vendor's, or one he made): read by `readBars` and `parseDataset` (strictly
  rising times; high and low enclosing open and close), kept as source `csv` with the market and contract
  asked once. Only one-minute files are kept.

### 2.10 Broker files

- **Tradesyncer** (his copier): the existing reader and import plan, unchanged in behaviour, with both
  branches' protections (1.7, F11) and the acceptance fix's rules (6.4). "Give q a file" opens the same
  review the Trades tab opens.
- **Tradovate's own exports**, and any other platform's: a reader is added only after a real file shows
  its header, never guessed; the header signature is then frozen in `q-intake-1`. Until then such a file
  is kept unread in q's inbox: its header line only, no rows. q never maps columns by guesswork, because a
  wrong clock or a wrong side would make trades he never took.
- Every trade still comes in only through the import plan, so "taken" has one door.

### 2.11 To verify on his first real files

Each item is checked once on a real file of his, then this section is updated and the reader's tests
gain a made-up file of the same shape. A real file is read by a test only when an environment variable
names it (`Q_ALERTS_REAL`, `Q_CHARTDATA_REAL`), as `IMPORT_REAL` does today, and is never committed.

1. The alert log: column names and order; which column holds the message, and whether long messages are
   cut; the time's format and clock, to the second or the minute; whether it is the fire time or the
   bar's time; one row per trigger; how the ticker is written; a file where one alert passed 100
   triggers; which statuses appear with his alert settings.
2. Chart data: the time formats offered and their zone; the file name; which columns appear; how a
   continuous symbol and back adjustment show; whether the last row can be a forming bar.
3. Picture file names: TradingView's saved-image name and the screenshot tools he uses.

## 3. The candle history store (`q-bars-1`)

Exact numbers come from bars, so q keeps every trading day's one-minute bars, per contract, for good.
The free feed reaches back only about a month, so a day not kept within a month is gone from it: that is
why this store is stage 1.

### 3.1 What is kept

- One row per contract, trading day, source and step (`q_bars`, 10.2). Each bar is
  `[t, open, high, low, close, volume | null]`: `t` is the bar's opening minute in milliseconds UTC;
  prices are integers in hundredths of a point, as in the journal (MES and MNQ move in 0.25 points, 25
  hundredths).
- **Sources**: `free` (the free feed, shown as "free feed (unofficial)"), `tv` (his TradingView chart
  data, "your chart's bars"), `csv` (another candle file, or a Lab price set moved in: "your file").
- **Contracts**: dated contracts only (`MESZ26`, `MNQH27`), each with its root. A continuous series is
  never kept: it jumps to the next contract's price at the roll, in the middle of a session.
- Markets kept: MES and MNQ (question 14.15 asks about others).
- Real market data never enters this repository. Tests use `tests/helpers/synthBars.ts`.

### 3.2 Contracts and the roll

- **Kept each trading day**: the front contract (the nearest quarterly not yet expired; they expire on
  the third Friday of March, June, September and December) and, from 14 calendar days before its expiry
  through expiry, the next one too. Two weeks cover any roll date a chart might use.
- **The day's active contract** (the one events, matches and scores use), the first rule that applies:
  1. the contract his chart data for that day maps to (2.9);
  2. the contract of his confirmed fills of that market that day, when they all name one (his fills show
     which contract he was on; in a roll week a chart can stay on the old contract after the volume has
     moved to the new one);
  3. the kept contract with more free-feed volume that trading day;
  4. the calendar: the next contract from 8 calendar days before expiry (the research engine's
     `front_contract` default).

  The choice and its reason are kept with the day ("active: MESH27, more volume that day"). A later
  import or chart-data file that changes it re-files that day.
- Events are computed for every kept contract; on roll days both exist and the inactive one is marked. A
  contract's earlier levels always come from its own earlier bars, which exist because both contracts are
  kept for two weeks around the roll and the backfill fetches the next contract too.
- His fills name their contract (the copier file's contract column). When it is not the day's active
  contract the timeline says so ("your fill was on MESZ26; the day's active contract is MESH27"), and the
  fill is placed on its own contract's events.

### 3.3 The free feed: daily keep, catch-up and backfill

- **What it asks**: the News tab's public chart feed and hosts (`isAllowedUrl` unchanged), for dated
  contracts by name (`MESH27.CME`: root, month code, two-digit year), one-minute bars, spans of at most 7
  days (`period1`, `period2`: a new builder beside `chartUrl` in `src/shared/bias/sources.ts`). Only
  completed bars are kept (`parseChart(json, strict)`): the newest, possibly partial minute is dropped and a
  minute ahead of the clock is refused. A full-size contract is never relabelled as a micro.
- **Verified in December 2026**: the dated contracts answered with one-minute bars in four 7-day spans
  reaching back about 30 days.
- **Keeping a day**: at the 5 PM roll the trading day that ended is fetched whole for each kept contract,
  and every day of the last 29 calendar days that is not yet complete is fetched again, oldest first. A
  row is `complete` once two fetches, at least 30 minutes apart, add no minute.
- **Catch-up**: after start-up or wake, the same for every roll that was missed.
- **The ~30-day backfill**: the first time the store runs (and when a contract is added), each kept
  contract's last 29 calendar days are fetched in 7-day spans.
- **When**: kept bars are fetched only at the roll and at the catch-up after start-up or wake. The live
  loop's one-minute request (5.7) is separate: it feeds the strip, and its bars stay in memory until the
  roll fetches the day whole.
- **Pacing**: one request at a time, at least 5 seconds apart; at most 12 backfill requests per start,
  the rest later in the quiet window. When the News service is cooling down after "too many requests",
  the keeper and the live loop wait too: one shared cooldown.
- A contract that does not answer leaves "no bars kept (the feed did not answer)". The continuous series
  is never used in its place.
- Settings: "Keep each day's one-minute bars from the free feed" (on). The README's "What goes online"
  gains that line and the strip's line (5.7).

### 3.4 Chart data and other files, merged in

- Chart-data rows (2.9) are split into trading days (`q-day-1`) and kept as source `tv` for the mapped
  contract. A weekly download keeps his chart's own bars for every day: his plan holds about a week of
  one-minute bars.
- A later `tv` file over the same minutes: equal minutes are already here; for differing minutes the
  newer file wins, and the import keeps the values it replaced (`replaced_json`), so its Undo is exact.
  The card says how many minutes differed.
- A `csv` file is merged the same way under its own source.

### 3.5 The day's bars: one source per contract and day

- For each contract and trading day q uses **one** source: `tv` when its rows span at least 95% of the
  day's open minutes (TradingView leaves out minutes with no trades, so the span from its first to its
  last row counts, not the number of rows: 3.6); else `csv` by the same test; else `free`. Sources are
  never mixed minute by minute: a seam between two sources can draw a gap that never traded. The choice
  and its reason are kept, and every event names the source it came from.
- When a better source arrives for a day, that day and every later day of that contract are rebuilt in
  the quiet window (4.5), because later days' levels come from it.

### 3.6 Holes, never filled

- A hole is a minute missing between a day's first and last bar while the market is open (`futuresOpen`;
  the 4 to 5 PM break, weekends, holidays and early closes are not holes). Time before the first bar and
  after the last is coverage, said in words ("from 5:00 PM to 3:58 PM").
- Holes are kept with each row and shown on the day ("free feed: 3 minutes missing, 2:11 to 2:13 AM").
  On the days looked at so far the free feed missed a few minutes around 11:00 PM on weekdays, so the
  midnight open is often "late" on it (4.3).
- Nothing is filled in, ever. A missing minute is missing to every rule: a gap needs three bars in a row
  with no hole between them; a higher-timeframe bar over a hole says how many minutes it holds; an event
  decided across a hole is marked `thin`; a hypothetical result that needs a missing free-feed minute is
  "Can't score" (6.5); a morning with a hole longer than 3 minutes in the compared span is not a
  candidate (5.3).
- On `tv` bars a missing minute is a minute with no trades: TradingView leaves those out. It is still
  never filled, but it is not a hole.

### 3.7 Provenance and the Lab's price sets

- Each row keeps its origins: every fetch (when, the span, minutes added) and every import (its id, file
  name and SHA-256), and the row's own SHA-256.
- Every event, outcome and count names its contract and source. Anything from the free feed says "free
  feed (unofficial)".
- **Q's Lab price sets** (IndexedDB `trading-notes.research.1`): on the first start of stage 1, every
  one-minute set that names a known market is copied once into the store as `csv`, origin "Lab price set
  <its name>", contract by the price match of 2.9. Sets of other steps stay in the Lab only. The Lab's
  sets stay where they are, untouched, and Price history still lists them.

### 3.8 Size

About 1,380 one-minute bars per contract per trading day come to about 70 KB as JSON (a 13-digit time and
four prices in hundredths per bar). MES and MNQ from both sources make about 70 MB a year, about 35 MB from
one source, plus the second contract in roll weeks; a backup zips bars to about a fifth. Events, steps and
day files are rebuilt, never backed up, and must stay under 150 KB per contract and trading day (a stage-2
test fails above it). Receipts, items and links are a few hundred small rows a day.

## 4. The event detector (`q-events-1`)

### 4.1 What it writes

- One frozen set of definitions (4.3) runs over each contract's kept bars in time order and **appends**
  events. An event is never changed after it is written: a gap that is later retraced gets a new event,
  "retraced", with its own time. This is the fix for the as-of leak in Q's candle check, which changes a
  zone's status up to the file's last bar.
- Every event has `at` (the start of the one-minute bar where it happened; for an event settled by a
  higher-timeframe close, the start of that bar's last minute) and `knownAt` (the close of the bar that
  settled it). Bars arrive complete, so nothing is known inside a bar.

```ts
interface QEvent {
  id: string                 // hash of contract, rules, kind, tf, side, ref and at: the same event keeps its id across rebuilds
  contract: string; day: DayKey; rules: 'q-events-1'
  kind: QEventKind           // 4.4
  tf: '1m' | '5m' | '15m' | '1h' | '4h' | 'D' | null
  side: 'up' | 'down' | null // up: bullish, or a high taken; down: bearish, or a low taken
  at: number; knownAt: number
  price: Hundredths | null
  zone: { top: Hundredths; bottom: Hundredths } | null
  ref: string | null         // what it is about: a level key ('london-low@2026-12-01'), a gap or block id
  facts: Record<string, number | string | boolean>   // sizes in ticks, ATR ratios, members, bars, flags
  source: 'free' | 'tv' | 'csv'
  thin: boolean              // a missing minute among the bars that decided it
}
```

### 4.2 Higher timeframes from one-minute bars

As ORACLE's v0.2 spec (§8.3) builds them, so q and ORACLE agree:

- 5m and 15m: buckets on clock multiples of 5 and 15 minutes. 1H: on the hour. 4H: anchored at 5:00 PM
  Chicago: 17–21, 21–01, 01–05, 05–09, 09–13 and 13–16 (the last 3 hours). D: the trading day, 5:00 PM to
  4:00 PM.
- A bucket is built from the one-minute bars present (it records how many); missing minutes are not
  invented.
- A higher-timeframe bar is closed when a one-minute bar at or after its end has arrived, or when the
  trading day has ended. Nothing reads an unfinished bucket, so a 1H fact is known only at the 1H close.
  Q's `machine/timeline.ts` `rollup` already builds them this way and is reused.

### 4.3 One set of definitions

Each row says what q uses, where it comes from, and what in Q 0.8.1 or ORACLE differs. Ticks are 0.25
points; every comparison is in whole ticks. All of these are parameters of `q-events-1`.

| Concept | q's rule | From | Differs |
|---|---|---|---|
| Trading day | `q-day-1` (1.6) | KB-TIME-06, V0.2, the research engine (6:00 PM New York) | none |
| Sessions | His journal's killzone windows in Chicago time; defaults Asia 7:00–11:00 PM, London 1:00–4:00 AM, NY AM 7:30–10:00 AM, NY PM 12:30–3:00 PM; silver bullet hours 2–3 AM, 9–10 AM, 1–2 PM. The windows used are written on each day | KB-TIME-01, KB-TIME-03; the journal's `config.windows` | Q's replay engine used an 8:30–8:45 "US open" level instead: that is the opening range below. KB-LIQUIDITY-03 leaves the NY AM level window open (8:30–11:00 offered); q uses the killzone, as KB-TIME-01 says the session levels do |
| Opens | 5:00 PM (the first bar of the day), 7:00 PM Asia, 11:00 PM midnight open, 1:00 AM London, 7:30 AM NY AM, 8:30 AM cash open, 12:30 PM NY PM; closes 3:00 PM (cash) and 4:00 PM. Each open's price is its 1-minute bar's open; when that bar is missing, the first bar after it, marked "late open (+N min)" | KB-TIME-04, KB-TIME-05, KB-TIME-06 | none |
| Swings | Three candles: a bar whose high is strictly above the high of the bar before and the bar after (lows mirror), on each timeframe's closed bars. Equal highs side by side, up to 5 bars, are one candidate dated at its first bar, written out as in V0.2 §1.2. Known at the close of the bar after it | KB-STRUCTURE-01; V0.2 §1.2 ("4H trend v1") | Q's candle check and replay engine use 2 bars each side; ORACLE's table uses 5; the research engine uses 2 on 5m; design 1 used 5 on 1m. Logged as a difference with ORACLE's table (a v0.3 candidate there) |
| Tiers | A short-term high with a lower short-term high on each side is intermediate-term (internal and external structure); promoted when its right-hand neighbour is known; never relabelled after | KB-STRUCTURE-02, KB-STRUCTURE-06 | new to Q |
| Structure breaks | At a bar's close, a close at least 1 tick beyond the latest confirmed, unbroken swing of that tier: BOS with the structure state, CHoCH against it, INIT out of no state. A CHoCH must also close at least 1 tick through the protected level (set at each break of that tier: the extreme of the bars after the previous break, up to and including the breaking bar). A close against the state that stays inside the protected level is no break, and that swing stays a pool. Each swing breaks once | KB-STRUCTURE-03, KB-STRUCTURE-04 (`choch_ref` = protected), KB-STRUCTURE-08 | Q's candle check breaks "the latest pivot" with no protected level |
| MSS | A CHoCH on the internal tier whose breaking leg holds a displacement candle and leaves a gap (below) whose middle candle is inside the leg, complete by the close of the next bar. Known when the last condition is met | KB-STRUCTURE-05 | Q's candle check calls any displacement CHoCH an MSS |
| Structure state | Per timeframe and tier: none, bull, bear. INIT sets it, a BOS keeps it, a CHoCH flips it. It names the breaks | KB-STRUCTURE-08 | Q's candle check flips on any opposite break of its latest pivot |
| Trend (the 1H and 4H context) | ORACLE v0.2's "4H trend v1" rule, run on closed 1H and 4H bars with three-candle swings: a close at least 1 tick beyond the live swing (the latest confirmed swing of that side, not yet closed through) sets the trend that way and ends that swing; none until the first such close. On the 4H this is ORACLE's direction exactly. It can differ from the structure state, which flips only through the protected level; the two are never mixed | V0.2 §1.2 | ORACLE's 1H column runs its own 5-bar swing, so q's 1H trend can differ from ORACLE's table (a named difference, like the swings above) |
| Displacement | A candle that closes its way, with a body at least 1.2 times the 14-bar Wilder ATR of the bars before it, at least 4 ticks, and a close in the outer quarter of its range | V0.2 §2.5 ("signal displacement v1", the owner's 1.2 multiple); the form of KB-STRUCTURE-07 | KB-STRUCTURE-07's placeholder is 1.0 ATR; Q's candle check uses 60% of the range and 1.5 times the last 3 bodies |
| Gap (FVG) | Three consecutive bars of a timeframe; up when the third bar's low is at least 2 ticks above the first bar's high (down mirrors). Known at the third bar's close. On free-feed bars, three bars across a hole are not a gap (flagged). Size, the middle candle's body in ATR and whether it is a displacement candle are kept as facts | V0.2 `fvgMin` 2, the research engine's 2; KB-GAPS-01 for the form | KB-GAPS-01's placeholder minimum is 1 tick; Q's candle check has none |
| Gap life | Retraced (the first trade at or into the near edge, from the bar after the third), half filled (its middle), filled (the far edge; a wick is enough), held (after a retrace, a close back outside on the side it came from, before any close beyond its middle: q's own, written out here), closed through (a close of its own timeframe at least 1 tick beyond the far edge: it becomes an inverted gap, IFVG, which lives once more and ends "failed" if closed back through) | KB-GAPS-02, -03, -04; "held" is q's | Q's candle check changes a status in place and watches only 120 bars |
| Order blocks | On 5m, 15m, 1H and 4H: the last opposite candle before the displacement leg of a structure break that left a gap; zone its full range; known when the break, the displacement and the gap are all known; then retraced, mean threshold (half its body), closed through | KB-BLOCKS-01, -02, -03, -04 | Q's candle check takes any opposite candle within 8 bars and calls it a candidate. One-minute blocks are not made (ORACLE uses 15m blocks) |
| Pools | Swing highs and lows (above) as buy-side and sell-side liquidity on 1m, 5m and 15m; untaken 15m, 1H and 4H swings | KB-LIQUIDITY-01 | none in Q |
| Equal highs and lows | Two or more confirmed swings of one timeframe within 2 ticks of the highest (lowest) of them, with no bar between them trading above (below) it by a tick; the level is the extreme; members and spread are kept ("EQH ×3") | V0.2 `eqTk` 2, the research engine; the form of KB-LIQUIDITY-02 | KB-LIQUIDITY-02's tolerance (a share of ATR) is a placeholder; Q had none |
| Named levels | PDH and PDL: the prior trading day's full session (5:00 PM to 4:00 PM). RTH PDH and RTH PDL: the prior day's 8:30 AM to 3:00 PM. Each session's high and low from its window, final at the window's last bar, carried until taken, up to 5 trading days back. PWH and PWL from a complete prior week. The opening range high and low: 8:30 to 8:44 | KB-LIQUIDITY-03, -04; KB-TIME-18 for the 15-minute range (its 30 and 60-minute ranges are knowledge only) | The News tab's chart read and the Session Map indicator measure "PDH" on 8:30 AM to 4:00 PM; they keep it, named "day-session PDH" where q shows it, and q never uses it |
| Taken, swept, broke, back inside | Taken: the first 1-minute bar trading at least 1 tick beyond the level. Then judged on closed bars of a judging timeframe J: **swept** when a J bar closes back inside within 2 J bars counting the taking bar, else **broke**; "taken, waiting" until then. J is the pool's own timeframe for swing pools and equal highs and lows, and 15 minutes for named levels. **Back inside** (shown "back above the London low"): the first 1-minute close back inside after the take. Kept as facts: how far it ran beyond, minutes to back inside, J bars to resolve, whether it happened at a session open | KB-LIQUIDITY-07 | Q's candle check needs the close back on the same bar; the research engine counts any trade through as swept; design 1 judged at the 15-minute close only |
| Same bar | Two deciding prices inside one 1-minute bar: `AMBIGUOUS_SAME_BAR` | V0.2 §6, the research engine | Q's replay grader counted a target on a touch; fixed when it is revived (5.8) |
| Opening gaps | The new day's and new week's opening gaps (the 4:00 PM close to the 5:00 PM open; Friday's close to Sunday's open): kept as zones on the day, with retraced and filled | KB-GAPS-12, -13 | none |
| Zone age | A gap or block makes events until it is closed through, or until it retires: 1m and 5m ones at the end of their trading day, 15m and 1H ones at the end of their trading week, 4H and D ones after 60 trading days | KB-GAPS-15 for 4H and D; the rest are q's own | Q's candle check watched 120 bars |

### 4.4 The events

| Kind | Fires | `knownAt` | Facts |
|---|---|---|---|
| `open`, `close` | at each open and close of 4.3 | the open's bar close (a late open says so) | price, late minutes |
| `session-final` | a session window's last bar | its close | high, low and their times |
| `level-ready` | a named level becomes known (London's at 4:00 AM, PDH at 4:00 PM, the opening range at 8:45) | when known | which level, price |
| `taken` | the first 1-minute bar at least a tick beyond a level or pool | that bar's close | level, how far beyond so far |
| `back-inside` | the first 1-minute close back inside after a take | that close | minutes since the take |
| `swept`, `broke` | the judging timeframe resolves | the resolving bar's close | J, bars taken, furthest beyond |
| `pool-formed`, `pool-grew` | equal highs or lows form or gain a member; an untaken higher-timeframe swing appears | the confirming bar's close | members, spread |
| `break` | a structure break (INIT, BOS, CHoCH) on a timeframe and tier | the breaking bar's close | tier, level broken, displacement and gap in the leg |
| `mss` | 4.3 | the bar completing it | the leg's displacement candle, its gap |
| `trend` | the 1H or 4H trend (4.3) changes | the bar's close | from, to |
| `displacement` | a displacement candle on 1m, 5m, 15m or 1H | its close | body in ATR, close location |
| `gap` | a gap forms | the third bar's close | size in ticks, the middle candle's facts, `fromDisplacement` |
| `gap-retraced`, `gap-half`, `gap-filled`, `gap-held`, `gap-closed-through` | 4.3 | the bar's close | which gap |
| `block`, `block-retraced`, `block-mt`, `block-closed-through` | 4.3 | the bar's close | which block |
| `opening-gap`, `opening-gap-retraced`, `opening-gap-filled` | 4.3 | the bar's close | which gap |

Session opens are events, so the timeline reads "8:30 NY cash open". Swings themselves are not stored:
they are rebuilt from bars when a screen draws them.

### 4.5 Streaming, checkpoints, warm-up and rebuilds

- Per contract, the detector runs over the kept days in order and carries its state from day to day:
  open swings and tiers, trend states, pools and untaken levels, live gaps and blocks, the ATR. At each
  trading day's start (5:00 PM) the state is saved as a checkpoint (`q_state`). Rebuilding day D starts
  from D's checkpoint.
- **Warm-up**: a contract's first 5 kept trading days, and any day before its 1H and 4H trends are
  defined, are marked "warming up". Their events are kept and shown; they are never candidates in a
  search (5.3), and their context reads "not known yet".
- **Rebuilds** run in the rebuild worker in the quiet window (9.3): after chart data for an earlier day
  (from that day on), after a rule or parameter change, such as his killzones (every kept day, under the
  new parameters; old results are dropped, never mixed), and after a restore. Today and Days say
  "rebuilding: 41 days, about a minute" until it ends.
- **Live** (5.7): the same code, fed bar by bar from today's checkpoint by the live loop. Live events stay
  in memory. At the roll the day is rebuilt from the bars fetched whole; what the strip showed is kept in
  its own log (`q_strip_log`), so review can show what q said at the time.
- **Determinism**: the same bars, rules and checkpoint give the same events, byte for byte.

### 4.6 Tests

- **Every definition** with a golden case and the near-misses the knowledge base lists (a close exactly at
  a level is no break; a wick through that closes back is a take, not a break; equal highs side by side
  are one swing; a gap of exactly 1 tick is none; a touch on the gap's own third bar is no retrace; a
  displacement candle that closes mid-range is none; a CHoCH without a gap is no MSS; a close below the
  last higher low that stays above the protected low is no break, while the trend of 4.3 turns down on
  it), on synthetic bars. The trend equals a direct reading of V0.2 §1.2, plateaus included.
- **Future-blinding, for every detector**: over a synthetic month with planted patterns, holes, a clock
  change and a roll, at 300 or more cut points, running on the bars up to the cut gives exactly the events
  of the full run whose `knownAt` is at or before the cut, and adding later bars never changes or removes
  an earlier event.
- Higher timeframes: a 1H fact never appears before the 1H close; 4H buckets on both sides of a clock
  change; the 3-hour last 4H bucket.
- Holes: no gap across a free-feed hole; `thin` flags; a late midnight open.
- Rebuild equality: day by day from checkpoints equals one run from the start; a restore's rebuild equals
  the original, byte for byte.
- Size: a synthetic year stays under 150 KB per contract and day for events, steps and day files.
- Speed: one live minute (new bars through the detector) under 5 ms; a year's rebuild of one contract
  under 60 seconds in the worker on the build machine.

## 5. Sequences and mornings like this (`q-seq-1`)

A morning is compared by its **chain**: the liquidity it took, then what the market did after, in order and
in time. The match test is crisp, so "23 mornings like this" always means the same thing: those mornings
had these steps, in this order, at about these times. A separate closeness measure only orders the
examples; it never makes a count.

### 5.1 Steps

Steps are the events that tell a morning's story. Every other event stays on the timeline but is not a
step. Each step has an exact key and a family key.

| Step | From | Exact key | Family key |
|---|---|---|---|
| **take** | `taken` of a named level, equal highs or lows, or an untaken 15m, 1H or 4H swing | the level (London low), equal ×2 or ×3+ with its timeframe, or the swing's timeframe; and its side | the level's family (below) and its side |
| **back inside** | the first `back-inside` of the trigger's level | as its take | as its take |
| **swept**, **broke** | the trigger's level resolving | as its take | as its take |
| **strong candle** | `displacement` on 1m or 5m; candles one way with at most 2 bars between them make one step | side and timeframe | side, lower timeframe |
| **gap** | `gap` on 1m or 5m whose middle candle is a displacement candle | side and timeframe | side, lower timeframe |
| **gap retraced**, **gap held**, **gap failed** | the first `gap-retraced`, `gap-held`, `gap-closed-through` of a gap that is a step | as its gap | as its gap |
| **shift** | `mss` on 1m or 5m | side and timeframe | side, lower timeframe |
| **turn** | a CHoCH `break` on 5m or 15m | side and timeframe | side, 5m or 15m |

Level families: **prior day** (PDH, PDL, RTH PDH, RTH PDL), **session** (Asia, London, NY AM and NY PM
highs and lows, today's or up to 5 days back), **week** (PWH, PWL), **opening range**, **equal ×3+**,
**equal ×2**, **1H or 4H swing**, **15m swing**. One-minute and five-minute swing pools are not steps:
there are too many.

### 5.2 The chain and its context, as of a moment t

- **The block**: from the start of the latest of his killzones that has begun, to the start of the next
  (the first block of the day starts at 5:00 PM). With the default killzones the blocks are 5:00 PM to
  1:00 AM (evening and Asia), 1:00 to 7:30 AM (London), 7:30 AM to 12:30 PM (NY AM, lunch included) and
  12:30 to 4:00 PM (NY PM).
- **The trigger**: the latest take in the block with `knownAt` at or before t, from the strongest tier
  present. Tier 1: prior day, session, week, opening range, equal ×3+, 1H or 4H swing. Tier 2: equal ×2,
  15m swing. A tier-2 take never replaces a tier-1 trigger.
- **The chain**: the trigger, then, in order of `at` (ties by `knownAt`), the steps after it with
  `knownAt` at or before t: the trigger level's first back inside and its swept or broke; the first strong
  candle of each side; the first gap of each side with its first retrace and its first held or failed;
  the first shift of each side; the first turn of each side. At most 7 steps after the trigger.
- **Its age** A = t minus the trigger's `at`, in minutes.
- **Its direction**: the side of the chain's last strong candle, shift or held gap; none yet when it has
  none.
- **No trigger yet**: the strip says "no liquidity taken yet this session" and nothing is compared. With
  only the trigger: "London low taken 8:38 · too early to compare".
- **The context** at t, read only from facts known by t: the 1H trend; the 4H trend; which level families
  and sides were already taken earlier in the day; where the block opened against PDH and PDL (above,
  inside, below); today's range so far against the median full range of the last 20 complete days (under
  half, half to all, more); a high-impact US release inside the block (from the News calendar, which is
  known ahead); the weekday (Monday, Tuesday to Thursday, Friday).

### 5.3 Which earlier days match

- **Candidates**: trading days before the one compared, of the same market, built under the same rules
  and parameters, not warming up (4.5), on their active contract, with no hole longer than 3 minutes in
  the compared span.
- **Aligned on the trigger.** A candidate day offers every take in the same block with the same family
  and side as today's trigger, whose clock time is within 45 minutes of today's trigger's (an 8:38 London
  low matches a session low taken from 7:53 to 9:23).
- **As of the same point.** From each such take c, the candidate's chain is built by the rule of 5.2 from
  c, using only the candidate's steps with `knownAt` at or before its **matching point**, c's `at` plus A.
  A candidate never uses what came after that point on its own day.
- **The test.** It matches when today's steps after the trigger appear in its chain in the same order,
  each equal by family key, and each step's delay since the trigger within the larger of 5 minutes and
  half of today's delay (today's step 9 minutes after the trigger matches one 4 to 14 minutes after).
  Extra steps on the candidate are allowed.
- **One match per day**: when several takes of a day match, the closest (5.4) stands for that day.

### 5.4 Closeness and the closest examples

Closeness orders examples and nothing else. It is a distance from 0 (the same) up, made of four parts,
each from 0 to 1:

- **timing** (weight 0.45): the mean over the matched steps of the delay difference divided by the larger
  of 5 minutes and today's delay (capped at 1), with the trigger's clock difference divided by 45 minutes;
- **exactness** (0.15): the share of matched steps equal by family but not exactly (Asia low for London
  low; 5m for 1m);
- **extras** (0.15): the share of the candidate's chain that today's chain does not have;
- **context** (0.25): the share of the seven context items of 5.2 that differ (the earlier-takes item
  counts its own share of differing families).

**The closest five**: the five matches with the smallest distance; ties go to the more recent day. When
none of the five is a day he traded, the closest traded match is added as a sixth, marked "you traded
this one". Closeness shows in words only: very close (under 0.15), close (under 0.30), alike (the rest).
Never as a number, never as a chance.

Each example shows its date, both chains side by side with both times, the steps it had that today does
not, his part, what came next, and opens that day's timeline at the matching minute, with his notes and
pictures of that hour and its chart as of that minute (Q's `Compare.tsx`, as-of bars only).

### 5.5 His part and what came next

**His part** on each matched day, from 15 minutes before its trigger to 60 minutes after its matching
point; the first that applies, top down:

| Part | When |
|---|---|
| Traded | a confirmed trade (from an import) of that market opened in the span; with the chain's direction or against it |
| Said only | a said-only trade in the span and no confirmed one: never counted as traded |
| Passed | a missed setup of his, a pass Decision or a not-taken line in the span |
| Watched | a receipt, a Decision, a line in a note with q on, or a replay recording in the span |
| Away | none of these in the span, on a day he used the app |
| No record | nothing of his at all that trading day (the app off, or before he began) |

"You traded 9 of 23" counts Traded only.

**What came next** on each matched day (`q-follow-1`), from its matching point (the close of the last bar
at or before it), within the next 60 one-minute bars or until 4:00 PM:

- **The first 30 ticks**: 30 ticks in the chain's direction first, 30 ticks against it first, both in one
  minute, or neither within the hour. With no direction yet: up first or down first. A free-feed hole
  before it is decided: can't tell.
- **The next named level taken** (above, below, or none within the hour), and which.

**His results** on traded matches are the journal's own (Q's `indexJournal`: copies once; net, gross and
R never mixed): won, lost and breakeven, with n. Money shows only in review, never in the strip.

**Four fixed comparisons** of his traded matches, and no others, so no lucky slice is hunted: entered
after the chain's gap was retraced, or before; entered with the chain's direction, or against it; entered
inside a killzone, or outside; the day's first trade, or a later one. Each shows only under the rule of
5.6, with one line: "1 of 4 comparisons passed; with four looks, one can be chance".

### 5.6 Minimum n and what may be said

| What | Shown when | Below it |
|---|---|---|
| Matching at all | at least 20 candidate days of that market | "q has 12 MES mornings kept; it compares from 20" |
| The match count, his part, what came next, his results | always, with n ("23 of 84") | — |
| A share (a percentage) | 30 or more decided (`MIN_SAMPLE`), with its 95% Wilson range (7.1) | the counts only |
| A comparison (5.5) | 30 or more decided on each side, and the same order on the held-out latest 30% of days (`holdout.ts`, as Q's `scope()`) | "not enough yet to compare: 6 and 3, 30 needed on each side" |

Decided means: for what came next, 30 ticks one way first; for his results, won or lost. Never odds,
grades, "probability" or "edge".

### 5.7 Live, mid-session

- **The live loop** (`src/main/q/live.ts`) runs while the strip's setting is on and the market is open
  (`futuresOpen`, not a holiday), whether or not the strip is showing at that hour. Once a minute it asks
  the free feed for the newest one-minute bars of the MES and MNQ contracts the last roll found active
  (3.2; the calendar's when no day is kept yet; the roll settles today's active contract afterwards),
  through the News service's queue and cooldown: the first request of a day covers the day so far, later
  ones only the minutes since the newest bar. In a roll week the strip names the contract ("MESZ26").
  It feeds the new complete bars into the detector from today's checkpoint, rebuilds today's steps, and
  runs the search when a step was added, at most once a minute.
- **As of** is the newest bar's close, never the wall clock. The strip says how far that is behind: the
  wall clock minus the newest bar's close, shown as "12 min behind your chart" when his chart is
  real-time (question 14.3), else "12 min behind real time".
- The candidates' steps are loaded once at the block's start and held in memory, so a search is a
  lookup.
- Every result shown is kept in `q_strip_log` (when, the chain, the count, the closest ids), so review
  shows what q said at the time and the weekly exchange carries it.
- The strip shows only the chain, the count and his part (9.1). What came next, his results and the
  examples are one click away, in Today, never on the strip: the strip must never read as a signal. q's
  spotted setups (6.5) are never shown live.

### 5.8 Review, replaying a day, and Similar setups

- **Review**: on any kept day, a cursor runs the same search as of any minute ("as of 9:12"), using that
  day's facts known by then. Candidates are the days before it by default ("as it would have looked
  then"); "compare with all kept days" adds later days, and the header says so. Candidate days are read as
  they are kept now, and the header says "compared with what q keeps today about earlier days".
- **Replay a day** (the "a day like today" replay): Q's Time Machine engine (`machine/timeline.ts`,
  `grade.ts`), revived on kept bars. Bars come one at a time (Play, +1 min, +5 bars, Reveal); levels,
  structure and gaps as of the cursor come from q's detector; his items appear when they happened; a
  direction call is graded by `grade.evaluate` with the target counted only when traded one tick through,
  and both in one bar as ambiguous. The screen returns from `eb24f4f`. Any matched example offers "Replay
  this day".
- **Similar setups** (Q's trade-against-trades search) gains a **Sequence** mode beside blend, visual,
  structure and tags: earlier trades whose chain before entry matches this trade's chain as of its fill.
  The other modes and their weights do not change.

### 5.9 Tests

- Synthetic histories built with planted chains, made-up prices and known answers.
- **Future-blinding**: for 300 or more (day, minute) pairs, the search over the full store equals the
  search over a store holding nothing of that day after the minute and no later day; and equals what the
  live loop shows at that minute when fed the same bars minute by minute.
- **Brute force**: the indexed search equals a plain search over every day and take, on a 60-day history.
- The tolerance edges (exactly 45 minutes; the 5-minute floor; half the delay), family against exact, one
  match per day, ties by recency, extras allowed, a hole longer than 3 minutes leaving a day out, warm-up
  days left out.
- His part in its order; a said-only trade is never Traded; No record against Away.
- What came next: both in one minute, a hole, no direction, the 4:00 PM end.
- The thresholds of 5.6: counts at any n, no share below 30, comparisons hidden below 30 a side or when
  the held-out days disagree.
- Speed: a search over 1,000 candidate days under 20 ms.

## 6. Trades and logging

### 6.1 What q writes by itself, and what only he starts

| Record | Lives in | Written | Who starts it |
|---|---|---|---|
| Events, steps, the day file | q's tables | live (in memory) and at the roll | q, by itself |
| Links between everything (6.8) | `q_links` | as items arrive, and at the roll | q, by itself; his own links and unlinks win |
| Each confirmed trade's context: the chain before its fill, its killzone, the signal it followed, the notes and pictures during it, q's tags | the day file and `q_links` | when an import confirms a trade, and at the roll | q, by itself |
| q's spotted setups, hypothetical results, receipt verdicts | the day file | at the roll | q, by itself |
| The profile, the questions | `q_profile`, `q_questions` | at the roll, and after each import or answer | q, by itself |
| A said-only trade | a journal entry with `said` (Contract C) | when he tells Q a trade, by voice or typed | him |
| A missed setup of his | a journal entry with `missed: true` | the missed key, the quick box, "Didn't take it" | him |
| A picture or a text file he gives q | his session log, or a new note | the intake | him |
| A Decision | Q's Decisions | when he says or types one | him |

q's tags (such as "after a London low sweep", "NY AM", "with ORACLE B", "entered after the retrace") are
q's own, shown apart on the trade page under "q's notes on this trade". One click, "Add to my tags",
copies one into his tags: that is his act.

### 6.2 Said only, end to end (Contract C)

The shape is the merge's, unchanged: `EntryData.said: { at, via: 'voice' | 'typed' }`; `isSaidOnly(data)`
is said, not imported and not missed; `inNoFigure` keeps it out of every money, win-rate and R figure.
Anything else q remembers about a said trade lives in q's tables, never on the entry.

| State | How | Counts |
|---|---|---|
| Said only | Q kept it from his words | nowhere |
| Confirmed | an import's trade fits it (same market and side, the time he gave or the only trade that fits); that same entry gets the file's numbers and keeps `said` as the record of when he said it ("Confirms what you told Q: your 8:53 MES long") | once, as taken |
| Linked by hand | on its page he links it to one of the day's file trades (`linkCandidates`, `linkedData`): his words, pictures and tags go onto that trade, which keeps all its numbers, and the said entry goes to the Trash, in one step Ctrl+Z takes back | once, as taken |
| Never confirmed | stays said only for good, in no figure. At the roll after the day's copier import arrives without it (or three trading days later if no import came), the 5 PM questions ask: "Link one of the day's trades · It was a setup I didn't take · Keep it as said only · It wasn't a trade". The answer is kept in `q_questions`; only "a setup I didn't take" changes the entry (to `missed: true`, his choice) | nowhere, unless he links it |

On the timeline: "8:53 you said: long MES (voice) · waiting for your import", then after the import "Long
MES filled 8:53:20 · confirmed by your import · you said it at 8:53".

A trade typed in the journal's own boxes with no import (no `said` mark) is the journal's: the journal
counts it as it always has, q counts it nowhere (Q's Stats included, from stage 2b) and shows it as
"typed, no file yet" with its count (question 14.13). When the import later confirms it, it counts once.

### 6.3 An observation is never an execution

- A trade exists only when an import confirms it. A Decision ("I'm in"), a said trade, a screenshot, a
  note line, a signal and a replay recording never make one.
- Words that only observe ("watching MNQ", "eyeing the NQ short", "MNQ looks heavy", "waiting for MNQ to
  sweep") are read by the journal's reader as no execution. When he says or types them to Q, even after
  "Log a trade", Q keeps a Decision note, never a said-only trade: "Noted: watching MNQ. Not a trade.
  · It was a trade". The button makes it said only.
- An import gives his words a trade only when they read as his own execution (took, entered, shorted,
  longed, bought, sold, filled, got in, or the position he is in) and every market and side they name fits
  the trade (6.4).
- A Decision "I'm in" or "I'm out" is linked to a fill by Q's `reconcileMoments` (as today: within 2
  minutes, one fill each, his own links first); the link never makes a trade.

### 6.4 Not-taken words: the scope rules

The acceptance fix (`tmp/q-accept`) makes these rules, with one list of not-taken words read the same by
the quick box's reader and the day reader (`LX.LET_GO`: words that reach ahead; `LX.LET_GO_BACK`: words
that point back), and the words' named markets and sides (`readEntry(...).named`). q never keeps a word
list of its own: Q's capture (`thought.ts` `notTaken`), q's line sorter and the exchange all ask
the journal's reader. Made-up lines, typed while an MES short is open:

| His line | Read as | An import may give it |
|---|---|---|
| "skipped MNQ long", "never took the NQ long", "never got in on the ES long", "didn't take the MNQ long" | a missed setup of that market and side | nothing |
| "MES short 5,012.25. I didn't take it." | a missed setup: "didn't take it" points back one sentence | nothing; the day reader makes no trade |
| "MES short 5,012.25. Was scared. Didn't take it." | his MES short: the pointer reaches back one sentence only, and a sentence stands between | the MES short |
| "Took the MES short at 5,012.25. Didn't take the NQ one." | his MES short: a pointer never reaches past a trade he took | the MES short |
| "I took a look at the MES short at 5,012.25. Didn't take it." | a missed setup: "took a look" is no trade | nothing |
| "I took the MES short at 5,012.25, then saw an MNQ long but passed on it" | his MES short; the MNQ long he passed on is kept by q as a missed setup "from your words", on the day, never on the short | the MES short, with no "MES or MNQ?" or "long or short?" left to ask |
| "missed my exit on the MES short", "missed my TP on the MES short", "missed the BE stop on the MES short" | managing the trade he was in | the MES short |
| "missed my entry on the MES long", "missed the fill on the MNQ long", "missed the move" | a setup not taken | nothing |
| "watching MNQ", "eyeing the NQ short", "MNQ chart looking bullish at 8:45" | an observation | nothing, and never the MES short |
| "eyeing the MES short, got in at 5,012.25" | his trade | the MES short |
| "skipped breakfast", "price skipped the gap", "the copier skipped it" | no setup of his: a thought | the open trade, as a thought in it |
| "the copier skipped the short on account 2" | his trade (one account left out) | the MES short |
| "the long at 5,012.25" | a side named that is not the open trade's | nothing |
| "MES short going well, MNQ lagging" | a thought in the MES short (a market named is the trade's) | the MES short |
| "missed my alarm, nq gapped down" | names only another market: a thought, unmatched | nothing |
| "missed the MES long at 5,012.25", then "I took it" | his MES long, read again as a trade he took | never the open MES short |

- When the only reason a trade came in new is that a line of his reads as a setup he did not take, the
  import names that line on its card, so he can say "I took it". Nothing is changed for him.
- **Later (stage 7)**: both readers treat the late and wanted words as not taken ("too late", "saw it
  late", "ran without me", "hesitated", "froze", "was gonna", "wanted to … but"), with the acceptance
  fix's guards (another subject, words of a trade he is in, a setup named), and made-up cases with and
  without a price in the quick box, the import and the day box. A regret ("should have shorted higher")
  stays a thought on the trade it is about, as the review of the fix decided; when no trade of his was
  open, it becomes a 5 PM question: "A setup you saw and didn't take?"

### 6.5 Missed setups, q's spotted setups and hypothetical results

**His missed setups** have one home: a journal entry with `missed: true` (out of every figure; Trash,
Undo and backups already cover it). Ways in: the missed key (9.5); the quick box (done, 0a); "Didn't
take it" on an entry; Q's capture when his words say he did not take it. A pass Decision that names a side
is listed with them as "passed (Decision)", without a second entry. Lines in notes with q on that read as
missed are listed as "from your words"; since 1.1.1 they are worked out of the notes again each time and
never stored (`q/notes/told.ts`), counted with the entries, and one he says is none is kept out by its
note (`shared/notMissed.ts`). When a pass Decision, a missed entry and a line are the same
setup (the same picture, or the same side or no side within 5 minutes), they show once.

- **Kind** (`EntryData.missedKind`: `passed`, `late`, `wanted`; new, optional, kept by `sanitize.ts`):
  set by the missed strip's toggles or by the journal's reader from his words when he saves them; never by
  q at the roll; unsaid is "kind not said", never asked.
- **Levels**: side, entry, stop and target from his words, in the entry's own fields. From stage 7 the
  reader reads prices in an entry already marked missed as the setup's levels, and still fills no
  outcome, exit, money or legs. "wanted to short 5,020 stop 5,026 target 5,008" in a missed entry gives a
  side and three levels and nothing else; the same words in a trade's entry still fill nothing. With no
  stop or target: kept and counted, never scored ("Can't score: no stop").
- **Its moment**: the time he names ("at 9:47"), else the newest candle of its picture, else when it was
  written. **When it was written**: its earliest receipt (6.6), which gives the verdict.

**q's spotted setups** (`q-spot-1`, q's own read, never his, never ORACLE's): a take of tier 1 (5.2)
inside a killzone; within 20 one-minute bars, a shift (MSS) the other way; entry at the middle of that
shift's gap, rounded to the tick toward the market; stop one tick past the extreme since the take; target
the nearest pool still untaken, or gap still unfilled, on the opposite side as of the shift's `knownAt`,
30 to 100 ticks from the entry (none: kept, "no target 30 to 100 ticks away", not scored); known at the
shift's `knownAt`; one per take. Kept as facts at that moment: the 4H and 1H trends, the killzone, what
was taken and its family. Added after the day, as review facts that were not known then: whether
ORACLE's log has a signal that side within 3 bars either way ("ORACLE fired", "not in ORACLE's log", "no
log that day"), and his part (5.5). "You and q both saw this" when one of his missed setups is within 5
minutes on the same side. Shown only after the session.

**Hypothetical results** (`q-outcome-1`) for his missed setups, ORACLE's signals and q's spotted setups.
The fill, target, stop and same-bar rules are ORACLE's scoreboard's (V0.2 §6), so a signal reads the same
in both places; the end of day and "Can't score" are q's, because q scores whole kept days.

| Step | Rule |
|---|---|
| Needs | A side, a stop and a target on the right sides of the entry; otherwise `CANT_SCORE` with the reason ("no stop given", "the stop is above the entry"). No entry: entered at the open of the first bar, one tick worse |
| Starts | At the first one-minute bar that opens at or after `knownAt`. Nothing before it is read |
| Fill | A bar trades one tick past the entry. A touch alone is not a fill ("touched, not through") |
| Target | A bar trades one tick past the target |
| Stop | A bar touches the stop |
| Before a fill | Target first: `NOT_FILLED` ("ran to the target without filling"). No fill within 30 one-minute bars: `NOT_FILLED` ("not filled in 30 bars"), as on ORACLE's scoreboard |
| In one bar | Fill and target: `AMBIGUOUS_SAME_BAR`. Stop and target: `AMBIGUOUS_SAME_BAR`. Fill and stop without the target: `STOP` |
| Ends | At 4:00 PM Chicago of its trading day (the last bar on an early close): filled, neither hit, `OPEN` ("still open at the close"). Starting at or after it: `CANT_SCORE` ("after the close"). ORACLE's scoreboard has no end of day; a signal still open at 4:00 PM is the one place the two can differ, and the day page says so |
| Bars stop early | The day is not complete: `PENDING`, scored again with new bars |
| A hole | Free feed: a hole before the result is decided gives `CANT_SCORE` ("the free feed skipped 9:41 to 9:42"). Chart data: a missing minute is a minute with no trades |
| Prices | The active contract's price at the moment more than 0.5% from the entry: `CANT_SCORE` ("these bars are not this chart's prices") |

Each result also keeps when it filled and ended, the furthest it went for and against it while running (in
points), the source and the contract, as facts for that item, never averaged. Nothing is money; R shows
only as ORACLE wrote it. **After a stop** (`q-follow-1`, review only): "came back" (the target traded
within 60 minutes), "ran away" (two stop distances past the stop before the entry again), "chop", or
"unclear" (both in one bar).

### 6.6 Receipts: proof of when (`q-receipts-1`)

A receipt is written by the main process, on its own clock, the moment something is made. It is the only
proof q accepts of when a line or a picture existed, because a note keeps no history of its lines.

| Kind | Written when | Holds |
|---|---|---|
| `quick-note` | Enter in the quick-note strip | the line, the session log's id, the window kind at the key press, the chart's symbol and price from the TradingView window title |
| `snapshot` | Ctrl+Alt+S and the tray's snapshot | the picture, the window kind, symbol and price |
| `missed-key` | Ctrl+Alt+M, and again at Enter with his words | the picture, the missed entry's id, the window kind, symbol and price, his words |
| `box` | Enter in the quick box (Ctrl+Alt+J) or the day box | the words as sent, the entry's id |
| `said` | Q keeps a said trade or a follow-up | the words as kept, the entry's id, voice or typed |
| `moment` | Q writes a Decision, or he bookmarks the replay | the Moment's id, its `at` |
| `given` | a file is given to q | the file's name, size, SHA-256, kind |
| `line` | a save of a note or journal page with q on that holds a new line (3 characters or more, trimmed) | a salted hash of the line (HMAC-SHA-256 with a key made once per install; the receipt names the key's id), never its words; the owner's id |

- A receipt's time and kind never change. A capture (`quick-note`, `snapshot`, `missed-key`, `box`,
  `said`) into a note or journal page that is off gets a receipt of the key press only: its kind, time,
  owner and picture id, with no words, hash, window kind, symbol or price (Contract A: q reads nothing of
  an off note; the key press is his own act, so its time is kept).
- When a note or journal page is switched off, or purged from the Trash, in one transaction: its `line`
  receipts are deleted and its other receipts are emptied down to kind, time, owner and picture id
  (Contract A: switching off removes whatever q derived from it). Otherwise receipts are never deleted,
  except by a Replace restore, whose safety copy keeps them.
- A `line` receipt whose line is no longer in its note (edited, deleted, caught half typed) is marked
  superseded at the next roll and ignored; the line as it reads now has its own, later receipt. A quick
  note's line (`10:32:14 — text`) is not given a second, `line` receipt.
- **Decisions get `writtenAt`** (the rule-breaks team adds it in `research/decisions.ts`): a Decision
  made live is written at the moment it marks; a replay bookmark keeps `at` at the video's position and
  gets `writtenAt` = when he pressed it. Their `receiptOf` reads live, hindsight (written more than 5
  seconds after the moment it marks: "Hindsight · written …") or unknown (no `writtenAt`: a Decision
  from before the field, "Written time unknown", never counted as seen live). When a Decision stands for
  a missed setup (a pass with a side), the verdict below uses its `writtenAt` as its receipt.
- **The window kind** (`q-window-1`): at a hotkey, main already notes the window in front to give the
  keyboard back. It now reads that window's title and program name, keeps one kind (`chart`: a
  TradingView chart or a trading platform; `video`; `chat`; `other`), and drops both at once: titles are
  never stored, logged or sent to the window. A test with a made-up secret title proves it.
- **The move.** For a missed setup or a call, the move is the first one-minute bar after its moment that
  trades a tick through its target, or reaches 30 ticks past its entry in its direction (past the price
  at its moment when it has no entry), whichever comes first.
- **The verdict.** **Seen live**: the earliest receipt is at or before the start of the move's bar
  ("Written 9:31, before the move at 9:36"). **Hindsight**: after it ("Written 11:40, after the move at
  9:36"). **Can't tell**: no side, no bars, or no receipt with a known time, with the reason. Hindsight
  items are always counted apart. The verdict is the only thing shown as "hindsight"; the line sorter's
  timing (written in market hours or after) is a different fact and is never shown with that word.

### 6.7 ORACLE's signals

Every alert-log line is kept (2.8). Confirmed signals are scored (6.5) and counted per ORACLE version and
model; held-back lines in their own groups. Beside each signal, never mixed into its result:

- **Took it**: an imported trade of the same market and side opened within 5 minutes after the signal's
  bar closed ("filled 1 min 40 s later, 1.25 points worse");
- **Went against**: the opposite side in that time;
- **Passed**: any receipt of his within 10 minutes of the signal;
- **Away**; or **No trades imported yet** when no copier file covers that day.

His lines about a signal ("the A short got stopped") are signal talk, linked to the alert line they are
about; without one, they count nowhere until the log has the line.

### 6.8 The track keeper and his words

| Link (`q-links-1`) | Made when |
|---|---|
| During | a receipt, Decision or picture falls between a trade's In less 5 minutes and its Out |
| Before | a step, receipt or Decision in the 60 minutes before a trade's In, same market |
| Confirms | an import confirms a said trade (the merge's plan action) |
| Follows | an imported trade opened within 5 minutes after a signal's bar closed, same side |
| About | a line of his names a level, a signal or a time that matches an event or signal that day |
| Shows | a picture's read span covers an event's minute (approx) |
| Same setup | one of his missed setups and a q-spotted setup within 5 minutes, same side |
| Like | a day's chain and its matched days, as of each block's end |
| Day | every item and its trading day |

- His unlink wins and is kept: q never makes that link again. Links he makes are marked as his.
- Every item shows "Linked", grouped by kind. The timeline has a walk: step through the day's items one at
  a time, each opening its links.
- **His words stay his.** q never rewrites, moves or deletes his note text, a line, a caption or an
  entry's words. When q thinks a word, a price or a time is wrong, it offers a change in a card that shows
  it, and he accepts or not. Pictures q files carry q's own caption ("Given to q · …"); q never edits a
  caption he wrote.

## 7. Stats and the "how you trade" profile

### 7.1 Rules for every number (`q-stats-1`, for all of Q and q)

One rule, as the rule-breaks team built it for Q (`q/sample.ts`, `scenarios/holdout.ts`), moved to
`src/shared/q/sample.ts` in stage 2b so the window, main and the worker all use it. No screen sets a
minimum of its own.

- Every count shows its n and what it counts: "9 of 23 matched mornings", "34 confirmed trades".
- **A share** (a percentage) shows only when its group holds 30 or more decided items (`MIN_SAMPLE`),
  and then with its 95% Wilson range: "17 of 31 (55%, range 37–71%)". Below that: the counts and
  "unmeasured" ("not enough yet: 17 of 30"). Decided means won or lost for a trade, the breakevens
  named beside it; target first or stop first for a hypothetical.
- **An average or a median** always shows its n ("median hold 6 min, n = 34"); below 10 items the items
  are listed instead of one number.
- **Comparing two groups** ("better when you wait") needs 30 or more decided in each, the same order on
  the held-out latest 30% of trading days (`heldOutFrom`, the split Q's `scope()` uses), and says how many
  comparisons were looked at. Otherwise: "not enough to compare yet (6 and 4, 30 needed in each)".
- **His results count confirmed trades only** (1.4), in q and in Q's Stats. Said-only trades, trades
  typed with no file and missed setups are listed apart with their own counts, and are in no taken
  figure.
- Hypothetical results never share a figure with real ones and always say "hypothetical". Free-feed
  results say "free feed (unofficial)". Groups never mix shelves, rule versions or sources. "Seen live
  against hindsight" is grouped by the receipt verdict (6.6).
- **Q 0.8.1 under the rule** (the rule-breaks team, stage 0): "You won X of Y (Z%)" in `insights/model.ts`
  (`reportEvidence`), "X% wins on N known outcomes" in `matches/model.ts` (`summary`), `winPct` in
  `behavior/report.ts`, and QWatch's "best historical hour" prompt, which now needs the held-out check.
  Q's comparisons that needed 10 measured trades a group now need 30 (`minimum` = `MIN_SAMPLE`).

### 7.2 "How you trade" (`q-profile-1`)

Rebuilt from scratch after every submission (an import, a note saved with q on, an answer, a check-in, a
missed setup); it is counting, well under a second. It lives in Q → Stats → How you trade. Every line has
its n, says "unmeasured" where 7.1 says so, and opens the items behind it.

| Part | What it counts | From |
|---|---|---|
| What he takes | confirmed trades by setup (his tags), by the chain before the entry ("after a session low taken and back inside: 9 of 31 entries"), side, market, killzone, half hour, weekday | imports, his tags, steps |
| What he skips | his missed setups by kind and by verdict (seen live, hindsight); q's spotted setups he was watching and did not take (his part "watched" or "passed"; "away" is not a skip); pass Decisions | missed entries, Decisions, spotted setups, receipts |
| How he enters and exits | stop and target distance in ticks, R planned and R made, hold time, size, adds, entry after the chain's retrace or before it | imports, his stops and targets, steps |
| Results | for each line above; net, gross and R kept apart | the journal (`indexJournal`) |
| When and how often | trades a day, the time of the first trade, trades after the first loss or win, pace after a loss, size after a loss | imports, Q's `patterns.ts` and `behavior/report.ts` |
| Words and feelings | hesitation, fear, FOMO, revenge and tilt words near his trades; his confidence ratings against results, count by rating (calibration); check-ins | notes and journal pages with q on, the reader's mindset and mistake lists, Q's `ratingOf`, check-ins |
| His rules | each journal rule followed or broken, with results | `JournalConfig.rules`, `planOf` |
| Said and done | said trades confirmed or never confirmed; missed setups seen live or in hindsight | entries, receipts |

Stats come early because they are what he asked for first. Stage 2b builds every part from what stages
0 to 2 keep: the journal, the imports, his tags, Decisions, check-ins, receipts, and the levels taken
before an entry (events, 4). Three things join when their stages land, and until then those lines are
not shown: the chain before an entry and the entry after the retrace (stage 5), the verdicts and q's
spotted setups (stage 7), and words from notes with q on (the line sorter, stage 6).

### 7.3 The market's own counts

Q → Stats → Market: how often each event of 4.4 happened, by session, weekday and month, per market and
source, with n kept days ("London low taken in NY AM: 31 of 84 kept days; swept 19, broke 12").
Hypothetical results of signals and spotted setups by ORACLE version and model, by killzone, side and
source, with every result shown: "Target first 3 · Stop first 5 · Both in one minute 1 · Not filled 2 ·
Still open 0 · Can't score 1 · 12 signals on 4 days · hypothetical, free feed". `PENDING` and
`CANT_SCORE` are counted and shown, never folded into another result.

### 7.4 Calls and lessons

- **Calls** (`q-calls-1`): a line of his that reads as a plan naming a side or a level ("if the London
  low goes, long back to the Asia high") is a call: written when its receipt says; its trigger (the level
  after if, when, on, after a sweep of) and its target (the level after to, back to, target, draw). After
  the day: triggered (its trigger was taken after it was written and before 4:00 PM), not triggered, or
  unclear (no trigger read). A hypothetical result only when the words give numbers; otherwise
  "unmeasured". Ledger: "calls 14, triggered 6, measured 0".
- **Lessons** (`q-lessons-1`): lesson lines ("next time", "rule", "never", "wait for") go into one book.
  Two lessons are the same when they share two or more content words and at least 60% of their content
  words (stop words out, simple plural and tense endings off). Each shows on how many days he wrote it:
  "written on 6 days".

### 7.5 Recommendations (stage 11, gated)

A recommendation shows only when its evidence passes the comparison rule of 7.1 over at least 20 trading
days of learning plus the held-out days. Each cites its counts, n and days, and says how sure it is in
words. Kinds: a morning plan (his rules and his own best-measured conditions); lines after his own loss
limit or a tilt pattern (an amber strip line that stays until he dismisses it: insistent, never blocking,
never about orders); a weekly review; "do more of" and "stop doing". He rates each (helped, didn't help,
wrong). The ratings are kept and counted and shown with each kind ("you rated these helpful 5 of 7
times"); a kind he rated "didn't help" or "wrong" more often than "helped", over 10 ratings, stops showing
until he turns it back on (Settings lists it, as the sorter's stopped rules are). That is how q learns
which help; it never changes a trading rule by itself. q never places, changes or cancels an order.

## 8. Ask about history (early)

### 8.1 Routing in Q's chat

Q's router (`coach.ts` `send()`) keeps its order: Decision words, then log and follow-up, then remember,
then questions. Among questions, a new **market lane** (`src/shared/q/ask/*`) runs first when the
question names a level of `q-ask-1` (8.2), or an event word together with a market word (a level, a
session, a timeframe, price, the market, MES or MNQ). "Did I break my rules?", "my trade held up" and "how
many trades have I taken" name no market word and stay Q's. A question about his trades that also
names an event ("my trades after a London low sweep") goes to the market lane, which filters his confirmed
trades by the steps known before each fill. Anything else goes on to Q's answers as before (trade review,
timed stats, research, patterns, What if, lessons), then the local model if he set one up. Q's routing
tests stay green.

### 8.2 What it understands (`q-ask-1`)

Fixed fields, matched word by word. The words are the app's own lexicons (the reader's levels and setups,
`timeFilters.ts` for Chicago times), plus the names in 9.6. Words it did not use are shown, never guessed:
"q didn't use: 'nasty', 'kinda'".

| Field | Words like | Values |
|---|---|---|
| Level | PDH, PDL, RTH PDH, Asia high, London low, NY AM high, PWH, opening range, equal highs, EQH ×3, 1H swing | the level keys of 4.3 |
| Event | taken, swept, broke, back above, back below, strong candle, displacement, gap, FVG, retraced, held, closed through, shift, MSS, BOS, CHoCH, turned | the kinds of 4.4 |
| Side | up, down, bullish, bearish, high, low, buy-side, sell-side | up, down |
| Timeframe | 1m, 5m, 15m, 1H, 4H | |
| When | Asia, London, NY AM, NY PM, silver bullet, before 9, between 8:30 and 10 (Chicago), Monday, this week, this month, last 30 days, since Nov 2, a date | windows and day spans |
| Market | MES, MNQ | |
| Context | 4H up, 1H down, news day, CPI day | the context of 5.2 |
| His part | I traded, I passed, I watched, I was away; my trades won or lost | 5.5 |
| Then | then what, what happened next, reversed, ran | `q-follow-1` |
| Like now | a morning like this, have we seen this, like today | the search of section 5, as of now or the cursor |

### 8.3 Answers

- Every answer repeats its filter in plain words, gives the count with the n searched, lists the matching
  days with their times (each opens the day's timeline at that minute, with his pictures of that hour),
  and gives "what happened next" counts when asked. Never a percentage below 7.1's rule, never odds.
- A made-up example: "how often was the London low swept in NY AM this month" → "London low swept
  between 7:30 AM and 12:30 PM, MES, Dec 1 to Dec 15 (11 trading days kept): 4 days: Tue Dec 1 8:45, Thu
  Dec 3 9:12, Mon Dec 7 8:51, Fri Dec 11 10:02. Taken and broke: 2 days. Not taken: 5 days."
- "Reversed" means, after a take, 30 ticks back through the level within 60 minutes before 30 ticks
  further beyond it (`q-follow-1`).
- "Have we seen this before?" runs section 5's search as of now (live) or as of the open day's cursor.
- An answer only ever uses facts known by the moment it is about; a question about today never sees a
  bar after the newest kept or live one.
- **Tests**: every field; words not understood shown; counts equal a direct count over synthetic event
  logs; his-trades joins use only steps known before each fill; Q's eight routing tests and its timed
  stats unchanged; "did I break my rules", "how many trades have I taken this week" and "my trade held
  up" still reach Q's own answers.

## 9. What he sees

### 9.1 The q strip

- **One line** (24 px) across the top of the app window, under the tabs, on every tab. It shows during
  market hours while "q strip during the session" is on (the default), inside his killzones (the default)
  or through all market hours (a setting), and at any market hour while a notice below waits to be
  dismissed (a loss-streak "pause" at 10:40 AM, between killzones, still shows). Otherwise it is not
  there.
- It never takes focus, never makes a sound, never speaks, never covers anything (it pushes the page down
  24 px), never blinks, and changes at most once a minute with a short fade. It never suggests a side to
  take or a setup, and never shows an outcome count or a result: only what the market did and what he did.
- **Its parts**: a dot (feed fresh, late or off); "as of 8:52 (free feed, 12 min behind your chart)"; the
  chain in plain words (its latest steps, as many as fit the line); "23 earlier mornings like this (of
  84) · you traded 9"; "more", which opens Today. Before a trigger: "no liquidity taken yet this
  session". With only the trigger: "too early to compare". With no feed: "no live bars (the feed did not
  answer at 8:41)".
- **Q's notices move here in market hours**: QWatch's loss-streak "pause", the trade-count limit, a
  high-impact release within 15 minutes, and the best-hour line (only when 7.1 allows it). LabWatch's
  "new order export in Downloads" makes no notice while the market is open: its line on Q's Log home and
  the Trades strip is enough (2.1). The loss-streak and trade-limit lines are amber and stay until he
  dismisses them; with "Insist on my own limits" on (off by default), they use the daily banner instead.
  Outside market hours, and whenever he has switched the strip off, Q's notices stay toasts, as in Q
  0.8.1. The 8:30 AM daily banner is not q's and does not change.
- **After the roll**: "q · 4 questions about today · answer" until he answers or dismisses it.
- The window can be kept on top and see-through over the chart, as today, so the strip sits in his view
  without a window of its own.

### 9.2 Today and Days

Two new screens in the Q tab, beside Log, Stats, Lab and Learn.

- **Today**: the timeline so far (1.5), the chain, the search in full (section 5: the count, his part,
  what came next, his results, the closest examples), today's said trades, Decisions and captures, and
  "compare at": a slider that reruns the search at any earlier minute of today, as of that minute. It also
  carries "Give q a file".
- **Days**: a calendar of kept days; any day opens the same view with a time cursor, and the day file
  below it. A picture on the timeline opens a flip-through of the day's pictures in order, with his trades
  and signals drawn on the ones read for sure.
- **The day file** (one per trading day; built at the roll; rebuilt when its inputs change; never edited
  by hand; today has none before its roll). Every fact links to its source.

| Part | Holds |
|---|---|
| Bars | the source and contract per market, minutes held, holes |
| Calendar | weekday, holiday or early close, roll week, the day's high-impact US releases (copied from the News calendar) |
| Sessions | each killzone's high, low and range, and when each was made |
| Levels taken | every named level and pool: taken or not, swept or broke, when, how far, when back inside, ORACLE's own line about it |
| Structure | by timeframe (1m, 5m, 15m, 1H, 4H): each BOS, CHoCH and MSS with its time; the 1H and 4H trend through the day; the flips: at each 1-minute turn, when the 5m, 15m and 1H turned the same way and how many points later ("the 15m turned 42 min and 18.50 points later; the 1H not by the close") |
| Zones | gaps and blocks formed, retraced, half filled, filled, held, closed through; the opening gaps; strong candles |
| Context | the opens, the day's range against the usual one, MES against MNQ (the levels one took and the other did not), which killzones he watched |
| Chains | each block's chain and its matches as of the block's end |
| His day | confirmed trades with their context, said trades, Decisions, captures, lines and pictures from notes with q on |
| Missed setups | his and q's spotted, each with its verdict and hypothetical result |
| Signals | each ORACLE line, its hypothetical result, his part |
| Calls and lessons | 7.4 |
| Recap | a few plain sentences built from the facts above, each linking to them |

### 9.3 The 5 PM roll, the quiet window and the questions

**The quiet window**, defined once here: Monday to Thursday from 4:00 to 7:00 PM Chicago (the daily break
and the evening open, before the Asia killzone); from Friday 4:00 PM to Sunday 7:00 PM; and all day on a
market holiday (from the early close on an early-close day). Heavy work runs only in it, or when he
presses "Read now": reading pictures, rebuilding many days, the backfill past its first 12 requests, the
weekly exchange. The 5 PM roll falls inside it.

**The roll** (`src/main/q/roll.ts`, scheduled like the daily banner): 5:00 PM Chicago, Sunday to Friday,
and after start-up or wake for every roll missed in the last 29 days. Each step stands alone; one failing
leaves the rest. Sunday's roll files the weekend's items, which belong to Friday.

1. Keep the day's bars (3.3) and catch up.
2. Run the detector over the day from its checkpoint; build steps; file the day file.
3. Read the notes and journal pages with q on, edited since the last roll: lines become items, superseded
   line receipts are marked.
4. Read the pictures not read yet, in the chart-reader worker (only inside the quiet window, or on Read
   now; a catch-up outside it holds this step and the questions until the next roll).
5. Sort lines and pictures; make links and trade contexts; spotted setups, hypothetical results, verdicts.
6. Rebuild the profile.
7. Make the day's questions.
8. Tell the window. At Sunday's roll, once the weekend's items are filed under Friday, write the weekly
   exchange for the week just ended (11).

An import or an answer re-files its own past days at once (light work, his own action); any new
questions still wait for the next roll.

**The line sorter** (`q-sort-1`, line part), for lines in notes and journal pages with q on. Who the line
is about comes first: ORACLE, "signal", "armed" or a model letter with a side is signal talk; "I" with
took, entered, filled, stopped and a price or size is trade talk (a badge only: on file, said only,
signal, not taken; a line never makes an entry); someone else (a mentor, a chat, "ICT says") is study.
Then the words: not-taken words (the journal's reader) give missed; if, looking for, bias give idea (a
call when it names a level, 7.4); swept, tapped, broke with a level give seen; a feeling gives
reflection; next time, rule give lesson; no market word gives not market. Then where and when: a study
note or a video window, or written outside market hours, is never seen live. His own first word (`saw:`,
`idea:`, `missed:`, `lesson:`, `study:`) always wins. Confidence words: certain (how it was made, his
label, his answer), sure (two rules agree), likely (one rule, or a learned rule), unsure. Each answer of
his makes a learned rule from the strongest single fact of the item (his first-word label, a note tag,
the window kind, the look, the start of a file name, the caption's symbol), applied at likely; a rule
overridden twice, and more often than it fired, switches itself off and is listed as "q stopped using
this". "q's guess matched yours 37 of 40 times" (a share only from 30 checked).

**The questions** are made only at the roll and never pop up: Today, the day file and the calendar show
that they wait, and he answers when he likes. As many as it takes to keep the counts right, and only things
q could not decide whose answer changes a count.

| Question | Asked when | Answers |
|---|---|---|
| A said trade no import confirmed | after the day's copier import arrived without it, or three trading days later with no import | Link one of the day's trades · It was a setup I didn't take · Keep it as said only · It wasn't a trade |
| "I'm in" or "I'm out" with no fill | the day's import has no fill within its window | Link a fill · It was on sim or replay · It wasn't a trade |
| A regret with no trade open (6.4) | always | A setup I saw and didn't take · Just a thought |
| A picture q is unsure about | it belongs to a moment, a missed setup or a matched chain, or is the only sign he watched a killzone | Live · Look-back · Not my chart · Not a chart |
| A pane whose timeframe q could not read | the picture matters as above | 1m · 5m · 15m · 1H · 4H · other |
| A line q is unsure about | its two best kinds include missed, idea, signal talk or trade talk | Seen · Plan · Missed · Signal · My trade · Study · Not market |

- Questions about files (a clock, a market, a contract) are asked on the intake card at once, never at
  5 PM. A missed setup's kind is never asked.
- A card shows the item with its time, q's guess and the reason, one button per answer (keys 1 to 7), S to
  skip, Esc to leave. A skipped card stays on its day; an item never answered stays out of the counts. The
  roll shows its own day's cards and one line: "12 older questions are waiting".

### 9.4 Trades: the day page, the trade page, the calendar

- **The day page** gains one block under the trades, only when it holds something: the day's chains in
  one line each, "2 signals · 1 missed · 4 questions", and "Open in q" (Days, that day). The full day
  file lives in q, not twice. The day's chart (IMPORT.md 5.2) gains missed setups as dashed boxes (M1,
  M2) and signals as a small mark with the model letter, with one switch to hide them.
- **The trade page** gains "q's notes on this trade", read-only: the chain before the fill (steps known
  before it), during it (captures between In and Out; "before" for the 5 minutes ahead of the In), with
  ORACLE B LONG "filled 1 min 40 s later, 1.25 points worse" or "own idea", the matched mornings as of the
  fill (count and link), and q's tags with "Add to my tags". Q's trade hub (Add context with Q, Similar
  setups, Review with Q, check-in, bookmarks, videos, replay coverage) stays. A line that reads as missed
  never lands on a trade. The trade's bar facts: the best and worst price while it was held and the price
  15 and 60 minutes after the exit, flagged when the entry or exit minute holds the extreme (the order
  inside that minute is unknown). They are facts for that trade only, never scored or averaged.
- **The calendar**: under a day's money, in small type, only when there is something: "2 signals · 1
  missed". A small dot when questions wait. No colour, no tint.

### 9.5 The missed key

**Ctrl+Alt+M, Missed setup** (hotkey id `missed`, changeable in Settings like the others; the Windows
native check then expects ten hotkeys). Pressing it:

1. takes the chart snapshot as Ctrl+Alt+S does, into the session log, captioned
   `9:31:04 · MES1! 5,012.25 · missed`;
2. saves a missed entry on the day at once: the picture (role Entry), the minute, the market from the
   caption, `missed: true`; and writes the `missed-key` receipt;
3. opens a slim strip at the top of the notes, as the quick note does: "What did you see?" and three
   toggles, Passed · Too late · Wanted it (1, 2, 3).

Enter adds his words to the entry and to the picture's caption; Esc leaves it picture only. Either way the
keyboard goes back to where it was, and one toast says "Missed setup saved · Undo" (his own key press, so
not a pop-up of q's). It is never a trade: no money, no result, no legs.

### 9.6 Plain words

| Inside | He reads |
|---|---|
| `taken` | London low taken |
| `back-inside` | back above the London low |
| `swept`, `broke` | swept (a candle of its judging timeframe closed back inside: the 15-minute for named levels); broke (none did in time) |
| `displacement` | strong candle up |
| `gap`, `gap-retraced`, `gap-held`, `gap-closed-through` | gap up (FVG); came back into the gap; the gap held; closed through the gap |
| `mss`, `break` BOS, `break` CHoCH | shift up (MSS); broke structure up (BOS); turned up (CHoCH) |
| `trend` | 4H trend now up (ORACLE's direction rule); 1H trend now down |
| `isSaidOnly` | Said only · counts once your Tradesyncer import confirms the fill |
| typed with no import | Typed, no file yet |
| `TARGET`, `STOP` | Target first, Stop first (always with "hypothetical") |
| `AMBIGUOUS_SAME_BAR` | Both in one minute: can't tell which came first |
| `NOT_FILLED` | Not filled ("touched, not through" when so) |
| `OPEN` | Still open at the close |
| `PENDING` | Waiting for the day's bars |
| `CANT_SCORE` | Can't score: and the reason |
| source `free`, `tv`, `csv` | free feed (unofficial); your chart's bars; your file |
| numbers read off a picture | approx |
| verdict `live` | Seen live: written before the move |
| verdict `hindsight` | Hindsight: written after the move |
| verdict `cant-tell` | Can't tell: and the reason |
| confidence | Certain, Sure, Likely, Unsure |
| closeness | very close, close, alike |
| no share yet | unmeasured (not enough yet: n of 30) |

Short sentences, his own ICT words, no "you should", no "cost you", no grades.

### 9.7 Settings

A **q** section: q strip during the session (on; in killzones or all market hours); keep each day's bars
from the free feed (on); note the window kind at hotkeys (on); questions at 5 PM (on); insist on my own
limits (off); the weekly exchange's folder and options (11); the learned rules with what made each, how
often it fired and was overridden, a switch and a delete; Data (kept days per contract with source and
holes, each import with its Undo, "Read now", "Rebuild", Q's old browser copies with their size). Each
switch only hides or stops what it names; none changes a stored fact or a number.

## 10. Storage, migration and validation

### 10.1 Where everything lives

| Store | In Q 0.8.1 | After this design |
|---|---|---|
| Notes, trades, pictures, pins, settings | `notes.db` schema 2, attachments folder | unchanged; schema 3 adds q's tables (10.2) |
| q's new records: receipts, bars, imports, signals, links, questions, the strip's log | — | `notes.db`, from stage 1 |
| Derived: events, steps, checkpoints, items, day files, the profile | — | `notes.db`, rebuilt, never backed up |
| `tn.q.coach.1` (memory facts, 400 chat lines, prefs, reminders) | localStorage | stage 8: `q_memory`, `q_chat` (no cap), the settings row `q-prefs` |
| `tn.q.behavior.1` (check-ins) | localStorage | stage 8: `q_checkins` |
| `tn.q.study.v2` (study notes) | localStorage | stage 8: `q_memory`, kind study |
| Recorder, replay, voice and notice settings (`tn.q.recorder.1`, `tn.q.replay.queue`, `tn.q.replay.preview-on-open`, `tn.q.voiceOnOpen`, `q.speech.v1`, `tn.q.watch.1`) | localStorage | stage 8: the settings row `q-prefs` |
| `trading-notes.research.1`: price sets, the active set | IndexedDB | stage 1: one-minute sets copied into `q_bars` as `csv`; stage 8: every set into `q_lab_sets`, the active choice into `q-prefs` |
| `trading-notes.research.1`: Decisions and their frames | IndexedDB | stage 8: `q_moments`; frames become attachments (files with SHA-256), which also keeps them alive in the attachment store |
| `trading-notes.q-visual.1` (picture descriptors) | IndexedDB | stays: a cache, rebuilt when missing |
| `q-provider.json` | profile folder | stays (Contract D reads it; Contract B copies it) |
| `Q Replays/` and `q-replay-location.json` | profile folder or his chosen folder | stay; never touched by an upgrade |
| `trade-videos.sqlite` | profile folder | stays; its link rows also travel in backups (10.3) |
| Bundled dictation | app resources | unchanged |

Renderer storage survives app updates because the window loads from `file://` with the same app
identity. The upgrade tests (10.6) prove it for 0.8.1's stores.

### 10.2 Schema 3

New tables only; no existing table, column, index or row changes. Prices and distances are integers in
hundredths of a point; moments are milliseconds UTC; trading days are `YYYY-MM-DD` by `q-day-1`. Every
table is made in stage 1, even when a later stage fills it; a later change of shape is a schema 4
migration (`ALTER TABLE ... ADD COLUMN`).

```sql
-- Proof of when (6.6). Rows are added, never rewritten, with two exceptions: a purge, or the q switch
-- turned off, deletes the owner's line receipts and empties its others down to kind, time, owner and
-- picture id; and a line receipt may be marked superseded.
CREATE TABLE q_receipts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,              -- quick-note | snapshot | missed-key | box | said | moment | given | line
  at INTEGER NOT NULL,             -- main process clock
  day TEXT NOT NULL,
  owner_kind TEXT,                 -- note | entry | moment | import
  owner_id TEXT,
  attachment_id TEXT,
  text TEXT,                       -- as captured; never for line receipts or into an off note; NULL once purged or switched off
  text_hash TEXT,                  -- HMAC-SHA-256 of the words; NULL for a capture into an off note
  hash_key TEXT,                   -- the id of the key that made it (QConfig keeps every key by id)
  symbol TEXT,                     -- from the TradingView window title at that moment
  price INTEGER,
  window TEXT,                     -- chart | video | chat | other | NULL; never the title
  superseded INTEGER NOT NULL DEFAULT 0,
  meta_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX q_receipts_day ON q_receipts(day, at);
CREATE INDEX q_receipts_owner ON q_receipts(owner_kind, owner_id);
CREATE UNIQUE INDEX q_receipts_line ON q_receipts(owner_kind, owner_id, text_hash) WHERE kind = 'line';

-- Kept bars (3): one contract, trading day, source and step.
CREATE TABLE q_bars (
  contract TEXT NOT NULL,          -- dated only: MESZ26, MNQH27
  day TEXT NOT NULL,
  source TEXT NOT NULL,            -- free | tv | csv
  step_sec INTEGER NOT NULL,       -- 60
  root TEXT NOT NULL,              -- MES | MNQ
  bars_json TEXT NOT NULL,         -- [[t, o, h, l, c, v|null], ...], t = the bar's opening minute
  minutes INTEGER NOT NULL,
  holes_json TEXT NOT NULL,        -- [[from, to], ...] missing minutes in market hours
  first_at INTEGER,
  last_at INTEGER,
  complete INTEGER NOT NULL DEFAULT 0,
  origins_json TEXT NOT NULL,      -- every fetch and import that wrote it
  sha256 TEXT NOT NULL,            -- of bars_json
  PRIMARY KEY (contract, day, source, step_sec)
);

-- Every file given to q (2.4): dedupe, the card's words, Undo.
CREATE TABLE q_imports (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL,
  kind TEXT NOT NULL,              -- picture | chart-data | csv-bars | oracle-alerts | copier | text | unknown-trades
  file_name TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  given_at INTEGER NOT NULL,
  rows INTEGER NOT NULL DEFAULT 0,
  added INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL DEFAULT 0,
  zone TEXT,                       -- the clock its times were read on
  contract TEXT,
  columns_json TEXT NOT NULL DEFAULT '[]',   -- the header as found and what each column was used for
  warnings_json TEXT NOT NULL DEFAULT '[]',
  replaced_json TEXT,              -- bars it replaced, for an exact Undo
  header TEXT,                     -- an unknown trades file: its header line only
  undone_at INTEGER
);
CREATE UNIQUE INDEX q_imports_sha ON q_imports(sha256) WHERE undone_at IS NULL;

-- ORACLE's alert-log lines (2.8). A line in several downloads is one row.
CREATE TABLE q_signals (
  id TEXT PRIMARY KEY,             -- hash of version, status, body and logged second
  import_ids_json TEXT NOT NULL,   -- every import that held it
  day TEXT NOT NULL,
  logged_at INTEGER NOT NULL,
  bar_at INTEGER,
  status TEXT NOT NULL,            -- confirmed | armed | cancelled | held-back | level | profile | other
  version TEXT, ticker TEXT, tf TEXT, model TEXT, side TEXT,
  entry INTEGER, stop INTEGER, target INTEGER, target_name TEXT,
  r100 INTEGER,                    -- ORACLE's R as written, x100
  contracts INTEGER,
  no_trade TEXT,
  extra_json TEXT NOT NULL DEFAULT '[]',
  levels_json TEXT,
  raw TEXT NOT NULL,
  parse TEXT NOT NULL              -- full | partial | raw
);
CREATE INDEX q_signals_day ON q_signals(day, logged_at);

-- Links (6.8): q's are rebuilt; his, and his unlinks, are kept.
CREATE TABLE q_links (
  id TEXT PRIMARY KEY,
  a_kind TEXT NOT NULL, a_id TEXT NOT NULL,
  b_kind TEXT NOT NULL, b_id TEXT NOT NULL,
  why TEXT NOT NULL,
  by TEXT NOT NULL,                -- q | him
  removed_at INTEGER,              -- his unlink: q never makes it again
  rules TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX q_links_a ON q_links(a_kind, a_id);
CREATE INDEX q_links_b ON q_links(b_kind, b_id);

-- The 5 PM questions (9.3). Answered rows are his; unanswered ones are remade at the roll.
CREATE TABLE q_questions (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  ask TEXT NOT NULL,
  subject_json TEXT NOT NULL,      -- the item, and the text hash or attachment id the answer is tied to
  options_json TEXT NOT NULL,
  guess TEXT,
  reason TEXT,
  made_at INTEGER NOT NULL,
  answer TEXT,
  answered_at INTEGER,
  skipped INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX q_questions_open ON q_questions(day) WHERE answer IS NULL AND skipped = 0;

-- What the strip showed (5.7).
CREATE TABLE q_strip_log (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  root TEXT NOT NULL,
  as_of INTEGER NOT NULL,
  text TEXT NOT NULL,
  data_json TEXT NOT NULL          -- the chain, the count, the closest ids
);

-- Derived: rebuilt from the tables above, the notes, the journal and the rules. Never backed up.
CREATE TABLE q_events (contract TEXT NOT NULL, day TEXT NOT NULL, rules TEXT NOT NULL,
  events_json TEXT NOT NULL, sha256 TEXT NOT NULL, built_at INTEGER NOT NULL,
  PRIMARY KEY (contract, day, rules));
CREATE TABLE q_steps (contract TEXT NOT NULL, day TEXT NOT NULL, rules TEXT NOT NULL, idx INTEGER NOT NULL,
  block TEXT NOT NULL, step TEXT NOT NULL, exact TEXT NOT NULL, family TEXT NOT NULL, side TEXT,
  at INTEGER NOT NULL, known_at INTEGER NOT NULL, event_id TEXT NOT NULL,
  PRIMARY KEY (contract, day, rules, idx));
CREATE INDEX q_steps_find ON q_steps(rules, step, family, side);
CREATE TABLE q_state (contract TEXT NOT NULL, day TEXT NOT NULL, rules TEXT NOT NULL,
  state_json TEXT NOT NULL, PRIMARY KEY (contract, day, rules));
CREATE TABLE q_items (id TEXT PRIMARY KEY, day TEXT NOT NULL, at INTEGER, at_basis TEXT NOT NULL,
  owner_kind TEXT NOT NULL, owner_id TEXT NOT NULL, attachment_id TEXT, text TEXT,
  kind TEXT NOT NULL, subkind TEXT, about TEXT, timing TEXT NOT NULL, confidence REAL NOT NULL,
  decided_by TEXT NOT NULL, rule_id TEXT, reasons_json TEXT NOT NULL, reading_json TEXT NOT NULL,
  sorter TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX q_items_owner ON q_items(owner_kind, owner_id);
CREATE TABLE q_days (day TEXT PRIMARY KEY, filed_at INTEGER, file_json TEXT, inputs_sha256 TEXT,
  rules TEXT NOT NULL, dirty INTEGER NOT NULL DEFAULT 1);
CREATE TABLE q_profile (key TEXT PRIMARY KEY, built_at INTEGER NOT NULL, json TEXT NOT NULL);

-- Q 0.8.1's browser stores, filled by the move of stage 8 (10.5).
CREATE TABLE q_moments (id TEXT PRIMARY KEY, kind TEXT NOT NULL, at INTEGER NOT NULL, written_at INTEGER,
  text TEXT NOT NULL, symbol TEXT, direction TEXT, entry_id TEXT, grp TEXT,
  manual INTEGER NOT NULL DEFAULT 0, auto INTEGER NOT NULL DEFAULT 0,
  frame_attachment_id TEXT, image_at INTEGER, extra_json TEXT NOT NULL DEFAULT '{}');
CREATE TABLE q_memory (id TEXT PRIMARY KEY, kind TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL,
  extra_json TEXT NOT NULL DEFAULT '{}');
CREATE TABLE q_chat (id TEXT PRIMARY KEY, thread TEXT, at INTEGER NOT NULL, role TEXT NOT NULL,
  text TEXT NOT NULL, extra_json TEXT NOT NULL DEFAULT '{}');
CREATE TABLE q_checkins (key TEXT PRIMARY KEY, kind TEXT NOT NULL, at INTEGER NOT NULL, json TEXT NOT NULL);
CREATE TABLE q_lab_sets (id TEXT PRIMARY KEY, name TEXT NOT NULL, symbol TEXT NOT NULL,
  step_ms INTEGER NOT NULL, first INTEGER, last INTEGER, count INTEGER NOT NULL, gaps INTEGER,
  saved_at INTEGER NOT NULL, bars_json TEXT NOT NULL);
```

- `NotesDb` gains a public `statement(sql)` (its cached prepare), so `QStore` shares its connection and
  transactions. `clearCollection()` also empties q's tables (used by Replace).
- Two settings rows, as the journal's config: `q` holds `QConfig` (learned rules, his looks, his chart's
  delay, the clocks of his alert log and chart data, the hash keys by id, the agreement count), and
  `q-prefs` holds Q's moved preferences (stage 8).
- New optional journal fields need no migration (they live in `data_json`): `EntryData.missedKind` and
  `EntryData.q` (2.7), kept by `sanitize.ts` like their neighbours; an entry of before comes out exactly
  as it went in.

### 10.3 Backups (format 3)

- `BACKUP_FORMAT_VERSION` 2 to 3. `data.json` gains `q: { receipts, imports, signals, links (his links
  and his unlinks), questions (answered only), stripLog, config, prefs, moments, memory, chat, checkins,
  labSets, videoLinks }`. Bars travel as their own entries,
  `q/bars/<contract>_<day>_<source>_<step>.json`, each listed in the manifest with its SHA-256 and checked
  on import, as pictures are; a bar file that fails its check is skipped and counted in the preview's
  warnings. Decision frames travel as pictures.
- **Before stage 8**, every backup also carries `q.browser`: a JSON copy of Q's browser stores (every
  `tn.q.*` localStorage key and the `trading-notes.research.1` records), exported by the window at backup
  time, with the Decisions' frames as pictures. Restore writes them back (Merge: by id, what is here
  wins; Replace: as in the file). So nothing of Q waits for stage 8 to be backed up. After stage 8 the
  tables carry it instead.
- **Derived tables are not in a backup.** After a restore q rebuilds them in the quiet window (or at once
  on "Rebuild"); Today and Days say "rebuilding" until it ends. A test checks the rebuild equals the
  original, byte for byte.
- **Merge**, table by table, what is here always wins: rows with a new id are added, others skipped; bars
  are united by minute, the minute here winning; QConfig's rules, looks and hash keys are united by id
  (so line receipts from another install still match their lines); note, entry and picture ids inside q's
  rows are remapped through the import's own maps.
- **Replace** restores exactly what the file holds: q's tables are emptied with the rest
  (`clearCollection`) and refilled. A file without a q part (format 1 or 2) leaves q's own records empty,
  and the preview says so: "This backup was made before q kept its records. Replace leaves q's receipts,
  bars, signals and answers empty; Merge keeps them." The safety backup written before every Replace is
  format 3 and holds q, so nothing is lost.
- The preview adds "q: N days of bars, N signals, N receipts" when the file has a q part.
- Video files and replay segments are never in a backup (too large): the README says to copy those
  folders separately, as Q's docs say today.

### 10.4 Trash, purge and the q switch

- q never keeps a picture alive, except a Decision's frame after stage 8 (it is that Decision's picture).
  A picture that is gone leaves its facts with "picture deleted".
- Moving a note or entry to the Trash keeps what q made from it, so a restore brings it back, but leaves
  it out of every count, search and match while it is there (`qNotes`, `isCounted`); its days are marked
  dirty. Purging it for good, in the same transaction: its items and q's links to it are deleted, its
  line receipts are deleted, its other receipts are emptied down to kind, time, owner and picture id, and
  its days are marked dirty.
- Switching a note or journal page off, in one transaction: the same as a purge for q (items, links and
  line receipts deleted; other receipts emptied down to kind, time, owner and picture id), and its days
  are marked dirty. Switching it on: read at the next roll with its original times (2.7).

### 10.5 Upgrade order

1. **The safety copy** (Contract B): on the first launch of a new version, before anything writes.
2. **The schema**: `NotesDb.migrate` writes its own `notes-schema-v2-<time>.db` copy, then
   `MIGRATIONS[2]` makes every q table in one transaction with the version bump. An older app then
   refuses the file with its existing message (`SchemaTooNewError`); the copies are the way back.
3. **Stage 1's first start**: the Lab's one-minute sets are copied into `q_bars` (IndexedDB untouched),
   and the 30-day backfill begins.
4. **Stage 8's move**, once: the window reads Q's browser stores and sends them to main; main writes them
   into the tables in one transaction and checks the counts and the SHA-256 of every record's canonical
   JSON against what was sent; only then does the window write the marker `tn.q.moved.1 = { at, version,
   counts, sha }`, and from then on Q reads and writes the tables. The browser copies stay untouched:
   Settings → Data shows their size with "Remove", which asks first; nothing removes them by itself. A
   move interrupted before the marker is started again from nothing at the next start (it empties the
   moved tables in the same transaction).

### 10.6 Validation before replacing the installed app

He runs the 0.8.1 preview and will be on 0.9.0 (stage 0f) when stage 1 ships, so a 0.9.0 profile is
tested first, then 0.8.1, then 0.6.x. Seeded profiles hold made-up data only.

- **P0, a 0.9.0 profile**: P1's contents as 0.9.0 writes them, plus said-only entries, notes with
  `extra.q` set both ways, `last-run-version.json` and an upgrade copy already in `library\backups\`.
- **P1, a 0.8.1 profile**: `notes.db` schema 2 with notes (session logs, a trading-day note, a lecture
  note), trades (imported and typed), pictures, pins and settings; Local Storage with every `tn.q.*` key;
  IndexedDB `trading-notes.research.1` with two price sets, 12 Decisions and 5 frames;
  `trading-notes.q-visual.1`; `q-provider.json` naming the cloud provider with a made-up encrypted blob;
  `Q Replays/` with 3 small segments and its marker; `trade-videos.sqlite` with 2 links.
- **P2, a 0.6.1 profile**: `notes.db` schema 2, pictures, settings; no Q stores.
- For each, the new build opens it, and desktop tests check: the safety copy and its manifest exist;
  schema 3; every note, entry, picture, pin and setting is identical (canonical hashes); Q shows the
  same memory, chat, check-ins, Decisions with frames and price sets; the replay library lists the 3
  segments; the video links resolve; `q-provider.json` is unchanged on disk and read as Built-in; a
  second launch changes nothing.
- After stage 8: counts and hashes equal; the browser stores untouched; the marker present; a kill during
  the move and a restart give the same result.
- Backups: a format 3 round trip of every q table and bar file; a format 2 file into the new app (Merge
  and Replace, with the warning); a damaged bar file skipped with a warning; a restore's rebuild equals
  the original.
- **The off-note test** (Contract A): a note that is off has none of its words, pictures or line hashes
  in any q table or in the q part of a backup, and its capture receipts hold only kind, time, owner and
  picture id; switching it off after it was on removes the rest. The one exception is what he copied into
  Q's Memory himself, which is his own act (2.7).
- Downgrade: the 0.9.0 and 0.8.1 builds refuse the schema 3 file with their existing message; the
  restore path (10.7) gives back a profile they open, with everything from before the upgrade.
- These run on the build machine before any release. Nothing replaces his installed app without his OK.

### 10.7 Restore and going back a version

- **In the app** (the upgrade team's): Settings → "Copies made by updates" lists Contract B's copies.
  A restore he asks for is done at the next start, before the database opens: the copy is checked file
  by file, what is there now is copied aside first (a before-restore copy, so the restore itself can be
  undone), and only then are the copy's files swapped in, each step written down so a start cut short
  by a crash finishes or undoes it. Pictures stay where they are: they are written once and never
  changed in place.
- **By hand**, when the app cannot start: each copy is a folder
  `%APPDATA%\Trading Notes\library\backups\upgrade-<from>-to-<to>-<time>\`, laid out as in the
  profile, with `manifest.json` (every file with its size and SHA-256) and `READ ME.txt`, which says
  how to put it back: quit Trading Notes from the tray, set the live files aside, copy the saved ones
  into their places, start the app.
- **Going back a version**: restore the copy made when upgrading from it, then run that version's
  installer (same app identity). An older version refuses a schema 3 `notes.db` with its existing message,
  so nothing is ever half read. Two limits, said plainly in the README: what he wrote after that upgrade
  is not in the copy, and a backup made by the newer version is format 3, which the older one refuses, so
  going back suits the first days after an update; and only the last 3 upgrade copies are kept, so only
  the last three versions can be gone back to this way.
- Replay videos are never in a copy; they stay in their folder, untouched by any upgrade or restore.
- The README gains "Going back a version" with these steps.

## 11. The weekly exchange (Claude in a session)

Claude keeps no memory between sessions. The learning lives in files that every session reads first: the
record, the profile, the decision log, the case file. The exchange is how q's side reaches them.

- **When**: written by Sunday's 5 PM roll (in the quiet window), which closes the week: it has filed the
  weekend's notes under Friday, so his weekend review is in the bundle of the week it is about. Also on
  demand ("Make a bundle now" in Settings → q, for any span; "Everything" exports every kept day: the
  export of everything).
- **Where**: one folder he chooses, `Documents\q-exchange\` by default, one subfolder per week
  (`week-ending-2026-12-04\`). Nothing is pushed anywhere. He brings it to a session by dropping it in, or
  lets a session attach the folder through Remote Control, approving each attach.
- **Only material q may read**: notes and journal pages with q on; nothing from a note that is off.

| File | Holds |
|---|---|
| `README.md` | what each file is, and the rules a reader must keep: counts with n, as-of, hypothetical apart, free feed unofficial, said only and missed setups never trades |
| `digest.md` | the week in plain words: each day's chains and their matches, confirmed trades, said-only trades, missed setups with verdicts and hypothetical results, signals with results and his part, questions answered, profile changes, rules followed and broken |
| `days/<day>.json` | the day files |
| `events/<contract>_<day>.json` | the events |
| `bars/<contract>_<day>_<source>.csv` | the week's kept bars (his own folder; marked "free feed (unofficial)" where so) |
| `trades.csv`, `trades.json` | confirmed trades with their context; a money-free option keeps points and R only |
| `said-only.json`, `missed.csv`, `missed.json` | said trades and missed setups, with verdicts and hypothetical results |
| `signals.csv`, `signals.json` | ORACLE's lines with results and his part |
| `matches.json` | each block's chain and its matches as of the block's end; what the strip showed (`q_strip_log`) |
| `profile.json` | "How you trade", with n everywhere |
| `answers.json` | his answers to the 5 PM questions |
| `notes/<day>/<id>.md` | the text of notes and journal pages with q on, edited that week |
| `unknown-files.json` | headers of files q could not read yet (2.10), so a reader can be written |
| `pictures/` | optional, off by default |
| `manifest.json` | the app version, every rule version, each file's SHA-256, what was left out and why |

- **What a Claude session does with it** (not the app's job, written here so both sides agree): update the
  shared record and the case file, run ORACLE's replay harness on the new evidence, propose ORACLE rule
  changes that cite counts and n, and after the owner's OK ship a new ORACLE version and measure again.
  Real bars and his notes stay in his private record, never in a public repository.
- **The way back** (later, not designed here): a "suggestions from Claude" file the app imports.

## 12. Build stages

The order: the candle store first, because the free feed forgets a day after about a month; then the
detector, the timeline and his captures; then his stats (2b), because logging, notes and stats are what
he asked for first; then the one intake, Ask, mornings like this, the live strip and the rest.

Each stage ships on its own, smallest valuable first, with the owner's OK for each release. Each leaves
`npm run typecheck`, `npm test` and the desktop tests it touches green, and updates the README's matching
parts (hotkeys, what goes online, Settings, backups, what has been verified). No test is skipped, disabled
or weakened. Tests use made-up notes, made-up alert lines and synthetic bars around made-up prices
(`tests/helpers/synthBars.ts`); a real file is read only by a test whose environment variable names it, and
is never committed. Each stage's package edits only its own files and reports changes needed elsewhere.

### Stage 0: before this design's code (done or in flight)

| Item | State |
|---|---|
| **0a.** Missed setups kept, never trades | **Done** (93b3113; `tests/unit/trades/missed-setups.test.ts`). The quick box keeps a line as a missed entry, and no file's trade fills it, when a not-taken cue (missed, didn't take, sat out, passed on, stayed out, didn't enter, no trade) names what was not taken (a side, a market, a price, a trade or a setup) or is about trading by itself. The day reader makes no trade of words after wanted to, should have, gonna, missed, didn't take, sat out, passed on or skipped. It did not cover skip wording in the quick box or the cases the review found: those are 0a-2 |
| **0a-2.** The acceptance fix | In progress (`tmp/q-accept`): one not-taken list for both readers, named markets and sides, `nameIt` in the import, the review's 14 tests, and the review findings on 0a (6.4) |
| **0b.** One trading day at 5 PM Chicago | Done by Q 0.8.1 (`dayRollMinutes`); the review's Sunday test passes after the merge |
| **0c.** Said only (Contract C) | Done in the merge tree |
| **0d.** No API key (Contract D) | Done in the merge tree |
| **0e.** The q switch (Contract A) | In progress (`tmp/q-switch`) |
| **0f.** Version 0.9.0 with the upgrade safety copy (Contract B) and the upgrade tests | In progress (`tmp/q-upgrade`) |
| **0g.** Q's rule breaks: shares at any n, the candle check's as-of leak, real market data in the repository, bookmarks with no written time; two privacy items | In progress (`tmp/q-rules`) |

### Stage 1: the candle store

Why first: the free feed reaches back about a month, so every day not kept is lost for good.

- Schema 3 with every q table (10.2); `QStore`; `NotesDb.statement`; backup format 3 for every q table,
  the bar files and the `q.browser` copy of Q's stores (10.3); purge hooks (10.4).
- The keeper: dated contracts, the roll (3.2), the daily keep at 5 PM, the catch-up after start-up or
  wake, the 30-day backfill, pacing and the shared cooldown (3.3); `roll.ts` with this one step and the
  quiet-window rule (9.3).
- Chart data and other candle files kept as bars, through a temporary "Add chart data" in Lab → Price
  history (stage 3 moves it into the intake); one source per contract and day (3.5); holes (3.6); the Lab's
  one-minute sets copied in (3.7).
- Price history lists kept days per contract with source and holes.
- Owns `src/shared/q/types.ts`, `day.ts`, `src/shared/q/bars/**`, `src/main/q/store.ts`, `keeper.ts`,
  `roll.ts`, the dated-contract builder in `src/shared/bias/sources.ts`, the `db.ts` migration,
  `backup.ts` changes, `src/renderer/src/q/research/PriceLibrary.tsx`.
- Tests: `tests/unit/q/migrate.test.ts` (a schema 2 file upgrades with every row untouched; the copy is
  written; twice is once); contract by date through a roll; the active contract's four rules; holes
  against coverage; `complete` after two quiet fetches; catch-up over 29 days; pacing and the shared
  cooldown; no request to a host off the list; chart-data merge, Undo exact; back adjustment refused; one
  source per day; the bar size (about 70 KB a day); a backup round trip with bar files and `q.browser`;
  the P0, P1 and P2 upgrade tests (10.6) with the upgrade team's harness.
- Done when every trading day's bars of the active MES and MNQ contracts are kept, and survive a backup
  and a restore.

### Stage 2: the event detector, one timeline, receipts and the missed key

- `q-events-1` (4): higher timeframes, swings and tiers, breaks, MSS, trend, displacement, gaps and
  their life, blocks, pools, equal highs and lows, named levels, takes, opens; checkpoints, warm-up, the
  rebuild worker; the day's events at the roll.
- The timeline (1.5) in the new **Today** and **Days** screens: events, his confirmed fills, said trades,
  Decisions, session-log lines and snapshots, each on its own clock, with the walk and links (6.8).
- Receipts at every capture (6.6) and line receipts for notes and journal pages with q on; Decisions'
  `writtenAt` used; the window kind (`q-window-1`).
- The missed key and strip (9.5); `EntryData.missedKind`, set by the toggles.
- Q's capture: observations become Decision notes, never said trades (6.3). (Its not-taken reading is the
  journal's own already.)
- The journal-page q switch (2.7): `EntryData.q`, `qReadsEntry`, the switch on the trade page and the day
  page. Every new reader of notes passes the q-switch team's gates test.
- Owns `src/shared/q/events/**`, `order.ts`, `src/main/q/receipts.ts`, `rebuild.worker.ts`,
  `src/main/foreground.ts`, the hotkey files, IPC and preload for q, `src/renderer/src/q/today/**`,
  `days/**`, `MissedStrip.tsx`, the native check script, `qReadsEntry` in `src/shared/qSwitch.ts`, and
  the `q` and `missedKind` fields in `sanitize.ts`.
- Tests: 4.6 in full (every definition with its near-misses; future-blinding for every detector at 300+
  cut points; higher timeframes; holes; rebuild equality; size; speed); the timeline's order and ties and
  "same minute: can't tell"; receipts never rewritten, and on purge and on switch-off the line receipts
  deleted and the others emptied down to kind, time, owner and picture id; a capture into an off note
  leaving only that; line receipts salted, with a made-up secret line found nowhere in the database; the
  made-up secret window title found nowhere; the off-note test of 10.6; a trade page switched off leaves
  q nothing of its words while the trade still counts; `tests/e2e/q-capture.spec.ts` (each capture leaves
  one receipt; the missed key by keyboard: picture in the log, missed entry on the day, Enter adds words,
  Esc keeps the picture, Undo; nothing counted as a trade).
- Done when a synthetic morning reads, in Today, exactly as 0.1's timeline table does (the strip and the
  matches come in stages 5 and 6).

### Stage 2b: his stats first

The part of the work he asked for first: "how you trade" and the market's counts, on what stages 0 to 2
keep, under one counting rule.

- 7.1 for all of Q and q: the rule-breaks team's sample rule and held-out split moved to
  `src/shared/q/sample.ts`; Q's Stats (`indexJournal` and its answers) count confirmed trades only and
  list said-only and typed-with-no-file trades apart with their counts (1.4).
- 7.2's parts from the journal, imports, his tags, Decisions, check-ins, receipts and events (the note
  after its table says which parts join later); 7.3's counts of events (its hypothetical results join in
  stage 7).
- Owns `src/shared/q/sample.ts`, `src/shared/q/profile/**`, the Stats screens (How you trade, Market) and
  the confirmed-only change in `insights/model.ts`.
- Tests: every number equals a direct count over made-up journals and events; a share hidden at 29
  decided and shown at 30 with its range; a comparison hidden at 29 on one side and when the held-out days
  disagree; said-only and typed-with-no-file trades in no result, each listed with its count; the
  calibration table; Q's routing and timed-stats tests unchanged.

### Stage 3: one intake

- **3a.** "Give q a file", drop and Downloads (2.1); the sniffers (2.2); routing and filing by itself
  (2.3); duplicates and batch Undo (2.4); the cards (2.5); the copier route; chart data and candle files
  (moved from stage 1); ORACLE's alert log (2.8); text files to notes; pictures to session logs with their
  times; `readPanes` with each pane's timeframe and newest candle; chart or not a chart (rules 1 to 5 of
  2.6). Owns `src/shared/q/intake/**`, `src/main/importFiles.ts`, `src/renderer/src/q/intake/**`,
  `src/shared/trades/chart/panes.ts`, the `lastCandleAt` return, the worker's panes job.
- **3b.** Approximate candles from a pane, one pane first, then every pane (2.6).
- Tests: each sniffer with made-up files (and files of one kind that look like another); a mixed batch;
  each duplicate case; Undo of a batch; every alert-message form with made-up prices, unknown statuses
  and parts kept, columns by name and by content, each time format, the clock from level lines, asked
  when it cannot be, the 100-line warning, dedupe across files; chart data with ISO and Unix times, extra
  columns listed, a 5-minute file sent to the candle check, a back-adjusted file caught, the market from
  the name and from prices, the forming last row; picture times from each file-name pattern; synthetic
  chart pictures drawn in the test at known scales (one, two and four panes with different timeframes; a
  pane that cannot be read while the others are; a non-chart; a sketch); approximate candles within a
  tick or two of the drawn ones; `tests/e2e/q-intake.spec.ts`.

### Stage 4: ask about history

The market lane in Q's chat (8): the fields, the answers, the joins with his trades, "have we seen this"
wired to stage 5 when it lands. Owns `src/shared/q/ask/**` and the routing change in `coach.ts`. Tests:
8.3's list; Q's routing tests unchanged.

### Stage 5: mornings like this, in review

- Steps, the chain, the match test, closeness, the closest examples, his part, what came next, the fixed
  comparisons and the thresholds (5.1 to 5.6), in Today and Days with the cursor (5.8).
- Replay a day (the Time Machine revived on kept bars, `grade.evaluate` fixed); Similar setups' Sequence
  mode; `Compare.tsx` for matched mornings.
- One engine: Q's candle check draws from q's detector; the journal's "Looks like" line gives way to
  Similar setups; the chat's simple What if opens the Lab's.
- Owns `src/shared/q/seq/**`, `src/renderer/src/q/machine/**` (revived screen), the Sequence mode in
  `matches/`, `candles/CandleReview.tsx`.
- Tests: 5.9 in full; the revived replay's own 18 tests kept, plus the one-tick target; the candle check
  shows the same markers as q's detector on a synthetic file.

### Stage 6: live, the 5 PM roll and the questions

- The live loop (5.7) and the strip (9.1); Q's notices moved to the strip in market hours; the daily
  review moved to the 5 PM questions.
- The full roll (9.3) with the quiet window; the line sorter and the full picture sorter (live check, his
  chart's delay, his looks); confidence, learned rules and agreement; the question cards, including the
  said-trade and Decision questions.
- Owns `src/main/q/live.ts`, the rest of `roll.ts`, `src/shared/q/sort/**`, `src/renderer/src/q/strip/**`,
  `questions/**`, the changes to `QWatch.tsx` and `research/watch.tsx`.
- Tests: the live loop equals review at the same minute (5.9); the strip never takes focus, never opens a
  window, never shows a toast in market hours (desktop test with the app clock at 8:51); one live minute
  under 5 ms and a search under 20 ms; roll times through both clock changes, a Friday, a Sunday, sleep
  over a roll, catch-up; nothing heavy outside the quiet window, except Read now; questions only for items
  that matter; a learned rule made, applied, overridden twice and switched off; a corpus of at least 150
  made-up lines with exact kinds (who comes first: a signal stopped out, a mentor's call, a plan naming a
  price); `tests/e2e/q-questions.spec.ts` (cards by keyboard, a skip, a rule in the list).

### Stage 7: missed setups, signals and hypothetical results

- `q-outcome-1` and "after a stop" (6.5); the receipt verdicts (6.6); missed setups' levels read from
  their words; q's spotted setups (`q-spot-1`); "you and q both saw this"; signals' his part (6.7); the
  day page block and calendar marks (9.4).
- Both readers treat the late and wanted words as not taken, with the acceptance fix's guards (6.4); the
  regret question.
- Owns `src/shared/q/outcome.ts`, `verdict.ts`, `spot.ts`; the reader changes go through the team that owns
  the readers then.
- Tests: a table case for every row of 6.5 (fill and target in one bar, stop and target in one bar, fill
  and stop in one bar, a touch only, target before the fill, 30 bars unfilled, a hole on each source, the
  4:00 PM end, an early close, bars ending early, prices that do not fit); property tests (changing any
  bar before `knownAt` never changes a result; a result never depends on bars after it was decided); the
  verdict before, at and after the move, and for a Decision with no written time; made-up late and wanted
  lines with and without a price in the quick box, the import and the day box; "should have shorted
  higher" typed in a short still fills that short; q-spot future-blinding.

### Stage 8: Q's stores into notes.db

The move and its validation (10.5, 10.6). Owns `src/main/q/move.ts`, the storage layers of `memory.ts`,
`behavior/checkins.ts`, `research/moments.ts`, `research/data.ts` and the prefs readers. Tests: 10.6's
stage-8 list.

### Stage 9: stats complete

The parts of 7.2 that wait for later stages (the chain before an entry, the verdicts and q's spotted
setups, words from notes with q on) and 7.4, calls and lessons, in the Stats screens of stage 2b. Tests:
each new line equals a direct count over made-up journals and day files; the psychology words on a corpus
of made-up lines from notes; calls triggered, not triggered and unclear; lessons alike and not alike.
Owns the files of stage 2b, after it.

### Stage 10: the weekly exchange

Section 11. Owns `src/shared/q/exchange/**`, `src/main/q/exchange.ts`. Tests: a made-up week gives exactly
the files of 11 with correct hashes; an off note's words are in no file; the money-free option holds no
money; the folder is written only in the quiet window or on demand.

### Stage 11: recommendations

7.5, with its gates and his ratings.

### What may be cut, and what is later

**Cut first**, in this order, only if something proves too hard: the day's picture flip-through, the
day chart's marks for missed setups and signals, the trade page's bar facts (best and worst while held,
price 15 and 60 minutes after the exit), the flips (how late each timeframe turned), the context part of
closeness (ordering by timing alone). Nothing the owner asked for is on this list: the look of his chart,
split layouts, Ask, order blocks (part of the zones in his day-file list, and his own case notes lean on
blocks), the missed key, the q switch, the strip and the weekly exchange stay. **Anything recorded as his
decision is cut only with his OK, asked as in section 14.**

**Later, not designed here**: the "suggestions from Claude" file back into the app; a picture of the whole
web of links; the "why I passed" list; reading ORACLE's table and labels off pictures; prop-firm rules and
compliance (daily loss, flat-by times, consistency); a pre-trade checklist built from his best trades;
encrypted local backups; an ORACLE preset built from his measured preferences; ORACLE's replay file as
signals marked "replayed" (question 14.17). No paid or cloud AI layer: the owner dropped it (no API key).

## 13. Risks

| Risk | What could happen | What this design does |
|---|---|---|
| The free feed is behind and patchy | The strip runs 10 to 30 minutes behind his chart; minutes are missing | "as of" and "N min behind" on every line; holes are holes; "Can't score" and `thin`, never a guess; his chart data replaces the feed for any day he downloads |
| The feed stops answering for dated contracts, or limits requests | No bars kept | One request at a time, 5 s apart, one shared cooldown; days say "no bars kept"; the catch-up retries for 29 days |
| The backfill reaches only about a month | Older days are gone from the feed | Stage 1 first; chart data downloads; approximate candles from pictures for display only |
| Roll and continuous charts | Bars of the wrong contract | Dated contracts only; the price match per day; back adjustment refused |
| Definitions differ from ORACLE's chart | q says "swept" where his chart does not | One frozen set (4.3), every difference named; a change is a new version, counts never mixed |
| One-minute noise | Chains full of tiny events | Steps are a fixed short list (5.1); families; one-minute swings are not steps |
| Lucky patterns | A "pattern" that is chance | A crisp match test; four fixed comparisons; 30 a side and the held-out days, by the one rule all of Q uses; "with four looks, one can be chance"; never odds |
| As-of leaks | A comparison that knew the future | Append-only events with `knownAt`; candidates as of their own point; future-blinding tests for every detector and the search |
| Hindsight dressed as foresight | An edited or late line looks live | Receipts on main's clock, never rewritten; `writtenAt` on Decisions; old Decisions "can't tell"; verdicts, not timing, say hindsight |
| An observation becomes a trade | Stats count trades he never took | Only imports make trades; said only; `nameIt`; observations kept as Decision notes; the acceptance tests |
| **q has no path into counted trades** | q's own writes inflate his results | Everything q writes by itself lives in its own tables; his writes go through said only, `missed: true` and the import |
| Upgrading his real 0.8.1 profile | Lost memory, Decisions, prices or videos | The safety copy first; schema 3 adds tables only; copy, check, then mark; browser stores never deleted by themselves; P1 and P2 tests; a written restore path |
| Schema 3 | An older version cannot open the notes | Its existing message; the upgrade copies; "Going back a version" |
| Size | Bars grow the database and backups | About 70 MB a year of bars, a fifth of that zipped; derived tables rebuilt, never backed up; a size ceiling test |
| Mid-session stutter | The app slows while he trades | The live minute under 5 ms; many-day work only in the worker, in the quiet window |
| Privacy | A window title, an off note or the weekly folder leaks | Kind only for windows; `qReads` on every path, held by the gates test; an off note leaves q only key-press receipts; the bundle holds only q-on material and stays in his folder; nothing uploaded |
| Picture misreads | A wrong timeframe or span | Panes count only at 0.9 or more; refusals stay refusals; picture numbers are approx and score nothing |
| Sorter misreads | Wrong counts | Reasons shown; one click fixes; his answer teaches a rule; the agreement count; unsure items stay out |
| Two truths about setups | q's spotted setups read as ORACLE's | Always "q's read", never shown live, ORACLE's own lines beside them |

## 14. Questions only the owner can answer

1. After a session with ORACLE's alert on, download the alert log once and give it to q: its columns and
   clock decide the reader (2.8). Is the "Any alert() function call" alert on now?
2. Download chart data once from the 1-minute chart: which time format, is back adjustment on, and is the
   chart on `MES1!` or a dated contract?
3. Is his TradingView chart real-time, or on the free delayed data? (It sets the live check's delay.)
4. The strip runs on the free feed, about 10 to 30 minutes behind his chart. Is a strip that far behind
   still useful? A real-time feed costs money, so it is not in this design unless he asks.
5. Is Ctrl+Alt+M right for the missed key, and are Passed, Too late and Wanted it the kinds he wants?
6. May q note the kind of window in front at a hotkey (chart, video, chat, other; never its title)?
7. Pressing Q opens the microphone for one message (Q 0.8.1's default). Does his press count as his OK
   to listen, or should listening start off?
8. Journal pages have the q switch, on by default, as he decided. A trade page switched off leaves q
   none of its words or pictures, but the trade still counts in his results, because its numbers come
   from the import. Is that right, or should a trade whose page is off also leave q's counts?
9. "Mornings like this" start from a liquidity take: a named high or low, equal highs or lows, or a
   higher-timeframe swing. Is that how he would describe a morning, or should another first step count
   (an open, a strong candle)?
10. Are his killzones the right session windows (defaults Asia 7 to 11 PM, London 1 to 4 AM, NY AM 7:30
    to 10 AM, NY PM 12:30 to 3 PM Chicago)?
11. Weekend notes file under Friday, as the journal does. Fine?
12. Hypothetical results end at the 4:00 PM close. Fine, or earlier?
13. A trade typed in the journal's boxes with no file: q never counts it. Should the journal's own Stats
    also wait for a file, as said-only trades do?
14. The weekly bundle in `Documents\q-exchange`, pictures left out and money kept in by default. Fine?
15. Keep bars for MES and MNQ only, or also ES and NQ?
16. His own limits (trade count, loss streak): a strip line only, or a banner like the daily banner
    ("Insist on my own limits")?
17. Can ORACLE's replay of past bars be shared as a file q imports, marked "replayed", so "what ORACLE
    would have done" comes from ORACLE itself?
18. The strip inside his killzones only (the default), or through all market hours?

## 15. Rule versions

A rule set never changes in place. A change is a new version, a new row here with the date and the
reason, and every fact made under the old one keeps its old name; counts never mix versions. Parameters
he can change (his killzones) are part of a version: a change rebuilds every kept day under the new
parameters and drops the old results.

| Name | What it decides | Defined in |
|---|---|---|
| `q-day-1` | Which trading day a moment belongs to | 1.6 |
| `q-intake-1` | What a file is and where it goes | 2.2, 2.3 |
| `q-bars-1` | Kept bars: contracts, the roll, sources, one source a day, holes | 3 |
| `q-events-1` | The event detector: one set of definitions | 4.3, 4.4 |
| `q-seq-1` | Steps, the chain, the match test, closeness, his part | 5 |
| `q-follow-1` | What came next; after a stop; reversed after a level | 5.5, 6.5, 8.3 |
| `q-outcome-1` | Hypothetical results | 6.5 |
| `q-spot-1` | q's spotted setups | 6.5 |
| `q-receipts-1` | Receipts, the move, the verdict | 6.6 |
| `q-window-1` | The window kind | 6.6 |
| `q-links-1` | The links q makes | 6.8 |
| `q-stats-1` | The count rules | 7.1 |
| `q-profile-1` | "How you trade" | 7.2 |
| `q-calls-1`, `q-lessons-1` | Calls, lessons alike | 7.4 |
| `q-ask-1` | The question fields | 8.2 |
| `q-sort-1` | The line and picture sorters | 2.6, 9.3 |
| `q-look-1` | His chart's looks | 2.6 |

Changes:

- **Dec 15, 2026, design 2.** Design 1's rules were never built and never ran, so nothing is stored under
  them. `q-market-1` is withdrawn: `q-events-1` follows the knowledge base and ORACLE v0.2 where it did not
  (PDH on the full session, three-candle swings, the knowledge base's sweep rule, signal displacement v1).
  `q-moments-1` is withdrawn: Q's Decisions are the decision log. `q-spot-1` is restated on
  `q-events-1`'s steps. `q-sort-1`, `q-look-1`, `q-window-1`, `q-receipts-1`, `q-outcome-1`, `q-follow-1`,
  `q-calls-1` and `q-lessons-1` keep their names with the definitions in this file.
- **Dec 15, 2026, after the critique of design 2** (nothing built yet, so the names stay): `q-events-1`'s
  1H and 4H trend is ORACLE v0.2's "4H trend v1" rule, apart from the structure state that names breaks;
  a close against the state inside the protected level is no break. `q-stats-1` is the rule-breaks
  team's one sample rule (30 decided for a share, 30 a group for a comparison, the held-out split), with
  no 30-day condition, and counts confirmed trades only. `q-receipts-1`: an off note leaves only
  key-press receipts, and switching off deletes its line receipts. `q-bars-1`: his fills' contract ranks
  second for the active contract, and chart data covers a day by its span.

## Changes after critique (Dec 15)

A review of design 2 against the owner's brief (its north star last), Contracts A to D, the findings on
design 1, the map's flags, and Q 0.8.1 as the other teams' trees now stand.

1. **Contract A, exactly.** Receipts kept a hash of an off note's lines and the words of captures into it.
   Switching off now deletes line receipts and empties the rest to kind, time, owner and picture id, and a
   capture into an off note keeps only that (2.7, 6.6, 10.2, 10.4, 10.6). A note in the Trash is out of
   every count, as `qNotes` already has it. The journal-page switch is not in the q-switch team's tree, so
   stage 2 builds it (0.3, 2.7, 12). A private example title is replaced by a made-up one (0.3).
2. **One counting rule.** 7.1 asked 30 decided over 30 days for a share and 10 a side for a comparison;
   the rule-breaks team built 30 for a share and 30 in every group, and Q's screens now use it. 7.1 adopts
   that rule, moves it to shared code and drops the 30-day condition; 0.1, 5.6, 5.9 and 13 follow.
3. **No observation counted as an execution.** Q's own Stats still counted a trade typed with no file.
   Every figure of his results now counts confirmed trades only, and lists said-only and typed trades
   apart with their counts (1.2, 1.4, 6.2, 7.1).
4. **His priority, stats first.** "How you trade" was stage 9 of 11. Stage 2b builds it from what stages
   0 to 2 keep; stage 9 adds the parts that need later stages (7.2, 12).
5. **ORACLE's direction, consistent.** The trend was called ORACLE v0.2's "4H trend v1" but flipped only
   through the protected level. It now is V0.2's rule (the live swing), kept apart from the knowledge
   base's structure state; a counter-trend close inside the protected level is no break (4.3, 4.4, 4.6).
6. **As-of slips.** The strip's "as of" is the newest candle's close (8:52, not 8:51); q's spotted setups
   no longer list later facts as known at that moment, and their target is read as of it (0.1, 6.5, 9.1).
7. **Which contract.** In a roll week his chart can stay on the old contract after the volume moves: his
   fills now rank before volume, and the live loop follows the last roll's choice, not the calendar (3.2,
   5.7). Chart data covers a day by its span, since TradingView leaves out minutes with no trades (3.5).
8. **Upgrade and going back.** He will upgrade from 0.9.0, which was not tested (P0, 10.6). Going back
   loses what was written since the upgrade and reaches only the last 3 copies; both are now said (10.7).
   Line receipts merged from another install's backup keep their key (6.6, 10.2, 10.3).
9. **Buildable as written.** Text files went to a folder notes do not have (2.3); app screens drew bars
   from a test helper (1.3, F4); the rebuild worker had no way to the database (1.1); the market lane
   would have taken "did I break my rules?" from Q (8.1, 8.3).
10. **Quiet, but nothing lost.** A loss-streak notice between killzones had nowhere to show: the strip now
    shows while a notice waits, and notices stay toasts when the strip is off (9.1). The Downloads offer
    is a line, never a toast, while the market is open (2.1).
11. **The week's bundle** was written at Friday's roll, before Sunday's roll files the weekend's notes
    under Friday. It is now written at Sunday's roll (9.3, 11).
12. **Smaller.** His ratings of recommendations now change what shows ("q learns which help", 7.5);
    question 14.8 asked what the brief had decided and now asks what is open; principle 10 names the
    symbol and price receipts keep; section 15 logs these rule changes.

Checked and kept: Contracts B, C and D as written; findings F2 to F9 of design 1's review, each fixed in
0.4; a decision for every flag F1 to F12 (F4's wording corrected); every example weekday and count; every
name cited from Q 0.8.1 and the teams' trees; the definitions against the knowledge base, ORACLE v0.2 and
the research engine (one difference fixed, item 5); no personal quotes, names, real prices or accounts.
