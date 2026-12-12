# Q · Trading lab

Open **Trading Notes → Q → Lab**. Use these five tools with the built-in assistant. They need no AI account, API key or broker connection. Nothing here can place an order.

![Trading lab home in an empty journal](q/lab.png)

## A trading day in Chicago

1. **Before the open** put TradingView in a dedicated window. In **Session replay → Choose chart**, select it. Open **Recording settings → Record 12s test** and check the playback, especially the price and time scales. Choose **Record now** or enable the schedule. The initial schedule is weekdays from 7:30 AM to 3:15 PM Chicago time.
2. **On the chart** press **Ctrl + Alt + Q**. Say “Looking at an MNQ long after a sweep. Confidence 3 out of 5.” Later say “I’m in” or “I’m passing.” Say “I’m out” at the exit. Each shortcut starts one message if listening on open is enabled. Typing the same words works too. Use “Bookmark this” for a standalone timestamp.
3. **After trading** export Tradesyncer Orders history to Downloads. Open **Lab → Import fills**, review the proposed changes and approve the import. Check **Decisions** for automatic links. Open a trade in Trades and choose **Replay in Lab**. Use **Practice again** to try a different entry with matching candles.
4. **During review** choose **Price history** to load one-minute MNQ or MES candles through News or select a chart CSV. Then ask Q “Was my direction right but my entry wrong?” Choose **Behavior** on the answer to inspect individual examples and exclusions.

Q displays Chicago time with daylight saving. Index futures roll to the next session at **5 PM CT**, and the US cash open is **8:30 AM CT**. Your broker’s timestamp remains the source of truth. Existing journal profiles keep their clock. When you dictate a specific trade time, check the clock in the log box and receipt. If Trades uses a different clock, use the journal clock setting to switch to Chicago. Imported times convert from the source timestamp. Previously typed times stay as written. Check older manual entries between 5 and 6 PM because earlier builds assigned those Chicago times to a different session.

## Time Machine

![Five-minute and fifteen-minute MES candles stopped at the same Chicago time](q/time-machine.png)

The chart above shows **9:05 AM CT**. The 5-minute candle from 9:00 to 9:05 has closed. The 15-minute candle that opened at 9:00 contains just that first 5-minute bar. Its high, low and close can still change. No later candle is used to draw it. Look at the earlier sessions on the right and click a range to zoom to it.

- Pick the main timeframe and **Compare** a higher one. On a wide screen the second chart opens automatically when supported. Zoom and pan, move the linked crosshair, or mark a ray, box or measured move. Use the chart controls to return to the latest bar. **Session levels**, **FVG**, **Structure**, **VWAP** and volume are optional overlays.
- In a blind round, **D−1** means the previous loaded session. **Show dates** switches the round to practice. Mark a price destination and optionally a confirmation close. Lock the call before advancing. Step with **→**, or play and pause with **Space** when focus is outside a text field. Take a simulated entry with a stop, or pass.
- Compare two outcomes separately. Did the target trade later? Did the simulated entry survive to that target? A correct direction can still produce a stopped trade. Same-bar uncertainty and missing candles can prevent a score. First attempts stay separate from retries and your actual journal. Finish the round before leaving to keep the result.
- The included MES sample covers four **8:30–10 AM** windows. Dates are separated on the chart, and missing hours are compressed. Load full history for overnight context and meaningful session levels. The delayed News source may be unavailable, incomplete or use a different contract roll. The Lab rejects substitute full-size symbols and omits the latest feed bar. Verify the contract and adjustment settings on chart exports.

### A full-history example at the open

![MNQ one-minute and fifteen-minute views with VWAP and session levels at 8:35 Chicago](q/mnq-open.png)

At **8:35 AM CT on December 8**, the one-minute MNQ chart shows a dip below the London low and a bounce. The last close is 26,622.50, still below the London low at 26,627.50. A wick through a level and a close back above it are two different events. If your rule requires the latter, you can check it candle by candle. The 15-minute chart shows why the higher-timeframe answer is still open. It has only five of the fifteen one-minute bars. The dashed opening range can still widen until 8:45. Source — delayed Yahoo Finance MNQ futures bars, December 2026.

### Price and order-flow files

A candle file needs **time, open, high, low, close** in chronological order. Volume and symbol are optional. Use ISO times with an offset or Unix seconds or milliseconds. Times are candle opens. Supply one interval from 1 second to 1 hour per set. Start with 1 minute to compare 5m, 15m, hourly and larger intervals. A 5m file cannot recover 1m candles. Choose **Skip final row** when the last bar is still forming.

