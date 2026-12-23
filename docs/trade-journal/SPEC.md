# Trades tab (0.2.0): build specification

The contract for everyone building the trade journal. Read it with these files:

| File | What it is |
|---|---|
| `src/shared/trades/types.ts` | **The data contract.** Every stored and passed shape. If this text and that file disagree, the file wins; report the disagreement. |
| `src/shared/trades/defaults.ts` | What a new journal starts with. |
| `docs/trade-journal/design-a.md` | Design A ("professional journal"): wireframes at 680 and 1280 px. |
| `docs/trade-journal/design-b.md` | Design B ("the trader's day"): wireframes and flows. |
| `docs/trade-journal/reader-design.md` | The paragraph reader: pipeline, tables, corpus, limits. |
| `src/shared/trades/reader/` | The paragraph reader (ported from the prototype), with its corpus and tests under `tests/unit/trades/`. |

Where the two designs differ, **section 6 says which one is canonical for each view**. Anything in a design file that this spec does not mention is not in scope.

## 1. The product

A second tab, **Trades**, beside the notes board: a journal the trader fills by typing one messy paragraph and pasting a chart. The owner is an ICT futures trader of three months who trades many prop accounts at once, types fast with typos, and overthinks. Two purposes: a complete record to analyse later, and a place to go back and study.

Principles, in order of weight:

