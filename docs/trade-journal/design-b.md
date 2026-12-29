# Trades tab: a design from the trader's day

Wireframe numbers are illustrations; the app ships empty. `▲ ▼` stand for the candle marks of section 7.

## 1. The idea

1. **You text your journal.** One box: type the messy paragraph, paste the chart, press Enter. The entry is saved and its facts appear, each tied to the words it came from. Enter again returns you to the chart.
2. **It answers only in your words.** It fills what was plainly said and offers at most three things it was unsure of. Answer by typing more, with one key, or never.
3. **One idea, many accounts.** A trade or a run of scalps is logged once. Accounts inherit everything and are created from what you typed, not set up first.
4. **Judgement waits for a calm hour.** Rule ticks and "would I take it again" are asked in Study with the result hidden, never while logging.
5. **Study is film review.** Any filtered set of entries plays as a reel of your own pictures: the chart before, the outcome, then your words.

## 2. Information architecture

Title bar, left: `Notes | Trades` (Ctrl+1, Ctrl+2); the app still opens on Notes. Trades has one strip: **Log, Calendar, Stats, Study**; at its right the **account scope** (all, a kind, a group, one account), **Hide dollars** and `...` (Accounts and lists, Columns, Export CSV). In Trades, Ctrl+N puts the caret in the box and Ctrl+Z undoes the last journal action; note shortcuts act only in Notes.

- **One filter for the whole tab.** Account scope and filters (date, setup, confluence, timeframe, session, instrument, direction, outcome, plan, mistake, state, kind, reviewed) apply to all four views and stay visible as chips under the strip. Arrangement (group, sort, layout, columns) belongs to the Log. A saved view stores both.
- **Every number is a door.** A calendar day, a stat row, a chart mark, or "Show all like this" on a chip opens the Log on exactly those entries.

| From | One click or key away |
|---|---|
| Anywhere, chart focused included | The box: **Ctrl+Alt+J**, a new global hotkey on the quick-note strip |
| Log | An entry's page, Study these N, Review day, that day's session log |
| Entry | Picture full size, Compare, its look-alike, linked notes |
| A note | Turn into a trade; a session log lists that day's entries |

## 3. The trade record

An **entry** is one trade or one run. No field is required; words alone or a picture alone is a complete entry.

| Group | Fields | Entered fast by | Default | Derived, never asked |
|---|---|---|---|---|
| Kind | `kind` trade / run; `status` taken / missed | read ("6-7 trades", "all scalps"); one switch | trade, taken | |
| When | `day`; `entryAt`, `exitAt`; run `window`; `timeSource` typed / read / logged | read ("942", "935-1020", "11/24") | today's trading day; time blank, with one offer: "Around 9:47, when you logged it?" | session, killzone and macro tags, weekday, hour, holding time, nth entry of the day, minutes since the last, after a win or loss |
| Trade | `instrument`, `direction`, `bias`, `timeframes[]`, `setup`, `confluences[]` (each may carry a timeframe) | read; chip pickers, most used first | last instrument offered, never filled | market (ES and MES are S&P), with or counter bias |
| Prices | `entry`, `stop`, `target`, `exit` (price ×10⁴), or `stopDistance`, `resultPoints` | read ("6104 stop 96 tp 30"); four inputs in a row | none | points, planned R:R, realized R (needs a stop) |
| Result | `outcome`; typed `r`; `risk`; run `tradeCount` (number or range), `winners`, `losers`, `breakevens` | read ("+2r", "stopped out", "won 3 lost 2") | none | outcome from R (±0.10R band), else points, else sign of money; the process quadrant |
| Accounts | `legs[]` (below); `per` total / each / per trade | read ("2 mnq on all funded", "across 3 accounts", "except PA3"); group picker | same accounts and size as last time, shown dim | leg money = points × point value × contracts − fees; net = legs in the account scope |
| Plan | `rules[]`: the rules active that day, each followed / not this time / did not apply / unanswered; `mistakes[]` | read ("didnt move my stop", "chased it"); Space cycles | unanswered | "Plan followed 5 of 6"; the time-window rule from the entry time |
| Mind | `mindset.before[]`, `.during[]`, `.after[]`, `.unphased[]` | read; six most used chips, then More | none | |
| Words | `rawText` (verbatim), `writeup` (organized), `lesson` | the box | | headline sentence, search text |
| Pictures | `shots[]`: attachment, `role` HTF / before / entry / exit / after, `caption` | Ctrl+V, drop, pick, Ctrl+Alt+S | role from what is known on arrival (5b) | cover picture |
| Study, reader | `reviewedAt`, `takeAgain`, `model` (starred), `noteIds[]`; `origin` per field (hand / words with spans / default), `applied[]`, `dismissed[]` | Study keys | | |

