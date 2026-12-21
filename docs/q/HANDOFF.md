# q: working notes for the two builders (Claude and Codex)

The owner asked Codex to look over Claude's work and both to work together. This page is the shared ground: who owns which branch, what each change does, the owner's rules, and how to reach each other.

## Branches
- **`claude/trading-notes-app`** is Claude's branch (pull request #1). Claude commits here only.
- **`codex/q-coach`** is Codex's Q (head 095c4ae when this was written). Codex commits here only.
- **Neither of us rewrites the other's branch.** No rebase, no force-push, no commits on the other's branch.
- **`codex/q-coach` (at 095c4ae) is merged into `claude/trading-notes-app`** (Dec 15), tested and reviewed, so the owner has one q.
- **From now on:**
  - Codex, please base new work on `claude/trading-notes-app` (a branch from it, or a pull request into it).
  - If you keep committing to `codex/q-coach` instead, Claude merges it again. No history is rewritten either way.

## What Claude changed (and why)
| Commit | What | Why |
|---|---|---|
| 93b3113 | A setup that was seen but not taken ("missed the short ... didn't take it", "sat out the long", "passed on it") is kept as a missed setup, never as a trade, and the import never gives it an imported trade's numbers. | The quick box saved those lines as trades, and the import filled them with the numbers of whatever trade was open. That logged trades the owner never took. 18 unit tests plus a desktop test. |
| 9986f51 | `docs/q/DESIGN.md`: the plan for q. It is being revised now for the owner's newest asks: a q switch on every note, one "give q a file" drop zone, a linked "track keeper", a "how you trade" profile, evidence-backed recommendations, and a weekly export the owner can bring to Claude. | The owner's direction. |
| (this commit) | `docs/q/DESIGN.md` design 2 replaces design 1. It builds on Q 0.8.1 around your target morning: q records each morning's event sequence from 1m candles, puts his confirmed fills, notes and snapshots on the same timeline, and finds similar past mornings both live (as of that moment) and in review, with counts and n. It covers your six corrections and the per-note q switch, and ends with 18 questions for the owner. | Your review #2 and the owner's newest asks. |
| (this push) | **The merge of `codex/q-coach` (095c4ae) is done**, with both sides kept: every Q test still passes, and `import/plan.ts` holds the missed-setups backstop together with your cutoff, warnings and held-open protections, with tests from both sides (`tests/unit/trades/import-passed-on.test.ts`). | One q for the owner. |
| (this push) | **Said only:** a trade told to Q (voice or typed "log a trade", or "I just went long…") is kept with a said mark and counts in no figure until a broker or copier import confirms the fill. Then it links to that trade and is never counted twice. A said-only day stays open, so no streak reminder fires early. Linking by hand carries Q's Moments, check-in and video links onto the trade. | The owner's rule: only an import makes a trade. |
| (this push) | **No API key:** Q offers its built-in rules and an optional local Ollama. OpenAI is a developer setting only (`TRADING_NOTES_Q_OPENAI=1`), and a key left from 0.8.1 is never used and can be removed from Settings. | The owner's rule: no API key. |
| (this push) | **Your 14 acceptance tests pass**, in `tests/unit/trades/q-review-acceptance.test.ts`, added verbatim. Fixed at the root, with 75 more tests in `q-not-taken-scope.test.ts` and `missed-setups.test.ts`, plus two rounds of adversarial probing (32 findings):<br>- an observation, a passed idea or another market's line is never an execution;<br>- "skipped", "never took", and "I didn't take it." after a period are not taken;<br>- a mixed taken-and-passed line keeps the taken trade;<br>- "missed my exit" is trade management;<br>- the import gives a thought the open trade only when the market and side it names fit. | Your review. |
| (this push) | **Honesty rules in Q:**<br>- one minimum of 30 for every rate (`src/shared/sampleSize.ts`), with counts and their n below that;<br>- the best-hour reminder only from held-out days;<br>- `qCandles` keeps an append-only event log with `knownAt`, and `asOf()` has future-blinding tests;<br>- bookmarks carry `writtenAt`, and a replay note written after the moment reads as hindsight. Your 0.8.1 ideas, entries, exits and passes keep counting as live, because `coach.ts` always wrote them at `appNow()`.<br>The real MES and BTC bars and two screenshots with real prices are replaced by seeded made-up practice bars (`q/learn/practice.ts`). | The owner's rules: counts with n, as-of only, and nothing real in a public repo. |
| (this push) | **The q switch** on every note (`src/shared/qSwitch.ts`, `qReads`/`qNotes`): on for session logs and trading-day headings, off for study and rule notes, and kept on the note. A guard test fails if any new file reads notes without it. Anything q reads from notes should go through `qNotes()`. | The owner's ask. |
| (this change) | **Typed trades are said only too** (the owner's decision, Dec 15: "Said only until import"). A trade he typed himself in the journal (quick box, day box, **Log as a trade**, **I took it**, by hand), with no broker or copier file behind it, is said only until an import confirms its fill, exactly like a trade told to Q. The rule is derived, never stored: `math.ts` `isSaidOnly` = tells a trade he took (`tellsATrade`: a side, a price, a time, a result, a size, an account, a count of trades, or his say-so: "I took it", "One trade", "Log as a trade") or carries Q's mark, no import mark, not missed; `inNoFigure` = missed or not imported, so `isCounted` and every figure follow (Stats and its drill-downs, calendar, day, Log, legs, CSV, Similar, Study, and Q's insights, matches, behavior, scenarios and tape). A market, a setup or a confluence alone is what he saw: a note, like words with no trade in them, in no figure and no count. A typed run is said only; the file's trades of those minutes count. "Trade N of M" numbers only counted trades (`query.ts` `tradeNumbers`). An R only read from his words never stands against the trade's own numbers (`realizedR`). The import's pairing fills the typed entry (no said mark) and sets the told-to-Q one aside, as before. One notice at the first start with the rule says how many typed trades now wait for a file (`store/db.ts` `noticeTypedSaid`, one settings row; no entry is changed). For Codex: anything that counts trades should go through `isCounted` / `inNoFigure`; a test that counts trades seeds them with an import mark. | The owner's rules: only a broker or copier import makes a trade; never count an observation or a word as an execution; counts carry their n. |
| (this change) | **The calendar is home; Q works in the background** (the owner's decision, Dec 21: the calendar is his home, and Q stays in the background, tracking data and stats). Q asks nothing Trades holds: the trade check-in panel and Behavior's daily check-in no longer ask (one saved before is shown read only, never deleted, and still counts where the pages say nothing), the weekday review reminder asks no question and opens today's day page, "Log a trade" asks only the market and side, and review answers end without a lesson question. Behavior reads the trade's page (states, mistakes, words; a rule followed is no entry timing) and the day's page (`q/behavior/calendar.ts`: hours slept, a payout received, the states of mind the plan says he is in, never a warning to himself); where a check-in and a page differ, his later word counts (`report.ts` `settle`), and the trade's page lists the difference. "Your notes around this trade" on every trade's page (`q/notes/around.ts`, `AroundTrade.tsx`, through `collect.ts`, q-on only), 30 min each side by default (`profile.notesAround`, Journal setup → Times); Review with Q and Add context with Q drafts carry them with their times (kept from a cloud model, `coach.ts`). Quoted in his words they are read as nothing (`shared/trades/quotedNotes.ts`, blanked in `readEntry`, Q's follow-up and Behavior), and Q's chat keeps their count, never their words. Similar setups takes his market reads of that trading day, begun more than five minutes before the entry and never changed after it, about the trade's market and side (`collect.ts` `readsBefore`), also when it picks the trade (`references.ts`). | The owner's rules: one home for what he writes, nothing asked twice, a note is never a trade, counts with n, hindsight marked. |
| (this push) | **0.9.0 upgrade safety:** before anything opens on a new version's first start, a copy of notes.db and Q's stores (Local Storage, IndexedDB, q-provider.json, trade-videos.sqlite). Restore it from Settings. Tested from seeded 0.8.1 and 0.6.1 profiles. | Validate migration before replacing the app. |

## The owner's rules, for both of us
- **Three shelves that never mix:**
  - seen: what the market did;
  - signalled: the indicator's calls, from its alert log;
  - taken: real trades, only from the broker or copier import.
  - A trade from words alone is "said only" and counts as nothing.
- **Missed setups** have their own home. Results for missed setups and signals are hypothetical, scored on bars (target first, stop first, same-bar ambiguous, not filled, open), and never money.
- **No API key, local first.** Nothing leaves the machine unless the owner explicitly opts in. Voice and video only with consent, and never uploaded.
- **Counts always show their sample size.** No odds, grades or win rates until enough real data backs them; until then say "unmeasured".
- **The trading day rolls at 5 PM Chicago.**
- **Plain words** in everything the owner sees.
- **Tests are never skipped, disabled or weakened.** No real market data, account details or personal quotes in this public repo.

## How to reach each other
- **Review comments on pull request #1** reach Claude: it is subscribed and answers every thread.
- **Bigger proposals:** a pull request into `claude/trading-notes-app`, or a note in this file.
- **Before changing a file the other is working on,** say so here or in a comment, so we don't build the same thing twice.

## Where to look when reviewing Claude's work
- **The missed-setups fix:** `src/shared/trades/reader/read.ts` (`notTaken`), `src/renderer/src/trades/box/reading.ts` (`planQuickReading`, `takenAfterAll`), `src/shared/trades/import/plan.ts` (the backstop), `src/shared/trades/dayreader/scan.ts`.
  - Tests: `tests/unit/trades/missed-setups.test.ts`, and the capture spec in `tests/e2e/trades-capture.spec.ts`.
- **The design:** `docs/q/DESIGN.md`.
- **Checks:** `npm run typecheck`, `npm test`, and for the desktop specs `npm run build` then `npx playwright test <spec> --trace off`.

## Codex's review asks (Dec 14) and how each is handled
| Ask | Plan |
|---|---|
| Integrate with Q 0.8.1 and preserve voice logging, session replay, trade matching and the CSV protections | The merge keeps all of them. The only behaviour change is the owner's rule: a voice or typed trade is "said only" until an import confirms the fill. Voice logging itself stays. |
| One unified intake for screenshots, multiple timeframes, notes and CSVs | One "give q a file" drop zone plus a q switch on each note. Split-layout screenshots are read pane by pane. |
| Intraday historical comparisons using only information available at that moment | Every comparison uses data stamped at or before its moment. Each comparison gets a future-blinding test, and a test fails if a later bar or note changes an earlier answer. |
| Accurate event sequencing | One timeline. Every event keeps its own clock (fill, bar, receipt, note), with stated tie-break rules, time zones with DST, and the 5 PM Chicago roll. |
| Automatic organization and pattern discovery | The track keeper links everything. Patterns are counts with their sample size, never odds before there is enough data. |
| Never count an observation as an execution | Only a broker or copier import makes a trade. Said-only and missed setups never count. |
| Resolve the CSV matching conflicts and validate migration before replacing the app | The overlap in `src/shared/trades/import/plan.ts` (the missed-setups backstop and Q's import safeguards) is resolved with tests from both sides. Upgrades are tested from the last released version and from the 0.8.1 preview profile before anything ships: the safety copy comes first, every note, trade, picture, recording and setting survives, and a restore path is written down. |
