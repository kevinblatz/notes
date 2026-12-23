# Trades 0.2.0: the professional journal

Numbers in the wireframes only show layout; the app ships with none. ▲ ▼ stand for the result tick (section 7).

## 1. The idea

1. **Type it, get a ledger row.** One box takes a messy paragraph and a pasted chart. Enter saves an entry whose every fact points back to the words it came from.
2. **One idea, many accounts.** An entry is one trade or one run of scalps, with a result per account. Win rate and R count it once, money adds the accounts, and every total names its counter: "23 entries · 61 account results".
3. **One lens, four views.** Accounts, period and filters are set once and govern Log, Calendar, Stats and Study alike.
4. **Process beside outcome, never a grade.** "Plan 5 of 6" sits in ordinary ink next to the result; Stats crosses the two.
5. **Every figure opens.** A stat opens its entries, an amount its arithmetic, a fact its words. Each states its sample, and says "too few to tell" when that is the truth.

## 2. Information architecture

- **Title bar, left:** `Notes | Trades` (130 px, no-drag). The centre stays a drag strip and the app still opens on Notes.
- **Trades strip:** `Log · Calendar · Stats · Study`, then the lens: `Accounts ▾` (all, a kind, a firm, a group, or chosen accounts), `Period ▾` (all time until changed), `$ | R`. Filters add a chip row only when set; it shows in all four views.
- **Pages** (the note editor's Back-bar pattern): Entry page, Day page.
- **Journal setup:** one 560 px sheet (Accounts, Groups, Rules, Lists, Times), reached from the Accounts menu, any picker's "Edit list", and the gear menu after Trash.
- **The box:** one capture card, at the top of the Log, and over anything by a new global hotkey, Ctrl+Alt+J (Ctrl+N inside Trades).

One click away, anywhere in Trades: log, switch view, change the lens. From a row: its page. From a day header or calendar cell: the Day page. From any Stats row or mark: those entries in the Log. From an entry: its look-alike side by side, its note, that day's session log. Two clicks: saved views, columns, CSV export, Journal setup, Trash.

## 3. The entry record

Nothing is required, and an empty field is not drawn. Prices are named **In, Stop, Target, Out** (his words), so "entry" always means a journal entry.

| Field | Type | Arrives fast by | Default; worked out |
|---|---|---|---|
| Kind | trade, run, missed | the reader; one switch | trade |
| Day, time in and out (run: window) | New York clock, with its source | "got in at 942", "935-1020", snapshot time | today, now (a default time feeds no hour or session figure); trading day (turns 18:00 NY), session, killzone, macro, weekday, hold time |
| Market, direction | list; long, short | the reader | last market offered, never filled |
| In, Stop, Target, Out | prices | "6104 stop 96 tp 20" | points, planned R:R, R, exit reason |
| Setup, confluences (each may carry a timeframe), timeframes, bias, planned or not | list items | the reader; pickers lead with his six most used | |
| Outcome, R, net | win, loss, breakeven; number; money | "hit tp +2r", "up 1275 across 3 accounts" | from prices when present; typed wins; outcome from R with a ±0.10R breakeven band |
| Run: trade count or range, winners, losers, size per trade | counts | "6-7 trades", "won 3 lost 2", "5 a pull" | nothing assumed; no stated winners, no part in win rate |
| Account results | account, contracts, contract if different, fees, net, taken / skipped / copier missed | "2 on all 3 evals"; a group | by hand: same accounts and size as last time |
| Plan | each rule followed, not this time, or did not apply; mistakes | "didnt move my stop", "chased"; time-window and with-bias rules answer themselves | unanswered is unknown; the rules in force are frozen on the entry |
| Mind | states before, during, after | the reader, by phase cues | |
| Words | paragraph as typed; organized write-up rebuilt from it | the box | |
| Pictures | image, role (HTF, before, entry, exit, after), caption | Ctrl+V, drop, picker, snapshot | role by order |
| Review | looked at, take again, model example | Study | |
| Source of each field | hand, words (with positions), worked out, default | automatic | drives the marks, take-back, never-overwrite |

**Account results.** Each points at a named account or a placeholder ("3 evals, not named": loggable as is, with a quiet "Name them" link). Prices and times are inherited. Net = points × point value × contracts − fees; a click shows that sum. A typed total ("up 1400 across 3") is kept to the cent and shared by size, marked "split by size" until a leg is typed. Blank fees mean unknown, never zero.

**Lists he edits:** setups, confluences (grouped), timeframes, mind states, mistakes, rules (five on, soft ceiling seven, archived not deleted), time windows, instruments, accounts (name, firm, kind, size, colour, status), groups (a size per member), saved views, and what to call him. Every item takes "also called" words: that is how the reader learns his vocabulary.

## 4. The views

### Log

```
── Log, 680 px ─────────────────────────────────────────────────────
[Notes|Trades]                                   5m 2:13  ◐  ⚙  –  ✕
Log  Calendar  Stats  Study               All accounts ▾  Nov ▾  $|R
▏What happened? Type it all, then Enter.         Ctrl+V adds a chart
┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
All trades ▾   + Filter   Group: Day ▾                     ▤ ▦  ⌕  ⋯
23 entries · 61 account results · 13W 7L 2BE · +6.5R · +$3,240
Time   Market     Setup            Accts   Plan        R         Net
▾ Wed Nov 25 · 2 entries · +$1,755                          Day page
09:35  MNQ ×6–7   Continuation     ●●● 3   –           –   ▲ +$1,275
09:42  MES ↑      Silver Bullet    ●●● 3   3/3      +2.0     ▲ +$480
▾ Tue Nov 24 · 3 entries · −$360                            Day page
09:51  MNQ ↓      2022 Model       ●●● 6   4/5      −1.0     ▼ −$600
10:20  MES ↑      Silver Bullet    ●●● 3   5/5      +1.0     ▲ +$240
14:10  –          picture only     –       –           –           –
────────────────────────────────────────────────────────────────────
```

```
── Log, 1280 px: table and peek ────────────────────────────────────────────────────────────────────────────────────────────────
Log  Calendar  Stats  Study                                                        + Log     Accounts: Evals ▾     Nov ▾     $|R
Evals by session ▾   Setup: Silver Bullet ✕   + Filter   Group: Session ▾                                              ▤ ▦  ⌕  ⋯
11 entries · 29 account results · 7W 3L 1BE · +4.1R · +$1,820
▣  Date   Time  Market Setup         Confluences        Accts Plan Mind      R        Net │ Wed Nov 25 · MES long            ‹ ›
▾ NY AM · 8 entries · 6W 2L · +4.4R · +$1,650                                             │ ┌──────────────────────────────────┐
▣  Nov 25 09:42 MES ↑  Silver Bullet FVG 5m, Sweep, MSS ●●● 3 3/3  Calm   +2.0    ▲ +$480 │ │          entry picture           │
▣  Nov 19 10:06 MES ↑  Silver Bullet FVG 5m, Sweep      ●●● 3 5/6  FOMO   +1.5    ▲ +$450 │ └──────────────────────────────────┘
▾ NY PM · 3 entries · 1W 1L 1BE · −0.3R · +$170                                           │ ▲ +$480 · +2.0R · plan 3 of 3
▣  Nov 17 14:12 MNQ ↓  Silver Bullet IFVG, SMT          ●● 2  3/5  Tired  −1.0    ▼ −$200 │ What I saw: SSL got swept, 5 min …  
────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

- **The table never scrolls sideways.** Columns have a priority order and it shows what fits: 7 at 680, 10 at 960, 11 and a peek pane at 1280. ⋯ → Columns reorders them.
- **Sort:** a header click cycles down, up, off; Shift-click adds a second key.
- **Group** (default Day): day, week, month, setup, confluence, timeframe, session, killzone, account, market, direction, outcome, plan, mind, mistake. Each header carries its own summary line. Where an entry can sit in several groups, a chip says "rows repeat" and the grand total goes.
- **Filter:** `+ Filter` is one type-ahead over every dimension, with counts. Right-click a cell for Only this, Not this, Group by this. ⌕ searches the paragraphs.
- **Saved views:** a view is the lens plus the arrangement. Built in: All trades, This week, Not looked at yet, Got away with it. "Save this view" names the current one.
- **Cards (▦):** picture-first tiles, two across at 680 and four at 1280: picture, one line of facts, result. This is his chart book.
- **Rows:** ↑↓ move, Enter opens, Delete trashes with Undo. Ctrl-click selects several, to tag, tie to accounts, export, or set two side by side.

### Entry page

```
── Entry page, 680 px ──────────────────────────────────────────────
← Log    ‹ 3 of 23 ›                                   Saved   ★   ⋯
Wed Nov 25 · MES long · Silver Bullet                ▲ +$480 · +2.0R
[HTF] [Before] [Entry•] [After]  +
┌──────────────────────────────────────────────────────────────────┐
│                       picture, full width                        │
└──────────────────────────────────────────────────────────────────┘
In your words                                   Organized | As typed
What I saw      SSL got swept, 5 min FVG + MSS.
How I felt      Felt calm, didn't move my stop.
┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
Trade     •MES •Long •5m •Silver Bullet •FVG 5m •Sweep •MSS
Prices    •In 6104 •09:42 •Stop 6096 •Target 6120 •Out 6120
Accounts  ●●● 3 evals × 2 MES, +$160 each                          ▸
Plan      3 of 3 followed                                          ▸
Mind      •Calm
Looks like Thu Nov 19: +$450, plan 5 of 6               Side by side
▸ Mistakes   ▸ Fees   ▸ Links
────────────────────────────────────────────────────────────────────
```

```
── Entry page, 1280 px ─────────────────────────────────────────────────────────────────────────────────────────────────────────
← Log    ‹ 3 of 23 ›    Wed Nov 25 · MES long · Silver Bullet                       ▲ +$480 · +2.0R · 3 accounts     Saved  ★  ⋯
[HTF] [Before] [Entry•] [After]  +                               │ Result    Win · +2.0R · +$480 = 16 pts × $5 × 2 × 3 accounts
┌──────────────────────────────────────────────────────────────┐ │ Trade     •MES •Long •5m •Silver Bullet •FVG 5m •Sweep •MSS
│                  picture, fit to the column                  │ │ Prices    •In 6104 •09:42 •Stop 6096 •Target 6120 •Out 6120
└──────────────────────────────────────────────────────────────┘ │ Accounts  ●Apex E1 ●Apex E2 ●TS E1  × 2 MES                 ▸
In your words                               Organized | As typed │ Plan      3 of 3 followed
What I saw      SSL got swept, 5 min FVG + MSS.                  │   ✓ Liquidity swept first   "ssl got swept"
What happened   Took a long on MES at 6104, got in at 942. Stop  │   ✓ Left the stop alone     "didnt move my stop"
                96, TP 20. 2 cons on all 3 evals. Hit TP +2R.    │   ✓ Inside my time window   from 09:42
How I felt      Felt calm, didn't move my stop.                  │ Mind      •Calm               Worked out: NY AM
Also            Think it was a Silver Bullet, idk.               │ Looks like Thu Nov 19: +$450, plan 5 of 6        Side by side
────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

- **Pictures lead**, because pictures are what he studies. Role tabs are the filmstrip; ←/→ step; a click zooms.
- **The fact sheet** is one component, used in the box, the peek and here. A fact is a chip; an empty field is nothing. Marks: accent dot = from your words (hover quotes them), dashed = not sure, plain = set by hand, soft italic = worked out or default. Click edits in a popover; ✕ takes it back.
- **Plan** reads "3 of 3 followed" in ordinary ink: no percent, colour or letter. Opened, each rule shows its three answers and what answered it.
- **Looks like** compares weighted features: setup 3; each confluence, the session and each mistake 2; market, direction, each timeframe and each mind state 1. Score = shared weight ÷ combined weight. It speaks at 0.6 or more, when the shared weight is at least 6 and includes the setup or two confluences. Earlier entries only; best first, most recent on ties. If more than five qualify it says "one of 14 like this" and opens them as a filter. It names what is shared and never forecasts.

### Calendar

```
── Calendar, 680 px ────────────────────────────────────────────────
‹ November 2026 ›    Month | Year                 Tint: Money | Plan
 Mon        Tue        Wed        Thu        Fri        Week
┌──────────┬──────────┬──────────┬──────────┬──────────┐
│16        │17      ▫ │18        │19      ▫ │20        │ +$700
│ +$320    │ −$200    │          │ +$450    │ +$130    │ 5 entries
│ ●●       │ ○        │          │ ○        │ ●        │
├──────────┼──────────┼──────────┼──────────┼──────────┤
│23        │24      ▫ │25      ▫ │26        │27        │ +$1,395
│          │ −$360    │ +$1,755  │          │          │ 5 entries
│          │ ○●·      │ ·●       │          │          │
└──────────┴──────────┴──────────┴──────────┴──────────┘
● answered rules all followed  ○ one broken  · none answered
▫ that day has a session log
────────────────────────────────────────────────────────────────────
```

```
── Calendar, 1280 px: the grid with the day beside it ──────────────────────────────────────────────────────────────────────────
 Mon        Tue        Wed        Thu        Fri        Week       │ Wed Nov 25 · 2 entries · +$1,755              Open day page
┌──────────┬──────────┬──────────┬──────────┬──────────┐           │ 09:35  MNQ ×6–7  Continuation                     ▲ +$1,275
│23        │24      ▫ │25      ▫ │26        │27        │ +$1,395   │ 09:42  MES ↑     Silver Bullet                      ▲ +$480
│          │ −$360    │ +$1,755  │          │          │ 5 entries │ [▣] [▣] [▣]  the day's pictures
│          │ ○●·      │ ·●       │          │          │           │ Session log · Wed 25 Nov   "Missed the drop into NWOG …"
└──────────┴──────────┴──────────┴──────────┴──────────┘           │ Review this day ▸           three prompts, saved to the log
────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

Monday to Friday plus a week column (Sunday evening belongs to Monday). Tint is Money (three steps each way, capped at his 90th-percentile day) or Plan (neutral steps: plan is not money). Year shows twelve small month grids. It pages by month and ignores the lens period. The day pane is the Day page in small.

### Stats

Four pages, one question each: **Overview** (how am I doing), **Edge** (where is it), **Process** (what is costing me), **Accounts** (each one).

```
── Stats, 680 px: Overview ─────────────────────────────────────────
Overview  Edge  Process  Accounts    23 entries · 61 account results
┌─ Net ──────────────┐┌─ Win rate ─────────┐┌─ Average R ────────┐
│ ▲ +$3,240          ││ 65%  early         ││ +0.36R  early      │
│ 61 account results ││ likely 43 to 82%   ││ about −0.2 to +1.0 │
│ 23 entries         ││ 13W 7L 2BE         ││ 18 of 22 have R    │
│                    ││ 1 run left out     ││                    │
└────────────────────┘└────────────────────┘└────────────────────┘
┌─ Profit factor ────┐┌─ Avg win, loss ────┐┌─ Largest drawdown ─┐
│ too few to tell    ││ +$380  14 wins     ││ −$900              │
│ 7 losses, needs 10 ││ loss: too few (7)  ││ Nov 12 to Nov 16   │
│                    ││                    ││ back by Nov 19     │
└────────────────────┘└────────────────────┘└────────────────────┘
Equity   stepped line from zero; underwater strip beneath
Days     columns up and down from zero · 9 green, 4 red, 1 flat
R        one dot per trade in half-R bins, mean tick with range
────────────────────────────────────────────────────────────────────
```

```
── Stats, 1280 px: Process ─────────────────────────────────────────────────────────────────────────────────────────────────────
Overview   Edge   Process   Accounts                                Nov 2026 · All accounts · 23 entries, 19 with rules answered
Plan against result                                             │ Each rule                       Followed      Not this time 
                Won                  Lost                       │ Liquidity swept first           14 · +0.6R    5 · too few   
Plan followed   8  Good trade        4  Good trade, normal loss │ Inside my time window           16 · +0.4R    3 · too few   
Broke a rule    4  Got away with it  3  Tuition                 │ Waited for MSS, candle closed   12 · +0.7R    7 · too few   
Counts only: average R appears once a box holds 10.             │ Risk as planned                 17 · +0.4R    2 · too few   
4 entries left out: no rule answered, or no result.             │ Named my bias before entry      15 · +0.5R    4 · too few   
┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
Went with       In           With       Without                │ Tells: worked out, never typed  Entries          Net
Chased          5 of 23      too few    18 · +0.5R             │ 1st trade of the day            12           +$2,900
FOMO, before    4 of 23      too few    19 · +0.4R             │ 2nd                             7              +$610
Cut early       3 of 23      too few    20 · +0.3R             │ 3rd or later                    4              −$270
Rows overlap: one entry can sit in several.                    │ Right after a loss              5              −$380
────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

- **Honest by rule.** Totals and counts always show. Rates and averages show counts only under 10, are muted and marked "early" with a range from 10 to 29, and carry a range from 30. Each tile says what it left out and why.
- **Edge:** one table for any dimension: setup, session, hour over killzone bands, weekday, timeframe, hold time, confluence, confluence combination, market, direction. Rows sort by count, never by performance. Win rate is a dot with a whisker, average R a bar from a centre zero. From 960 px a second dimension makes a grid (setup × session) of counts and net. One fixed line: "With this many rows, some look good or bad by luck."
- **Process** says "went with", never "cost you", and quotes his words beside each mistake.
- **Accounts:** a card per account (colour, firm, kind, size, net, entries, stepped line), then evals against funded.
- Any row, box, dot or bar opens its entries in the Log.

### Study

```
── Study, 680 px: before the reveal ────────────────────────────────
Studying  Setup: Silver Bullet · 11 entries             3 of 11  ‹ ›
┌──────────────────────────────────────────────────────────────────┐
│                   before picture, fit to width                   │
└──────────────────────────────────────────────────────────────────┘
[HTF] [Before•] [Entry]                                result hidden
Thu Nov 19 · MES · Long · NY AM · 5m · FVG 5m, Sweep
What I saw   SSL swept into the 5 min FVG.
┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
Would I take this again?    1 Yes    2 With a change    3 No
Liquidity swept first   "ssl swept"                       ✓ followed
Risk as planned                       followed · not this time · n/a
Space reveals    → next                     nothing here is required
────────────────────────────────────────────────────────────────────
```

```
── Study, 1280 px: side by side ────────────────────────────────────────────────────────────────────────────────────────────────
In common: Silver Bullet · NY AM · FVG 5m · Sweep · S&P · Long · 5m                      ‹ › flips the right side through the 11
Wed Nov 25, pinned                                             │ Thu Nov 19
[ picture ]                                                    │ [ picture ]
▲ +$480 · +2.0R · plan 3 of 3                                  │ ▲ +$450 · +1.5R · plan 5 of 6
Only here: MSS · Calm                                          │ Only here: FOMO · Chased
────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
```

Study replays the lens, oldest not-yet-looked-at first, so the view "Not looked at yet" is the review queue.

1. Shown: before pictures, context facts, "What I saw", "Why I took it". Hidden: the result, later pictures, the rest.
2. "Would I take this again?", then the rule answers, asked before the reveal so a win cannot flatter them.
3. Space reveals the result, the after picture and the rest. One lesson line is added to his paragraph; ★ marks a model example of its setup.

Every step can be skipped. Side by side pins one entry and flips others against it.

## 5. Flows

**Log in under a minute.** Ctrl+Shift+S in TradingView, Ctrl+Alt+J, Ctrl+V, type, Enter.

```
── The box, 680 px: after Enter ────────────────────────────────────
took a long on mes at 6104 got in at 942 after ssl got swept,
5 min fvg + mss, stop 96 tp 20. 2 cons on all 3 evals. hit tp
+2r. felt calm didnt move my stop, think it was a silver bullet
idk
[▣ Entry]  + picture             One trade | Several      Wed Nov 25
┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
Filled 16 from your words                                       Undo
Trade      •MES  •Long  •5m  •FVG 5m  •Sweep  •MSS
Prices     •In 6104  •09:42  •Stop 6096  •Target 6120
Result     •Win  •+2R
Accounts   •Apex E1, Apex E2, TS E1 × 2 MES
Plan       •Liquidity swept first ✓  •Left the stop alone ✓
Mind       •Calm
Worked out  NY AM (from 09:42)
Not sure   ┆ Silver Bullet? ┆   ┆ Out at 6120, your target? ┆
+ Add a detail                                           Done  Enter
────────────────────────────────────────────────────────────────────
```

- **Enter reads and saves.** Confident readings land as chips that glow once: "Filled 16 from your words · Undo". The paragraph stays above, as typed; hovering a chip underlines its words, and the reverse.
- **Not sure** holds three at most. Tab in; Enter or Y takes; N drops; 1 or 2 picks between two readings.
- **Enter again** on unchanged text is Done: the card closes and the keyboard returns to the chart. On changed text it reads again: taken chips stay, dropped ones stay dropped, hand-set fields are untouched, and a fill whose words are gone is withdrawn.
- **Esc never loses words:** the draft waits in the box.
- **A run** flips the switch to Several: Prices go, and Result reads "6–7 trades · +$1,275 across 3 evals".
- One fixed quiet line: "I only fill what's plainly said."

**Pictures.** Ctrl+V with no text on the clipboard goes to the open card or entry; in the bare Log it starts an entry holding only that picture. Drop and the file picker do the same. Ctrl+Alt+S with a card or entry open adds the snapshot there too; its caption supplies the time, the market and a reference price that expands "stop 96". Role goes by order: Entry until a result exists, After once it does; one click changes it.

**Eight accounts.** "2 mnq on all funded" fills `All funded · 8 × 2 MNQ`. By hand, the picker's first row is "Same as last time", then groups, then accounts with steppers. It stays one line, "8 accounts · 2 MNQ each · +$480", opened only for the exception: a leg marked "copier missed", or given its own net. The Log row shows dots and "8". Win rate counts it once, money eight times.

**End of day.** Day header → Day page: the facts (entries, net, plan, states), the day's pictures and session log, then three prompts: What did I do well? What would I do differently? One thing for tomorrow. Answers are saved into that day's session log. It waits behind a button and never prompts.

**One setup.** Stats → Edge → click "Silver Bullet". The lens takes the filter and the Log shows them: ▦ for the chart book, Study for the blind replay, "Save this view" to keep it.

## 6. Notes and trades

- **Note → entry:** "Log as a trade" on a note card and in the open note. The text is read like the box, pictures are reused (same files), the date comes from the note, and the two link. The note is untouched.
- **Entry → notes:** Links holds the day's session log (matched by date, nothing stored), linked notes, and "Link a note".
- **In a note:** one quiet line under the title, "2 entries this day · +$1,755 · Day page".
- **Day page** renders the session log beside the day's entries.
- **Shared plumbing:** Find (Ctrl+K) gains a Trades tab; Trash, Undo and Backup cover both; Log ⋯ exports what is showing as CSV, one row per account result.

## 7. The look

- **Two densities, one vocabulary.** Trades chrome is 13 px with 30 px rows, drawn straight on `--ground` with hairlines. Only tiles, panes and the box sit on `--sheet`; only popovers cast a shadow. The box and the write-up use the note font at note size: the same writing surface as a note.
- **Numbers:** Atkinson Hyperlegible Next with `tabular-nums` (the bundled file has `tnum`; its default figures are proportional), a true minus (as wide as the plus), right-aligned, net at weight 600. No monospace.
- **Profit and loss:** new tokens `--gain` (#6ec4bc dark themes, #1f7a73 paper), `--loss` (#f0897a, #b93a2a), `--flat` (`--ink-muted`): close to TradingView's default candles, and separable for red-green colour blindness where the app's green and red are not. Figures stay in ink with a sign, because coloured 13 px text is only 4.0:1 on paper ground. Colour sits on the **result tick**: a 3 × 12 px bar riding above the baseline for a gain, hanging below it for a loss, a short dash for flat. Calendar washes are 10, 18 and 26 %, all cell text in ink (7:1 or better in every theme). `--danger` stays for errors; an unfinished entry never wears it.
- **Selection** in Trades is drawn in ink, because teal now means gain; accent keeps focus rings and the primary button.
- **Labels:** sentence case in `--ink-soft` (`--ink-faint` is 2.8:1 on paper ground).
- **Motion:** one glow when words become facts. Nothing loops or ticks.

## 8. Beyond the brief, by value over cost

1. **Tells without asking.** Trade number of the day, minutes since the last, right after a loss, size against his usual, outside his window: worked out from what is logged. Filters and Process rows, never warnings.
2. **Close it later.** He logs while still in the trade. Later, "out at 6120 +2r" first offers "Add to your 09:42 MES long?".
3. **The snapshot knows.** A Ctrl+Alt+S picture carries clock time, symbol and price, so an entry made from one snapshot already has its time and market.
4. **Without these.** On any mistake or state row, "without" redraws the tiles minus those entries, beside the originals, each with its count.
5. **Compare.** Any saved view becomes a second column across Stats: evals against funded, this month against last.
6. **Missed trades.** "Saw it, didn't take it" is an entry with a picture, kept out of money figures and studied like the rest.
7. **One focus.** Once a week the Day page adds a prompt: choose one rule. It sits quietly above the box until changed.

## 9. Left out, on purpose

- **Broker or CSV import, MAE/MFE, replay:** they need fills and market data. Legs keep room for per-fill prices.
- **Scores, grades, streak tiles, "best setup" badges, SQN on show:** they judge, on samples this small.
- **Prop-firm rule tracking, payout and fee ledger:** firm rules change, and trailing limits depend on open equity the journal cannot see.
- **Widget dashboards, formula columns, pivot grids, sideways tables:** the sprawl that gets journals abandoned.
- **Drawing on trade pictures:** the drawing space is tied to the note editor. Later.
- **Rich editing of the write-up:** it is rebuilt from his paragraph, so there is one text to trust.
- **Nags:** no required fields, completeness meters, reminders or review pop-ups.