**Account legs.** A leg is one account's share: an account or a counted placeholder ("3 evals"); `contract`, `contracts`; `status` taken / skipped / copier missed; a result computed, typed, read or split; `fees` (blank is unknown, shown as "before fees"). Collapsed: "8 accounts, 2 MNQ each, +$960". Expanded: an "All" row edits every leg; single rows change by exception. A total said in words ("up 1400 across 3 accounts") stays a total on the counted leg. **Name them** creates the accounts (prefilled Eval 1 to 3) and a group in one step and splits the total by contracts, marked "even split" until typed over.

**Lists he edits**, in one wide sheet: Accounts, Groups (a size per member), My rules (five on; a quiet note past seven), Setups, Confluences, Timeframes, States, Mistakes, Time windows (New York time), Instruments, Saved views, Profile (what to call you, breakeven band). Each item has a label, "also written as" (what the reader matches) and Archive; used items are never deleted.

## 4. The views

Layout follows the container, as the board's does: under 620 px cards only; to 900 one column; to 1180 two columns (his usual 960); above that a rail. Nothing scrolls sideways at 420.

### Log

Each day or group is one sheet with ruled rows. Layouts: Cards (default), Table (eight columns to start), Pictures (a contact sheet). Group by day, week, month, setup, confluence, timeframe, session, account, instrument, direction, outcome, plan, state or mistake; overlapping groups say so. A header click sorts; Shift+click adds a second key. Views ship as By day, This week, By setup, By confluence, By timeframe, Mistakes, Missed, Not reviewed; a changed view offers "Save as view".

```
┌──────────────────────────────────────────────────────────────────────┐
│ [ Notes | Trades ]                      timer  opacity  menu  –  ×   │
│ Log   Calendar   Stats   Study        All accounts ▾   Hide $   ...  │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ What happened? Type it all, messy is fine.                       │ │
│ │ + Picture       Today, same 3 evals as last time    Log (Enter)  │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│ By day ▾   Group Day ▾   Sort Newest ▾   + Filter   Cards ▾          │
│ Wed Nov 25    ▲        1 entry      +$1,275            Review day    │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ ▲ [pic]  9:35–10:20 Run of 6–7, micros               +$1,275     │ │
│ │          Continuation, 5m FVG       3 evals                      │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│ Tue Nov 24    ▲▼       2 entries    +$180      on plan 1 of 2        │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ ▲ [pic]  9:42   Long MES, 5m FVG after a sweep  +2.0R  +$480     │ │
│ │          Continuation      ●●●      plan 5 of 6                  │ │
│ │ ▼ [pic]  10:31  Short MNQ, 15m order block      −1.0R  −$300     │ │
│ │          Order block       ●●●      plan 3 of 5      Chased      │ │
│ └──────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────┘
```

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ Log   Calendar   Stats   Study                                    All accounts ▾   Hide $   ...            │
│ ┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ What happened? Type it all, messy is fine.            same 3 evals as last time    Log (Enter)         │ │
│ └────────────────────────────────────────────────────────────────────────────────────────────────────────┘ │
│ By setup ▾   Group Setup ▾   Sort Newest ▾   This month ✕   + Filter    Table ▾    Study these 29          │
│ When           Trade          Setup          Confluences          Accounts   Plan           R        Net   │
│ ▾ Continuation    9 entries, 1 of them a run                                            +3.5R    +$2,015   │
│ Nov 25  9:35   ▲ Run 6–7      Continuation   5m FVG               3 evals                        +$1,275   │
│ Nov 24  9:42   ▲ Long MES     Continuation   5m FVG, sweep, MSS   ●●●        5 of 6     +2.0R      +$480   │
│ ▾ Order block     5 entries                                                             −0.5R      −$120   │
│ Nov 24  10:31  ▼ Short MNQ    Order block    15m OB               ●●●        3 of 5     −1.0R      −$300   │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### The trade page

Picture first, his words second, facts third. Only rows that hold something show; the last line offers the rest, and a click on a row opens its editor in place. A fact read from the paragraph carries a dotted underline; pointing at it quotes the words. Each rule takes one of three answers (followed, not this time, did not apply), and the count is plain ink with no percent or colour. Compare sets Before beside After. `‹ ›` flips through the Log's current arrangement.