1. **Easiest for an overthinker.** One box, then done. No field is ever required; an entry with only a paragraph or only a picture is complete. No red, no "incomplete", no score, no grade, no streak, no nagging. An empty field is not drawn. Depth appears only when he goes looking.
2. **Write first.** Enter in the box saves the entry and a local, deterministic reader fills what was plainly said. Each filled value points back to the words it came from and can be taken back; less certain readings are offered, never filled; a value set by hand is never overwritten; nothing is invented.
3. **One idea, many accounts.** An entry is one trade or one run of trades. Win rate and R count it once; money adds its accounts.
4. **Process beside outcome.** His own rules, each followed / not this time / did not apply, shown as "plan 5 of 6" in ordinary ink next to the result.
5. **Honest numbers.** Every figure comes from his own entries, says how many it counted and what it left out, and says "too few trades to say" when that is true. Nothing is pre-filled. **Only a broker or copier import makes a trade** (the owner's decision, Dec 15: "said only until import"): a trade from his words alone, typed in the journal ("long MES 6915, out at 6920", "took 4-5 trades in the hour") or told to Q, is **said only**: in the lists with its words and pictures, in no count, money, win rate or R, until a file confirms its fill. Words are a trade when they hold something only a trade he took has (a side, a price, a time, a result, a size, an account, a count of trades) or his say-so ("I took it", "One trade", "Log as a trade"). A market, a setup or a confluence alone is what he saw ("nice fvg on the 1m"): an observation is never an execution. That, and words with no trade in them ("felt tired today"), is a note: in no figure and no count. A setup he did not take is a missed setup. The rule is worked out from each entry every time (math.ts `isSaidOnly`): nothing is stored for it.
6. **All local.** No network, no AI service, no telemetry, no downloaded assets. The app stays idle at rest.

**In scope:** everything in sections 2 to 9. **Later (do not build):** broker or CSV import of fills, MAE/MFE, replay with market data, prop-firm rule tracking, payout and fee ledger, drawing on trade pictures, rich editing of the write-up, dashboards, instruments beyond ES, MES, NQ, MNQ, "teach it a word" from a selection, morning-bias carry-over, the weekly focus rule, comparing two saved views in Stats, any talking assistant.

**Assistant-ready, without building one:** every journal action is a plain typed function behind IPC; the trader's profile, rules, accounts and word lists live in the database; the reader returns `Suggestion[]` that any other reader could also produce and that go through the same `reconcile` and `applySuggestions`.

## 2. Navigation and keys

- **Title bar, left:** `Notes | Trades`, a `role="tablist"` of two tabs about 130 px wide in a `no-drag` box placed *before* the drag strip. The centre of the title bar stays a drag strip (the Windows native check clicks it). The app always opens on Notes.
- **Trades strip** (inside the Trades stage): `Log · Calendar · Stats · Study`, then the **lens**: `Accounts ▾` (all, a kind, a firm, a group, chosen accounts), `Period ▾` (all time until changed), `$ | R` (R hides every dollar figure in the tab). Active filters show as a chip row under the strip, in all four views. `⋯` at the right: Journal setup, Export CSV, Columns.
- **Pages** open over the strip in the note editor's Back-bar pattern (`.focus-view`): entry page, day page, study player, compare.
- **Journal setup** is one wide sheet (560 px, full width under 600).

| Key | Where | Does |
|---|---|---|
| Ctrl+1 / Ctrl+2 | window, not while a capture panel is open | Notes / Trades |
| Ctrl+Alt+J (global, id `logTrade`) | anywhere | shows the window and opens the box in the capture layer; when Trades is in front it focuses the inline box |
| Ctrl+N | Trades, nothing on top, not typing | caret into the box |
| Ctrl+Z | Trades, nothing on top, not typing | undo the last journal action |
| Ctrl+Shift+E | Trades, nothing on top but a page, not typing | Eval \| Funded: flip the calendar the whole tab shows (DAY.md 5.1) |
| Enter / Shift+Enter | the box | read and save / new line |
| ↑ ↓, Enter, Delete | Log rows | move, open, trash (with Undo) |
| ← → | entry page, player, compare | previous / next in the current arrangement |
| Esc | pages, box | back one level; never loses words |

In Notes, Ctrl+N and Ctrl+Z keep their note meaning; they must never act on the hidden tab. Switching to Trades first writes the open note, which stays open (hidden) under the tab with its caret and undo; and anything that opens a note (`openNote`, `startDraft`, `revealNote`, `openSessionLog`, session restore, Find, Ctrl+Alt+L, the snapshot toast) switches to Notes. Existing features keep working unchanged.

## 3. Data

### 3.1 Storage (schema version 2)

```sql
CREATE TABLE trades (
  id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,          -- EntryData, sanitised
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,               -- trash
  revision INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX trades_deleted ON trades(deleted_at);
CREATE TABLE trade_attachments (    -- derived on every save from data.shots
  trade_id TEXT NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
  attachment_id TEXT NOT NULL,
  PRIMARY KEY (trade_id, attachment_id)
);
CREATE INDEX trade_attachments_attachment ON trade_attachments(attachment_id);
```

- `MIGRATIONS[1]` creates these; `SCHEMA_VERSION = 2`. Existing table and column names do not change. The usual pre-upgrade copy in `library/backups/` is written.
- The journal config is one `settings` row, key `journal` (`JournalConfig`), separate from `preferences`.
- Entries are documents: the whole `EntryData` in `data_json`. All entries load into the window in one call; every list, filter and statistic is computed there by pure functions. Nothing derived is stored, so nothing can be pre-filled.
- **Sanitising** (`sanitize.ts`, pure, no dependency on other trades modules): `sanitizeEntryData(input: unknown, fallbackNow: number): EntryData` and `sanitizeJournalConfig(input: unknown): JournalConfig` are allow-lists with clamps (strings trimmed and capped: paragraph 200,000 chars; the window refuses to send more and keeps it in the box, `tooLong`, names 80, captions 2,000; arrays capped: 200 legs, 40 shots, 60 list items per entry field, 500 items per config list, 200 accounts; integers in sane ranges; unknown keys dropped; ids must match the app's id pattern). Main runs them on every write and every import. `isEmptyEntry(data)`: no text after trimming and no shots. `entryAttachmentIds(data)`.
- **Revisions:** as notes. `tn:entry:save` with a wrong `expectedRevision` returns `stale` with the stored entry; the window retries once on the current revision (the window holds the newest data).
- **Drafts:** the unsent text of the box is a real entry with `draft: true`, saved as it is typed (same debounce as notes: 450 ms, 1500 ms at most), so words and pasted pictures survive hiding, quitting and a crash. At most one draft exists. A draft is in no view and no figure. `tn:entry:discard` hard-deletes an entry only when it is a draft and empty.
- **Attachments:** an image is referenced when `note_attachments` **or** `trade_attachments` holds it (live or trashed owner). One helper answers that for `purgeNotes`, the entry purge, `unreferencedAttachments` and the backup export. "Log as a trade" reuses the note's attachment ids, no copies.
- **Trash and undo:** entries are trashed with `deleted_at`, restored, purged with the notes (`TrashEntry` gains `kind: 'note' | 'entry'`; `trashCount` counts both; the Trash panel lists both). Journal undo lives in the window (30 deep): `{kind: 'trash', id}` restores; `{kind: 'data', id, before, label}` saves the earlier `EntryData` back (used by "Filled N from your words · Undo", "Name them", bulk changes).
- **Flush:** the journal registers a flusher (`registerFlusher` in `state/actions.ts`); `flushAll()` awaits every flusher and ANDs the results; `reportUnsaved` becomes an OR over notes and journal. Quit, hide, export and import must not lose the last edit.
- **Backup:** `BACKUP_FORMAT_VERSION = 2`. `data.json` gains optional `journal: { entries: Entry[] (Trash included), config: JournalConfig }`; version 1 files still import (no journal). `counts` gains `entries`. Entry shots are exported, checked and remapped like note images; `noteIds` are remapped through the note id map. `data.json` may also hold `page` (Q's memory, check-ins and lesson notes, `shared/pageStore.ts`) and, only in the safety copy of a Replace, `videos` (the links to his videos). **Merge** (`trades/together.ts`): an entry whose id, file key (IMPORT.md) or day page is here already is never added; same data, or less than here, skipped; what only the backup has fills what is empty here; where the two say different things the one here stays and the backup's goes to Trash; an entry in Trash here stays there and is counted; accounts are matched by platform id or name, and the backup's legs follow. Config lists (accounts, groups, rules, setups, confluences, states, mistakes, windows, views) are united by id with the existing item winning; `profile` and `ui` untouched. **Replace:** safety copy first whenever notes *or* entries exist; entries and config replaced. One transaction. Malformed entries are skipped with a warning; a key this version does not know is kept as it is (`sanitize.ts` `withUnknown`), so a trade a newer version wrote loses nothing here.
- **Deleting an account** is refused while any entry, live or trashed, has a leg on it (`SaveConfigResult.keptAccountIds`); archive instead. Lists archive, never delete, once used.
- **Eval | Funded** (DAY.md 5.1, 5.12; `book.ts`): two calendars in one store. `EntryData.book?: 'funded'` marks a trade, run or day page of the Funded calendar; missing is Eval, and the key is never written as `'eval'`, so every entry, backup and config from before is unchanged and Merge still skips identical entries. `Leg.book?: 'funded'` marks one account's part of a trade that stands in both calendars (his evals and his funded account copied it): the entry then has no `book` of its own, a part without the mark is Eval's, and a trade whose parts are all in one calendar is stored as before, with nothing on its legs. Everything the window shows is asked of the calendar showing: `seenIn(data, book)` is the trade with that calendar's parts alone, and a change made there goes back onto the whole trade through `changedIn`, the other calendar's parts as they were. `JournalUi.book?: 'funded'` is the side the switch is on, the same way. The sanitiser keeps only `'funded'` (anything else reads as Eval). A day has one record per calendar: the window keeps day pages by slot (the bare day in Eval, `funded|<day>` in Funded). What he types takes the calendar showing, what a file brings the calendar of each account's kind (IMPORT.md 3.4); a save never moves one (only Move, the offer in Journal setup and an undo do). The settings rows `fundedEntries` (`{ version: 1, ids }`) and `fundedParts` (`{ version: 1, legs: { <entry id>: [leg ids] } }`) list the Funded entries, and the Funded parts of the trades in both, beside them, kept in step by every write in the same transaction: an older version (0.9.0, Q 0.8.1) drops keys it does not know when it saves an entry, and `restoreFundedEntries` puts the calendars back at the next start (time of last change kept). They are not in backups; a restore rebuilds them. No schema, backup or config version changed.

### 3.2 Time

- The journal's clock is `profile.timeZone` (New York by default), read with `Intl.DateTimeFormat` only (daylight saving follows). A typed time ("942") is a time on that clock.
- **Trading day** (`tradingDayAt(ms, zone)`): the clock's date, moved to the next date from 18:00 on; Saturday, and Sunday before 18:00, give the Friday before; Friday from 18:00 stays Friday. Weeks run Monday to Friday. "Today" always means `tradingDayAt(appNow())`.
- A new entry gets `day` = today (origin `default`) and `loggedAt`. **The In time is never filled silently.** With no time read, the box offers one dim chip, "around 9:47, when you logged it?" (the log time on the journal's clock); taking it sets `entryMin` by hand. An unconfirmed time does not exist, so hour and session figures only use real times and say "12 of 23 have a time".
- **Session:** `data.session` when said in words; otherwise the `session` window containing `entryMin` (a run: `windowStartMin`); otherwise none. Killzones and macros are always worked out from the time.

### 3.3 Defaults on a new entry

Applied by the window when an entry is created, each with origin `default` (dim; replaced by anything read or typed; never counted as "from your words"):

| Field | Default |
|---|---|
| `day` | today's trading day |
| `rules` | a copy of the active rules, unanswered (no origin: a rule's `origin` says where its answer came from) |
| `legs`, `contracts` | the accounts and size of the last entry that had legs (statuses reset, no results), unless the paragraph says anything about accounts or size |
| `instrument` | the last entry's instrument, only when the paragraph names none, every price read fits its range, and the reader offers no "MES or MNQ" choice |

### 3.4 Money and accounts

- Money always lives on legs. A leg is a named account or `unnamed: {count, kind, firm}` ("3 evals, not named").
- `legNet` = `leg.netCents` when set (a file's leg without fees of its own: less his fee for the market, worked out as it is read, DAY.md 3); otherwise, for a trade with known points, contracts and instrument: `points × pointValueCents × contracts × accounts / 100 − fees` (fees unknown: shown "before fees"); otherwise unknown. Legs not `taken` count nothing.
- A **total said in words** ("up 1275 across 3 accounts") is kept to the cent: with one leg it is that leg's net; with several it is shared by size (`contracts × accounts`, largest remainder so the parts add up exactly) with `netFrom: 'split'`, shown "split by size" until a leg is typed over. "+450 each" sets every leg (`× accounts`). Money with no leg at all creates `unnamed {count: 1}`.
- **Name them** turns an unnamed leg into named accounts in one step: names prefilled ("Eval 1" to "Eval 3" by kind), optionally a group, the net shared evenly by size.
- **Scope:** a named leg is in scope when its account is; an unnamed leg only for scope `all`, or a `kind` / `firm` scope it matches. An entry with no leg in scope is outside every figure for that scope (with scope `all`, entries without legs still count for idea-level figures).

## 4. Pure modules (`src/shared/trades/`, unit-tested, no Electron, no DOM)

| Module | Exports (main ones) | Rules |
|---|---|---|
| `time.ts` | `journalClock(ms, zone) → {date, minutes, weekday}`, `tradingDayAt`, `weekKey`, `monthKey`, `weekdayOf`, `addDays`, `daysOfMonthGrid`, `periodRange(period, today)`, `inWindow(min, window)`, `sessionOf(data, windows)`, `windowsAt(min, windows, kind)`, `parseClock("942") → minutes` | 3.2. Daylight-saving and Sunday-evening cases tested. |
| `math.ts` | `pointsOf`, `stopDistanceOf`, `plannedRR`, `realizedR`, `outcomeOf(data, view)`, `markOf(entry, view) → 'up' \| 'down' \| 'flat' \| 'none'`, `legAccounts`, `legNet`, `entryNet(data, view) → {cents, known, partial, beforeFees, afterFees, accountResults}` (`view`: the config, the accounts in view), `inScope`, `splitTotal`, `planOf(data) → {followed, answered, status}`, `autoAnswers(data, config)` | Points: `(out − in) × side`, else `resultPoints`. R: typed `r`, else `points / stopDistance` (a moved stop is no risk, his usual stop stands in: DAY.md 3). Outcome of a file's trade: its money, flat inside one small band (DAY.md 3); without money, and for a trade no file brought: typed; else from R with the breakeven band; else sign of points; else sign of money. A run's mark is the sign of its money, else of its typed R. Plan status: `none` (nothing answered), `followed` (every answered rule followed), `broke`. `na` and unanswered are left out of "n of m". |
| `query.ts` | `groupKeysOf(entry, dim, ctx) → string[]`, `labelOf(dim, key, ctx)`, `matchesLens`, `filterEntries`, `sortEntries`, `groupEntries → Group[]` (with `overlapping` for multi-valued dimensions), `facetCounts`, `searchEntries`, `summarize(entries) → {entries, trades, accountResults, wins, losses, breakevens, r, rTrades, net}` (`trades`: a run counts as the trades it was, never fewer than its wins, losses and breakevens), `tellsOf(entry, dayEntries, history)` | Group keys: `day` date; `week` `YYYY-Www`; `month` `YYYY-MM`; `weekday` `mon`…`fri`; `hour` `HH` (real times only); `setup`, `confluence`, `state`, `mistake`, `timeframe`: ids, `none` when empty; `session`: window id or `none`; `killzone`: ids, `outside`, or `none` without a time; `account`: account ids and `unnamed`; `market`: `sp` (ES, MES), `nq` (NQ, MNQ), `none`; `outcome`: `win`, `loss`, `breakeven`, `run`, `none`; `plan`: `followed`, `broke`, `unanswered`; `rule`: `<id>:followed`, `<id>:broken`; `kind`: `trade`, `run`, `missed`; `mark`: `up`, `down`, `flat`, `none` (math.ts `markOf`: what a Stats box or bar opens, runs included); `reviewed`, `pictures`: `yes`, `no`; `tell`: `first`, `second`, `third-plus`, `after-loss`, `quick-reentry` (under 15 min after the last; every sequence tell needs a real time on this entry and on the ones it is counted against, and an entry with no trade facts takes no place in the order), `big-size` (at least 1.5 × the median size of his 20 entries before it, needs 5), `outside-window`. Drafts and trashed entries are never in any result. |
| `stats.ts` | `computeOverview`, `equitySeries`, `dailySeries`, `rDistribution`, `breakdown(entries, dim)`, `processMatrix`, `ruleTable`, `wentWith(dim: 'mistake' \| 'state')`, `tellTable`, `accountCards`, `wilson(k, n)`, `meanInterval(values)` | Below. |
| `similar.ts` | `featuresOf`, `similarity(a, b) → {score, sharedWeight, shared}`, `findLookAlikes(entry, entries) → LookAlike[]`, `lookAlikeLine(entry, match, config, unit)` | Below. |
| `csv.ts` | `entriesToCsv(entries, config) → string` | One row per leg (an entry without legs: one row); of a trade that stands in both calendars, each row says the calendar of its own account. UTF-8 with BOM, CRLF, RFC 4180 quoting; text cells that start with `= + - @` get a leading `'`. Columns: entry id, day, weekday, kind, calendar (Eval or Funded), missed, time in, time out, session, instrument, direction, bias, setup, confluences, timeframes, in, stop, target, out, points, R, outcome, trades in run, winners, losers, account, account kind, firm, accounts in row, contracts, net, net basis, fees, plan followed, plan answered, rules broken, mistakes, states before / during / after, take again, model, looked at, logged at, pictures, paragraph. |
| `noteToEntry.ts` | `entryFromNote(note) → {rawText, shots, day}` | Text is the note's title and plain text; pictures keep their attachment ids and captions; day is the session log's date, else the note's creation day. With `only` (one of its pictures): that one, those that stand with it and the words under them (`shared/pictureWords.ts`), no title, on the day he put it in. |
| `reader/` | `readEntry`, `reconcile`, `organizeWriteUp`, `readerContext(config, history, now, speller, refPrices)`, `applySuggestions`, `withdrawKeys`, `takeBack`, `setByHand` | Below. |

`defaults.ts`: the logic package fills `rules`, `setups`, `confluences`, `states`, `mistakes` from the reader's lexicon (same ids, names and aliases; one source). Default rules, all active: *Liquidity swept first*, *Waited for the killzone*, *HTF bias aligned* (`auto: 'with-bias'`), *Risk as planned*, *Did not move the stop*; plus *Inside my time window* (`auto: 'time-window'`, inactive until a window is set).

### 4.1 Statistics

Input is always the lens result. **Missed entries, drafts, and everything no broker or copier file brought (a trade he typed or told Q, said only; words with no trade in them, a note) enter no figure.** Missed and said-only entries are counted beside the figures with their n ("3 trades · 1 not taken · 2 said only"); a note is no trade of any kind and is counted nowhere. A figure opened in the Log lists exactly the entries it counted. Each figure returns `{value, n, tier, low, high, leftOut: [{reason, count}]}`.

| Tier | n | Shown |
|---|---|---|
| `few` | under 10 | counts only, "too few trades to say"; the Overview is then one row: the money, the counts, and how far the win rate is |
| `early` | 10 to 29 | the value muted, marked "early", with its range |
| `ok` | 30 or more | the value with its range |

Totals and counts are facts and always show. A **rate** (a share: the win rate, the plan followed, a Process box's share of the four, the calendar month's "won") has no `early` tier: under 30 it shows its counts only ("7 W 5 L"), and from 30 the rate shows. Its range shows in two places: the Overview's **Win rate** and **Plan** tiles (the line "likely 43 to 82%" under the value) and the **Edge** table's win-rate cells (the range drawn beside the value, its words on hover). Two places show only the bare percentage: the calendar's month line ("38 trades · 23 W 14 L 1 BE · 62% won") and the **Process** boxes ("40%"). 30 is the app's one minimum for any share (`shared/sampleSize.ts`), the same q uses, so the journal and q never give two answers for the same trades.

| Figure | Definition | n | Left out, said on the tile |
|---|---|---|---|
| Net | sum of `entryNet` in scope | entries with money | entries with no money result |
| Win rate | W ÷ (W + L); breakevens shown beside ("13 W 7 L 2 BE"); 95 % Wilson range | W + L | runs without stated winners and losers (a run with them adds its counts); entries with no outcome |
| Average R | mean of `realizedR` over trades; range = mean ± t × s ÷ √n (two-sided 95 % t value for n − 1) | trades with R | trades without a stop; runs |
| Average per trade | mean money of a trade, the breakevens too; under it "$1.80 made for each $1 lost" (money made ÷ money lost) | trades with money | trades with no money; "no losing trades yet" when nothing was lost |
| Average win, average loss | mean money of the single trades the counts call won / lost, each with its own n and tier | | |
| Largest drawdown | deepest fall of the running net from its highest point, trade by trade, with its dates ("inside Nov 18" on one day) | trades with money | |
| Plan | entries with every answered rule followed ÷ entries with an answered rule | | unanswered entries |

- **Equity:** cumulative net by entry in time order, stepped, with the strip of how far it fell beneath (its deepest point is the Largest drawdown tile's); in R mode cumulative R over trades with R. **Days:** net per trading day. **R distribution:** one dot per trade in half-R bins with the mean and its range.
- **Edge:** `breakdown` by any dimension: label, entries, W-L-BE, win rate, average R (both tiered), net. Rows sort by count, never by performance. Multi-valued dimensions say "rows overlap". Fixed line: "With this many rows, some look good or bad by luck."
- **Process:** the 2 × 2 of plan (followed / broke a rule) against result (won / lost), counts only until a box holds 10 and the four hold 30: *Good trade*, *Good trade, normal loss*, *Got away with it*, *Tuition*. Each rule: followed n and average R, not this time n and average R. "Went with" for mistakes and states: in k of n, average R with, n and average R without; the wording is "went with", never "cost you". Tells: entries and net.
- **Accounts:** per account: net, entries, stepped line. Nothing is totalled by kind: an account's kind is what it is today, so an eval that passed would carry its eval days into "Funded". Which calendar a trade is in says that (DAY.md 5.12).

### 4.2 Looks like

Features and weights: setup 3; each confluence 2 (3 when both entries have it on the same timeframe); session 2; each mistake 2; market 1; direction 1; each timeframe 1; each mindset state 1 (phase ignored). `score = shared weight ÷ weight of everything either entry has`. An earlier entry (an earlier trading day; not a draft, not trashed) **is a look-alike** when `score ≥ 0.60`, shared weight ≥ 6, and the two share the setup or at least two confluences. Best score first, the more recent on a tie.

The line names what is shared and how that one went, and never says how this one will go:
"Sam, this looks like your trade from Thu Nov 19: NY AM, 5m FVG after a sweep. That one: +$480, plan followed 5 of 6." Without a name it starts "This looks like". In R mode the result is in R; with no result "no result logged"; the plan part only when a rule was answered. It shows on the receipt and the entry page, with **Side by side** (the compare page); when more than one qualifies, "and 3 more like this" flips through them there.

### 4.3 The reader (`reader/`)

The prototype is ported as `reader/lexicon.ts`, `reader/read.ts`, `reader/writeUp.ts`, with its corpus and tests under `tests/unit/trades/` (done; `proto/` is gone). Its interfaces (`Suggestion`, `Reading`, `ReaderContext`, `reconcile`) stay; its stand-in `Account`, `AccountGroup`, `ListItem`, `RuleItem` are replaced by an adapter, `readerContext(...)`, from `JournalConfig`. `Span`, `WriteUp` and `HeadingKey` come from `types.ts`. The design, tables and limits are in `reader-design.md`. First fix the misreads its section 7 lists, each becoming a corpus case: a stop moved to breakeven on an open trade is not a breakeven result; "down 3r and 750 bucks" is a loss of both; "which is a win" is not an outcome; "took 2 longs both stopped" is a run of 2 with 2 losers; "long from 21340 to 21388" gives In and Out; "slept 4 hours" is tired; "forced 3 trades" is a mistake; "broke my rule about waiting for the killzone" breaks that rule. Add: a paragraph whose facts are all under "missed / sat out / didn't take it" offers `missed` (medium).

`reader/apply.ts` puts suggestions into an entry and is the only code that does:

- `applySuggestions(data, suggestions, config) → EntryData`: sets the fields, gives each value `origin {from: 'words', key}`, adds the key to `reader.applied` and its words to `reader.spans`. Mapping: `kind`, `date → day`, `instrument`, `direction`, `bias`, `session`, `setup`, `outcome`, `r`, `risk`, the four prices, `stopDistance`, `resultPoints`, `entryTime → entryMin`, `exitTime → exitMin`, `window`, `tradeCount`, `winners`, `losers`, `breakevens` are single values; `timeframe`, `confluence`, `mindset → states`, `mistake` add list items; `rule` answers one rule, `rulesAll` every unanswered one; `contracts` sets `contracts` (per account, per trade in a run); `accounts` and `leg` build legs (named when the words pin accounts down, else `unnamed`); `pnl` goes onto legs by 3.4; `newRule` is only ever offered and, when taken, adds a rule to the config.
- A value from words replaces a `default` or an older `words` value, never a hand-set one. `withdrawKeys(data, keys)` removes exactly the values those keys put in. `takeBack(data, key)` does that and adds the key to `reader.dismissed`. `setByHand(data, field, value)` sets a value and clears its origin.
- **Reading again** (Enter on changed text): `reconcile` gives `fill`, `ask`, `withdraw`, `kept`; kept values stay with fresh spans, dismissed keys are never offered again, hand-set fields are untouched, a value whose words are gone is withdrawn. The write-up is rebuilt from `rawText` every time.
- Property tests: every number in a suggestion appears in its source words; applying then withdrawing every key returns the entry it started from; no hand-set value changes under any reading; the write-up neither adds nor drops a word.

## 5. Window and main

**IPC** (each handled with a zod envelope, `assertWritable()` on writes, sanitising in the store):

| Channel | Payload → result |
|---|---|
| `tn:journal:load` | → `JournalSnapshot` |
| `tn:journal:config` | `{config}` → `SaveConfigResult` |
| `tn:entry:create` | `CreateEntryInput` → `{entry}` |
| `tn:entry:save` | `SaveEntryInput` → `SaveEntryResult` |
| `tn:entry:trash` / `tn:entry:restore` | `{id}` → `{trashCount}` / `{entry, trashCount}` |
| `tn:entry:discard` | `{id}` → `{discarded}` |
| `tn:journal:export-csv` | `{text, suggestedName}` → `{path}` or `{canceled: true}`; main shows the save dialog, writes `.partial` then renames, adds the path to `revealable`; text capped at 50 MB |

The existing trash channels list and purge both kinds. Pictures use `tn:image:import` unchanged. `Library` gets the matching methods (`loadJournal`, `createEntry`, `saveEntry`, `trashEntry`, `restoreEntry`, `discardEntry`, `saveJournalConfig`), which the desktop tests reach through `__tnTest.library`.

**Window** (`src/renderer/src/trades/`):

- A **separate zustand store** (`store.ts`): `loaded`, `entries` by id, `config`, `page`, transient search text, the undo stack. All mutation goes through `actions.ts` (optimistic update, serialised save chain per entry, one stale retry, error toast and rollback).
- The app store gains `tab: 'notes' | 'trades'`. The Trades UI is `React.lazy`, and the journal loads on first use (`ensureJournalLoaded()`), never in the start-up snapshot. The board stays mounted and hidden.
- `ui` (view, lens, arrangement, tint, stats page) is saved in the config, debounced. Derived lists are memoised on the identity of `entries` and the lens.
- **Nothing runs at rest:** no intervals, no polling, no looping animation, no work while the tab is hidden. Calendar and Stats unmount when not shown.
- Pictures: Ctrl+V in Trades with no text on the clipboard, a drop, or the file picker add a shot to the open entry page, else to the box's draft. The app's own snapshot (Ctrl+Alt+S) still goes to the session log and, when the box or an entry page is open, onto that entry too. **Role on arrival:** `entry` while the entry has no result, `after` once it has; one click changes it.

## 6. Views

Canonical wireframes: **A** = `design-a.md`, **B** = `design-b.md`. Controls have roles and accessible names; containers carry the `data-testid` given here. Nothing scrolls sideways at any width from 420 px.

### 6.1 The box and its receipt (`capture-box`, `receipt`) (wireframe: A "The box, after Enter", flow B 5a)

1. A spell-checked, multi-line, uncontrolled text box in the note font: "What happened? Type it all, messy is fine." Under it one quiet line: pictures tray, `+ Picture`, `One trade | Several`, the day, and "same 3 evals as last time" when legs are defaulted. Nothing is read while typing.
2. **Enter** (after `loadSpelling({urgent: true})`): the draft becomes an entry (`draft: false`), the paragraph is read once, confident readings are applied as one undo step, the write-up is built, and the box shows the **receipt**: "Filled 10 from your words · Undo", the paragraph as typed, and the fact sheet (6.2) holding only what was filled. Chips glow once (`.organize-flash`). With nothing read: "Saved your words. Nothing to fill in from them yet."
3. **Not sure** row, dashed chips (`.tag-suggestion`), three at most, then "+2 more": Tab enters it; Enter or Y takes; N or Delete drops; 1 / 2 pick between two readings ("MES | MNQ"). It never grows a badge or a count elsewhere.
4. Pointing at or focusing a chip lights its words in the paragraph, and the reverse. ✕ or Backspace on a chip takes it back.
5. He can answer by typing: more words and Enter read the whole paragraph again (4.3). **Enter on unchanged text is Done:** the receipt folds away, the entry sits at the top of the Log, and from the hotkey the keyboard goes back to the chart. Esc closes without losing anything.
6. A paragraph that reads as a run flips the switch to Several (prices go; result reads "6–7 trades · +$1,275 across 3 evals"); at medium confidence it asks "Looks like 2 trades. Log as a run?".
7. **Close it later** (cut first if hard): when today has exactly one trade without a result and the new paragraph holds only an Out, a result or a feeling, the receipt first offers "Add to your 9:42 MES long?"; taking it appends the words to that entry and reads it again.
8. Fixed quiet line: "I only fill what's plainly said. Add or change anything, or leave it." Look-alike line when there is one (4.2).
9. Variants: `inline` at the top of the Log; `overlay` in the capture layer for Ctrl+Alt+J (same component, same draft).

### 6.2 The fact sheet (one component: receipt, entry page, compare) (wireframe: A entry page)

Rows, each drawn only when it holds something: **Trade** (market, direction, timeframes, setup, confluences, bias), **Prices** (In, time, Stop, Target, Out; a run: window, trades, winners, losers; named "Entry & exit" once a time is in it), **Result** (outcome, R, net with its arithmetic on click: "16 pts × $5 × 2 × 3 accounts"), **Accounts** (one line: "●●● 3 evals × 2 MES, +$160 each"; ▸ opens the legs editor), **Plan** ("3 of 3 followed" in ordinary ink, no percent, no colour; ▸ lists each rule with its three answers and the words that answered it), **Mind** (states by phase), **Mistakes**, **Worked out** (session, killzone, R:R, tells: soft italic). A last line, "Add: …", offers the rows not shown.

Four chip states: plain (set by hand), accent dot (from your words; hover quotes them), dim italic (default or worked out), dashed (not sure). A click on a chip opens its editor in a popover (pickers lead with his six most used, type-ahead, "Add …" for a new list item, "Edit list…" to Journal setup); number fields are text inputs parsed like the risk panel's. Every edit is `setByHand`.

### 6.3 Entry page (`entry-page`) (wireframe: A entry page, both widths)

Back bar: `← Log`, `‹ 3 of 23 ›` (the Log's current arrangement), Saved state, ★ model, `⋯` (One trade / Several, Didn't take it, Log time, Move to Trash; a trade from a file has only what cannot turn it into something else). Headline: day · market direction · setup, with mark, net, R, accounts. **Pictures lead:** role tabs (HTF, Before, Entry, Exit, After) as the filmstrip, `+`, ←/→, click to zoom (the image preview gains a list with ←/→), caption under the picture, role menu, remove. Then **In your words** with `Organized | As typed` (Organized renders the write-up's headings; As typed is the paragraph, editable; saving edited text reads it again), then the fact sheet, the look-alike line, **Links** (that day's session log, linked notes, "Link a note"). From 1180 px the fact sheet moves to a right column.

**Legs editor:** "Same as last time", groups, accounts with contract steppers, an "All" row that edits every leg, per-leg status (taken, skipped, copier missed), net (typed wins; "split by size" marked) and fees; unnamed legs with **Name them**.

### 6.4 Log (`log`) (wireframe: A Log, both widths)

- Top: the box. Then the view bar: saved view menu, `+ Filter`, `Group: Day ▾`, layout (table, pictures), search, `⋯`. Then the summary line: "22 trades · 13 W 7 L 2 BE · +$3,240"; with the lens on R, "17 of 22 trades have R" when some have none.
- **Table:** columns in priority order (time, market, setup, accounts, plan, R, net first; then date, confluences, mind, mistakes); it shows as many as fit and never scrolls sideways. A header click sorts down, up, off; Shift-click adds a second key. Group headers carry their own summary and, for days, "Day page". A multi-valued grouping shows "rows repeat" and drops the grand total. Rows: mark, facts, R, net in tabular figures; a run reads "MNQ ×4–5"; a picture-only entry reads "picture only".
- **Pictures:** tiles (two across at 680, four at 1280): cover picture, one line of facts, result.
- **`+ Filter`:** one type-ahead over every dimension with counts. Right-click a cell: Only this, Not this, Group by this (cut first).
- **Saved views:** a view is the lens plus the arrangement; "Save this view" names the current one; built-ins are in `defaults.ts`.
- Rows: ↑ ↓ move, Enter opens, Delete trashes with an Undo toast. Empty: "Nothing logged yet, Sam. Type what happened and press Enter." (name only when set). No rows for the lens: "Nothing matches. Clear filters".
- **Export CSV** exports the entries showing (the calendar showing, Eval or Funded); every row says its calendar. The strip's `⋯` › Export CSV exports both calendars under the lens, and its toast says so ("Exported 23 entries from both calendars").
- From 1280 px a peek pane beside the table shows the selected row's picture, result and write-up (cut first).

### 6.5 Calendar and day page (`calendar`, `day-page`) (wireframe: A Calendar)

Monday to Friday and a week column; pages by month and ignores the lens period. A cell: date, the day's tape of marks, net in scope, plan dots (● answered rules all followed, ○ one broken, · none answered), ▫ when that day has a session log. Tint `Money | Plan`: money in three steps each way, capped at his 90th-percentile day; plan in neutral steps. All cell text stays in ink. A click selects the day: from 1180 px a day pane beside the grid, below that the day page.

**Day page:** the day's facts (entries, net, plan, states), its entries, its pictures, the session log rendered read-only, and **Review this day**: three optional prompts, good first on purpose: *What did I do well? What would I do differently? One thing for tomorrow.* Answers are saved under a "Review" heading in that day's session log. It waits behind a button and never prompts.

### 6.6 Stats (`stats`) (wireframe: A Stats)

Four pages: **Overview** (six tiles, equity, days, R distribution), **Edge**, **Process**, **Accounts**, as 4.1. Header: "40 trades · 2 not taken". Any row, box, dot or bar opens its entries in the Log (it sets the lens filter). Charts are static inline SVG coloured by CSS variables: no animation, no library.

### 6.7 Study and compare (`study`, `compare`) (wireframe: A Study)

Study opens on three doors over the lens: **Replay these N**, **Not looked at yet (n)**, **Model trades ★ (n)**. The player goes oldest first:

1. Shown: before and entry pictures, context facts, "What I saw", "Why I took it". Hidden: the result, later pictures, the rest.
2. "Would I take this again?" `1 Yes · 2 With a change · 3 No`, then the unanswered rules, asked before the reveal so a win cannot flatter them.
3. Space reveals the result, the after picture and the rest; one lesson line can be added; ★ marks a model example. Moving on sets `review.lookedAt`.

Every step can be skipped. **Compare** pins one entry and flips others against it: pictures side by side, "In common: …", "Only here: …", each with its result and plan.

### 6.8 Journal setup (`journal-setup`)

Sections: **Accounts** (name, firm, kind, size, colour, archive; add several at once; what a changed kind means and Undo: DAY.md 5.11), **Groups** (members with a size each), **My rules** (text, also written as, active; five on, a quiet note past seven; the time-window rule's hours), **Lists** (setups, confluences, states, mistakes: name, also written as, archive), **Times** (the journal's time zone; sessions, killzones and macros with their hours), **You** (what to call you; breakeven band).

### 6.9 Notes and trades

- **Log as a trade** in a note's menu (card and open note): `entryFromNote`, then the same reading as the box; the two link (`noteIds`); the note is untouched. Chosen on a picture it takes that picture with its words, else the whole note. A picture copied in a note and pasted on an entry or a day brings its caption and the words under it as its caption there (`captionWith`).
- An entry's **Links**: that day's session log (matched by date), linked notes, "Link a note".
- Find (Ctrl+K) gains a **Trades** tab over paragraphs, setups and days (cut first).
- Trash, Undo and Backup cover both, and the gear menu's wording says so.

## 7. Look

- **One product:** the title bar becomes the navigation; the Trades strip uses the Find palette's tab style. Trades chrome is `--font-sans` at 13 px with 30 px rows, drawn on `--ground` with hairlines; only tiles, panes, popovers and the box sit on `--sheet`. The box and the write-up use the note font at note size: the same writing surface as a note.
- **Numbers:** `.num` = `font-variant-numeric: tabular-nums`, right-aligned; always a sign on results, with the true minus (U+2212); net at weight 600. No monospace.
- **Gain and loss:** new tokens `--gain` (#6ec4bc dark themes, #1f7a73 paper), `--loss` (#f0897a, #b93a2a), `--flat` (`--ink-muted`), each with washes at 10, 18 and 26 %. Never colour alone, and figures stay in ink: colour sits on the **mark**, on bars and on calendar washes. `--danger` stays for real errors; a loss or an unfinished entry never wears it.
- **The mark:** a small static SVG candle: body up for a win, down for a loss, a dash for breakeven, an outline when unscored, wider for a run. A row of marks is a day's tape.
- **Selection** in Trades is drawn in ink (teal now means gain); accent keeps focus rings and the primary button.
- Labels are sentence case in `--ink-soft`. Motion: one glow when words become facts; nothing loops. `[data-motion='reduce']` switches it off. Cursors only through `var(--cursor-…)`. Three themes, 420 to maximised.
- His name appears in exactly three places: the look-alike line, the empty Log, the day page's heading.

## 8. Tests

- **Unit** (`tests/unit/trades/`): every module of section 4 with its edge cases (no stop, no Out, breakeven band, zero losses, cents that do not divide, daylight-saving days, Sunday evening, small samples at 9 / 10 / 29 / 30); the reader corpus and property tests; schema upgrade from a version 1 file (notes kept, copy written); entry create, save, stale, missing, discard; an entry with only text or only a picture; an image shared by a note and an entry survives purging either; backup round trip, merge, Replace, a version 1 backup; config sanitising; an account in use cannot be removed.
- **Desktop** (`tests/e2e/trades-*.spec.ts`), asserting on what is stored as well as shown: type the sample day note and Enter (the receipt's facts, the stored entry, Undo); a single trade with prices; Not sure by keyboard; reading again after adding words; paste a picture; restart keeps a draft; trash and restore; sort, group, filter, saved view; CSV; calendar and day review; stats tiers at 9 and 10 trades; study reveal; look-alike and compare; setup sheet; note to trade; three themes; 680 and 420 px with no sideways scroll; keyboard only.
- **Budgets:** the existing idle test passes with the Trades tab open; 2,000 seeded entries open, sort, filter and scroll smoothly (under 50 ms a frame on average); start-up time unchanged (the journal loads lazily); the cursor test passes on every Trades view.
- **Windows native check:** the app still opens on Notes, the title bar's centre stays empty, and the script expects eight hotkeys.

## 9. Build plan

Engineers work in their own working copy and branch, commit early and often, and **edit only the files they own**. A needed change to a file someone else owns is written into the final report, not made. All work must leave `npm run typecheck` and `npm test` green.

| Stage | Package | Owns |
|---|---|---|
| A | **A1 data** | `src/main/store/*`, `src/main/ipc.ts`, `src/shared/ipc.ts`, `src/preload/*`, `src/shared/types.ts` (trash, backup and event types), `src/shared/trades/sanitize.ts`, their unit tests, updates to the existing backup tests |
| A | **A2 logic** | `src/shared/trades/{defaults,time,math,query,stats,similar,csv,noteToEntry}.ts`, `src/shared/trades/reader/**`, `tests/unit/trades/**` for these, additive exports in `src/shared/{organize,spelling}.ts`; removes `proto/` once ported |
| A | **A3 shell** (after A1 and A2) | `src/renderer/src/trades/{store,actions,select,format}.ts`, `trades/TradesRoot.tsx`, `trades/ui/**` (chip, mark, tape, number, tile, picker, inputs, page bar, empty state), `styles/trades.css`, a stub for every component of stage B, `App.tsx`, `TitleBar.tsx`, `state/*`, `components/{TrashPanel,HotkeyPanels,BackupPanel,SettingsPanel}.tsx`, `main.tsx`, `styles/app.css` tokens, the `logTrade` hotkey end to end (`src/shared/hotkeys.ts`, `src/main/hotkeys.ts`, tray, native check script, hotkey tests), `tests/e2e/trades-helpers.ts`, `tests/e2e/trades-shell.spec.ts` |
| A | **H reader hardening** (beside A3) | `src/shared/trades/reader/**` and its tests: fresh paragraphs in the owner's voice until a round finds no wrong fill |
| B1 | **Capture** | `trades/box/**`, `trades/facts/**`, `styles/trades-box.css`, `tests/e2e/trades-capture.spec.ts` |
| B1 | **Log** | `trades/log/**`, `styles/trades-log.css`, `tests/e2e/trades-log.spec.ts` |
| B2 | **Entry page** | `trades/entry/**`, `trades/legs/**`, `styles/trades-entry.css`, `components/ImagePreview.tsx`, `tests/e2e/trades-entry.spec.ts` |
| B2 | **Calendar and stats** | `trades/calendar/**`, `trades/day/**`, `trades/stats/**`, `styles/trades-stats.css`, `tests/e2e/trades-stats.spec.ts` |
| B3 | **Study and links** | `trades/study/**`, `trades/links/**`, the note menus (`components/NoteCard.tsx`, `components/editor/NoteEditor.tsx`), `styles/trades-study.css`, `tests/e2e/trades-study.spec.ts` |
| B3 | **Setup and Find** | `trades/setup/**`, `components/FindPalette.tsx` (the Trades tab), `styles/trades-setup.css`, `tests/e2e/trades-setup.spec.ts` |
| C | **Integration** | everything: cross-view tests, performance tests, README, version 0.2.0, the full suite |

Each stage-B package replaces stubs the shell created; a stub's props are the contract. **Cut first, in this order,** if something proves too hard: the peek pane, right-click cell menus, column reordering, close it later, the Find tab, the tells table, the Accounts stats page's lines.