Select up to 24 CSVs at once, 20,000 bars per file and 300,000 per saved set. Overlapping rows must agree. Combining makes a new copy. Importing one market and timeframe at a time keeps test results comparable. Use the same market symbol as Trades for cross-feature comparisons.

**Footprint** takes a separate file of actual market prints with time, price, size and optional side and symbol. Use buy or sell for the aggressor side. Confirm tick size. It builds the profile up to the replay cutoff. Delta needs side data. A broker export contains only your fills and cannot supply the market tape. Reload the prints for a new round.

## Similar setups

Ask “Have I taken this MNQ sweep before?” or compare a screenshot from **Decisions**. During an authorized recording Q can use the current chart frame for a local match. The search combines notes and setup labels, screenshot appearance and price structure when available. Compare two charts at the same interval, widen the history and inspect the individual trades behind the totals.

Use **Before** on pre-entry screenshots and keep chart layouts consistent. An exit annotation or compressed price scale can mislead image matching. A historical decision uses its capture time and leaves its own linked trade out. A similarity score describes resemblance. It gives no probability of profit.

## Session replay and decisions

- Select the chart and authorize recording again after each app launch. Keep both apps running, the chart open and your PC awake. Hiding Trading Notes keeps the recorder active. Stop from the recording strip or tray. The recorder captures the selected window including its visible panels, tabs and any account details. It records no audio. The separate dictation mic still works.
- Recording starts only after authorization. If the chart is minimized, covered by a dialog or changed to another page, frames may freeze or recording may stop. Title checks cannot guarantee every frame stays private. Keep unrelated pages in a different window.
- Local WebM segments rotate about every 30 seconds. Replay joins the available pieces around each imported time, initially **5 minutes before entry through 5 minutes after exit**. There is no duplicate video per trade. Playback reports missing sections. A time match cannot verify which symbol was on screen.
- A decision is a timestamped note. “Log a trade” writes directly to Trades. An explicit entry bookmark looks for one matching imported symbol and side within two minutes. A lone idea can match one execution within the following 45 minutes. An exit bookmark must be within two minutes of the imported exit. Passes stay out of execution matches. Multiple candidates or competing ideas can leave a note unlinked. Review or correct the association in **Decisions**.
- The starting video limit is 50 GB. At the default target bitrate allow about 0.9 GB per hour, varying with the image and codec. Choose a folder with space and check the 12-second test. Use storage review before trimming spare footage. The recorder protects segments overlapping known trades and bookmarks and waits for your cleanup approval. Import all relevant fills first. A later export cannot restore a deleted recording.

## What if

Try “What if I only traded between 8:30 and 10:00 CT?” or “What if I never moved my stop to breakeven?” Set the rule once, then compare earlier sessions with the latest 30% of closed trading days held aside by default. Today stays outside the test. Inspect excluded days and the trade ledger before drawing conclusions.

Entry filters operate on recorded results. Price-based exits require matching 1m or 5m candles and explicit risk. Simulations report gross price R, where 1R equals your recorded initial risk. You can model extra execution cost. Candles cannot reproduce order priority, exact slippage or which level traded first within every bar. A rule chosen after inspecting the later dates needs a new test period.

## Behavior

Record sleep, confidence, mindset or a payout in check-ins. Review entry timing, movement after exits, trades after losses, changes in size and passed ideas. Use the same market and a consistent horizon when comparing. Direction and timing require matching 1–5 minute history. A skipped setup does not get a hypothetical dollar result. Low sample counts, changes in size and incomplete records can distort averages.

## Data and backup

The Lab computes locally. News requests go to the existing data providers. Optional AI and voice services have separate [privacy and cost settings](Q.md#privacy-and-backups). The new-export alert checks filenames and dates while the app is visible. Turn it off in **Price history**.

Keep a copy of the **closed app profile** and your original CSVs. Decision text, separately saved frames, price sets, check-ins and practice history live in local app storage. They are outside the ordinary Trades backup and Q memory export. Back up the **recording folder separately**. Removing a clip leaves decision frames intact. Remove unwanted frames in Decisions. A chat line may also contain the original text.

Charts use [TradingView Lightweight Charts™](https://www.tradingview.com/lightweight-charts/). TradingView supplies this charting library. Replay data comes from your own files, historical excerpts or the delayed News feed.