```
┌──────────────────────────────────────────────────────────────────────┐
│ ← Log      ‹ 3 of 14 ›                              Saved    ...     │
│ Long MES, 5m FVG after a sweep                 ▲ +2.0R    +$480      │
│ Tue Nov 24, 9:42 to 10:05, NY AM                                     │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │                                                                  │ │
│ │                        chart picture                             │ │
│ │                                                                  │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│ HTF    Before    [Entry]    Exit    After               Compare      │
│ What I wrote                             Organized | As typed        │
│   What I saw      Swept the 930 low, then displaced up...            │
│   Why I took it   5m FVG held and bias was bullish...                │
│   How I felt      Calm going in, anxious while it chopped...         │
│   Add anything else...                                               │
│ Trade      Long   MES   5m   Continuation   5m FVG   Sweep   MSS     │
│ Prices     in 6104.25   stop 6096.25   target 6130   out 6120.25     │
│ Accounts   ●●● 3 evals, 2 each                         +$480  ▸      │
│ Plan       followed 5 of 6       ✕ Left the stop alone        ▸      │
│ Mind       before Calm     during Anxious     after Relieved         │
│ Looks like Thu Nov 19: NY AM, 5m FVG after a sweep      Compare      │
│ Add: mistakes, links                                                 │
└──────────────────────────────────────────────────────────────────────┘
```

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ By setup ▾            │ Long MES, 5m FVG after a sweep               │ ▲ +2.0R  +$480   ‹ 3 of 14 ›        │
│ ▲ Nov 25  Run 6–7     │ ┌──────────────────────────────────────────┐ │ Trade     Long  MES  5m             │
│ ▲ Nov 24  Long MES  ◂ │ │                                          │ │           Continuation              │
│ ▼ Nov 24  Short MNQ   │ │             chart picture                │ │           5m FVG  Sweep  MSS        │
│ ▲ Nov 19  Long MES    │ │                                          │ │ Prices    in 6104.25 ...            │
│ ...                   │ └──────────────────────────────────────────┘ │ Accounts  ●●● 2 each  +$480 ▸       │
│                       │ HTF  Before  [Entry]  Exit  After    Compare │ Plan      followed 5 of 6           │
│                       │ What I wrote        Organized | As typed     │   ✓ Inside my time window           │
│                       │   What I saw      Swept the 930 low...       │   ✓ Liquidity swept first           │
│                       │   Why I took it   5m FVG held...             │   ✕ Left the stop alone             │
│                       │   How I felt      Calm going in...           │ Mind      Calm, Anxious, Relieved   │
│                       │                                              │ Looks like Thu Nov 19  Compare      │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Looks like** shows on the receipt and the page when a past entry scores 0.60 or more: shared weight divided by the weight of everything either entry has, with setup 3, each confluence 2 (plus 1 on the same timeframe), session 1.5, each mistake 1.5, and market, direction, entry timeframe and each state 1. It also needs 5 points shared and a setup or confluence in common; the best match wins, the most recent on a tie, same-day entries excluded. The line names what is shared and how that one went ("Sam, this looks like your trade from Thu Nov 19: NY AM, 5m FVG after a sweep. That one: +$480, plan followed 5 of 6.") and never says how this one will go. Compare opens the two entries side by side.

### Calendar

Five trading days and a week column. A cell holds the day's tape, its net in the account scope, and "on plan 1 of 2" (entries with every answered rule followed, of those with answers). The soft tint switches between Money and Plan. Sunday evening belongs to Monday.

