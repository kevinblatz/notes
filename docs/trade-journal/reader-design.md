# Trade reader (decisions 12 and 14): design, checked against a working prototype

**Code and corpus** (pure TypeScript on the app's own modules): `src/shared/trades/reader/` holds `read.ts` (engine), `lexicon.ts` (every alias table), `writeUp.ts`, `context.ts` (the journal's lists as the reader's context) and `apply.ts` (readings onto an entry). The corpus is `tests/unit/trades/corpus.ts` (paragraphs with exact expectations; the H, V and N cases were added during hardening), run by `tests/unit/trades/reader.test.ts` and `writeUp.test.ts`: `npx vitest run tests/unit/trades`. Rules added after this document was written are described in the comments on their tables in `lexicon.ts`.

## 0. What it reuses

| App code | Used for |
|---|---|
| `src/shared/spelling.ts:111` `tokenize`, `:560` `wordsWithContext` | Tokens with offsets in the text as typed, sentence index, `marketSentence` (`:562-571`). Every chunk with a digit arrives as one protected token (`:145-148`): the number reader starts there |
| `spelling.ts:442` `Speller.fix`, `:419` `check`, `:306` `isInflectionOf` | Typos per word (shrot→short, liqudity→liquidity, berish→bearish) |
| `wordFixes.ts:13` `CONTRACTIONS`, `:82` `TOO_WORDS`, `:115` `IRREGULAR_PAST` | didnt→didn't with or without the word list; "to early"; verb test |
| `dictionary.ts:198` `editDistance` | Near-match against the reader's own vocabulary only |
| `tradingTerms.ts:190` `spelledOutTerms` (table `:136`), `:42` `AMBIGUOUS_TERMS` | "new week opening gap" is NWOG; "es", "ob" only in a market sentence |
| `organize.ts:1087` `organizeNote` (`mode: 'tidy'`, `:1095`), `:614` `classifyStatement`, `:667` `sharedKeys` | The write-up. Clause cues copy `:305`, `:319`, `:322` (private: export them) |
| `risk.ts:20` `INSTRUMENTS`, `:18`, `:48` `parseDecimal` | Point values, tick grid, hand-typed fields |
| `sessionLog.ts:94` `parseTradingViewTitle`, `:107` | Latest chart price from a snapshot caption, as `refPrice100` |
| `renderer/src/lib/spelling.ts:104` `loadSpelling({urgent})`; `components/SpellInput.tsx:307` `SpellTextArea` (mirror `:226`, `:262`); `components/editor/organizeAction.ts:53-99` | Word list before reading; the overlay that can draw source highlights; one undo step with a toast Undo |
| `tests/unit/organize.test.ts:313-349`, `:628`, `:653` | The day note, the property test and the speed test to imitate |

The method is NegEx/ConText (trigger words with a scope, pseudo-triggers, termination) on top of cascaded finite-state extraction as in FASTUS: typed tokens, then phrases, then modality, then slots.

## 1. Pipeline (`readEntry`, `tradeReader.ts:2471`)

**1 Lex** (`:320`). The stored text never changes; every token keeps raw offsets. A word is matched as, in order: its contraction (`didnt`→`didn't`); itself when the reader's vocabulary has it (`shoulda`, `fomod`, `tpd`, `sweeped`; the corrector would turn "shoulda" into "should"); with its last g (`Speller.withG`: "tradin"); `Speller.fix`, which also gives the reader a guess it is not sure enough of to write, when the vocabulary has that word ("overiszed"→oversized); else, for a word the checker rejects, the nearest reader-vocabulary word (1 edit, 2 for 8+ letters), marked `fuzzy` and never above medium. "to" before a `TOO_WORDS` word reads "too"; `b/e` and `tp 1` become one token. Without the word list it reads correctly typed text and guesses nothing.

**2 Clauses** (`:410`): at `, ; : ( ) —`, and with no punctuation before `but then because cuz tho though however btw which except`, before "so" + subject, and before "and/or" + subject or past verb.

**3 Phrases** (`:514`): longest match first over the alias tables, the trader's own lists, account names (and any part of a name only one account has: "pa 1"), groups and firms; spelled-out ICT terms; "took out / ran / swept … highs|lows|ssl|bsl" and "X taken" as a sweep; one emphasis word is looked through ("took profit way too early").

**4 Modality** (`:630`): section 2. **5 One resolver per field.**

### Numbers (`parseNum :256`, `resolveNumbers :1266`)

| Typed | Read as |
|---|---|
| `6123.25` `6,123.25` `6123` | price, if inside an instrument family's band (ES 3000–9999, NQ 10000–49999) |
| `stop 96` `tp 30` `in at 23.25` | short price, expanded against the entry, else a full price in the text, else the last chart price (then medium) |
| `2r` `+2.3r` `-1r` | R ("tp 3r", "1:3 rr" are the plan: ignored) |
| `+450` `-$300` `$1,275` `600 bucks` `up 1275 pnl` | money; `50k` beside a firm, a kind or "account" is an account size |
| `9:42` `10am` `10 oclock`; `942` `1015` after at/around/by | time (1 to 6 with no am/pm: afternoon, medium) |
| `935-1020`, `between 930 and 1015` | window |
| `6-7 trades` `2 or 3 trades` `3 times` `3 for 4` `won 3 lost 2` `4 winners` | counts |
| `5m` `15min` `h4` `5 min fvg` `daily bias` | timeframe; "first 15 min", "held 5 min" are durations |
| `10 contracts` `3 cons` `5 micros` `2 mnq` `5mnq` `size 4` | contracts ("a pull", "each time": per trade; "each": per account) |
| `3 accounts` `both PAs` `2 topstep evals` | account count |
| `22 points` `14 handles` `10 pt stop` | result in points, stop distance |
| `11/25`, `nov 25`, a weekday, `yesterday` | date (the latest not in the future; a weekday beside it must agree) |
| `12%` `10/10` `2022 model` `tp1` `2nd` | not a quantity |

**Roles** (`cueOf :1224`, `resolvePrices :1567`). (1) The unit word after the number. (2) The nearest cue before it, looking through fillers, instrument names and timeframes: `stop sl` is the stop; `tp target` the target; `out exited closed stopped at` the exit; `entered entry in long|short [at|from|@] bought filled chased it at` the entry; `up made` and `down lost gave back` money with its sign; `risked` risk; `balance need limit payout pass drawdown` not a result. A structure word in between ("fvg at 6138", "pdh 6135") makes it a level unless a role cue governs it ("target was pdl 6060"); "stop above the high at 6095" is the stop, medium. (3) Order: with no entry cue, the price before the first stop, target or exit in a sentence with a trade verb is the entry (high only when the stop follows directly). (4) Plausibility: band, tick grid, stop and target on the right side of the entry; a short number on the wrong side that could be a distance becomes "stop 30 pts", medium. The last instrument never rejects a price: prices that fit one family only offer it ("ES or MES"), or MNQ with "micros".

### Alias tables (full lists in `readerLexicon.ts` at the line given)

| Field | Canonical ← aliases | Guards |
|---|---|---|
| direction `:65` | long ← long(s), longed, *bought*; short ← short(s), shorted, *sold* | not "long day/wick", "too long", "came up short"; high when tied to a trade verb, a price, an instrument, a setup name, or alone in its clause; *bought/sold*: the first one said, medium |
| instrument `:55` | ES ← es, es1!, emini, spoos; MES ← mes, micro es; NQ ← nq, nas, nasdaq; MNQ ← mnq, micro nq; classes: micros, minis | "watching nq rip" is the market; "nq … micros" is MNQ |
| session `:76` | asia; london ← lon, ldn, lokz; ny-am ← ny am, ny open, nykz; ny-lunch ← lunch; ny-pm ← ny pm, pm session, power hour | "asia low" is a level, "london swept" an agent; high after in/during/at/traded, after a time, or alone in its clause |
| setup `:100` | silver bullet, unicorn, turtle soup, judas, 2022 model, po3/amd, continuation, reversal, orb, mmxm, and his own | high in a title line or beside took/classic/my … setup/model |
| confluence `:116` | fvg (bisi, sibi, imbalance), ifvg, ob, breaker, bpr, sweep (swept, sweeped, raid, purge, stop hunt), mss, choch, cisd, bos, displacement, smt, ote, nwog, ndog, pdh/pdl/pwh/pwl, onh/onl, hod/lod, eqh/eql, ssl/bsl, dol, session high/low, premium/discount, killzone, macro, vwap | the timeframe in front, or "on the 5m", stays with it; "unswept" is not a sweep |
| bias `:74` | bullish/bearish with "bias", "i was" or an HTF word; "bias long"; "looking for longs" (medium) | "bearish fvg" is a description |
| mindset `:163` | calm, confident, patient, focused (locked in), disciplined, anxious (nervous), fearful (scared), hesitant (froze), fomo (fomod), greedy, impatient (antsy), frustrated (annoyed, pissed), angry (tilted), bored, tired (barely slept), distracted, overconfident, euphoric, stressed, relieved, proud, disappointed | must be the trader's ("price was calm" is not); phase from cues `:196` (before, going in, woke up; in the trade, while; after, now), otherwise none |
| mistakes `:202` | chased, early entry, late entry, fomo entry, revenge (make it back), overtraded, oversized, moved stop, no stop, cut early, held loser, against bias (ignored the htf), traded news, no plan (for no reason, forced it), missed entry, broke limit (blew up) | "moved stop to be" is exempt; "market closed early" is not his |
| result `:268` | win ← hit tp, tp hit, took profit, paid, worked, closed green; loss ← stopped out, got stopped, full stop, wicked out; breakeven ← be, b/e, be'd, scratch | "paid for it", "red folder", "loss limit" |
| run `:281` | all scalps, hit a few, a pull, lost a few, each time, re entered, second entry | |
| accounts `:293` `:300` | eval(s)/combine; funded/PA(s)/xfa; personal; sim; apex, topstep, mffu, tpt, tradeify…; his own names and groups | |

**Rules** (`:2332`). Each rule's own text is reduced to concepts (`readerLexicon.ts:239`: wait, killzone, sweep, bias, align, risk, plan, move, stop, chase…) and a polarity ("did not", "no", "never"). All its concepts in one clause: said gives followed or broken by polarity; denied gives the opposite; regret the opposite, medium. A tagged mistake breaks its rule (medium); bias and direction decide "HTF bias aligned" (medium); "followed my plan" offers every rule; "my rule is …" is a mention (followed or broken?) or, when no such rule exists, "add to your rules".

**Accounts** (`:1829`): value `{count, kind, firm, size, ids}`. `ids` is set only when his list pins them down: a name, a group, "all my apex accounts", or a count equal to the accounts that match ("across all 3 accounts … eval" with exactly three evals). Otherwise it stays a count with its kind, loggable as is. A firm or a kind alone with several matches is medium. "3 mes on both PAs and 2 on the apex 50k evals" gives one `leg` per group; "each / per account" against "total / across / net" sets `per`.

**Runs** (`:2109`). High: a count of two or more, counts of winners or losers, "all scalps / a pull / each time / hit a few". Medium ("looks like two trades"): two different results told in turn, both directions taken, "lost another". The same result said twice is one trade unless "again / second / another / re entered / revenge" lies between; tp1 and a runner are one trade. Winners and losers come only from stated numbers, or from one result per trade (medium); "won some lost some" gives none. A run that names both directions has no direction.

## 2. Negation, hedges, plan against fact (`readerLexicon.ts:341-381`)

| Modality | Triggers | Scope | Effect |
|---|---|---|---|
| denied | didn't, never, not, no, without, instead of; after the word: "never came", "wasn't there" | 6 words to the clause end ("no": 3); back 3 | silent; a rule about it flips |
| regret | should have, shoulda, should of, could have, wish i | clause | it did not happen: silent; rule broken, medium |
| regret-of | shouldn't have, wish i hadn't | clause | it did happen: mistake, medium |
| plan | wanted to, was gonna, will, would, if, hoping, looking for, waiting for, need to; "next time", tomorrow | clause | silent (a bias excepted) |
| near miss | almost, nearly, about to, tempted | 6 words | silent |
| missed | missed, sat out, no trade(s) | clause | silent |
| rule, lesson, study | my rule is, lesson, always, sometimes, "stop chasing…", backtest, video | to "but" or the sentence end | silent; rule mention |
| hedge | maybe, i think, idk, not sure, prob, so far | clause | medium |

Pseudo-triggers win first: "not gonna lie", "no doubt", and aliases with a negation of their own ("no stop", "didn't sleep"). Precedence: regret, denied, missed, near miss, plan, rule, hedge. Thirty unit cases.

## 3. Confidence and conflicts

- **high** (fills): exact or corrector match, a fact, a cue or an unmistakable format, plausible, one candidate.
- **medium** (offered): fuzzy; hedged; regret; derived (order, chart-price expansion, sums, counted results, mistake to rule, bias and direction); sign assumed; mentioned but not tied to the trade; provisional ("so far").
- **two candidates**: one suggestion with `alternatives`, never filled: MES | MNQ, stop price | stop distance, tp1 | tp2, two amounts, followed | broken.
- **silent**: every other modality, three or more candidates, a number with no role (returned in `unplaced`).
- A property test checks every number in a suggestion against the digits in its source spans.

## 4. Output and re-reading

```ts
type Confidence = 'high' | 'medium'
interface Span { from: number; to: number }                 // offsets in the text as typed
interface Suggestion { key: string; field: Field; value: unknown; label: string
  confidence: Confidence; spans: Span[]; why: string; alternatives?: Alternative[] }
interface Reading { suggestions: Suggestion[]; unplaced: Span[] }
function readEntry(text: string, ctx: ReaderContext): Reading                    // pure
function readTokens(text: string, ctx: ReaderContext): Array<{ text; norm; clause; modality; fuzzy }>
function reconcile(reading: Reading, state: { dismissed: string[]; applied: string[] },
  provenance: Partial<Record<Field, 'hand' | 'words' | 'default'>>): { fill; ask; withdraw; kept }
function organizeWriteUp(raw: string, speller: Speller, vote?: SentenceVote): WriteUp
```

`Field` (`:38`): kind, date, instrument, direction, bias, session, timeframe, setup, confluence, entry/stop/target/exitPrice, stopDistance, resultPoints, entry/exitTime, window, contracts, accounts, leg, pnl, risk, r, outcome, tradeCount, winners, losers, breakevens, mindset, mistake, rule, rulesAll, newRule. `ReaderContext` (`:83`) is profile data only (now, speller, instruments, last instrument, chart price, accounts, groups, his five lists), so a later reader, the assistant included, returns the same `Suggestion[]` through the same `reconcile`. The applied keys of setup, confluence, session, instrument, direction, timeframe, mindset and mistake are ready-made features for "looks like".

**Stable on re-read.** `key` is the field and the value, never the position (`direction:long`, `confluence:fvg`, `pnl:127500/total`). Each entry stores its `dismissed` and `applied` keys, and for each field where its value came from. On Enter again: applied keys still read are kept, with fresh spans; dismissed keys are never offered again wherever the words move; a field set by hand is never touched; a value filled from words whose words are gone is withdrawn; a choice is settled by picking one side or dismissing it. Six tests.

**Write-up** (`writeUp.ts`): `organizeNote` in tidy mode, then each sentence goes under What I saw / Why I took it / What happened / How I felt / Lesson by `classifyStatement`, with the reader's own reading of that sentence as the tie-break, so fields and write-up agree. A fragment ("GAME CHANGER.") stays with the sentence before it; the rest goes under "Also". No headings for fewer than three sentences or a single heading. Tests: no word lost or added, order kept, the sample day note's exact outline.

## 5. Interaction

1. One box (`SpellTextArea`); today, now, the last instrument and the last accounts are silent defaults. **Enter** reads (after `loadSpelling({urgent: true})`), Shift+Enter is a new line. Nothing is parsed while typing, so the app stays idle.
2. Enter is the one keystroke that accepts every confident reading: `fill` goes into the fields as one undo step, with "Filled 9 from your words · Undo" (Ctrl+Z takes the whole fill back).
3. Only what was filled shows, as chips in short rows (Trade · Result · Accounts · Process · Mind), each with a "from your words" dot. Hover or focus a chip and its `spans` light up in the paragraph, through the mirror overlay that already draws spelling underlines; hover a lit word and its chip lights. ✕ takes a chip back (its key goes to `dismissed`).
4. `ask` is one quiet row, three at most, then "+2 more": Tab enters it, ←/→ move, Enter or Y accepts, N or Delete dismisses, 1/2 pick a side of a two-way chip ("MES | MNQ"), A accepts all one-way chips, Esc returns to the box.
5. `kind:run` at high switches the form to "Several trades"; at medium it asks "Looks like 2 trades. Log as a run?". One segmented control switches either way.
6. Unplaced numbers get no badge: only on hover, a dotted underline with "entry · stop · target · exit · skip".

## 6. Corpus (`corpus.ts`: 63 paragraphs, 15 with a run reading, each with exact `expect` and `never`; logged at Sat 28 Nov 2026)

**The sample day note** (`SAMPLE_NOTE`: a made-up title line and two paragraphs in the shape of a real day note). Its exact reading, in order:

```
high   kind:run                     «6-7 trades … all scalps … a pull … won some … lost some»
high   date:2026-11-24              «Tuesday 11/24»
medium instrument:MES|MNQ           «micros»
high   timeframe:5m                 «5 min … 5 min»
high   setup:continuation           «Continuation»
high   confluence:fvg@5m            «5 min fvg … 5 min fvg»
high   window:09:35-10:20           «935-1020»
high   contracts:5/trade            «5 contracts a pull»
high   accounts:count:3:evaluation  «all 3 accounts … eval»
high   tradeCount:6-7               «6-7 trades»
high   pnl:127500/total             «up 1275 pnl»
medium newRule                      «no trading the first 15 min»
```

Never: a direction, any price, an entry time, a session, winners, losers, an outcome, R, any mindset state, any mistake, NWOG ("missed the NWOG flush", "missing the new week opening gap"), a sweep ("would wanna sweep"), the middle "5 min fvg" (same plan), Thursday as the date ("hopefully thursday"), funded ("they get funded"), 15m ("first 15 min"), MES or MNQ on its own. With three evals and a rule "No trades in the first 15 min", the accounts become those three ids and the rule is a mention (followed or broken?), never marked either way.

Others, by name in `corpus.ts`, with what each is there to prove (the file has every paragraph in full and its exact list; `?` is medium):

| Case | Reads | Never |
|---|---|---|
| T1 "took a long on es at 6104.25 … stop 6096 tp 6130 … 2 contracts on all 3 evals … didnt move my stop" | ES, long, entry, stop, target, sweep, 5m fvg, mss, 2 contracts, his 3 evals, win, +2R, calm, two rules followed | run, session, mistake |
| T2 "long es 6104 stop 96 tp 30, 3 cons, closed it +450" | stop 6096, target 6130, +$450 | stop distance |
| T3 "longed nq at 21450 … stop 30 target was pdh 21520" | ?stop 21430 or a 30 pt stop; target 21520 | either stop filled |
| T4 the same, shorted | ?stop 30 pts | a stop price |
| T5 "no fomo this time, didnt wait for the sweep tho and almost revenge traded … should have waited for mss" | rule sweep-first broken; loss, -1R, -$300 | fomo, revenge, sweep, mss |
| T6 "shoulda waited for the sweep, shouldnt of moved my stop" | ?moved stop, ?both rules broken | any of them at high |
| T7 "was gonna short the nwog at 6130 but it never came … sat out" | frustrated | direction, price, confluence |
| R2 "6 scalps on mnq between 930 and 1015 ny am, 4 winners 2 losers. 5 micros each time, both PAs. net +820" | run, 6, 4 W, 2 L, window, 5 per trade, his two PAs, +$820 total | direction, outcome |
| R3 "won 3 lost 2 … up 2.5r on the day, like 600 bucks per account on the 2 topstep evals" | 3 W, 2 L, +2.5R, ?+$600 per account | won or lost as dollars |
| R4 "took 2 trades, first one stoped out for -1r second one +3r" | run, 2, ?1 W, ?1 L, ?+2R net | outcome, R at high |
| T8 "3 mes on both PAs and 2 on the apex 50k evals" | two legs | one size for all |
| T9 "same short on all my apex accounts, 2 mnq each, +450 each" | his four active Apex accounts, 2 and +$450 per account | the archived one |
| T10 "got in at 942 right after the 930 open sweep, out at 1005" | in 09:42, out 10:05 | 09:30, prices |
| T12 "i think it was a 15m ob, not sure. went long maybe 2r" | ?long, ?15m ob, ?+2R | any of them at high |
| T13 "woke up tired … nervous before the open, in the trade i was anxious … calm after it hit tp" | tired and anxious before, anxious during, calm after | the same states without a phase |
| T14 "asia was calm and slow, london was patient … price was hesitant" | nwog | mindset, session |
| T16 "need 1200 more to pass. balance at 52,300 … daily loss limit is 1000 … payout … 2k" | nothing | pnl, price |
| T17 "2022 model … first 15 min … 1:3 rr … risked 150 to make 450 … 10/10 … 12%" | setup, 1m, risk $150, win | date, pnl, R, time |
| T18 "tok a shrot on nq … liqudity got sweeped … berish bias … stoped out … chasd it" | all of it, through the corrector | run |
| T19 "moved stop to be once it hit tp1, runner got stopped at be" | ?win, +1R | moved-stop mistake, rule broken, run |
| T20 "rule: no trades before 945. lesson dont chase … my rule is max 2 trades a day but" | ?two rules to add | time, chased, count |
| T23 "nwog at 6120 was the draw, pdh 6135 … shorted the retrace into the 15m fvg at 6138, stop 6146, target 6110" | entry 6138 | 6120 or 6135 as the entry |
| R6 "took a long at 6104 … got stopped. then flipped short at 6098 and it paid, +2r" | ?run, ?1 W, ?1 L | direction, entry |
| T29 "in at 23.25 out at 31" (chart at 6123.25) | ?entry 6123.25, ?exit 6131 | either at high |
| T39 "pa 1 blew up … down 400 … -2100" | account PA 1, ?-$400 or -$2,100 | a sum |
| R14 "up like 500 then gave back 200 so ended around 300 on the day?" | ?+$300 | +500, -200 |
| T22, T35, T42, T44, T46: a rough day, a day he hates, a video and a backtest, the market moving without him, a note to self | nothing | everything |

## 7. Honest limits

Measured on twelve unseen paragraphs written afterwards and never used for tuning (`heldout.test.ts`): 75 values filled, 72 right, 2 debatable, 1 wrong ("stop at be" on an open trade read as a breakeven result); 18 offered, 17 right ("down 3r and 750 bucks" offered the 750 as a gain); about 11 things a person would have filled stayed silent ("2 longs both stopped", "long from 21340 to 21388", "broke my rule about waiting for the killzone"). Two earlier rounds of fresh text each found several misreads before they were fixed, so the first real weeks will find more. Make these twelve the next corpus cases, with the right readings.

Rules cannot read: meaning without the word (the sample day note never says "short"); figurative mood ("rough feeling day", "the sudden wicks that still shake me out", "which is a win"); what "it" refers to; several trades with their own prices (only counts and results); partial exits beyond won or not; a session from a clock time (that needs his time zone and belongs to the form, not the reader); and words he has not used yet. His own lists and their aliases are the remedy.

The interface says so without nagging: one fixed line in the folded "What I read" header, "I only fill what's plainly said. Add or change anything, or leave it."; no count of empty fields, no red, no score. "This was read wrong" on a chip saves the paragraph and its reading to a local file, which is how the corpus grows from his real entries.