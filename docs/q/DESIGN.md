# q: the chart historian inside Trading Notes (design 1)

q is the part of the app that remembers the market. It reads what the app already collects (quick
notes, chart snapshots, pasted pictures, day write-ups, imported trades), adds what can be had for
free (ORACLE's alert log, TradingView's chart export, the News tab's one-minute feed), files
everything under the trading day it belongs to, and keeps one day file per trading day in which
every fact points at where it came from. q is a historian, not a trade logger: it never writes his
notes and it never writes a trade.

This is the build contract for q. It adds to `docs/trade-journal/SPEC.md`, `IMPORT.md` and `DAY.md`;
where those and this file disagree about q, this file wins. Build briefs refer to its section
numbers. Every number in an example here is made up.

| Reference | What it is |
|---|---|
| `src/shared/q/types.ts` | The data contract, written from section 2.3. Once it exists, it wins over this text; report any disagreement. |
| `docs/trade-journal/SPEC.md` 1, 3, 7 | The journal's principles, storage and look. They hold for q. |
| `docs/trade-journal/DAY.md` | The day page and the day reader that q's sections join. |
| `docs/trade-journal/IMPORT.md` 4 | The chart reader q builds on (5.3). |
| `src/shared/bias/` | The trading clock (`clock.ts`), market hours and holidays (`dates.ts`), session levels (`levels.ts`) and the free feed (`sources.ts`) q reuses. |

## 0. Principles

1. **Three shelves that never mix** (1.1): what the market did, what ORACLE called, what he really
   traded. No figure ever adds across them.
2. **q has no way to write a trade or a note.** It keeps its own tables (2.1) keyed by note, entry and
   picture ids. Missed setups he records live in the journal as today (1.2); q only reads them.
3. **Exact numbers come from bars.** Picture readings are marked "approx"; his words are "you said";
   a hypothetical result comes only from bars and says so.
4. **Counts with their n, nothing more until it is earned.** No odds, grades, win rates or
   percentages: "unmeasured" until the sample allows (4.3). Results on the free feed say "free feed
   (unofficial)". Hypothetical results are never money and never sit beside real trades.
5. **No lookahead.** Every derived fact carries `knownAt`, the first moment a trader could have known
   it. Every detector has a future-blinding test (7).
6. **Same bar, no guess.** When two events that decide a result fall inside one 1-minute bar, the
   result is `AMBIGUOUS_SAME_BAR`.
7. **Frozen rules.** Every rule set has a name and version (section 10), stored on everything it made.
   Changing a rule means a new version and a line in section 10.
8. **Never mid-trade.** At the moment something happens q only writes a receipt (1.3). Reading
   pictures, filing the day and every question wait for the 5 PM Chicago roll.
9. **Fully automatic; ask only when entirely unsure**, and only when the answer changes a count
   (5.6). His answer always wins and teaches a rule.
10. **Local and private.** No AI service, no upload, no telemetry. Of the window in front, only its
    kind is kept (chart, video, chat, other), never its title.
11. **Plain words** in everything he sees (6.6).

## 1. The model

### 1.1 Three shelves

| Shelf | Holds | Comes from | Never |
|---|---|---|---|
| **Seen** | What the market did, and what he noticed while it happened | The day's bars through q's detectors (5.7); ORACLE's "taken" level lines; his live lines and live pictures (5.3, 5.4) | A trade or a signal |
| **Signalled** | ORACLE's calls | ORACLE's alert-log CSV, and nothing else (3.1) | A trade; money |
| **Taken** | His real trades | Journal entries with an import mark (the copier's file, IMPORT.md 3) | Anything made from words alone |

Beside the shelves, and on none of them: his **missed setups** (1.2), **q-spotted setups** (q's own
read of the bars, 5.8) and his **calls** (plans that name a level, 5.8). Each is counted on its own.

- A journal trade without an import mark (made from his words, DAY.md 4.2) is **said only**: it shows
  with that badge and is in no taken count until a file brings its numbers.
- A line of his that sounds like a trade gets one of four badges (5.4): **On file** (it matches an
  imported trade: same market, same side, his line within 2 minutes of its In), **Said only** (no
  match), **Signal** (it is about ORACLE), **Not taken** (an idea or a miss).
- His lines about a signal ("A short fired", "the B long got stopped") are linked to the alert-log
  line they are about; without one they are "said only" and count nowhere until the log has the line.

### 1.2 Missed setups

**One home.** A missed setup he records is a journal entry with `missed: true`, the flag the journal
already has (`query.ts` `isCounted` keeps it out of every money, win-rate and R figure; Trash, Undo and
Backup already cover it). The ways in:

- the missed key, **Ctrl+Alt+M** (6.5): a snapshot and an optional line;
- the quick box (Ctrl+Alt+J), once stage 0a is in (DAY.md 5.6): words of a setup he did not take are
  kept as a missed setup, never as a trade ("Kept as a missed setup · I took it"), and no file's trade
  fills them;
- "Didn't take it" on an entry page, as today.

q never creates one on its own: each comes from something he did. Words about a setup he did not
take that are not a journal entry (a line in his notes, a piece of a day write-up, which DAY.md 4.2
keeps on the day) stay his words: q lists them as a missed setup "from your words" (a q item, 2.1).
When such words and a journal missed entry are the same setup (the same picture, or the same side or
no side and within 5 minutes) they show once.

**Kinds**, stored as `missedKind` on the entry or as the item's `subkind`; unsaid is "kind not said",
never asked:

| Kind | Shown as | From words like |
|---|---|---|
| `passed` | Passed | "passed", "sat out", "skipped it", "no trade because" |
| `late` | Too late | "too late", "saw it late", "ran without me", "missed the entry" |
| `wanted` | Wanted it, didn't take it | "wanted to", "was gonna", "hesitated", "froze", "should have taken" |

**Its levels**: side, entry, stop and target as his words give them, in the entry's own `direction`,
`entryPrice`, `stopPrice` and `targetPrice`. Today the reader keeps prices in not-taken words silent,
so that they never become a trade's; from stage 2C, in an entry already marked missed, it reads them as
the setup's levels, and still fills no outcome, exit, money or legs. With no stop or no target the setup
is kept and counted, but never scored ("Can't score: no stop").

**Its moment**: the time he names ("at 9:47"), else the newest candle of its picture, else when it was
written. **When it was written**: its earliest receipt (1.3). The receipt verdict (1.3) says whether
it was written before the move or is hindsight. Its hypothetical result (section 4) is counted and
shown, never judged: no "cost you", no "should have".

### 1.3 Receipts: proof of when

A receipt is written by the main process, on its own clock, the moment something is made. It is the
only proof q accepts of when a line or a picture existed, because a note keeps no history of its lines.

| Kind | Written when | Holds |
|---|---|---|
| `quick-note` | Enter in the quick-note strip | the line, the session log's id, the window in front at the key press, the chart's symbol and price at Enter |
| `snapshot` | Ctrl+Alt+S (and the tray's snapshot) | the picture, window or screen, the crop, the window in front, the symbol and price from the caption |
| `missed-key` | Ctrl+Alt+M, then again at Enter with his words | the picture, the missed entry's id, the window in front, symbol and price, his words |
| `box` | Enter in the quick box or the day box | the words as sent, the entry or day record's id |
| `paste` | a picture pasted, dropped or chosen into a note or an entry (`tn:image:import`) | the picture |
| `line` | the first save of a note that holds a line (2.1) | the line's hash only (never its words), the note's id |

Rules (`q-receipts-1`):

- A receipt's time, kind and hashes never change. Its `text` is set to empty (its hash kept) when the
  note or entry it belongs to is deleted for good from Trash, so deleted words do not live on in q.
  What he typed at a hotkey or in a box is kept as typed until then, even if he edits the line later:
  that is the proof.
- Receipts are never deleted, except by a Replace restore (2.4), whose safety copy keeps them.
- `line` receipts: after each successful note save, main hashes the note's lines (plain-text lines,
  trimmed, 3 characters or more). A line with no receipt for that note and hash gets one, timed at that
  save, holding the hash and no words. At filing, a line receipt whose hash is no longer in its note (a
  line edited, deleted, or caught half typed) is marked `superseded` and ignored by q; the line as it
  reads now has its own, later receipt. A `quick-note` receipt's hash is that of the line exactly as it
  went into the log (`10:32:14 — text`), so the same line gets no second, `line` receipt.
- **The move.** For a missed setup or a call, the move is the first 1-minute bar after its moment that
  trades through its target by a tick, or that reaches 30 ticks (7.50 points on MES) past its entry in
  its direction (past the price at its moment when there is no entry), whichever is first.
- **The verdict.** Earliest receipt at or before the start of the move's bar: **Seen live** ("Written
  9:31, before the move at 9:36"). After it: **Hindsight** ("Written 11:40, after the move at 9:36").
  No side, or no bars: **Can't tell** with the reason. Hindsight items are always counted apart.

### 1.4 ORACLE's signals

Every line of the alert log is kept (3.1). Lines are of these kinds:

| Status | Shelf | Meaning |
|---|---|---|
| `confirmed` | Signalled | A signal at its bar's close: model, side, entry, stop, target, ORACLE's R, contracts, NO TRADE reason |
| `armed` | Signalled (not counted) | Forming inside the live bar |
| `cancelled` | Signalled (not counted) | Armed, then gone at the close |
| `held-back` | Signalled, apart | A setup ORACLE kept off the chart (a later version may send these, 3.1) |
| `level` | Seen | Named levels taken, with ORACLE's own time |
| `profile` | Seen | A volume profile level touched |
| `other` | none | A line q could not read: kept and shown as such, never counted |

- Only `confirmed` signals are scored and counted; `held-back` ones are scored and counted apart.
- Every count is split by ORACLE version, and by model.
- **Did he take it** (shown beside the signal, never mixed with its result): **Took it** when an
  imported trade of the same market and side opened within 5 minutes after the signal's bar closed
  ("filled 1 min 40 s later, 1.25 points worse"); **Went against** when the opposite side opened in that
  time; else **Passed** when any receipt of his falls within 10 minutes of the signal, else **Away**.
  With no copier file imported for that day yet: **No trades imported yet**. The rule is shown under
  the section.

### 1.5 Day bars

| Source | Label | Kept as |
|---|---|---|
| TradingView chart data (3.2) | "your chart's bars" | the chart's own 1-minute bars, exact |
| The free feed (3.3) | "free feed (unofficial)" | one-minute bars per contract, from the same public feed the News tab reads |

Both are kept per trading day, for MES and MNQ, side by side. For each day and market q uses the best
it has: chart data where it covers the minutes, else the free feed. Every result says which. Nothing is
filled in: a missing minute is a hole (3.4).

### 1.6 The trading day (`q-day-1`)

Chicago time throughout: the 5 PM roll of `tradeDay` in `src/shared/bias/clock.ts`, with the
journal's weekend rule (`tradeDay` alone would give the weekend days of their own). A moment belongs
to:

- the next calendar date from 5:00 PM on (Sunday 7:30 PM is Monday's day);
- the Friday before when it is on Saturday, or on Sunday before 5:00 PM;
- Friday itself from Friday 5:00 PM on (Friday evening and the weekend file under Friday).

Rolls happen at 5:00 PM Chicago, Sunday to Friday; Sunday's roll also files the weekend's items, which
belong to Friday. A holiday or early close (`holidaysOf` in `bias/dates.ts`) files under its own date
and says so. Stage 0b makes the journal's `tradingDayAt` this same function, so a trade and q agree on
the day; entries already stored keep the day they have.

### 1.7 The day file

One per trading day: q's memory of it, filed at the roll and rebuilt whenever its inputs change
(new bars, an import, an answer, an edited note). It is never edited by hand, and today has none
before its roll. Sections:

| Section | Holds |
|---|---|
| Bars | Which source, which contract, minutes held, holes |
| Calendar | Weekday, holiday or early close, roll week, the day's high-impact US releases (copied from the News tab's calendar at filing) |
| Sessions | Asia, London, NY AM, NY PM (his killzones, 5.7): high, low, range, when each was made |
| Levels taken | Every named level and pool: taken or not, **swept or broke** (5.7), when, how far it ran, when it was back inside, ORACLE's own line about it |
| Structure | By timeframe (1m, 5m, 15m, 1H): each BOS, CHoCH and MSS with its time; at each turn, how late each timeframe flipped |
| Zones | FVGs and blocks formed, tapped, half filled, filled, closed through; displacement candles; 4H and daily gaps |
| Context | The 1H and 4H trend through the day, the opens, the day's range against the usual one, MES against MNQ, which killzones he was watching |
| Moments | Bursts of his snapshots and lines (5.8) |
| Missed setups | His (journal and notes) and q-spotted, each with its receipt verdict and hypothetical result |
| Signals | Each ORACLE line of the day, its hypothetical result, took it or not |
| Taken | References to the day's imported trades (the journal shows their money as today) |
| You said | His live "X taken" lines, each checked against the bars: "bars agree, 10:31" or "bars don't show it" |
| Calls | His plans that name a level, triggered or not, measured or "unmeasured" |
| Lessons | His lesson lines, with how many days he has written the same one |
| Recap | A few plain sentences built from the facts above, each linking to them |

Every fact holds `src` (2.3): the bars, alert-log line, note line, picture, journal entry, answer or
rule it came from, so q can always show where a fact came from.

## 2. Storage

### 2.1 Tables (schema 3)

New tables only; nothing that exists changes. Prices and distances are integers in hundredths of a
point (as in the journal), moments are ms UTC, trading days are `YYYY-MM-DD` by `q-day-1`.

```sql
-- Proof of when (1.3). Rows are added, never rewritten (only text is emptied on a purge, and a
-- line receipt may be marked superseded).
CREATE TABLE q_receipts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,              -- quick-note | snapshot | missed-key | box | paste | line
  at INTEGER NOT NULL,             -- main process clock
  day TEXT NOT NULL,
  note_id TEXT,
  entry_id TEXT,
  attachment_id TEXT,
  text TEXT,                       -- as captured at a hotkey or box; never for line receipts;
                                   -- NULL once its note or entry is deleted for good
  text_sha256 TEXT,                -- of the line or text as captured; kept
  symbol TEXT,                     -- from the TradingView window title at that moment ("MES1!")
  price INTEGER,                   -- same source
  window TEXT,                     -- chart | video | chat | other | NULL (never the title)
  superseded INTEGER NOT NULL DEFAULT 0,
  meta_json TEXT NOT NULL DEFAULT '{}'   -- capture facts: from window|display, crop, size, drawing
);
CREATE INDEX q_receipts_day ON q_receipts(day, at);
CREATE INDEX q_receipts_note ON q_receipts(note_id);
CREATE INDEX q_receipts_entry ON q_receipts(entry_id);
CREATE INDEX q_receipts_attachment ON q_receipts(attachment_id);
CREATE UNIQUE INDEX q_receipts_line ON q_receipts(note_id, text_sha256) WHERE kind = 'line';

-- What q made of each line and picture: its index, rebuilt at filing. Never his notes.
CREATE TABLE q_items (
  id TEXT PRIMARY KEY,             -- line:<ownerId>:<sha256>:<n> | pic:<attachmentId>
  day TEXT NOT NULL,
  at INTEGER,
  at_basis TEXT NOT NULL,          -- receipt | stamp | neighbours | created | unknown
  source TEXT NOT NULL,            -- session-log | note | journal
  owner_id TEXT NOT NULL,          -- note or entry id (a picture's first owner)
  attachment_id TEXT,
  text TEXT,
  kind TEXT NOT NULL,              -- 5.3 and 5.4
  subkind TEXT,
  about TEXT,                      -- me | oracle | market | others
  timing TEXT NOT NULL,            -- live | after | unknown
  confidence REAL NOT NULL,
  decided_by TEXT NOT NULL,        -- answer | label | made | rule | reader | words | neighbours | time
  rule_id TEXT,
  reasons_json TEXT NOT NULL,      -- plain words, in the order they were checked
  reading_json TEXT NOT NULL DEFAULT '{}',
  sorter TEXT NOT NULL,            -- q-sort-1
  updated_at INTEGER NOT NULL
);
CREATE INDEX q_items_day ON q_items(day, at);
CREATE INDEX q_items_owner ON q_items(owner_id);
CREATE INDEX q_items_attachment ON q_items(attachment_id);

-- Every file imported into q (3.1, 3.2): for dedupe, the review's words and Undo.
CREATE TABLE q_imports (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,              -- oracle-alerts | chart-data
  file_name TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  imported_at INTEGER NOT NULL,
  rows INTEGER NOT NULL,
  added INTEGER NOT NULL,
  skipped INTEGER NOT NULL,
  zone TEXT,                       -- the clock its times were read on
  columns_json TEXT NOT NULL,      -- the header as found and what each column was used for
  warnings_json TEXT NOT NULL,
  undone_at INTEGER
);
CREATE UNIQUE INDEX q_imports_sha ON q_imports(sha256) WHERE undone_at IS NULL;

-- Every line of ORACLE's alert log (1.4). A line in several downloads is one row.
CREATE TABLE q_oracle_lines (
  id TEXT PRIMARY KEY,             -- sha256 of version|status|body|logged second
  import_id TEXT NOT NULL,         -- the first import that held it
  also_in_json TEXT NOT NULL DEFAULT '[]',   -- later imports that held it too (3.1, Undo)
  day TEXT NOT NULL,
  logged_at INTEGER NOT NULL,      -- the log's own time
  bar_at INTEGER,                  -- the 1-minute bar it belongs to (3.1)
  status TEXT NOT NULL,            -- confirmed | armed | cancelled | held-back | level | profile | other
  version TEXT,
  ticker TEXT,
  tf TEXT,
  model TEXT,
  side TEXT,                       -- long | short
  entry INTEGER, stop INTEGER, target INTEGER,
  target_name TEXT,
  r100 INTEGER,                    -- ORACLE's R as it wrote it, x100
  contracts INTEGER,
  no_trade TEXT,
  extra_json TEXT NOT NULL DEFAULT '[]',   -- parts q did not know, kept as written
  levels_json TEXT,                -- level and profile lines: [{name, price, at}]
  raw TEXT NOT NULL,
  parse TEXT NOT NULL              -- full | partial | raw
);
CREATE INDEX q_oracle_day ON q_oracle_lines(day, logged_at);
CREATE INDEX q_oracle_import ON q_oracle_lines(import_id);

-- One trading day of one contract from one source (1.5).
CREATE TABLE q_bars (
  day TEXT NOT NULL,
  contract TEXT NOT NULL,          -- MESZ26 | MNQZ26 (free feed) | MES1! (chart data)
  symbol TEXT NOT NULL,            -- MES | MNQ
  source TEXT NOT NULL,            -- tv | free
  tf_min INTEGER NOT NULL,         -- 1 for everything scored
  bars_json TEXT NOT NULL,         -- [[t, o, h, l, c, v|null], ...] t = the minute's start
  minutes INTEGER NOT NULL,
  holes_json TEXT NOT NULL,        -- missing minutes between the first and last bar: [[from, to], ...]
  first_at INTEGER,
  last_at INTEGER,
  fetched_at INTEGER NOT NULL,
  import_id TEXT,                  -- chart data only
  complete INTEGER NOT NULL DEFAULT 0,   -- no new minutes on the last two fetches, or chart data
  sha256 TEXT NOT NULL,            -- of bars_json
  PRIMARY KEY (day, contract, source, tf_min)
);

-- End-of-day question cards (5.6).
CREATE TABLE q_questions (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  ask TEXT NOT NULL,               -- picture-kind | line-kind (file questions are asked in the import's review)
  subject_json TEXT NOT NULL,      -- item id plus the text hash or attachment id the answer is tied to
  options_json TEXT NOT NULL,
  guess TEXT,                      -- q's best guess, shown with its reason
  made_at INTEGER NOT NULL,        -- the roll that made it
  answer TEXT,
  answered_at INTEGER,
  skipped INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX q_questions_day ON q_questions(day);
CREATE INDEX q_questions_open ON q_questions(day) WHERE answer IS NULL AND skipped = 0;

-- The day files (1.7).
CREATE TABLE q_days (
  day TEXT PRIMARY KEY,
  filed_at INTEGER,                -- NULL until its first roll
  file_json TEXT,                  -- QDayFile
  inputs_sha256 TEXT,              -- what it was built from (2.3)
  rules TEXT NOT NULL,             -- the rule versions it was built with
  dirty INTEGER NOT NULL DEFAULT 1
);
```

Two things live in the `settings` table, as the journal's config does: the row `q` holds `QConfig`
(learned rules, his chart's looks, the alert log's clock once known, the sorter's agreement count);
q's switches join `Preferences` (6.8).

**Why q stores what it derives.** The journal stores nothing derived (SPEC 3.1). q's day file is a
record as filed, with the rule versions that built it, so searches over many days are quick and an old
day reads the same tomorrow. It is rebuilt from its inputs, never edited.

**Size.** About 1,400 bars per contract per trading day, about 40 KB as JSON: two contracts make about
20 MB a year, a fifth of that in a backup's zip. Receipts and items are a few hundred small rows a day.

### 2.2 Migration

- `SCHEMA_VERSION` 2 to 3; `MIGRATIONS[2]` runs the SQL above in one transaction with the version bump.
  No existing table, column, index or row is touched, so every note, entry, picture, pin and setting
  stays exactly as it is.
- The existing upgrade path writes the safety copy `backups/notes-schema-v2-<time>.db` before the
  migration (`NotesDb.migrate`). An older app then refuses the file with the existing message
  (`SchemaTooNewError`); that copy is the way back.
- `NotesDb` gains a public `statement(sql)` (its cached prepare), so `QStore`
  (`src/main/store/qstore.ts`) shares its connection and transactions. `clearCollection()` also
  empties the q tables (used by Replace, 2.4).
- New optional journal fields need no migration (they live in `data_json`): `EntryData.missedKind?:
  'passed' | 'late' | 'wanted' | null`, kept by `sanitize.ts` like its neighbours.
- All q tables are made in stage 1 even when a later stage fills them; a later change of shape is a
  schema 4 migration (`ALTER TABLE ... ADD COLUMN`).
- Tests: open a schema 2 file with notes, trashed notes, entries, pictures and pins; after the upgrade
  every row and file is unchanged, the copy exists, the q tables are empty, and a second open does
  nothing.

### 2.3 Types (`src/shared/q/types.ts`)

```ts
import type { ClockMinutes, DayKey, Hundredths } from '../trades/types'

export type WindowKind = 'chart' | 'video' | 'chat' | 'other'
export type ReceiptKind = 'quick-note' | 'snapshot' | 'missed-key' | 'box' | 'paste' | 'line'
export type LineKind = 'seen' | 'idea' | 'missed' | 'signal' | 'trade' | 'reflection' | 'lesson' | 'study' | 'not-market' | 'unsure'
export type PictureKind = 'live' | 'look-back' | 'other-chart' | 'not-chart' | 'unsure'
export type MissedKind = 'passed' | 'late' | 'wanted'
export type TradeBadge = 'on-file' | 'said-only' | 'signal' | 'not-taken'
export type Timing = 'live' | 'after' | 'unknown'
export type Market = 'MES' | 'MNQ'
export type BarSource = 'tv' | 'free'

/** Where a fact came from. Every fact in a day file holds at least one. */
export type Src =
  | { k: 'bars'; source: BarSource; contract: string; from: number; to: number }
  | { k: 'oracle'; lineId: string }
  | { k: 'item'; itemId: string }              // one of his lines or pictures
  | { k: 'receipt'; receiptId: string }
  | { k: 'entry'; entryId: string }            // a journal entry: a taken trade or a missed setup
  | { k: 'answer'; questionId: string }
  | { k: 'calendar'; title: string; at: number }
  | { k: 'rule'; name: string }                // true by rule: a session's hours, a holiday

export interface QReceipt {
  id: string; kind: ReceiptKind; at: number; day: DayKey
  noteId: string | null; entryId: string | null; attachmentId: string | null
  text: string | null; textSha256: string | null
  symbol: string | null; price: Hundredths | null
  window: WindowKind | null; superseded: boolean
  meta: { from?: 'window' | 'display'; crop?: 'page' | 'none'; width?: number; height?: number; drawing?: boolean }
}

export interface Pane {
  rect: { x0: number; y0: number; x1: number; y1: number }
  timeframeMin: number | null          // from the candle spacing
  from: number; to: number              // the time the pane shows
  low: Hundredths; high: Hundredths     // the prices it shows (approx)
  lastCandleAt: number | null           // the newest candle's start
  confidence: number                    // the reader's
}
export interface PictureReading {
  panes: Pane[]
  look: { lookId: string | null; distance: number | null }
  market: Market | null
  live: { clock: boolean | null; open: boolean | null; price: boolean | null }
}
export interface LineReading {
  side: 'long' | 'short' | null
  levels: string[]                      // lexicon ids: pdh, asia-low, eqh, ...
  entry: Hundredths | null; stop: Hundredths | null; target: Hundredths | null
  timeWords: ClockMinutes[]             // "at 9:47"
  model: string | null                  // A, B, E when it is about ORACLE
  candidates: Array<{ kind: LineKind; score: number }>
}
export interface QItem {
  id: string; day: DayKey; at: number | null
  atBasis: 'receipt' | 'stamp' | 'neighbours' | 'created' | 'unknown'
  source: 'session-log' | 'note' | 'journal'; ownerId: string; attachmentId: string | null
  text: string | null
  kind: LineKind | PictureKind
  subkind: MissedKind | TradeBadge | 'drawing' | 'journal-role' | null
  about: 'me' | 'oracle' | 'market' | 'others' | null
  timing: Timing; confidence: number
  decidedBy: 'answer' | 'label' | 'made' | 'rule' | 'reader' | 'words' | 'neighbours' | 'time'
  ruleId: string | null; reasons: string[]
  reading: LineReading | PictureReading | null
  sorter: 'q-sort-1'; updatedAt: number
}

export type QResult = 'TARGET' | 'STOP' | 'AMBIGUOUS_SAME_BAR' | 'NOT_FILLED' | 'OPEN' | 'CANT_SCORE' | 'PENDING'
export interface QOutcome {
  result: QResult
  why: string | null                    // plain words: "no stop given", "the free feed skipped 2 minutes"
  rules: 'q-outcome-1'
  source: BarSource | null; contract: string | null
  knownAt: number; filledAt: number | null; endedAt: number | null
  touchedOnly: boolean                  // not filled: price touched the entry but did not trade through
  best: Hundredths | null; worst: Hundredths | null   // furthest for and against it while it ran (points)
  after: { group: 'ran-away' | 'came-back' | 'chop' | 'unclear'; ranPts: Hundredths } | null   // a STOP only (4.1)
}

export interface QQuestion {
  id: string; day: DayKey; ask: 'picture-kind' | 'line-kind'
  subject: { itemId: string; textSha256?: string; attachmentId?: string }
  options: string[]; guess: string | null; reason: string
  madeAt: number; answer: string | null; answeredAt: number | null; skipped: boolean
}

/** What the day page draws: the day file and everything its facts point at, in one answer. */
export interface QDayView {
  day: DayKey; file: QDayFile | null; filedAt: number | null
  items: QItem[]; receipts: QReceipt[]; oracle: QOracleLine[]; questions: QQuestion[]
  bars: Array<{ market: Market; source: BarSource; contract: string; minutes: number; holes: number }>
}
/** One row of q_oracle_lines, as 3.1 reads it. */
export interface QOracleLine {
  id: string; day: DayKey; loggedAt: number; barAt: number | null
  status: 'confirmed' | 'armed' | 'cancelled' | 'held-back' | 'level' | 'profile' | 'other'
  version: string | null; ticker: string | null; tf: string | null; model: string | null; side: 'long' | 'short' | null
  entry: Hundredths | null; stop: Hundredths | null; target: Hundredths | null; targetName: string | null
  r100: number | null; contracts: number | null; noTrade: string | null; extra: string[]
  levels: Array<{ name: string; price: Hundredths; at: number | null }> | null
  raw: string; parse: 'full' | 'partial' | 'raw'
}

export interface QRule {
  id: string
  when: Array<
    | { k: 'tag'; tag: string } | { k: 'prefix'; word: string } | { k: 'window'; is: WindowKind }
    | { k: 'look'; lookId: string } | { k: 'fileName'; starts: string } | { k: 'symbol'; symbol: string }
  >
  then: { kind: LineKind | PictureKind; subkind?: string }
  from: { questionId: string; at: number }
  fired: number; overridden: number; on: boolean
}
export interface QLook {
  id: string
  background: [number, number, number]; scaleText: [number, number, number]
  candleUp: [number, number, number] | null; candleDown: [number, number, number] | null
  font: string | null; glyphHeight: number | null   // which baked digit font the label reader matched
  examples: number                                  // certain snapshots it was learned from
}
export interface QConfig {
  v: 1
  rules: QRule[]; looks: QLook[]
  chartDelayMs: number | null           // how far his chart runs behind the clock, learned (5.3)
  alertZone: string | null; chartDataZone: string | null
  agreement: { checked: number; agreed: number }    // q's guesses against his answers
  indexedThrough: number                // notes edited after this are indexed at the next roll
}

export interface QDayFile {
  v: 1; day: DayKey; builtAt: number
  rules: Record<string, string>         // every rule set used, by name (section 10)
  bars: Array<{ market: Market; source: BarSource | null; contract: string | null; minutes: number; holes: number; from: number | null; to: number | null }>
  calendar: { weekday: string; holiday: string | null; rollWeek: boolean; news: Array<{ title: string; at: number }> }
  sessions: Array<{ id: string; name: string; from: number; to: number; high: Hundredths; highAt: number; low: Hundredths; lowAt: number; src: Src[] }>
  levels: Array<{ key: string; name: string; price: Hundredths; madeAt: number; takenAt: number | null
    how: 'swept' | 'broke' | 'untaken'; knownAt: number | null; ranPts: Hundredths | null; backInsideAt: number | null
    closes5m: number; oracleLineId: string | null; src: Src[] }>
  structure: Array<{ tf: '1m' | '5m' | '15m' | '1h'; kind: 'BOS' | 'CHoCH' | 'MSS'; side: 'up' | 'down'; at: number; knownAt: number; level: Hundredths; src: Src[] }>
  flips: Array<{ at: number; side: 'up' | 'down'; later: Array<{ tf: '5m' | '15m' | '1h'; at: number | null; pts: Hundredths | null }> }>
  zones: Array<{ kind: 'FVG' | 'OB' | 'displacement'; tf: string; side: 'up' | 'down'; top: Hundredths; bottom: Hundredths
    formedAt: number; knownAt: number; life: Array<{ state: 'tapped' | 'half' | 'filled' | 'closed-through'; at: number }>; src: Src[] }>
  context: { trend1h: Array<{ at: number; trend: 'up' | 'down' | 'none' }>; trend4h: Array<{ at: number; trend: 'up' | 'down' | 'none' }>
    opens: Array<{ name: string; price: Hundredths; src: Src[] }>; rangePts: Hundredths | null; usualRangePts: Hundredths | null
    mnq: Array<{ key: string; mes: boolean; mnq: boolean }>; watched: string[]; notWatching: string[] }
  moments: Array<{ id: string; from: number; to: number; killzone: string | null; items: string[]; timeframes: number[]; prices: Hundredths[] }>
  missed: Array<{ ref: Src; origin: 'key' | 'box' | 'entry' | 'words'; kind: MissedKind | null; madeAt: number | null
    verdict: 'live' | 'hindsight' | 'cant-tell'; moveAt: number | null; outcome: QOutcome | null }>
  spotted: Array<{ id: string; side: 'long' | 'short'; knownAt: number; entry: Hundredths; stop: Hundredths; target: Hundredths
    facts: string[]; oracle: 'fired' | 'not-in-log' | 'no-log'; outcome: QOutcome | null; src: Src[] }>
  signals: Array<{ lineId: string; outcome: QOutcome | null; his: 'took' | 'against' | 'passed' | 'away' | 'no-trades-imported' }>
  taken: Array<{ entryId: string }>
  youSaid: Array<{ itemId: string; level: string; bars: 'agree' | 'not-seen' | 'no-bars'; at: number | null }>
  calls: Array<{ itemId: string; madeAt: number | null; side: 'long' | 'short' | null; trigger: string | null; target: string | null
    status: 'triggered' | 'not-triggered' | 'unclear'; outcome: QOutcome | null }>
  lessons: Array<{ itemId: string; key: string; days: number }>
  recap: Array<{ text: string; src: Src[] }>
}
```

`inputs_sha256` of a day is the hash of: the `sha256` of each of its `q_bars` rows, its oracle line
ids, its items' ids and `updatedAt`, the answers that touch it, the revisions of its journal entries,
and the rule versions. A different hash marks the day dirty.

### 2.4 Backup and restore

- `BACKUP_FORMAT_VERSION` 2 to 3. `data.json` gains `q: { receipts, items, imports, oracleLines,
  questions, days, config }`. Bars travel as their own entries, `q/bars/<day>_<contract>_<source>_<tf>.json`,
  each listed in the manifest (`q.bars: [{ day, contract, source, tf, file, sha256 }]`) and checked
  against its hash on import, as pictures are. A bar file that fails its check is skipped and counted
  in the preview's warnings.
- Version 1 and 2 files import as today (no q part). An older app refuses a version 3 file with its
  existing message.
- **Merge**, table by table, what is here always wins: receipts, items, imports, oracle lines and
  questions are added when their id is new and skipped otherwise (an unanswered question here takes
  the answer of its twin in the file); bars are united by minute, the minute already here winning;
  a day file already here stays and is marked dirty; `QConfig` rules and looks are united by id.
  Note, entry and picture ids inside q rows are remapped through the import's own maps (as entry
  shots and `noteIds` are today).
- **Replace** restores exactly what the file holds: the q tables are emptied with the rest of the
  collection (`clearCollection`) and refilled from the file. A file without a q part (version 1 or
  2) leaves q empty, and the preview says so: "This backup was made before q existed. Replace leaves
  q's memory empty (its receipts, bars, signals and answers); Merge keeps them." The safety backup
  written before every Replace is format 3 and holds q, so nothing is lost.
- `exportBackup` counts nothing new in its summary line; the preview adds "q: N days filed, N signals,
  N days of bars" when the file has a q part.
- Tests: round trip of every q table and of bar files; a damaged bar file skipped with a warning;
  merge twice changes nothing the second time; merge remaps note and picture ids inside receipts and
  items; a version 2 file into a version 3 app (merge and replace, with the warning); replace keeps
  nothing of q from before but the safety copy holds it.

### 2.5 Trash, purge and pictures

- q never keeps a picture alive: `isAttachmentReferenced` does not look at q's tables. A picture that is
  gone leaves its item's facts with "picture deleted".
- Moving a note or entry to Trash changes nothing in q. Purging it for good (`purgeNotes`,
  `purgeEntries`), in the same transaction: its receipts' `text` becomes NULL (hashes and times stay),
  its items are deleted, and its days are marked dirty.
- Pictures that a missed setup shows are owned as today: by the session log's image node and by the
  missed entry's shot (one attachment, no copy, as "Log as a trade" does).

### 2.6 Main, window and IPC

Main (`src/main/q/`): `QStore` (2.2), `roll.ts` (the 5 PM roll and its catch-up, 5.6), `barKeeper.ts`
(3.3), `receipts.ts` (written from the hotkey controller, the image import and note saves). The pure
logic lives in `src/shared/q/` and is unit-tested without Electron. Pictures are read in the window's
existing chart-reader worker (`trades/chart/read.worker.ts`, extended with a `panes` job), because main
must stay free for the hotkeys: main sends the `q-read` event with the pictures to read and their
hints, and the window answers through `tn:q:pictures-read`.

| Channel | Payload → result |
|---|---|
| `tn:q:receipt` | `{ token?, kind: 'quick-note' \| 'box' \| 'missed-key', text, noteId?, entryId? }` → `{ id }`; main adds the time, the window in front from the hotkey's typing session when `token` names one, and the chart's symbol and price |
| `tn:q:day` | `{ day }` → `QDayView` (the day file, its items, lines, questions and outcomes, ready to draw) |
| `tn:q:month` | `{ month }` → marks per day (6.3) |
| `tn:q:questions` | `{ day? }` → `QQuestion[]` |
| `tn:q:answer` | `{ id, answer \| 'skip' }` → `{ question, item, rule? }` |
| `tn:q:import-check` | `{ name, text }` → the review (3.1, 3.2) with a token |
| `tn:q:import-run` | `{ token, zone?, market? }` → what was added, skipped and warned |
| `tn:q:import-undo` | `{ importId }` → `{ ok }` |
| `tn:q:pictures-read` | `{ readings }` from the window, after `q-read` |
| `tn:q:read-now` | `{}` → files every dirty day now, outside the schedule (his button, 6.2) |
| `tn:q:rules` / `tn:q:rule` | → the rules; `{ id, on }` → the rules |
| `tn:q:ask` / `tn:q:counts` | stage 7 (5.8) |

Events: `q-filed` `{ days }`, `q-questions` `{ open }`, `q-read` `{ jobs }`. `Library` gains `q` (a
`QStore`), reached by the desktop tests through `__tnTest.library` as the journal is.

## 3. Imports

All three are local and free. A dropped or offered file is read in main, shown in a review, and
nothing is saved before he presses Import. One Undo takes a whole import back.

**Ways in**, the journal's own: a `.csv` dropped anywhere on the Trades tab, "⋯ → Import…", and the
Downloads check (`src/main/importFiles.ts`). The check today reads each recent `.csv`'s first line;
it now reads its first 4 KB and offers a file when it is a copier export (as now), an ORACLE alert log
(a line in those 4 KB contains `ORACLE v` and a digit), or TradingView chart data (a header with
`time`, `open`, `high`, `low`, `close`). The window then opens the review for that kind.

### 3.1 ORACLE's alert log

TradingView's alert log can be downloaded as CSV. It keeps 30 days and the newest 100 triggers per
alert, so he downloads it after each session (ORACLE's guide says so). **Its exact columns are not
known until a real file is seen**, so the reader is built to find what it needs and to say what it
could not.

**Reading** (`src/shared/q/alerts.ts`, pure):

1. Cells by the journal's `parseCsv` (quotes, doubled quotes, CR LF, a BOM).
2. The header: the first row with two or more non-empty cells and no `ORACLE v` in it.
3. The message column: by name (`description`, `message`, `text`, `alert message`, any case); else the
   column in which most rows start with `ORACLE v` and a digit.
4. The time column: by name (`time`, `date`, `fired`, `triggered`, `timestamp`); else the column in
   which most cells read as a moment. Read: ISO 8601 with `Z` or an offset (exact); `YYYY-MM-DD HH:MM[:SS]`
   and `M/D/YYYY h:mm[:ss] AM` (no zone); UNIX seconds or milliseconds.
5. Optional: ticker (`ticker`, `symbol`), name (`name`, `alert name`), id (`id`, `alert id`).
6. **The clock of zoneless times**, in this order: the one remembered (`QConfig.alertZone`); else the
   one under which the log's own times agree with the times written inside the level lines ("taken at
   07:42 CT"), to the minute, for at least 80 % of those lines (tried: UTC, Chicago, New York, this
   computer's zone); else asked once in the review, and remembered.
7. A row whose message does not start with `ORACLE v` is from another script: skipped, counted.

**The message** (ORACLE v0.1.5 writes these; the parts are found by their words, not their place):

```
ORACLE v<version> CONFIRMED · <ticker> <tf> · <model> <LONG|SHORT> · entry <price> · stop <price> · target <name> <price> (<r>R) · <n> contracts [· NO TRADE: <why>]
ORACLE v<version> ARMED · <ticker> <tf> · <same body as above> [· NO TRADE: <why>]
ORACLE v<version> ARMED cancelled · <ticker> · <model> <side> · entry ... (<r>R)
ORACLE v<version> · <ticker> · <name> <price>[, <name> <price> ...] taken at <HH:MM> CT
ORACLE v<version> · <ticker> · <profile> <POC|VAH|VAL> <price> touched at <HH:MM> CT
```

- "stop too wide for my risk" in place of the contracts leaves `contracts` empty.
- A status word q does not know (a later version's, such as a held-back line) gives status `other`
  unless it is in the reader's version table; its body is still read for model, side and prices.
- Any ` · ` part q does not know is kept as written in `extra` and shown under the line, never dropped.
- Prices: digits with optional thousands commas and decimals, to hundredths. Off the 0.25 grid: parse
  `partial`, flagged, not scored.
- A line that cannot be read at all: status `other`, parse `raw`, shown as "a line q couldn't read".

**Times.** `logged_at` is the log's time. A CONFIRMED line fires at its bar's close, so its bar is the
minute that ended at or just before `logged_at`: `bar_at` = the start of the minute of `logged_at`,
less one minute. An ARMED line's bar is the minute holding `logged_at`. Level and profile lines keep
the minute they name, on the day of `logged_at`. Day: `q-day-1` of the bar.

**Dedupe.** A line's id is the hash of its version, status, body and logged second (with the file's
alert id when it has one), so a line in several downloads is kept once; a later import that holds it
adds its own id to the line's `also_in_json`. The same file twice is "Already here" (its hash).

**Undo** of an alert-log import takes away the lines only it held; a line another import still holds
stays, credited to that import. The import's row stays, marked undone, so the same file can come in
again.

**The review**: "ORACLE alert log · 41 lines · 9 signals (6 confirmed, 2 armed, 1 cancelled) · 28 level
lines · 4 not read · 3 already here · Mon Dec 1 to Tue Dec 2". Warnings in plain words: lines not read
(each shown), lines from other scripts, "One alert has 100 lines in this file: TradingView keeps only
the newest 100, so older ones may be gone", a ticker other than MES or MNQ (kept, scored only with its
bars). Import (Enter), Cancel (Esc).

**To verify on his first real file** (then this section is updated and the reader's tests gain a
made-up file of the same shape; his own file is only ever read by a test when `Q_ALERTS_REAL` names it,
as `IMPORT_REAL` does today, and is never committed):

1. The column names and order, and which column holds the whole message (and whether long messages are cut).
2. The time column: its format; its clock (UTC, his TradingView clock, or the computer's); to the second or the minute.
3. Whether that time is when the alert fired or the bar's time (this decides `bar_at`).
4. One row per trigger; the order of rows.
5. How the ticker is written (`MES1!` or `CME_MINI:MES1!`).
6. What a file looks like when one alert has passed 100 triggers.
7. Which statuses appear with his alert settings.

**Asks of ORACLE** for its next version (each needs his go and a line in ORACLE's log): keep the frame
`ORACLE v<version> <STATUS> · <ticker> <tf> · <body>` and add new facts as ` · <KEY>: <value>` parts;
write the bar's own time in signal lines (` · bar 09:31 CT`), so a signal's bar never depends on how
the log stamps time; send the setups it holds back as `HELD BACK` lines with the check that failed, so
the background record reaches q.

### 3.2 TradingView chart data

On Plus and above, "Download chart data…" in the chart's top menu saves a CSV of what the chart has
loaded (Plus keeps about 10,000 bars: about 7 trading days of 1-minute bars). **What it holds** (to be
verified on his first file): a header, then one row per bar of the chart's timeframe: `time` (ISO 8601
with the chart's offset, or a UNIX time, as chosen in the download's own options), `open`, `high`,
`low`, `close`, then one column per plot of each indicator on the chart, named by the plot's title
(Volume among them when the volume indicator is on). Drawings (lines, labels, boxes) are not in it.
The symbol is not in the rows; the file name is expected to carry it.

**Reading** (`src/shared/q/chartData.ts`, pure):

- Header names in any case; `time`, `open`, `high`, `low`, `close` are needed; a volume column is kept
  when there is one; every other column is listed in the review as "not kept" (by its name).
- Timeframe: the most common step between rows. Only 1-minute files are used for scoring and the day
  file; other timeframes are refused with that reason ("This is the 5-minute chart. Download it from
  the 1-minute chart.").
- Market: from the file name when it names MES, ES, MNQ or NQ (continuous `1!` or a dated contract);
  else from the prices, against the free feed's bars at the same minutes (95 % of shared minutes within
  1 point names it); else asked in the review.
- **Back-adjusted charts.** When the shared minutes all differ from the free feed's by one constant of
  a point or more, the review warns: "These prices look moved by 40.25 points, as a chart with back
  adjustment shows them. Turn it off and download again." Such a file is not used for scoring.
- Rows are split into trading days (`q-day-1`) and stored per day as source `tv`. A later chart-data
  file for the same days replaces them (the chart's history is final). Undo removes the bars that
  import wrote; days it had replaced come back only by importing their file again, and the Undo's
  toast says so.
- Zone: an ISO time with an offset is exact, a UNIX time is exact; an ISO time without one is read on
  the zone asked once in the review and remembered (`QConfig.chartDataZone`).

**The review**: "Chart data · MES · 1-minute · Mon Dec 1 6:00 PM to Tue Dec 2 4:00 PM · 1,380 bars · 2
trading days · replaces the free feed for those minutes · 9 indicator columns not kept". To verify on
his first file (then as in 3.1, with `Q_CHARTDATA_REAL`): the time formats offered and their zone; the
file name; which columns appear; how a continuous symbol and back adjustment show.

### 3.3 The free feed, kept per trading day

The News tab already reads one-minute bars from Yahoo Finance's public chart data, for the contract on
its chart, and keeps none. q keeps them, per contract, per trading day:

- **Per contract, not continuous.** The continuous series jumps on the roll day (the price of the next
  contract appears in the middle of a session). So q asks for the dated contracts
  (`MES<month code><yy>.CME`, `MNQ<month code><yy>.CME`, a form seen answering from that feed): the front
  contract by `rollNote` in `bias/dates.ts`, and in the roll week (roll Monday to expiry Friday) the next
  one as well. A signal or setup is then scored on the contract whose bars hold its prices (3.4).
- **Requests**: the same hosts as the News tab (`isAllowedUrl` unchanged), interval one minute, a span
  of at most 7 days each (`period1` and `period2`, a new builder beside `chartUrl` in
  `bias/sources.ts`). One request at a time, at least 5 seconds apart; when the News tab's service is
  cooling down after "too many requests", the keeper waits for it.
- **When**: at each roll, for the day that ended; at start-up, for every trading day of the last 25 that
  is not yet `complete`. A day is `complete` when two fetches in a row brought no new minute. Nothing is
  fetched while the market is open except at start-up catch-up.
- **No stand-in.** When a contract does not answer, the day says "no bars kept (the feed did not
  answer)"; the continuous series is never used for kept bars.
- **Labelled** everywhere: "free feed (unofficial)". It runs 10 to 30 minutes behind and can skip
  minutes or stop; on the days looked at so far, skipped minutes were few and in the overnight hours.
- Settings: "Keep each day's one-minute bars from the free feed" (on), and the README's "What goes
  online" gains one line saying so.
- **To verify** while building: that the dated contracts answer for 1-minute bars; how far back they
  reach (expected about 30 days) and the largest span one request may ask; how often minutes are skipped
  in each session (the first two weeks of kept days say).

### 3.4 Dedupe, time zones and contracts

- Everything is stored as ms UTC and shown in Chicago time; the trading day is `q-day-1`.
- Bars are keyed by day, contract, source and timeframe; a minute is kept once per source. The best
  source for a minute is chart data, then the free feed.
- **A hole** is a minute missing between a day's first and last bar while the market is open
  (`futuresOpen`). The time before the first bar and after the last is coverage, said in words ("from
  5:00 PM to 3:58 PM"), not holes.
- **Which contract**: a signal's ticker may name a dated contract (that one is used) or a continuous one
  (`MES1!`). For a continuous one, and for his setups, q takes the contract whose close at the setup's
  moment is nearest its entry (with no entry, its stop), and only when that is within 0.5 % of it; the
  two contracts of a roll week sit further apart than that. When none is, the result is "Can't score:
  these bars are not this chart's prices". The 0.5 % is part of `q-outcome-1`.

## 4. Scoring

### 4.1 The outcome rules (`q-outcome-1`)

The fill, target, stop and same-bar rules are those of ORACLE's own scoreboard (its spec, 12.1), so a
signal reads the same in both places. Where the trade ends (the 4:00 PM close) and "Can't score" are
q's own, because q scores whole trading days from kept bars rather than the bars a chart has loaded.

| Step | Rule |
|---|---|
| Needs | A side, a stop and a target, on the right sides of the entry (long: stop < entry < target). Missing or out of order: `CANT_SCORE` ("no stop given", "the stop is above the entry"). No entry: entered at the open of the first bar, one tick worse. |
| Starts | At the first 1-minute bar that opens at or after `knownAt`: a signal's bar close, a missed setup's moment (1.2), a spotted setup's `knownAt`. Nothing before it is read. |
| Ends | At 4:00 PM Chicago of its trading day (on an early close, the day's last bar). Starting at or after it: `CANT_SCORE` ("after the close"). |
| Fill (limit entry) | Long: a bar trades at or below entry minus one tick. Short: at or above entry plus one tick. A touch of the entry alone is not a fill (`touchedOnly`). |
| Target | Long: a bar trades at or above target plus one tick. Short: at or below target minus one tick. |
| Stop | Long: a bar trades at or below the stop. Short: at or above it. |
| Before a fill | Target reached first: `NOT_FILLED` ("ran to the target without filling"). |
| In one bar | Fill and target: `AMBIGUOUS_SAME_BAR`. Stop and target: `AMBIGUOUS_SAME_BAR`. Fill and stop (and not the target): `STOP` (price passes the entry before the stop). |
| At the end | Filled and neither hit: `OPEN` ("still open at the close"). Never filled: `NOT_FILLED`. |
| Bars end early | The day's bars stop before the end and the day is not complete: `PENDING` (no result yet; scored again with new bars). |
| A hole | Free feed: a hole before it is decided gives `CANT_SCORE` ("the free feed skipped 9:41 to 9:42"). Chart data: a missing minute is a minute with no trades, and the walk goes on. |
| Prices | The contract is the one 3.4 picks; when none fits: `CANT_SCORE` ("these bars are not this chart's prices"). |

Each outcome also holds, as facts for that one item (never averaged): when it filled and ended, the
furthest it went for and against it while running (`best`, `worst`, in points), the source and the
contract. Nothing is money, and nothing is R except ORACLE's own R, shown as ORACLE wrote it.

**After a stop** (`q-follow-1`, review only, never a live cue): over the next 60 minutes, **Came back**
when price trades through the target by a tick; **Ran away** when it moves two stop distances past the
stop before returning to the entry; else **Chop**; both inside one bar: **Unclear**. Shown as
"Stopped, then ran 12.25 points the other way" with its group.

### 4.2 What is scored

| Item | Levels from | `knownAt` |
|---|---|---|
| ORACLE `confirmed` (and `held-back`, apart) | the line | the bar's close |
| His missed setups (journal, notes) | his words | the setup's moment (1.2) |
| His calls with numbers | his words | when written |
| q-spotted setups | `q-spot-1` (5.8) | `knownAt` of the shift |

Taken trades are not scored (they are real; the journal shows them). Their bars give facts only: best
and worst while held and the price 15 and 60 minutes after the exit, flagged when the entry or exit
minute holds the extreme (the order inside that minute is unknown).

### 4.3 Counts

- A count line always holds every result and its n: "Target first 3 · Stop first 5 · Both in one minute
  1 · Not filled 2 · Still open 0 · Can't score 1 · 12 signals on 4 days · hypothetical, free feed".
- Groups: ORACLE version and model; killzone; side; source; seen live against hindsight; missed kind;
  origin (his, q-spotted). A group never mixes shelves, versions or sources.
- No percentage, odds or "win rate" anywhere. When a group holds 30 or more decided items over 30 or
  more trading days, a share may show beside the counts ("17 of 31 target first"), with its 95 %
  Wilson range and the words "hypothetical"; below that it reads "unmeasured".
- `PENDING` and `CANT_SCORE` are counted and shown, never folded into another result.

## 5. Recognition

Everything here is automatic, local and rule-based. Each label shows its reasons in plain words; one
click changes it, and his choice wins (`decided_by: 'answer'`).

### 5.1 Facts recorded at the moment

These are certain, so they settle most items before any rule runs: the receipt (kind, time, window in
front, symbol and price), the picture's origin (hotkey snapshot, missed key, paste, drawing in the
app, journal picture with a role), the note it is in (session log or other, its tags, its title), and
the journal entry it belongs to.

### 5.2 The window in front (`q-window-1`)

When a hotkey fires, main already notes the window in front to give the keyboard back
(`foreground.ts`). It now also reads that window's title (`GetWindowTextW`) and its program's file name
(`QueryFullProcessImageNameW`), turns them into one kind, and drops both at once: titles are never
stored, logged or sent to the window.

| Kind | When (first match wins) |
|---|---|
| `chart` | the title reads as a TradingView chart (`parseTradingViewTitle`) |
| `video` | YouTube, Twitch, Vimeo or Kick in the title; or a video player program |
| `chat` | Discord, Telegram, WhatsApp, Slack, Messenger, Teams or X in the title or the program |
| `chart` | TradingView, Tradovate or another trading platform in the title or the program |
| `other` | anything else, the notes included |

`null` when nothing could be read (not on Windows, or the native module did not load). A pure
function `windowKind(title, program)` is unit-tested with a table; a test asserts that after a hotkey
with a title containing a made-up secret, the secret is nowhere in the database or the logs. Settings:
"Note the kind of window in front when I press a hotkey (chart, video, chat or other; never its
title)" (on).

### 5.3 The picture sorter

**Kinds**: **Live** (his chart, at the moment), **Look-back** (his chart, but scrolled back, replayed
or old), **Other chart** (another market, or someone else's chart), **Not a chart** (a post, a slide, a
photo, a sketch), **Unsure**. Rules in order: the first that gives a kind decides; a rule that says "go
on" passes what it found to the next.

| # | Rule | Gives |
|---|---|---|
| 1 | Drawn in the app (the image node's `drawing` mark) | Not a chart (sketch), certain |
| 2 | His answer for this picture, or a learned rule that matches it (5.5) | that kind |
| 3 | A snapshot whose caption names a symbol other than MES, ES, MNQ or NQ | Other chart, certain |
| 4 | Read with the chart reader, every pane (below). No price and time scale on any pane: Not a chart when its look is not his (sure when fewer than 3 number labels were found at all); when it is his look, a snapshot taken with the market open is Live (likely, "scales not read"), anything else Unsure | |
| 5 | Price span against the day's MES and MNQ bars at the pane's times: neither: Other chart, sure; one: that market, go on | |
| 6 | A journal picture with a role (morning, chart, entry ...) or a snapshot with his symbol: his chart, go on to 8 | |
| 7 | Look against his learned looks: far from all of them: Other chart, likely; else go on | |
| 8 | **Live check**, on the pane with the shortest candles: (a) the newest candle holds the capture moment, allowing for his chart's delay; (b) the market was open then; (c) the pane's prices hold the caption price, or the bars' price at that minute. All three: **Live**. (a) fails: **Look-back**. (a) passes and (c) fails: **Look-back** (replay or another day). | |
| 9 | Nothing settled it | Unsure |

- **Panes.** The chart reader today reads the one pane that holds the most trades. q needs every pane
  of a split layout: `readPanes(image, hints)` finds each price scale, the rows of its pane and the time
  scale under it, and reads each pane on its own with the existing code. Each pane gives its timeframe,
  time span, price span, newest candle and confidence; only panes read at 0.9 or more count. The newest
  candle is already found inside `readChart` (`candleTest().lastCandle`) and is now returned as
  `lastCandleAt`.
- **His chart's delay** (`QConfig.chartDelayMs`): learned from certain snapshots (TradingView caption,
  market open) as the median of capture moment minus the newest candle's end, once 5 agree within a
  minute. A chart on delayed data is then still read as live.
- **His chart's look** (`q-look-1`): from certain snapshots (caption with his symbol, live check passed)
  q keeps up to 5 looks, each the median of at least 3 examples: plot background colour, price label
  colour, up and down candle colours, and the digit font and glyph height the label reader matched. A
  picture matches a look when its background is within 8 per channel and either the font or both
  candle colours (within 16) agree. A new theme makes a new look after 3 certain examples.
- What each kind feeds: Live goes into the day file and "what he saw then"; Look-back of the same day
  into the day file only; Look-back of another day, Other chart and Not a chart are study and stay out
  of every market count.
- Picture-read prices and times are "approx" and never score anything.

### 5.4 The line sorter

**Kinds**: Seen, Idea (a plan or a call), Missed, Signal talk, Trade talk, Reflection, Lesson, Study,
Not market, Unsure. **Who it is about comes first**: a line about ORACLE is Signal talk even when it
holds trade words ("the A short got stopped" is about the signal, not about him).

| # | Rule | Gives |
|---|---|---|
| 1 | His own label: a first word `saw:`, `idea:`, `plan:`, `missed:`, `sig:`, `lesson:`, `rule:`, `study:` (after a quick note's time); his answer for this line; a learned rule | that kind (certain; from a learned rule, likely) |
| 2 | Where and how: a note tagged as study by a rule ("Backtest", "Study", "Replay" by default); the window in front was `video` | Study |
| 3 | When: written on the weekend, in the 4 to 5 PM break, or with the market shut | never Seen-live: Reflection, Lesson, Study or a recap (Seen, after) |
| 4 | **Who**: ORACLE, "signal", "armed", "fired", or a model letter with a side | Signal talk |
| 4 | **Who**: "I", "my", "me" with took, entered, bought, sold, longed, shorted, filled, got stopped, my stop, my tp, and a price or a size | Trade talk, with its badge (1.1) |
| 4 | **Who**: someone else (a mentor, a chat, "ICT says", a handle) | Study |
| 5 | **Words**: "would have", "missed", "didn't take", "should have", "sat out", "wanted to ... but" | Missed, with its kind (1.2) |
| 5 | "if", "looking for", "want to see", "expecting", "bias", "draw on", "watching for" | Idea |
| 5 | swept, ran, tapped, rejected, broke, took out, taken, filled, with a level or a price | Seen |
| 5 | a feeling (the reader's mindset list) | Reflection |
| 5 | "lesson", "rule", "next time", "never", "always", "wait for", an order to himself | Lesson |
| 5 | a definition, a link to a video, another date, prices far from that day's range | Study |
| 5 | no market word at all (Organize's own test, `classifyStatement`) | Not market |
| 6 | Neighbours: within 60 seconds of a Live picture | live timing; leans to Seen or Idea |
| 7 | Nothing settled it, or two kinds score within a hair | Unsure |

Rules 1, 2, 4 and 5 give a kind, the first that fits deciding; rules 3 and 6 only set the timing (3
also rules out Seen-live); rule 7 is what is left.

- The word lists are the app's own: `organize.ts` (`KEYWORDS`, `PHRASES`, `LABELS`, `IMPERATIVE_STARTS`),
  `trades/reader/lexicon.ts` (levels, setups, mindset, mistakes) and `trades/dayreader/scan.ts`
  (`UNREAL`, `CLOCK_NOUNS`). The sorter adds no list of its own except its first-word labels.
- **Timing**: live when it has a receipt from market hours and is not a recap; after when written outside
  them or 60 minutes or more after the moment it names; unknown with no receipt.
- **Level lines** ("london high taken") become "You said" facts at their receipt's minute, checked
  against the bars at filing: "bars agree, 10:31" or "bars don't show it".
- **News**: any item from 5 minutes before to 30 minutes after a high-impact US release carries
  "CPI 7:30, +3 min" (the release from the News tab's calendar, copied into the day file).

### 5.5 Confidence and learned rules

| Word | Confidence | From |
|---|---|---|
| Certain | 1.0 | how it was made, his own label, his answer |
| Sure | 0.9 or more | two or more rules agree |
| Likely | 0.6 to 0.9 | one rule, or a learned rule |
| Unsure | under 0.6 | rules disagree, or none fits |

- **A learned rule** is made from each answer: its condition is the strongest single fact the item has,
  in this order: his first-word label, a note tag, the window kind, the look, the start of a pasted
  file's name, the caption's symbol. It applies at Likely (0.75), so the same kind of item is not asked
  again.
- An answer that goes against a rule counts as an override; a rule overridden twice, and more often than
  it fired, switches itself off and is listed as "q stopped using this".
- The rules are listed in the q panel (6.2) with what made each one, how often it fired and was
  overridden, a switch and a delete.
- **Agreement**: each answer or change of label is compared with q's guess: "q's guess matched yours 37
  of 40 times". A share appears only from 30 checked.

### 5.6 The 5 PM roll and the end-of-day questions

**The roll** (`src/main/q/roll.ts`, scheduled like the daily banner): at 5:00 PM Chicago, Sunday to
Friday, and at start-up or wake for every roll missed in the last 25 days. In order, each step on its
own (one failing leaves the others):

1. Keep the bars of the day that ended (3.3).
2. Index the notes and journal entries edited since the last roll: lines and pictures become items;
   line receipts whose line is no longer in its note are marked superseded (1.3).
3. Read the pictures not read yet, in the window's worker (2.6).
4. Sort lines and pictures (5.3, 5.4).
5. Build every dirty day's file (1.7): market facts (5.7), moments, calls, lessons (5.8), scoring (4).
6. Make the questions of the days just filed.
7. Tell the window (`q-filed`, `q-questions`).

Reading pictures (step 3), the one heavy step, runs only in the quiet window (4:00 to 7:00 PM
Chicago, weekends and market holidays) or when he presses "Read now" in the q panel. A catch-up
outside the quiet window does steps 1, 2, 4 and 5 (well under a second a day, past the network) and
holds step 3 and the questions until the next roll. An import or an answer re-files its own past days at once (light work,
his own action; any new questions still wait for the next roll). Nothing runs at rest between rolls.

**Questions** are made only at the roll and never pop up: the day page and the calendar show that they
wait (6.1, 6.3), and he answers when he likes.

- **Which**: every Unsure item that **matters**, as many as needed. An item matters when its label
  changes a count or a day-file fact: a line whose two best kinds include Missed, Idea, Signal talk or
  Trade talk; a picture that is in a moment, belongs to a missed setup, or is the only sign he was
  watching a killzone; a trade talk line with no import to match. Unsure items that do not matter are
  never asked and stay out of stats.
- **Order**: missed setups and calls first, then pictures in moments, then the rest, oldest first.
- **A card**: the picture or the line with its time; q's guess and its reason; one button per answer
  (picture: Live · Look-back · Not my chart · Not a chart; line: Seen · Plan · Missed · Signal · My
  trade · Study · Not market); Skip. Keys 1 to 7, S skips, Esc leaves. A missed setup's kind is never
  asked: unsaid, it is "kind not said".
- Skipped cards stay on their day, shown there and nowhere else; an item never answered stays out of
  stats. The next roll shows only its own day's cards and one line: "12 older questions are waiting".
- Questions about files (which clock an alert log uses, which market a chart file is) are asked in
  the import's review instead, once, and remembered.

### 5.7 Market facts from bars (`q-market-1`)

From the day's best 1-minute bars; higher timeframes are built from them on clock boundaries (5m, 15m,
1H; 4H from 5:00 PM). The settings mirror ORACLE v0.1.5's defaults, so the day file reads like his
chart, but they are q's own, frozen under this name. Every fact holds `knownAt`.

| Fact | Rule |
|---|---|
| Sessions | His journal's killzones, in Chicago time (defaults: Asia 7:00 to 11:00 PM, London 1:00 to 4:00 AM, NY AM 7:30 to 10:00 AM, NY PM 12:30 to 3:00 PM); silver bullet hours from his macros. The windows used are written in the day file. |
| Named levels | PDH and PDL (the day session 8:30 AM to 4:00 PM, as the News tab and the Session Map measure them), each session's high and low, the earlier days' session highs and lows up to 5 trading days back, PWH and PWL (when the whole week before is kept), the weekly and daily opening gaps (NWOG, NDOG), the opens at 5:00 PM, midnight New York and 8:30 AM |
| Pools | Swing highs and lows on the 1m (5 bars each side; known 5 bars later) within 2 ticks of an untaken one make equal highs or lows, "EQH ×3" |
| Taken | The first bar after the level was made that trades through it by a tick |
| Swept or broke | Judged at the close of the 15-minute bar in which it was taken: back inside, **swept**; beyond, **broke** (`knownAt` = that close). Also kept: how far it ran, when price was back inside, how many 5-minute bars closed beyond, and whether a 1-minute close came back inside within 2 bars (ORACLE's own test) |
| Structure | On 1m, 5m, 15m and 1H: swings with 5 bars each side; **BOS** a close beyond the last swing with the trend; **CHoCH** the first close beyond the last swing against it; **MSS** a CHoCH whose leg holds a displacement candle (body at least 1.2 × the ATR(14) of the 14 bars before it). `knownAt` = the breaking bar's close |
| Flips | At each 1m CHoCH, the next CHoCH the same way on 5m, 15m and 1H that day: when, and how many points from the 1m's: "the 15m turned 42 min and 18.50 points later; the 1H not by the close" |
| Zones | FVGs on 1m, 5m, 15m, 1H, 4H and D (a gap of 2 ticks or more between candles 1 and 3; known at candle 3's close), with their life: tapped, half filled, filled, closed through (on their own timeframe's close); order blocks (the last opposite candle before a displacement leg that broke structure and left an FVG); displacement candles |
| Trend | 1H and 4H trend at each of their closes (the side of their last BOS or CHoCH) |
| MES and MNQ | The levels both took, the ones only one took, from the same minute |
| Usual range | The mean of the last 10 complete trading days' ranges (a holiday's short day left out); said only with 5 or more |

Each detector has a future-blinding test: for many cut points, running it on the bars up to the cut
gives exactly the facts with `knownAt` at or before the cut that the full run gives.

### 5.8 Moments, calls, lessons, q-spotted setups

- **Moments** (`q-moments-1`): two or more of his snapshots and lines with no gap over 120 seconds form
  one moment: its span, killzone, items, the timeframes of its pictures, the caption prices. A killzone
  with none of his items is "not watching", which never means "nothing happened". A moment means he
  looked closely, and is shown that way.
- **Calls** (`q-calls-1`): an Idea line with a side or a named level is a call: when written (its
  receipt), its trigger (the level after "if", "when", "on" or "after a sweep of") and its target (the
  level after "to", "back to", "target" or "draw"). After the day: **triggered** when its trigger was
  taken after it was written and before 4:00 PM; **not triggered**; **unclear** when no trigger was read.
  A hypothetical result only when the words give numbers; otherwise "unmeasured". Ledger: "calls 14,
  triggered 6, measured 0".
- **Lessons** (`q-lessons-1`): Lesson lines go into one book. Two lessons are the same when they share
  two or more content words and at least 60 % of their content words (stop words out, simple plural
  and tense endings off). Each shows on how many days he wrote it: "written on 6 days".
- **q-spotted setups** (`q-spot-1`, q's own read, never called ORACLE's): a named level or pool taken
  inside a killzone; within 20 1-minute bars a 1m CHoCH the other way whose leg holds a displacement
  candle; entry at the middle of the first FVG of that leg (to the tick, toward the market), stop one
  tick past the extreme since the take, target the nearest untaken opposite pool at least 30 ticks away;
  `knownAt` = the CHoCH bar's close; one per take. Each holds, as facts at `knownAt`: the 4H, 1H and 15m
  trend, the killzone, where price sat in the 1H range, the target's distance in ticks, and whether
  ORACLE's log has a signal that side within 3 bars ("ORACLE fired", "not in ORACLE's log", "no log
  that day"). That shows what a gate would have done without claiming why ORACLE was silent. If an
  ORACLE replay of the same bars becomes available as a file, it is imported as `held-back` lines
  (3.1) and shown beside these.
- **Both saw it**: a q-spotted setup and a missed setup of his within 5 minutes and on the same side
  show together, "you and q both saw this"; one alone says so too.
- **Ask and counts** (stage 7): a plain-words question ("every triple EQH sweep in Asia") is matched
  word by word to fixed fields (level and pool names by the reader's lexicon, swept or broke, session,
  weekday, timeframe, model, side, result); words it did not understand are shown, never guessed. The
  answer repeats the filter in plain words, lists the matching days with their pictures side by side,
  and counts with n. "Reversed" means, after the take, 30 ticks back through the level within 60
  minutes before 30 ticks further beyond (`q-follow-1`).

## 6. What he sees

### 6.1 The day page

Below the trades (DAY.md 5.3), only when it holds something, in this order:

1. **Questions**: "q has 4 questions about this day · Answer" (6.2's cards, in place).
2. **Missed setups**: one card each: time, side arrow, kind, where it came from ("your key", "your
   box", "your entry", "your words", "q spotted"), his words or a thumbnail, the levels or "no
   levels", the receipt verdict ("Written 9:31, before the move at 9:36", or "Hindsight: written
   11:40, after the move at 9:36"), and the result: "Target first (hypothetical, free feed)" or "Can't
   score: no stop given".
3. **ORACLE's calls**: one row per line: time, model, side, entry, stop, target, R as ORACLE wrote it,
   NO TRADE and its other parts, the result (hypothetical), and his column: Took it · Passed · Went
   against · Away · No trades imported yet (1.4). The match rule sits in one quiet line under it.
4. **What the market did**: the recap sentences, then, folded until opened: sessions, levels taken,
   structure by timeframe with the flips, zones, context. Every fact opens its source (the bars around
   it, the alert line, his note or picture).
5. **The day in order**: one column of everything with a time: his lines and pictures, missed setups,
   trades in and out, ORACLE's lines, q's market facts, releases. Filters: all · mine · market ·
   ORACLE. A picture opens a flip-through of the day's pictures in order, with trades and signals drawn
   on the ones read for sure.
6. **Calls and lessons**: the day's calls with their status, its lesson lines with their counts.

Nothing in these sections asks to be filled. Today, before its roll, shows only what he captured
(receipts), never q's analysis. The day's chart (IMPORT.md 5.2) gains missed setups as dashed boxes
(M1, M2) and signals as a small mark with the model letter, with one switch to hide them.

### 6.2 The q panel

A fifth view in the Trades strip: `Calendar | Trades | Stats | Study | q`. From the top:

- **Questions waiting** (when any), as cards.
- **Ask** (stage 7): one box, "Ask about past days".
- **Counts**: the signals, missed setups and spotted setups by group (4.3), each tile with its n, and
  "hypothetical" where it applies.
- **Calls** and **Lessons** (the book with its repeat counts).
- **What q learned**: the rules (5.5) and the agreement count.
- **Data**: each recent day's bars (source, minutes, holes), each import with its Undo, and "Read now".

Empty: "q files each trading day at 5 PM Chicago. Nothing filed yet."

### 6.3 Calendar marks

Under a day's money, in small type, only when there is something: "2 signals · 1 missed". A small dot
when questions wait. No colour, no tint change, no mark for a day without bars.

### 6.4 The trade page

A trade gains, read-only from q: "During it": the snapshots and lines whose receipts fall between its
In and Out ("before" for the 5 minutes ahead of the In); "With ORACLE B LONG · filled 1 min 40 s later ·
1.25 points worse" or "Own idea"; and the bar facts of 4.2. A line that reads as missed never lands on
a trade.

### 6.5 Hotkeys and the missed strip

**Ctrl+Alt+M, Missed setup** (hotkey id `missed`, changeable in Settings like the others; the Windows
native check then expects nine hotkeys). Pressing it:

1. takes the chart snapshot as Ctrl+Alt+S does, into the session log, captioned
   `9:31:04 · MES1! 5,012.25 · missed`;
2. saves a missed entry on the day at once: the picture (role Entry), the minute, the market from the
   caption, `missed: true`; and writes the `missed-key` receipt;
3. opens a slim strip at the top of the notes, as the quick note does: "What did you see?" and three
   toggles, Passed · Too late · Wanted it (1, 2, 3).

**Enter** adds his words to the entry and to the picture's caption; **Esc** leaves it picture only.
Either way the keyboard goes back to where it was, and one toast says "Missed setup saved · Undo". It
is never a trade: no money, no result, no legs.

The quick note keeps its line exactly as it is; the chart's symbol and price at that moment go into
its receipt, and the timeline shows them.

### 6.6 Plain words

| Inside | He reads |
|---|---|
| `TARGET`, `STOP` | Target first, Stop first (always with "hypothetical") |
| `AMBIGUOUS_SAME_BAR` | Both in one minute: can't tell which came first |
| `NOT_FILLED` | Not filled (and "touched, not through" when so) |
| `OPEN` | Still open at the close |
| `CANT_SCORE` | Can't score: and the reason |
| `PENDING` | Waiting for the day's bars |
| source `free` | free feed (unofficial) |
| source `tv` | your chart's bars |
| picture-read numbers | approx |
| timing `after` on a missed setup | Hindsight: written after the move |
| confidence words | Certain, Sure, Likely, Unsure |
| no share yet | unmeasured |

Short sentences, his own ICT words, no "you should", no "cost you", no grades.

### 6.7 Imports

The two review sheets of 3.1 and 3.2, in the journal's import sheet's look, opened from a drop, the
Downloads line or "⋯ → Import…". After Import, a toast with Undo, and the days it touched re-filed.

### 6.8 Settings

A **q** section: note the window kind at hotkeys (on); keep the free feed's one-minute bars (on); show
q on the day page (on); questions at 5 PM (on); and the rules list. Each switch only hides or stops
what it names; none changes a stored fact.

## 7. Build stages

Each stage ships on its own, smallest valuable first, and leaves `npm run typecheck`, `npm test` and
the desktop tests it touches green. Each updates the README's matching parts (hotkeys, what goes
online, Settings, backup, what has been verified). No test is skipped or weakened. Tests use made-up
notes, made-up alert lines and synthetic bars around made-up prices (5,000.00 and the like); a real
file is read only by a test whose environment variable names it, and is never committed. Package
names and owned files follow SPEC.md 9: each package edits only its own files and reports needed
changes elsewhere.

### Stage 0: before q (two small fixes)

- **0a. Missed lines never turn into trades** (under way separately; DAY.md 4.2 and 5.6, IMPORT.md 3).
  The quick box keeps words of a setup he did not take as a missed entry (`missed: true`), never a
  trade; the day reader makes no trade of them; `planImport` never offers `fills` onto a missed entry.
  Tests: the failing cases of the throwaway repro, as unit tests with made-up lines; "I took it" makes
  it a trade again; an import beside a missed entry leaves it untouched.
- **0b. One trading day.** `tradingDayAt` rolls at 5:00 PM Chicago whatever the journal's clock
  (`q-day-1`, 1.6), shared by the journal and q. Stored entries keep their day. Tests: both clock
  changes, Sunday evening, Friday evening, Saturday, a holiday, a Chicago journal at 5:30 PM and at
  6:30 PM.

### Stage 1: receipts and the missed key

Why first: proof of when can never be added afterwards; every day without receipts is lost to it.

- **1A data**: schema 3 with every q table (2.1, 2.2), `QStore`, `NotesDb.statement`, purge hooks
  (2.5), backup format 3 for every q table and the bar files (2.4), `src/shared/q/types.ts`,
  `src/shared/q/day.ts`. Tests: `tests/unit/q/migrate.test.ts` (a schema 2 file upgrades untouched,
  the copy is written, twice is once), `store.test.ts`, `backup.test.ts`.
- **1B capture**: `windowKind` and the title and program read (5.2), receipts from the quick note, the
  snapshot, the boxes, image import and note saves (1.3), the missed key and strip (6.5),
  `EntryData.missedKind` (sanitised, set by the strip's toggles and by the kind words of 1.2), the day
  page's Missed setups list without results, Settings. Owns `src/shared/q/window.ts`,
  `src/main/q/receipts.ts`, `src/main/foreground.ts`, `src/main/hotkeys.ts`, `src/shared/hotkeys.ts`,
  IPC and preload,
  `src/renderer/src/q/MissedStrip.tsx`, `src/renderer/src/q/MissedList.tsx`, the native check script.
  Tests: `window.test.ts` (the table; the secret-title test), `receipts.test.ts` (main's clock, never
  rewritten, text emptied on purge, line receipts and the superseded rule, quick-note lines skipped as
  line receipts), `tests/e2e/q-capture.spec.ts` (each way in leaves one receipt; the missed key by
  keyboard: picture in the log, missed entry on the day, Enter adds words, Esc keeps the picture, Undo;
  nothing counted as a trade).
- Done when every capture leaves exactly one receipt with main's time, and no title is ever stored.

### Stage 2: bars, signals and honest results

- **2A bars**: the keeper (3.3), contracts and holes (3.4). Owns `src/shared/q/bars.ts`,
  `src/main/q/barKeeper.ts`, the range builder in `src/shared/bias/sources.ts`. Tests: contract by
  date through a roll week, holes against coverage, `complete` after two quiet fetches, catch-up over
  25 days, pacing and the shared cooldown, no request to a host off the list.
- **2B imports**: the alert-log and chart-data readers and reviews (3.1, 3.2), the Downloads check.
  Owns `src/shared/q/alerts.ts`, `src/shared/q/chartData.ts`, `src/main/importFiles.ts`,
  `src/renderer/src/q/import/**`. Tests: every message form with made-up prices; unknown status and
  unknown parts kept; columns found by name and by content; each time format; the clock worked out from
  level lines; asked when it cannot be; the 100-line warning; dedupe across files; Undo; chart data with
  ISO and UNIX times, extra columns listed, a 5-minute file refused, a back-adjusted file caught, the
  market from the name and from prices; `tests/e2e/q-import.spec.ts`.
- **2C scoring**: the outcome rules (4.1), after a stop, the receipt verdict (1.3), a missed entry's
  levels read from its words (1.2; `src/shared/trades/reader/**`, with corpus cases: "wanted to short
  5,020 stop 5,026 target 5,008" in a missed entry gives side and three levels and nothing else, and the
  same words in a trade's entry still fill nothing), the day page's Missed setups results and ORACLE's
  calls (6.1), took it or not (1.4), calendar marks (6.3). Owns `src/shared/q/score.ts`,
  `src/shared/q/verdict.ts`, `src/renderer/src/q/day/**`. Tests: a table case for every row of 4.1,
  including fill and target in one bar, stop and target in one bar, fill and stop
  in one bar, a touch only, target before the fill, a hole on each source, the 4:00 PM end, an early
  close, bars ending early, prices that do not match; property tests (changing any bar before
  `knownAt` never changes a result; a result never depends on bars after it was decided); the verdict
  before, at and after the move; `tests/e2e/q-day.spec.ts` (counts with n, "hypothetical", the source).

### Stage 3: the 5 PM roll and the day file

The roll and its catch-up (5.6), sessions and named levels taken, swept or broke, opens, range, MES
against MNQ, news (5.7), "You said", moments (5.8), the recap, the timeline and the flip-through (6.1),
the trade page's "During it" (6.4). Owns `src/main/q/roll.ts`, `src/shared/q/dayFile.ts`,
`src/shared/q/market/levels.ts`, `src/shared/q/moments.ts`, `src/shared/q/timeline.ts`,
`src/renderer/src/q/day/**`. Tests: roll times through both clock changes, a Friday, a Sunday, sleep
over a roll, catch-up, re-filing on a new import and an answer, nothing heavy while the market is open;
future-blinding for every level fact; moments at 119 and 121 seconds; the timeline's order; a day page
by keyboard in three themes at 420 px.

### Stage 4: recognition and the questions

The line sorter (5.4), the picture sorter on one pane with the live check, the delay and the look
(5.3), confidence, learned rules and agreement (5.5), the question cards (5.6), the four badges (1.1),
signal talk linked to alert lines, the q panel's first parts (6.2). Owns
`src/shared/q/sortLines.ts`,
`sortPictures.ts`, `look.ts`, `rules.ts`, `questions.ts`, the `lastCandleAt` and font returns in
`src/shared/trades/chart/`, the worker job, `src/renderer/src/q/QPanel.tsx`, `Questions.tsx`. Tests: a
corpus of at least 150 made-up lines with exact kinds (including "who comes first" cases: a signal
stopped out, a mentor's call, a plan that names a price), every rule's reason text; synthetic chart
pictures drawn in the test at known scales: live, scrolled back, a replay of another day at the same
hour, a delayed chart, another market, a non-chart, a sketch; questions only for unsure items that
matter, none for the rest; a rule made from an answer, applied, overridden twice and switched off;
`tests/e2e/q-questions.spec.ts` (cards by keyboard, a skip, a rule in the list).

### Stage 5: split layouts, structure and zones

`readPanes` (5.3) with timeframe and zoom per picture ("on the 1m at turns", "no 1H picture in London
this week"), structure by timeframe and the flips, zones and the 4H and daily gaps (5.7). Owns
`src/shared/trades/chart/panes.ts`, `src/shared/q/market/structure.ts`, `zones.ts`, `flips.ts`. Tests:
two-pane and four-pane synthetic pictures with different timeframes; a pane that cannot be read while
the others are; future-blinding for every structure and zone fact; zone life on its own timeframe's
closes only.

### Stage 6: q-spotted setups, calls and lessons

`q-spot-1`, both saw it, the calls ledger, the lesson book (5.8). Owns `src/shared/q/spot.ts`,
`calls.ts`, `lessons.ts`. Tests: a synthetic sweep and shift found once with its exact levels; no setup
without displacement, outside a killzone or after 20 bars; future-blinding; calls triggered and not;
lessons grouped and kept apart.

### Stage 7: asking, counts and reviews

Ask in plain words and the pattern counts (5.8), a weekly review (missed setups, which models fired and
which a spotted setup says could have, how late each timeframe was at turns), and past days like today
shown as examples, never as a forecast. Owns `src/shared/q/ask.ts`, `counts.ts`. Tests: every field of
the query table, words not understood shown, counts equal to a direct count over made-up day files.

**Cut first**, in this order, if something proves too hard: the flip-through, the day chart's marks,
the trade page's bar facts, order blocks, the flips, the look (asking instead), split layouts (the first
pane instead), Ask.

**Later, not designed here**: the "why I passed" list; reading ORACLE's table and chart labels off
pictures; approximate candles read from pictures (approx only, never scored); a mood strip and counts
about his words; missed setups as flashcards in his study app; a morning call scorecard; MNQ SMT as a
model.

## 8. Risks

| Risk | What could happen | What this design does |
|---|---|---|
| Unknown alert-log shape | The reader misses a column or reads times on the wrong clock | Columns by name and by content; the clock from the level lines or asked; the verify list (3.1); nothing saved before the review |
| The log's time is not the fire time | Every signal's bar is one minute off | Verify item 3; ask ORACLE to write the bar's time (3.1) |
| Free feed gaps, lag, stops | Results that cannot be decided, or no bars | Holes give "Can't score", never a guess; label "free feed (unofficial)"; chart data replaces it |
| Roll jumps and continuous symbols | Bars of the wrong contract | Dated contracts only; the price match per item (3.4); back adjustment caught (3.2) |
| His chart runs on delayed data | Live pictures read as look-back | The delay is learned (5.3); asked about once (section 9) |
| The picture reader misreads | A wrong timeframe or span | Only panes read at 0.9 or more count; refusals stay refusals; picture numbers are approx and score nothing |
| The sorter misreads lines | Wrong counts | Reasons shown; one click fixes; his answer teaches a rule; agreement count; unsure items stay out |
| Window titles are private | A title leaks into storage | Kind only; titles dropped in main; a test with a made-up secret title |
| Receipt noise from typing | Many receipts for half-typed lines | Superseded at filing (1.3); only receipts q trusts are used |
| Hindsight dressed as foresight | An edited line looks old | Receipts cannot be rewritten; an edited line is a new line with a new time |
| Schema 3 | An older version cannot open the notes | The existing safety copy and message; release notes say so |
| Size | Bars grow the database and backups | About 20 MB a year; bars as separate backup entries |
| Two truths about setups | q-spotted setups read as ORACLE's | Always "q's read", with ORACLE's own lines beside them |
| Small samples | Patterns that are luck | Counts with n; no share before 30 decided over 30 days; "unmeasured" |
| Mid-trade work | The app stutters while he trades | Receipts only during the session; the heavy steps at the roll |
| The day rule change (0b) | A 5 to 6 PM trade lands on another day than before | Only new entries; stored days stay; asked (section 9) |
| An earlier assistant prototype (never merged) | It saves trades straight from speech | It must not be merged as it is: q has no path into trades |

## 9. Questions only the owner can answer

1. After the next session with the alert on, download the alert log once and drop it in: its columns
   and clock decide the reader (3.1). Is the "Any alert() function call" alert on now?
2. Download chart data once from the 1-minute chart: which time format does he choose, is back
   adjustment on, and is the chart on `MES1!` or a dated contract?
3. Is his TradingView chart real-time, or on the free 10-minute-delayed data?
4. Is Ctrl+Alt+M right for the missed key, and are Passed, Too late and Wanted it the kinds he wants?
5. May q note the kind of window in front at a hotkey (chart, video, chat, other; never its title)?
6. Weekend notes: file them under Friday (as the journal does), or under the Monday ahead?
7. Hypothetical results end at the 4:00 PM close. Should they end earlier (3:45 PM, or a fixed hour
   after the signal)?
8. The day file's sessions are his killzones (Asia 7 to 11 PM, London 1 to 4 AM, NY AM 7:30 to 10 AM,
   NY PM 12:30 to 3 PM Chicago). Are those the right windows?
9. The journal's day will roll at 5:00 PM Chicago (stage 0b): fine for trades made between 5 and 6 PM?
10. Questions wait in the app with no pop-up. Is that right, or does he want a quiet tray note at 5 PM?
11. Should q's sections on the day page be open, or folded behind one "q's file on the day" line?
12. Can ORACLE's replay of past bars (from the indicator work) be shared as a file for q to import, so
    "what ORACLE would have done" comes from ORACLE itself?

## 10. Rule versions

A rule set never changes in place. A change is a new version, a new row here with the date and the
reason, and every fact made under the old one keeps its old name (counts never mix versions).

| Name | What it decides | Defined in |
|---|---|---|
| `q-day-1` | Which trading day a moment belongs to | 1.6 |
| `q-receipts-1` | Receipts, the move, the verdict | 1.3 |
| `q-outcome-1` | Hypothetical results | 4.1 |
| `q-follow-1` | After a stop; reversed or ran after a level | 4.1, 5.8 |
| `q-window-1` | The window kind | 5.2 |
| `q-sort-1` | The line and picture sorters | 5.3, 5.4 |
| `q-look-1` | His chart's look | 5.3 |
| `q-market-1` | Sessions, levels, pools, structure, zones, trend | 5.7 |
| `q-moments-1` | Moments | 5.8 |
| `q-calls-1` | Calls | 5.8 |
| `q-lessons-1` | Lessons alike | 5.8 |
| `q-spot-1` | q-spotted setups | 5.8 |

Changes: none yet (design 1, Dec 2026).