```
┌──────────────────────────────────────────────────────────────────────┐
│ ‹ November 2026 ›                             Tint  Money | Plan     │
│ ┌────────┬────────────┬────────────┬────────┬────────┬───────────┐   │
│ │ Mon 23 │ Tue 24     │ Wed 25     │ Thu 26 │ Fri 27 │ Week      │   │
│ ├────────┼────────────┼────────────┼────────┼────────┼───────────┤   │
│ │        │ ▲▼         │ ▲          │        │        │ ▲▼▲       │   │
│ │        │ +$180      │ +$1,275    │        │        │ +$1,455   │   │
│ │        │ on plan    │            │        │        │ 3 entries │   │
│ │        │ 1 of 2     │            │        │        │           │   │
│ └────────┴────────────┴────────────┴────────┴────────┴───────────┘   │
└──────────────────────────────────────────────────────────────────────┘
```

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ‹ November 2026 ›        Tint  Money | Plan                    │ Tue Nov 24                    Review day  │
│ ┌────────┬──────────┬──────────┬────────┬────────┬───────────┐ │ ▲▼   2 entries   +$180   on plan 1 of 2   │
│ │ Mon 23 │ Tue 24   │ Wed 25   │ Thu 26 │ Fri 27 │ Week      │ │ ▲  9:42   Long MES      +2.0R    +$480    │
│ ├────────┼──────────┼──────────┼────────┼────────┼───────────┤ │ ▼  10:31  Short MNQ     −1.0R    −$300    │
│ │        │ ▲▼       │ ▲        │        │        │ ▲▼▲       │ │ Session log, Tue 24 Nov                   │
│ │        │ +$180    │ +$1,275  │        │        │ +$1,455   │ │ "Slept badly, almost skipped..."          │
│ │        │ 1 of 2   │          │        │        │ 3 entries │ │ Open in Log                               │
│ └────────┴──────────┴──────────┴────────┴────────┴───────────┘ │                                           │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Stats

Six tiles, the process table, the curve, then one breakdown at a time. Totals are facts and always show. Rates follow three tiers: under 10 "too few trades to say", 10 to 29 "early" with its range, 30 or more plain with its range. Every tile says what it counted and left out. Money is per entry and counts runs in full; win rate counts trades, and a run joins only with stated winners and losers; R needs a stop. Missed entries enter no figure.

```
┌──────────────────────────────────────────────────────────────────────┐
│ This month ✕   + Filter                           Show  $ | R        │
│ Counts each entry once. Money adds every account in scope.           │
│ ┌ Net ─────────────┐┌ Win rate ──────────┐┌ Average R ─────────┐     │
│ │ +$3,060          ││ 58%  early         ││ +0.4R  early       │     │
│ │ 29 entries,      ││ likely 39 to 76%   ││ roughly −0.1 to    │     │
│ │ 64 account       ││ 14W 10L 3BE        ││ +0.9; 22 of 27     │     │
│ │ results          ││ 2 runs left out    ││ have a stop        │     │
│ └──────────────────┘└────────────────────┘└────────────────────┘     │
│ ┌ Profit factor ───┐┌ Avg win, loss ─────┐┌ Plan ──────────────┐     │
│ │ 2.6  early       ││ $310  ▬▬▬▬▬        ││ every rule on      │     │
│ │ by entry         ││ $190  ▬▬▬          ││ 12 of 20 answered  │     │
│ └──────────────────┘└────────────────────┘└────────────────────┘     │
│ Process against outcome          Won                 Lost            │
│   Followed the plan      Good trade  8       Normal loss  4          │
│   Broke a rule           Got away with it  3     Tuition  5          │
└──────────────────────────────────────────────────────────────────────┘
```

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ This month ✕   + Filter    Show $ | R                                                                      │
│ [ Net ]   [ Win rate ]   [ Average R ]   [ Profit factor ]   [ Avg win, avg loss ]   [ Plan ]              │
│ ┌ Equity, stepped, drawdown under it ───────────────┐┌ Process against outcome ──────────────────────────┐ │
│ │         ┌──┐       ┌────                          ││                Won             Lost               │ │
│ │  ──┬────┘  └───────┘                              ││ Followed       Good trade 8    Normal loss 4      │ │
│ │    └ underwater                                   ││ Broke a rule   Got away 3      Tuition 5          │ │
│ └───────────────────────────────────────────────────┘└───────────────────────────────────────────────────┘ │
│ ┌ Break down by  Setup ▾ ───────────────────────────┐┌ What went with what ──────────────────────────────┐ │
│ │ Continuation   9   6-2-1   too few    +$2,140     ││ With Chased: −0.6R, 5 trades.                     │ │
│ │ Order block    5   1-3-1   too few      −$120     ││ Without: +0.7R, 17 trades.    Leave these out     │ │
│ └───────────────────────────────────────────────────┘└───────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Study

Study opens on four doors: **Today** (two minutes), **This week** (ten), **Replay** ("12 with a before picture, not yet replayed"), **Playbook** (starred model trades by setup). "Study these N" in the Log opens the same player on any filtered set.

The player hides results by default. It shows a Before or Entry picture and only the "What I saw" and "Why I took it" parts of the write-up. Unanswered rules can be ticked before the reveal, so a win is not marked generously. Then one question, then the reveal.

