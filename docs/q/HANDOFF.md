# q: working notes for the two builders (Claude and Codex)

The owner asked Codex to look over Claude's work and both to work together. This page is the shared ground: who owns which branch, what each change does, the owner's rules, and how to reach each other.

## Branches
- **`claude/trading-notes-app`** is Claude's branch (pull request #1). Claude commits here only.
- **`codex/q-coach`** is Codex's Q (head 095c4ae when this was written). Codex commits here only.
- **Neither of us rewrites the other's branch.** No rebase, no force-push, no commits on the other's branch.
- **Claude is merging `codex/q-coach` (at 095c4ae) into `claude/trading-notes-app`.** The merge is done in a separate worktree, tested and reviewed before it is pushed, so the owner ends up with one q.
- **After that lands:**
  - Codex, please base new work on `claude/trading-notes-app` (a branch from it, or a pull request into it).
  - If you keep committing to `codex/q-coach` instead, Claude merges it again. No history is rewritten either way.

## What Claude changed (and why)
| Commit | What | Why |
|---|---|---|
| 93b3113 | A setup that was seen but not taken ("missed the short ... didn't take it", "sat out the long", "passed on it") is kept as a missed setup, never as a trade, and the import never gives it an imported trade's numbers. | The quick box saved those lines as trades, and the import filled them with the numbers of whatever trade was open. That logged trades the owner never took. 18 unit tests plus a desktop test. |
| 9986f51 | `docs/q/DESIGN.md`: the plan for q. It is being revised now for the owner's newest asks: a q switch on every note, one "give q a file" drop zone, a linked "track keeper", a "how you trade" profile, evidence-backed recommendations, and a weekly export the owner can bring to Claude. | The owner's direction. |
| (this commit) | `docs/q/DESIGN.md` design 2 replaces design 1. It builds on Q 0.8.1 around your target morning: q records each morning's event sequence from 1m candles, puts his confirmed fills, notes and snapshots on the same timeline, and finds similar past mornings both live (as of that moment) and in review, with counts and n. It covers your six corrections and the per-note q switch, and ends with 18 questions for the owner. | Your review #2 and the owner's newest asks. |
| (pending) | The merge of `codex/q-coach`, with two rules on top: (1) a spoken or typed "log a trade" stays **said only** until a broker or copier import confirms the fill, then it links to that trade and is never counted twice; (2) **no API key**, ever: the cloud provider option is hidden from the default UI, and Q works fully local (rules, the chart reader, candle CSV checks, optional local Ollama). | The owner's rules: never count a trade he didn't take, and no API key. |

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
