# Q · Trading lab

In Trading Notes 1.0.0, use **Trades** to review a single trade and **Q → Lab** to compare trades or manage recordings. Both use the same journal. The built-in tools need no API key and no broker connection. Q cannot place orders.

**Opening TradingView alone never starts recording.** Choose the chart window and start recording or enable the schedule each time you launch Trading Notes. Once recording begins, Q saves the whole selected window even when you're just watching. A recording, spoken bookmark or screenshot cannot establish that an order filled.

[See the updated Lab](q/lab.png)

## A trading day in Chicago

1. **Before the open**, put TradingView in a dedicated window. If you want video, follow [Record a session](#record-a-session) and confirm **Recording** appears.
2. **At the chart**, press **Ctrl + Alt + Q** while Trading Notes is running. Say “Looking at an MNQ long after a sweep. Confidence 3 out of 5.” Press the shortcut again for “I'm in,” “I'm out” or “I'm passing on it, no shift yet.” Use “Bookmark this” to mark a moment without logging a trade. You can type the same words. They stand under **Your notes** on that day’s page, and a setup you pass on is a “Didn’t take it” entry in **Trades** at once.
3. **After trading**, stop recording. Export **Orders history** from Tradesyncer to Downloads. Choose **Q → Log → Import CSV** or drop the CSVs into **Trades**. Include every page needed for the session. Check the accounts, times, proposed matches and totals before approving. What you told Q then stands on the page of the trade it was about.
4. **For review**, open the saved trade in **Trades**. Add your words, tags and pictures, read **Your notes around this trade**, and watch the video if available. Choose **Q → Similar setups** to compare this entry with earlier trades. Q asks for no check-in: what you write on the trade’s and the day’s pages is what it reads ([The calendar is home](Q.md#the-calendar-is-home-q-works-in-the-background)).

Q and the recorder default to **Chicago time (CT)** and follow daylight saving. The US cash open is **8:30 AM CT**. The index futures session rolls at **5 PM CT**. TradingView has its own chart clock. In Trading Notes, check **Trades → Journal setup → You → My clock** before dictating a time. Existing profiles can use a different zone. Imported fills retain their original timestamps. Previously typed times stay as written. Double-check older manual entries between 5 and 6 PM CT, which earlier versions could assign to a different session.

## Review a saved trade

Open **Trades → day → trade**. You can return here to update any of these details.

| What you want to do | Where to do it |
| --- | --- |
| Record what you saw | Write your notes and select the setup and confluences. To dictate, use **Q → Add context with Q** and tap the mic. Paste or drop a picture, or use **Picture**. What you wrote before the entry is found by itself; a picture’s role (under it) is there if you want to say when it was taken. |
| Check your execution | Tag it on the trade’s page: **+** beside **State of mind**, and beside **Mistakes** for ones such as **Entered early**, **Cut winner early** or **Revenge trade**, and your rules with **Track my rules** on. Write *confidence 4/5*, *stopped out* or *hit my target* in your words. Q reads them there and asks for no check-in; one you saved before shows read only as **Earlier check-in**. |
| See what you wrote around it | **Your notes around this trade** lists the entries of your notes with the q switch on from 30 minutes before the entry to 30 minutes after the exit, each with the time you wrote it (CT), *before entry*, *at entry*, *in the trade* or *after exit*, and **Open**. Change the minutes in **Journal setup → Times → Notes around a trade**. **Q → Add context with Q** puts them in its draft; what you send goes onto the trade’s words, and the notes in it are quoted, never read as what you say about the trade. |
| Review Q's recording | A line about the recording is there when one overlaps the trade. Choose **Watch replay**. Check whether the entry and exit themselves are covered. |
| Get chart pictures from a recording | With matching Q footage and an imported fill, select **Get charts from replay**. Check the instrument, interval and any overlays, select the pictures you want and save them. |
| Review a video you recorded elsewhere | Choose **Add a video**. Select an existing local video. Q links the original file without copying it or automatically trimming it to fill times. |
| Compare this setup | Choose **Q → Similar setups**. Q uses the saved trade as the reference and compares eligible earlier trades automatically. |

You can link up to 12 videos per trade. MP4, MOV, M4V, MKV and WebM are accepted. Playback depends on the codec. Try H.264 MP4 or VP9 WebM if playback fails. Keep the original in place. If it moves, choose **Relink**. **Unlink** removes only the link. Back up the original videos separately.

### How the pictures and statistics fit together

Q looks for frames one minute before entry, at entry and at exit. The times come from the approved CSV. Turn on **Preview automatically when I open an imported trade** to fetch available pictures as you review each trade. The setting starts off. Gaps can leave pictures unavailable. A window can show a different ticker from the one you traded, so confirm each picture before saving. Saved pictures remain on the trade when you trim the recording. An **Entry** or **Exit** picture documents execution. Only a clean **Before** picture should be used to compare setups.

Mark what you saw under the setup and confluence fields. Review those tags after dictating. Your words carry confidence (*confidence 4/5*) and the **Entered early** or **Entered late** tags carry timing. For example, ask Q “What was my win rate for MES shorts between 8:30 AM and 10 AM CT?” Click **View matches** to inspect the trades behind the answer. For a setup breakdown, use the setup name as it appears in your journal. Results describe your own history. A visual match alone never turns into a setup tag, a fill or a forecast.

## Record a session

1. Open **Q → Lab → Session replay → Choose chart → Find TradingView windows**. Pick the window by its preview. Check for visible tabs, alerts, account numbers or other private details. Keep unrelated work in another window.
2. Under **Recording settings**, choose **Record 12s test**. Play it back and check that the time and price scales are readable. The recorder saves silent video. Q's dictation mic works separately.
3. Choose **Record now** to run until stopped, or **Enable schedule** to record during your chosen hours. Enabling it during those hours starts recording immediately. The default is weekdays from **7:30 AM to 3:15 PM CT**. In settings, **US cash hours** sets 8:30 AM to 3 PM CT. **With 5 min each side** sets 8:25 AM to 3:05 PM CT. After choosing a preset, enable the schedule.
4. Keep Trading Notes running, the PC awake and the selected window open on TradingView. Hiding Trading Notes leaves recording active. Minimizing the chart, changing tabs or opening dialogs can expose other content, freeze frames or interrupt capture.
5. Choose **Stop** in the recorder or from the system tray. This also disables the schedule. Choose **Disarm** to cancel a waiting schedule. Quitting Trading Notes also ends capture. On the next launch, select the window and start or enable the schedule again.

### How video lines up with fills

Q saves local WebM segments about every 30 seconds. As soon as you approve imported fills, Session replay uses their timestamps to find the available video. By default the replay spans **five minutes before entry through five minutes after exit**. For example, an 8:42 AM entry and 8:49 AM exit use available footage from 8:37 to 8:54 AM. Adjust either margin from 1 to 30 minutes in **Recording settings**.

The player reads shared segments so overlapping trades can use the same files. Stripes indicate missing footage. A time match cannot confirm the symbol on screen. If only a manual journal time or a note is available, Q labels the timing source. **Q never infers fills from video.** A later export cannot recover time that was never recorded.

Use **Session replay → Trades**, **Bookmarks** or **Sessions** to find the corresponding footage. A bookmark you add in the player keeps the video moment and the time you wrote it, and says **Hindsight**. It never counts as something you saw live. “I’m in” is tied to the one imported trade that began within two minutes of it, and “I’m out” to the one that ended then: the time is enough, and the market and side come from your file. One you did name has to fit. An idea needs its market and side and can match a fill in the next 45 minutes. Competing matches can stay unlinked: the words stand on the day’s page all the same. Were they about another trade, click them on the trade’s page and choose **Not this trade**. A setup you pass on is an entry of its own and is tied to no fill. An explicit “Log a trade” keeps a said-only journal entry, which counts once your Tradesyncer import confirms the fill.

### Storage and cleanup

- The default limit is **50 GB**. At the default bitrate, allow roughly **0.9 GB per hour**. Actual usage varies. Keep at least 1 GB free. Q stops at its storage limits and leaves existing footage intact. Changing the recording folder switches the active archive and leaves older files where they are.
- **Import all relevant fills first.** Stop recording and disarm the schedule. Open **Session replay → Sessions**, choose the recording and select **Review trim** when available. Check the protected segments and the amount outside your trades and bookmarks. Without your approval, spare footage stays on disk.
- Under **Recording settings → After trim approval**, choose immediate cleanup or a delay of 2, 7 or 30 days. Delayed cleanup runs when the recorder is idle after the wait. It rechecks protected footage and can remove only approved spare segments. Use **Cancel trim** to withdraw a pending approval.
- **Delete whole recording** permanently removes all its segments, including footage used by trades and bookmarks. The journal and separately saved still images remain. Back up important recordings before deleting or trimming them.

## Similar setups

In **Q → Lab → Similar setups → Saved trades**, pick a reference trade or filter to favorites. Q uses the charts you put in your notes before the entry (notes with the q switch on, since the session before closed, the last six of them; the time you put each one there decides, so no label is asked for), pictures on the trade whose own time scale ends before the entry, linked pre-entry captures or ideas, your market reads in your notes since the session before closed (4 PM CT the trading day before, Friday’s for Monday; notes with the q switch on: lines begun more than five minutes before the entry and never changed after it, read as they stood then, and a read that names another market or the other side is not the trade’s), and the last 24 uninterrupted closed candles for the same symbol when price history is available. Select a different saved picture to change the comparison. A chart you pasted in your notes needs no second copy on the trade.

Only earlier closed trades with known times qualify. Copied accounts count once. A chart you put in at the entry or later, and later review notes, stay out of matching. A linked idea or note counts only if its written time is before the entry, so a hindsight bookmark, or an older note with no written time, stays out. An older idea was saved as you said it, so it counts. Wins show as a count; a win rate needs 30 trades. **Worth checking** needs 30 on each side and a difference luck would hardly make (see “What Q may call a pattern” in `docs/Q.md`). If you do mark a picture **Before**, Q takes your word for it, so not one with your exit or later candles on it. Use consistent zoom and chart layouts. A high score means the setups look alike. It cannot predict a win.

Use **Quick comparison** for a temporary chart or ask Q “Have I taken this MNQ sweep before?” Set the original time when checking an older image. Open the results to inspect prior trades, sample size and exclusions.

## Price history and order flow

**Lab → Price history** can load up to eight days of delayed one-minute MES or MNQ data through News. Confirm the dates and contract. The feed may be incomplete or use a different roll. For longer history or another market, choose a candle CSV.

Include **time, open, high, low, close** in chronological order. Volume and symbol are optional. Times represent candle opens. Use ISO times with offsets or Unix seconds or milliseconds. Choose one interval from 1 second to 1 hour per set. For entry comparisons, start with 1-minute bars. Select **Skip final row of each file** if the last bar is still forming.

Select up to 24 CSVs at once, with up to 20,000 bars per file and 300,000 per saved set. Overlapping rows must agree. Combining creates a new copy. Match the market in Trades and check contract adjustments.

For order flow use **Q → + → Analyze tick CSV**. Supply executed market prints with time, price, size and optional aggressor side and symbol. Signed delta needs side data. A Tradesyncer export contains only your own fills.

## What if

Try “What if I only traded between 8:30 and 10:00 CT?” or “What if I never moved my stop to breakeven?” Set a rule, then compare earlier sessions with the latest 30% of closed trading days held aside by default. Today stays outside the test. Inspect excluded days and the trade ledger before drawing conclusions.

**Cut weak setups** names a setup only after 30 earlier examples, the same minimum Q uses everywhere. Entry filters use recorded results. Price-based exits require matching 1m or 5m candles and explicit risk. Simulations show gross price R, where 1R equals your recorded initial risk. You can model extra execution cost. Candles cannot reproduce order priority, exact slippage or which level traded first within every bar.

## Behavior

Ask Q “Was my direction right but my entry wrong?” or “Do I size up after a loss?” Review the examples and exclusions. Behavior reads your trades’ pages (states of mind, mistakes and words) and your days’ pages in Trades: hours slept (*slept 6 hours*, not a rating like *sleep 6/10*) and a payout received (*payout came in*, not one denied or still processing) in the plan before the open or About the day, and the states of mind you say you are in, in the plan before the open (not a warning to yourself like *watch out for FOMO*, which leaves *feeling anxious* beside it counting). A rule followed says nothing of when you entered: an entry is early or late by your tag. It asks for no check-in; the ones you saved before are under **Earlier check-ins**, read only, with **Export** and **Merge backup** there even when this PC has none. They count where the pages say nothing; where both say something different, the later of the two counts, decided the first time they are compared and kept with the check-in, so only a change to that answer on the page moves it. The trade’s page shows each difference, what you told Q at the moment included. Use the same market and time horizon when comparing. Price-based direction and timing checks require matching 1–5 minute history. Every group shows its count, like “7 of 12”. A share appears only from 30 trades, with its range, and a group comparison needs 30 trades in each group, spread over at least 5 trading days, so one session never carries a group. Passes and linked ideas count only when their written time shows they were said at the moment (those saved before Q kept that time were saved as you said them, so they count): a missed setup logged after the minute it names is left out, and Behavior says how many passes it left out. The move after a pass is measured from the first full candle after you wrote it. Size changes and incomplete records can still distort averages.

## Random practice in TradingView

Use TradingView's own [Bar Replay](https://www.tradingview.com/support/solutions/43000712747-bar-replay-how-and-why-to-test-a-strategy-in-the-past/). Q cannot start a random replay for you.

1. Open TradingView Supercharts, choose the contract and interval, and set the chart clock to Chicago. For a multi-chart layout, choose **All charts** in replay to keep intervals synchronized.
2. Select **Bar Replay** on the chart toolbar. In the starting-point menu, choose **Random bar**.
3. Before advancing, write down the target, what would confirm an entry and where the idea fails. Use **Forward** or **Shift + →** for one step. **Play** or **Shift + ↓** toggles playback.

TradingView's [plan](https://www.tradingview.com/pricing/) and [history limits](https://www.tradingview.com/support/solutions/43000692816-how-much-data-is-available-for-bar-replay/) apply. Basic includes daily and higher replay. Intraday replay requires Essential or higher. Continuous futures have additional limits. Broker and Paper Trading orders can still execute against real-time prices during replay. Keep order entry separate from this exercise.

## Data and backup

The Lab computes locally. News requests go to its existing providers. Optional AI and voice services have separate [privacy and cost settings](Q.md#privacy-and-backups).

Keep a copy of the **closed app profile** and the original CSVs. What you told Q is in the notes file, so every copy and every backup of it has it. Bookmark frames and price history use local app storage outside the ordinary Trades backup and Q memory export. The app’s own daily copy has the frames too, on the same disk. Back up the **recording folder and original linked videos separately**. Links alone cannot restore files. Chart pictures saved to Trades are journal attachments. Removing a recording leaves those pictures and the frames saved with your words intact. To remove a frame, click the words it stands with and choose **Remove**.

Comparison charts use [TradingView Lightweight Charts™](https://www.tradingview.com/lightweight-charts/). Their prices come from your files or the delayed News feed.