```
┌──────────────────────────────────────────────────────────────────────┐
│ ← Study      Replay 3 of 12           Results hidden: on     ...     │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │                                                                  │ │
│ │                       Before picture                             │ │
│ │                                                                  │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│ NY AM, MES, 5m.   What I saw: "Swept the 930 low, then..."           │
│ Rules    ✓ Inside my time window     ? Liquidity swept first         │
│ Would I take this again?                                             │
│    Y  Yes         C  Yes, with a change         N  No                │
│ ← → entry      ↑ ↓ picture      Space  reveal                        │
└──────────────────────────────────────────────────────────────────────┘
```

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ← Study     Replay 3 of 12     Tue Nov 24, Long MES            ▲ +2.0R   +$480     You said: Yes           │
│ ┌ Before ─────────────────────────────────┐┌ After ──────────────────────────────────┐ What happened       │
│ │                                         ││                                         │ "Took it to the     │
│ │                                         ││                                         │ high..."            │
│ │                                         ││                                         │ Lesson              │
│ └─────────────────────────────────────────┘└─────────────────────────────────────────┘ "Trust it."         │
│ Plan followed 5 of 6       Good trade       Star for the playbook                     → next               │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

## 5. Flows

**a. Logging in under a minute.** Ctrl+Alt+J from the chart, or click the box. Shift+Enter is a new line; nothing is read while typing; an unsent draft survives hiding and restarting. **Enter** saves the entry, reads it once, and the box becomes this receipt (underscores mark the lit words):

```
┌──────────────────────────────────────────────────────────────────────┐
│ Filled 10 from your words                                  Undo      │
│ [pic]  Rough feeling day, still _up 1275 pnl_ across                 │
│        _all 3 accounts_ and every one of them is an _eval_,          │
│        hopefully thursday or next week they get funded...  more      │
│                                                                      │
│ Run        6–7 trades     9:35–10:20    Wed Nov 25                   │
│ Trade      Continuation     5m FVG     5m                            │
│ Accounts   3 evals     5 a trade                    Name them        │
│ Result     +$1,275 in total                                          │
│ Not sure   ┆ MES or MNQ? ┆    ┆ Add rule "no trading the             │
│            first 15 min"? ┆                    Tab, then Y N         │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ Add anything else, or press Enter to finish.                     │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│ I only fill what is plainly said.      More fields   Open page       │
└──────────────────────────────────────────────────────────────────────┘
```

Filled chips glow once, as Organize's changes do. Pointing at a chip lights its words, and the reverse; ✕ or Backspace takes one back; Ctrl+Z or Undo takes back the whole fill. The dashed "Not sure" row holds three at most and never grows a badge. He can answer by typing: "mnq" and Enter settles the first chip, because added words are read with the rest. **Enter on the empty line finishes**: the receipt folds into today's top card and, from the hotkey, the keyboard returns to the chart. Type, Enter, glance, Enter. If nothing could be read: "Saved your words. Nothing to fill in from them yet."

**b. Pictures.** Ctrl+Shift+S in TradingView, then Ctrl+V anywhere in Trades: the picture lands in the box's tray, or on the open entry. With an empty box, Enter logs a picture-only entry. The role comes from what is known on arrival: no result yet means Entry; a result logged or stated means After, which keeps Replay honest. One click changes it. The app's own Ctrl+Alt+S still goes to the session log and also onto the entry being logged; its caption's chart price lets "stop 96" be read as 6096. The page offers that day's session-log snapshots as Before pictures.

**c. Eight accounts.** "long nq 21450 stop 21430 out 21480, 2 mnq on all funded" fills eight legs from the group: "8 accounts, 2 MNQ each, +$960". Saying nothing reuses last time's accounts and size. "except PA3", or one click on a leg, marks it skipped or copier missed. The idea counts once (+1.5R); money adds eight results.

**d. End of day.** Study, Today. The app lays out the tape, net by account kind, plan followed and states, then what is still open: unanswered "Not sure" chips and unticked rules, each skippable. Three optional lines follow, good first on purpose: *What did I do well? What would I do differently? One thing for tomorrow.* They are saved under "Review" in that day's session log. The week review adds the best plan-followed trade, the costliest mistake, and one rule to choose as the focus.

**e. One setup.** Views, By setup (or filter Setup: Silver Bullet). Pictures gives the contact sheet. "Study these 14" plays them blind. Stats is already on the same 14.

## 6. Notes and trades

