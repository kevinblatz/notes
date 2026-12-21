# Q for Trading Notes

Save your read of a trade while it’s fresh. Bring in the numbers from Tradesyncer later. Q uses the same trades you see in the journal. It has no order entry or broker connection.

![Q log in the desktop app](q/coach.png)

## Daily routine in 0.9.0

1. For optional video, choose **Q → Lab → Session replay → Choose chart** each time you start Trading Notes. Choose **Record now** or enable the schedule. **Opening TradingView alone never starts recording.** While recording, Q saves the selected window silently, including time spent just watching. Stop in the app or from the system tray.
2. At the chart, press **Ctrl + Alt + Q** to speak or type. “Bookmark this” marks the time. Every bookmark keeps two times: the moment it marks and when you wrote it. One you add later, for example while watching the replay, is marked **Hindsight**. “Log a trade” keeps what you say in Trades as **said only**. Your words are not a fill: a said-only trade counts in no stat until your Tradesyncer import confirms it. A setup you say you passed on is kept as a missed setup, never a trade.
3. Export **Orders history** from Tradesyncer. In **Q → Log → Import CSV**, check each proposed match before approving. Q uses the fill times to find overlapping video.
4. Open the [saved trade in Trades](LAB.md#review-a-saved-trade) for pictures, your words and tags, **Your notes around this trade**, **Watch replay** and **Similar setups**. Mark a pre-entry chart **Before** to include it in automatic comparisons. Use **Get charts from replay** to select pictures around an imported fill. **Add context with Q** lets you type or dictate what you saw; its draft starts with your notes around the trade. **Add video** links an existing local video. Q leaves that file in place and plays it without automatically cutting it.

Trades is home: everything you write about a trade or a day goes on its page there, and Q reads it from there. Q asks you for nothing it holds (see [The calendar is home](#the-calendar-is-home-q-works-in-the-background)).

Q and Session replay default to **Chicago time (CT)**. Times you dictate for Trades use your profile clock. Check **Journal setup → You → My clock** if they differ. The [Trading lab guide](LAB.md) covers recording, [retention and cleanup](LAB.md#storage-and-cleanup), setup comparisons, What if and Behavior. Q needs no account and no API key, and never asks for one.

## Open it

1. Before installing a preview, quit Trading Notes and make a backup of the current profile. The normal Windows profile lives in `%APPDATA%\Trading Notes`. Keep an extra copy of your exports. From 0.9.0 on, the app also copies your notes and Q's stores itself the first time a new version starts, before anything changes, and can put that copy back from **Backup and import** ([Upgrading from 0.8.1](../README.md#upgrading-from-081)).
2. Run the **Trading Notes Setup** installer on Windows x64. This is an unsigned preview. Check the installer hash against the draft release. The preview uses the existing app identity and can update a prior installation.
3. Look for **Q - Trading Notes** under Windows Start and pin that shortcut to the taskbar. The shortcut opens the Q tab in the same app, sharing your journal. The main Trading Notes shortcut still works.
4. Press **Ctrl + Alt + Q** from the chart while Trading Notes is running. If that combination is already taken, change it under app settings. **Ctrl + 4** also opens Q inside the app.

## Click and talk

Click the **Q** tab, use either shortcut above or launch **Q - Trading Notes**. By default Q opens the microphone for one message. Wait for **Listening** and the level meter. “Hey Q” is optional. Q doesn’t listen for a wake word in the background. Restoring the window or opening a trade review leaves the mic off.

- Pause for about two seconds to finish, or choose **Stop**. **Ctrl + M** starts or stops the local mic in Q. Recording ends after 45 seconds, or after about 12 seconds if you haven’t started speaking.
- Press **Esc** or **Discard** to cancel. Hiding the window or leaving Q also discards a pending recording. Switching focus to your chart while Q stays visible can leave the mic active.
- Prefer typing? Turn off **Q settings → Voice → Listen when I open Q**. Typing during local listening discards that recording. The mic button still works. Type a question or choose **Log trade**, then press **Enter** to submit. **Shift + Enter** adds a line.

| Say this | What happens |
| --- | --- |
| “Log a trade. Long MES after the London low sweep. I chased the bounce.” | A clear report is kept in Trades as **said only**: you can see it, edit it and link it, and it is in no count, money, win rate or R until your Tradesyncer import confirms the fill. “I just went long micro Nasdaq after a retest” is kept the same way without a command. |
| “Log a trade. I sat out the London long.” | Kept as a missed setup (“Didn’t take it”), never as a trade. No import gives it a trade’s numbers. |
| “Log a trade.” | Q asks for the market and direction, the two things your file needs to confirm the trade. With listening on open enabled, it opens the mic once more for the details. Your stop, setup and why go on the trade’s page in Trades whenever you like; Q does not ask for them. |
| “My stop was below the London low.” | When Q is waiting for a trade detail, a clear answer can append to the same trade. Use the mic again or type in **Add to trade**. |
| “Have I taken this setup before?” or “Teach me rejection blocks.” | Q treats questions as conversation and answers from your own journal and its lessons, on this PC. |
| “Review my chart.” | Q tries to capture the supported TradingView window. A page-only image can go straight to a local Ollama model. Full-window captures wait for review. Image analysis needs a local vision model; without one, use the chart reader and **Check candle CSV**. |

![Trading Notes showing a sample MES note, follow-up and Undo](q/tradelog.png)

**Check the receipt.** Q may create a note or append it to one matching trade. Expand **What Q heard** when available to compare the original transcript with the saved wording. **Undo** reverses the latest Q journal change while it’s still the most recent unedited change in this session. It leaves your message in Q chat. If Undo is unavailable, choose **View trade** to correct the entry.

[See a sample time correction](q/voice-review.png). Speech recognition can confuse tickers, prices and times. Say one trade at a time and use your journal’s time zone. If Q hears “M and Q” or “at 942”, check the draft, tap **Use MNQ** or **Use 9:42** if correct, then choose **Save**. You can also edit the text directly. An existing draft, attachment or analysis also keeps dictation in the box for review. Q can miss other ambiguities, so always check the result.

## Match your fills

- Include the instrument, direction and entry time to help Q match the note. Your Tradesyncer export supplies fill prices and quantities. Set fees under **Journal setup → You** if the export omits commissions.
- **Said only until the file confirms it.** When the import finds the trade you told Q about (the same market and side, and the time you gave or, without one, the only trade that fits), it fills that same entry. Its review line says “Confirms what you told Q”, and from then on it is that trade, counted once. Until then the trade page says **Said only**, the day and the list show it apart (“1 said only”), and Stats leave it out.
- **Typed it yourself? The same rule.** Only a broker or copier import makes a trade, so a trade you type in **Trades** (the quick box, the day’s box, **Log as a trade**, **I took it**, or by hand) is said only too until its file comes in: “Saved: said only until your copier file confirms it”. The import gives it the fill’s numbers, and Q counts it from then on; typed once the day’s file is in, the line says to open it and choose **Link**. What makes typed words a trade is something only a trade you took has (a side, a price, a time, a result, a size, an account) or your say-so (**I took it**, **One trade**, **Log as a trade**). A market, a setup or a confluence alone (“nice fvg on the 1m”) and words with no trade in them (“felt tired today”) are a note, never a trade, and in no count.
- **Told after the day’s file is in?** Q puts your words on the trade from the file that fits them, by the import’s own rule (the same market and side, and the time you gave within five minutes, or the only such trade that day). The reply says “Added to your 10:10 MES long from your file”, and nothing is counted twice. When several trades of the file fit, or none, Q keeps it said only and says so: open it in Trades and choose **Link**.
- **Told Q and typed it in the box too?** Both are said only until the file comes in. The import fills the typed one and leaves the one you told Q as it is, in no figure, so the trade counts once. Its review says so; open the one you told Q and choose **Link**.
- If the import can’t tell which trade it was, open the said-only trade in Trades. Under **Said only**, choose **Link** beside the trade your file brought. Your words, pictures and tags go onto that trade, its numbers stay the file’s, and the said-only entry moves to the Trash. What Q keeps for that trade comes with it: its note in **Lab → Decisions**, a check-in you saved for it before Q stopped asking (unless the trade from the file has one already) and its linked videos. **Ctrl + Z** takes the link back; those stay on the trade from the file, so nothing is lost.
- Export the order CSV from Tradesyncer into Downloads. **Import CSV** opens the existing Trades review. Check dates, accounts, proposed matches and totals before confirming. Resolve ambiguous matches manually. Repeating the same export should skip duplicates. Keep pages covering the whole session.
- Check **Lab → Decisions** for linked ideas, entries, exits and passes. Confirm or correct links. Each one says **Written live** or **Hindsight · written** with the time you wrote it. Notes saved before Q kept that time say **Written time unknown**, since a note could be a replay bookmark. Q never counts those, or hindsight ones, as proof of what you saw live: they stay out of the pre-entry evidence in **Similar setups**, and a hindsight pass or idea stays out of **Behavior**. Ideas, entries, exits and passes from before then were saved the moment you said them, so they say **Written live** and keep counting. In **Trades**, choose **Review with Q** to discuss a saved trade. The draft holds the trade’s tags and words and your notes around it, each with the time you wrote it. Check the text before sending. Attach pictures separately if you want a vision model to analyze them.
- Type “Remember that I wait for a retest” or open **Memory** to add a rule, preference, selected note or reference file. You can edit and forget these items.

## Ask about your own trades

Try “Have I taken a long MES sweep before?”, “When am I most profitable by entry hour?”, “What stands out in my trading history?”, “How much did I give back?” or “What if I stopped after two losses?” Use **Stats** to check the entries behind each comparison. Q counts only confirmed trades: a said-only trade, told to Q or typed in Trades, joins the counts once its fill is imported, and a missed setup never does.

- A trade copied across accounts counts as one decision. Its cash result can include multiple accounts. Use consistent sizes and compare net results, gross results or R separately. R measures the result relative to recorded risk.
- Every count comes with its n, like “7 of 12”. A win rate or any other share shows only from **30** results, with its likely range: “18 of 32 (56%, range 39–72%)”. Below that Q says “not enough yet: 12 of 30”. The same 30 holds for every best or worst claim: Q ranks hours, setups and other groups only when each has 30 measured results. One minimum for every screen.
- Look at the number of observations and compare across different periods. An unusual result can come from one outlier, a fee change or missing data.
- Check how much one day drove the total, your pace after a loss, time held, fees, size, direction, consistency and giveback. Results depend on the details you recorded.
- Replay a daily trade cap, consecutive loss limit, cooldown or drawdown rule. The comparison removes recorded trades according to the selected rule. It cannot simulate a new trade you never took. Q leaves out incomplete, overlapping or ambiguous days in this comparison.
- Under **Reminders**, set a local review time (its reminder’s **Open the day** opens today’s page in Trades; it asks you nothing), trade or loss limits, upcoming US release notices and an optional historical-hour prompt. That prompt names an hour only if it had your best average on older days and held up on the latest 30% of closed days, the same held-out test as **What if**, with 30 results in that hour and 30 in your other hours. Otherwise it stays quiet. The app has to be running. Intraday alerts reflect the data you have already logged or imported. A nightly export cannot warn you about midday fills Q has never seen.

## Ask about your notes

In Q’s chat your notes answer two kinds of question, and only notes with the **q** switch on (see below). Both answers are built on this computer, even with a model set up: nothing you wrote is sent to a model or added to its context. Your notes also count with your trades: see [The calendar is home](#the-calendar-is-home-q-works-in-the-background).

**Market reads you have seen before.** Q recognises what a read names: ranges and their anchors (*range from the overnight high to the London low*), fib levels however you write them (*0.79*, *.79*, *79%*, *the 79*; a level inside the OTE is also the OTE), gaps and blocks with their timeframe and side (*4H FVG below*), liquidity and sweeps (*sweep of the internal liquidity*), patterns (*15m triple top*, which also counts as equal highs), session levels, structure, and candle events by timeframe (*the 4H traded into the range and closed over the 0.79*). What you expect is kept apart from what you saw: after *either*, *expecting*, *could*, *going to*, *if* and the like, a move (*pump*, *rip*, *dump*, *head lower*) is an expectation, and each *or* is a scenario of its own. Plain diary lines read nothing (*should drop the kids off at 3*, *might go for a run after the close*). Entries you wrote within 20 minutes of each other are one read, and each item of a list is an entry of its own.

- **In the note:** when its latest read is like earlier ones, a quiet line appears under the note's stamps: *q has seen this before · 3 earlier reads, last Dec 3, 9:41 AM CT*. **Show** lists up to three, each with its time, its first words and **Open**. It looks again a moment after the note is saved, never on every key, and never moves the text you are writing.
- **In Q:** ask “Have I seen this before?” (the note you had open when you came to Q, else your last message), “When did I last see a triple top?”, “Pull up my notes about a 4H close above the 0.79”, “What happened last time the 4H closed above OTE?” or tell it a read (“I saw a triple top on the 15m and a 4H FVG below”). Q lists up to five earlier reads: when you wrote each, its words, what you wrote later that same day, and that day's journal (trades, with said-only and missed setups labelled, and Lab decisions). **Open note** opens the note at that read; in the note already open it moves the caret there and keeps your undo. *This* is the note you had open only when you point at it (*this*, *that*, *it*): your stats, a stop-out, your mood, a replay or the news (“When was the last time I got stopped out?”, “What happened last time CPI came out?”) keep their own answers. Questions about trades (“Have I traded this before?”) still go to **Similar setups**.
- **Hindsight stays hindsight.** Words you add to a line, or take from it, more than five minutes after you wrote it show *Words changed 2:14 PM CT*, in the card and in what Q says, and a read changed after the one you are looking at is not counted as seen before it. A read from before times were kept has no time of its own: Q gives the day its note was made, never that time as when you wrote it.
- A read is an observation, never a trade: Q keeps no trade, said-only entry or journal line for it, and counts are plain counts with no rate. Q has no price history for a read, so what happened after is your own later words and that day's journal, not a price move.

**What happened between two times.** Ask “Give me what happened between 9:30 and 10:15”, “What did I write yesterday from 2 to 3 pm?”, “What happened around 9:42?”, “What happened after 9:30 today?”, “Show me this morning” or “What happened on Tuesday?”. Times are Chicago time (CT); say ET or New York time and Q reads New York's clock and shows both (*20 pt* is points, not Pacific time). A time without am or pm is read on a trader's day: 1 to 5 is the afternoon, 6 to 11 the morning, 12 noon (*from 11 to 1* is 11 AM to 1 PM); today, a window that has not begun yet is the other half of the day. *After* and *since* a time run to the end of the day, *before* and *until* from its start; a time Q cannot read (*after the open*) is refused, never widened to the whole day, and a question about a read (“What happened after I saw the triple top yesterday?”) is answered from your reads instead, with what you wrote later that day. *Today* is the calendar day, not the trading day that starts at 5 PM. An end before its start is the next morning only when it clearly is (*from 6 pm to 2 am*). The answer names the window and what it found (*Thu Dec 17 · 9:30–10:15 AM CT · 4 note entries, 1 picture, 2 trades (1 said only)*), then lists each item in time order: your note entries and pictures by when you wrote or put them in (a session log line by its own clock), your trades by fill time or typed entry time, labelled *from your file*, *said only* or *missed*, and your Lab decisions with their written-live or hindsight receipt. Each has **Open note**, **View trade** or **Decisions**. An entry whose time is not known is not placed. Win rate, P&L, stats and other results between two times are still the stats answer (“What was my win rate between 9:30 and 10 AM CT?”), and a rule replayed on your days is still **What if** (“What happened between 9:30 and 10:15 if I stopped after 2 losses?”).

Q keeps only ids and times in these answers. The words are read again each time you look, and each entry or read is found again by when you wrote it: lines added, deleted or moved above it change nothing, and one you deleted says *This entry is no longer in the note*. A note you switch off or put in the Trash shows *This note is no longer shared with Q* in every old answer too. After a restart, a trade or Lab decision says it is loading until your journal and Lab are read, never that it is gone.

## The calendar is home; Q works in the background

Trades is where you write. A trade’s page holds your words, your tags (setup, confluences, state of mind, mistakes) and your rules; a day’s page holds the plan before the open, About the day and the session log. Q reads them there and asks you for none of it again. It keeps working in the background: trade and loss limit reminders, news notices, your stats, the Ask box, Lab, Session replay and Decisions.

| Q used to ask | Where | Now |
| --- | --- | --- |
| Confidence, feeling, entry early, on plan or late, how you exited, revenge (**Trade check-in**) | every trade’s page | Not asked. Behavior reads the trade’s page: states of mind, the **Entered early**, **Entered late**, **Cut winner early** and **Revenge trade** tags, your rules (every rule you marked followed, with **Track my rules** on, is an entry on plan) and your words (*confidence 4/5*, *stopped out*, *hit my target*). |
| Hours of sleep, how you went into the day, a payout (**Daily check-in**) | Q → Lab → Behavior | Not asked. Behavior reads the day’s page: hours slept (*slept 6 hours*) and a payout (*payout came in*) in the plan before the open or About the day, and the states of mind in the plan before the open. |
| *What would you repeat tomorrow?*, *Which rule did you find hardest to follow?* | the weekday review reminder | It says what is due, and **Open the day** opens today’s page in Trades, never Q’s chat. |
| *Where was your planned stop…?*, *What made you take this trade?* | after **Log a trade** | Not asked: they go on the trade’s page. Q still asks the market and the side, which your file needs to confirm the trade. |
| A lesson question closing **Review with Q**; *Which part of your plan was hardest to follow?*, *Which rule did you check before entering?* | Q’s answers | The answer gives the trade, its tags, mistakes, plan and history, and says where a missing tag or rule goes on the trade’s page. |

Reminders for your trade and loss limits still end with a question to pause on; they ask you to fill in nothing.

**Check-ins you saved before stay.** Nothing is deleted. A trade’s shows on its page as **Earlier check-in**, read only; the days are listed under **Behavior → Earlier check-ins**, with **Export** and **Merge backup**. They still count, but only where the pages say nothing: your tags and words win.

**Your notes around a trade.** Every trade’s page has a quiet section, **Your notes around this trade**: the entries of your notes with the q switch on that you wrote from 30 minutes before the entry to 30 minutes after the exit (change either side under **Journal setup → Times → Notes around a trade**). Each shows the time you wrote it (CT), where it falls (*before entry*, *in the trade*, *after exit*, or *after entry* when the exit time is not known), *written later* with its time when you changed its words more than five minutes after writing them, and **Open** to go to it in the note. Pictures you put in your notes in that stretch are listed too. A line from before times were kept has no time and is not placed. Switch a note off, or put it in the Trash, and it leaves the section at once.

Q takes them into consideration:

- **Review with Q** puts them in its draft, your words with their times. Sent as it is, the answer is built on this PC and counts them (*1 before entry, 2 in the trade, 1 after exit*). Change its first line and it goes on like any message you type, to Ollama on this PC if you use it. With OpenAI chosen (a developer setting) they stay out of the draft, and Q sends no message holding them to it.
- **Add context with Q** starts its draft with them: keep, change or clear them; what you send goes onto that trade’s words, on this PC.
- **Similar setups** treats what you wrote before the entry, in that stretch and never changed after it, as part of the trade’s pre-entry context, like a **Before** picture. Nothing written after the entry counts.
- A note is never a trade. The calendar’s entry is the trade and your notes are its context: they make, change and count no trade, and no rate comes from them.

## Review your chart

**For a screenshot**, use **Chart** to capture a supported TradingView window, or paste, drop or attach two images through **+**. Include symbol, timeframe, session, price scale and enough earlier action to see the level form. Review the entire image for private information, including browser tabs. Nothing is sent until you ask. A configured vision model can suggest markers. Verify them on the original chart. This one-time capture is separate from an active Session replay recording.

**For exact candle calculations**, use **+ → Check candle CSV**. Load TradingView chart data with time, open, high, low, close and optional volume. Use Unix timestamps or ISO timestamps with offsets. The last candle is skipped by default. Inspect the rules for pivots, sweeps, gaps, candidate blocks, structure changes, EMA, ATR and approximate file-anchored VWAP. These definitions are testable conventions. A wick or gap cannot establish institutional intent. **Ask Q about this** attaches a text summary.

Statuses (untested, tested, closed through) describe the end of the file. Q never rewrites what it found: each change is logged with the candle that revealed it, so a reading as of an earlier candle is exactly what the file up to that candle shows, and later candles cannot change it. The **Practice example** charts are made-up bars drawn by the app, not market data. Each one says which bars show its lesson.

**For actual order flow**, use **+ → Analyze tick CSV**. Bring time, price and size for executed market prints. Supply aggressor side for signed delta and imbalances. TPO describes visits across time brackets, volume profile counts quantity at price. Neither a personal execution log nor bar volume can reconstruct the entire market tape. No live depth feed is included.

## Study on the original sites

![Direction and entry using external charts](q/direction.png)

Open **Learn → Direction & entry** and choose MES, MNQ, ES or NQ. Start on the hourly chart, mark an upside and downside destination and use the 15-minute chart to check acceptance. Then test the five-minute entry against the room left before the next level. Write down the condition that would make you pass.

For a random start, open [TradingView’s Bar Replay](https://www.tradingview.com/support/solutions/43000712747-bar-replay-how-and-why-to-test-a-strategy-in-the-past/) on your chart, select **Random bar**, then use **Forward** or **Play**. You make that selection in TradingView. Windows can open chart links in the desktop app or browser. Check the contract, interval and chart clock. [Intraday replay and data limits](LAB.md#random-practice-in-tradingview) depend on your TradingView plan.

Each of 60 topics includes a short explanation, a link to its original worked example, a specific observation to make, an advanced test and a failure condition. The examples include other markets. Treat them as illustrations of a method. The sites can change their content, show ads or require sign-in. Study notes are saved on the device separately from trade results. Q cannot see the page you opened. Bring your observation or a screenshot back to discuss it.

A good first comparison is [the failure to hold above a high](https://innercircletrader.net/tutorials/ict-liquidity-sweep-vs-liquidity-run/) and [the ES order flow example](https://atas.net/blog/es-order-flow-trading/#h-2-look-for-signs-of-absorption). On the first chart, identify which candle first closed back inside the range. On the ES footprint, compare the 10:51 probe with 10:58. How much further did selling move the price? Write your answer before reading the author’s explanation.

## Voice, privacy and AI

![Play and choose are separate controls](q/voices.png)

**Local dictation** uses the bundled English Whisper model on the CPU. It needs no API key, network or Ollama. Q processes microphone audio in memory on your PC without saving a recording or falling back to cloud transcription. Text can persist in Q chat and the journal. If the mic is unavailable, check Windows microphone access for desktop apps. If Q reports a missing runtime, install the [Microsoft Visual C++ x64 Redistributable](https://aka.ms/vs/17/release/vc_redist.x64.exe) and restart Trading Notes. **Win + H** uses Windows dictation and its own privacy settings.

**Spoken replies** start muted. Open **Voices** to preview George, an original British Kokoro voice, or choose an installed Windows voice. Windows voices speak on this PC. George's live speech needs a [local Kokoro service](../src/renderer/src/q/voice/samples/README.md) on this PC.

**No API key.** Q has no cloud AI. Open **Q settings → AI** to choose **Built-in** or **Ollama**. Built-in handles logging, reminders, your own statistics, rule-based analysis, the chart reader, the candle and tick checks, and study links; it cannot interpret a picture. Ollama runs a free model on this PC for open-ended conversation and, with a vision model, screenshot review. Nothing here costs money per use.

If an earlier version saved an OpenAI key, Q never uses it. **Q settings → AI** says “A key from an earlier version is still saved, encrypted, on this PC” with **Remove it**; saving any engine also removes it. **Q - Local AI Setup** leaves it out of the settings it writes and keeps it only in the backup it names (`q-provider.json.*.bak` next to your settings); delete that file if you don’t need it.

## Optional local AI setup

For on-device chat and, on suitable hardware, screenshot review, use the installer’s **Q - Local AI Setup** shortcut in Windows Start. Local dictation and journal saves already work without it.

1. Open Trading Notes once to create your library. Save your work, right-click the system tray icon and choose **Quit**. Closing the window leaves the app running.
2. Launch **Q - Local AI Setup**. It checks CPU, RAM, graphics, dedicated video memory, free disk space and installed Ollama models. Review its recommendation. Press **Enter** to continue or **Q** to cancel.
3. Setup uses WinGet to install Ollama for the current user when needed, then downloads the selected model if missing. Allow about 2 GB for the Ollama download plus the model below. Downloads require internet access. If WinGet fails, use the [official Windows installer](https://ollama.com/download/windows), open Ollama and rerun setup.
4. Setup tests a sample request locally, including a test image for 4B. It sends no journal data. After a successful test, setup backs up existing provider settings beside `q-provider.json` before switching Q to Ollama. A successful color test cannot establish chart accuracy. Keep Ollama running on `127.0.0.1:11434` and reopen **Q - Trading Notes**. You can switch back under **Q settings → AI**.

The helper uses the following estimates for a fresh installation on Windows 10 22H2 or newer. It prefers 4B when possible. Speed varies with hardware and other open apps.

| Model | Use | Model download | Total RAM | Available RAM | Free disk for fresh setup |
| --- | --- | --- | --- | --- | --- |
| `gemma3:4b` | Text and screenshots | 3.4 GB | 15 GiB | 8 GiB, or 5 GiB with at least 6 GiB of dedicated video memory | 15 GiB |
| `gemma3:1b` | Text only | 806 MB | 7 GiB | 4 GiB | 10 GiB |

Setup checks the model drive, including a custom `OLLAMA_MODELS` location. A new Ollama installation also needs 8 GiB free on the Windows profile drive. With Ollama installed, setup checks for 7 GiB free for a missing 4B model or 2 GiB for 1B. If neither fits, close heavy apps or free space and rerun setup. Check model claims against your chart and journal.

## Which notes Q reads: the q switch

Every open note has a small switch marked **q** at its top. On, the line beside it says *q keeps this note in its logs*: the note is part of Q's logs and your track record. Off, it says *q leaves this note alone*: Q reads nothing of it.

- **Until you flip it, a note picks for itself.** Session logs are on. A note headed like a trading day is on: it starts with the day and then *trade*, *trades*, *trading*, *session* or *journal* (*3/9 Trade notes*, *12-14 trades*, *Monday trades*), or with that word and then the day (*Trades 12/14*, *Journal: Fri*); market, session and news words may come first (*FOMC Dec 18 trading notes*). Everything else is off: study and rule notes (*Order block lecture notes*, *Sunday open trading rules*), numbers that are a size, a part or a time (*Take 1/2 off at first target*, *9/21 EMA trading strategy*, *10-11 AM*), and a weekday inside an idea (*Monday range as a trading filter*, *Mon-Fri trading routine*). Words after a break are an aside once the day and its trading word lead: *12/14 trades + lecture recap* is on. The heading is the title; with no title, the first line; with no words, the first picture caption, as the board names the note.
- **Your choice stays.** Renaming the note does not change it. It is saved with the note, so it survives a restart, a backup and a restore. When a merge restore finds a note both here and in the backup, your later choice of the two holds for the note and for any older copy it brings in. Flipping it never changes your words and is not an edit. The board's note menu has the same switch: **Keep in q’s logs**.
- **What Q reads of a note that is on:** a session log for that day's page in Trades and its trades' links; every note for [Ask about your notes](#ask-about-your-notes): your market reads and what happened between two times; and its entries around a trade, for [that trade's page, its review drafts and Similar setups](#the-calendar-is-home-q-works-in-the-background).
- **Off means off.** A session log you switch off leaves that day's page in Trades and the links of that day's trades, and comes back the moment you switch it on. A note you switch off leaves Q's reads, its "seen before" line, its timelines and every trade's page at once, and old answers show *This note is no longer shared with Q* in place of its words. Nothing Q keeps is made from a note behind your back: reads are worked out from the note each time, and answers keep ids and times only, so there is nothing left to clean up.
- **Your own acts still work on any note:** opening it, copying it into **Memory → Choose from Notes**, linking it to a trade, and **Log as a trade**.

## Privacy and backups

Lab decisions, chart frames, check-ins you saved before, saved prices and video use separate storage. Back up the recording folder and original linked videos separately. Follow the [Lab backup steps](LAB.md#data-and-backup).

Q sends nothing you write to a cloud service. With Ollama, questions, context and attached charts go to the model on this PC at `127.0.0.1:11434`, and nowhere else. The Stats tab always works locally. Review drafts can include the trade’s words and your notes around it; with OpenAI chosen your notes stay out.

The Trades library retains journal entries and attached trade photos. Q keeps the latest 400 chat messages as text locally, and up to two recent chart replies in session memory. Saved rules and references persist separately from chat. **Memory → Export JSON** backs up Q text, saved items, settings and reminder history. Restore merges items and chat history while retaining current settings. The file is sensitive plain text. It excludes the trading database, photos, study notes and voice settings. Keep an additional full copy of your closed app profile and original exports.

## Development

Use Windows x64 with Node.js 22 or newer, Go 1.23 or newer and `curl.exe`. From the repository root, run `npm ci`, then `npm run prebuild` once before `npm run dev` for local dictation. Windows `npm run build` also runs prebuild automatically.

[`q-prepare.cjs`](../scripts/q-prepare.cjs) tests and builds the Go setup helper. [`q-dictation.cjs`](../scripts/q-dictation.cjs) verifies SHA-256 hashes for the whisper.cpp 1.9.2 Windows CPU binaries and the roughly 190 MB `ggml-small.en-q5_1.bin` model. Keep generated files under `resources/q-local` and `resources/q-dictation` out of source control.

In `tools/q-local`, run `go test ./...` for helper tests or `go run . --check` on Windows for a hardware recommendation without installing software or changing provider settings. The regular setup helper targets the packaged app’s profile. Development uses a separate profile.

**One rule decides which notes Q may read:** `qReads(note)` in [`src/shared/qSwitch.ts`](../src/shared/qSwitch.ts), with `qDefault` for a note that was never switched and `qNotes` to take only the notes Q may read. Every path that reads a note's words or pictures on its own asks it. [`tests/unit/q-switch-gates.test.ts`](../tests/unit/q-switch-gates.test.ts) reads every source file in `src` and fails when a new one reads notes without it: the gated readers, the user's own acts, the notes app itself and things merely called "notes" are each named there with the reason. A file of Q's own is never filed as the notes app.

**The OpenAI code path is a developer setting, off by default.** Q never offers, configures, calls or asks a key for OpenAI unless the app was started with the environment variable `TRADING_NOTES_Q_OPENAI=1` (`Q_CLOUD_SETTING` in [`src/shared/qAi.ts`](../src/shared/qAi.ts)). Nothing in the app turns it on. While it is off, an engine saved as OpenAI earlier reads as Built-in, and the five OpenAI voice previews are not listed. The setting exists only so the code and its tests stay checkable; it is not for daily use.