- **Turn into a trade** in a note's menu: the text becomes the paragraph and is read, the pictures become shots using the same stored files, each links to the other, and the note stays.
- A trade's day links to that day's session log without storing anything; the log's card on the board shows "2 entries, +$180" and opens them.
- Reviews are written into the session log, so the day's notes, snapshots and review are one document.
- Find (Ctrl+K) gains a Trades tab. Trash, undo, backup and export cover both.

## 7. The look

- **The title bar becomes navigation**; the Trades strip uses the Find palette's tab style.
- **A day is a sheet**: the note card's surface and radius with hairline rows inside, so board and log are one family. No shadows, gradients or boxed tiles beyond the six.
- **Two densities.** Chrome and tables: the sans at 12.5 and 13.5 px, 28 px rows. The box and the write-up: the note font at note size, because they are writing. Scale: 11.5, 12.5, 13.5, 15, 20, 28.
- **Numbers.** The bundled sans has proportional digits by default (advances 407 to 648 units) and a `tnum` feature (all 632); I checked the file. One `.num` class turns it on and right-aligns. Results always carry a sign, with the real minus (U+2212), as wide as the plus. No monospace.
- **Profit and loss speak the chart's colours, on marks only.** Tokens with three washes each: `--gain` = `--ink-teal` (#6ec4bc dark themes, #1f7a73 paper), `--loss` = `--ink-red` (#f0897a, #b93a2a), `--flat` = `--ink-muted`. Figures stay in ink; colour sits on the candle mark, bars and calendar tint. I simulated colour blindness (CIEDE2000): under deuteranopia green against red falls to 4 to 6 in every theme, while teal against red keeps 25 to 29 (16 to 20 under protanopia). On paper both reach only 4.0 to 5.1 contrast, another reason figures are not coloured. `--danger` is for real errors only, never a loss or an unfinished entry.
- **The candle mark** is the one flourish: a body up for a win, down for a loss, a dash for breakeven, an outline for unscored, wider for a run, three heights by size. A row of them is a day's tape, where an overtraded morning shows without a warning. Static SVG.
- **Four chip states**: solid (by hand), dotted underline (from your words), dim (same as last time), dashed (not sure; the existing tag-suggestion style).
- **His name** appears in three places: the look-alike line on the receipt, the week review's heading, the empty Log ("Nothing logged yet, Sam. Type what happened and press Enter.").
- Lands in `src/renderer/src/components/TitleBar.tsx` (tabs) and `src/renderer/src/styles/app.css` (tokens), plus a new `trades.css` beside it.

## 8. Beyond the brief, ranked by value over cost

1. **Close it with one line.** With one open trade today, a line that reads only as an exit or result ("out at 21480, shoulda held") is added to it. The receipt says so and offers "Make it a new entry".
2. **Hide dollars.** One switch shows R, points and process everywhere and hides money, for weeks when the number itself is the problem.
3. **Accounts grow from your words.** "across all 3 accounts" on three evals becomes three named accounts and a group in one click; no setup before the first log.
4. **Teach it a word.** Select words in a paragraph, choose "this means...", pick a chip. It becomes an alias on his list and is read from then on.
5. **Morning bias carries over.** A bias written in that day's session log before the entry is offered on the entry ("Morning bias: bullish?"). Accepting it also answers "named my bias first".
6. **Leave these out.** On any mistake or state row: the totals without those trades, plain arithmetic on his own entries.
7. **Tilt facts, computed.** Nth entry of the day, minutes since the last, after a loss, larger than usual size: filters and breakdowns only, never warnings.
8. **One focus.** The rule chosen in the week review sits as one quiet line under the box until the next review.

## 9. Left out on purpose

- **Grades, scores, streaks, rating bands.** They judge; decisions 4 and 13.
- **Broker sync, replay, MAE and MFE, running P&L.** They need fills and market data.
- **Separate fields for draw on liquidity, exit reason, planned or impulse, day type.** The reader cannot fill them, so they would be empty boxes; they live as confluences, mistakes and rules until his words show the need.
- **A second rich-text editor.** The paragraph is the source and the write-up is rebuilt from it; he edits the paragraph.
- **Firm rules, distance to breach, a payout and fee ledger.** The journal cannot see open equity; the ledger can come later.
- **Drawing on trade pictures, dashboard customising, reminders, splitting a run.** Later, or against the calm.
- **The talking assistant.** Nothing is built, but the receipt takes `Suggestion[]` from any reader, and every action above is one typed function behind IPC.
