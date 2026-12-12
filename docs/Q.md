# Q for Trading Notes

Save your read of a trade while it’s fresh. Bring in the numbers from Tradesyncer later. Q uses the same trades you see in the journal. It has no order entry or broker connection.

![Q log in the desktop app](q/coach.png)

## Open it

1. Before installing a preview, quit Trading Notes and make a backup of the current profile. The normal Windows profile lives in `%APPDATA%\Trading Notes`. Keep an extra copy of your exports.
2. Run **Trading-Notes-Setup-0.7.0.exe** on Windows x64. This is an unsigned preview. Check the installer hash against the draft release. The preview uses the existing app identity and can update a prior installation.
3. Look for **Q - Trading Notes** under Windows Start and pin that shortcut to the taskbar. The shortcut opens the Q tab in the same app, sharing your journal. The main Trading Notes shortcut still works.
4. Press **Ctrl + Alt + Q** from the chart while Trading Notes is running. If that combination is already taken, change it under app settings. **Ctrl + 4** also opens Q inside the app.

## Your first session

- Say or type “Log this trade. Long MES at 9:42 after the London low sweep. I chased the bounce.” Use the journal’s time zone. **Win + H** starts Windows dictation in the focused box. Check the transcript and press Enter. The **Log trade** button also puts Q in save mode.
- Q can ask for a missing detail. Answer in the follow-up box or choose **Add to trade**. These words stay with the trade. Include instrument, side and entry time to make matching easier. Prices, fees and quantities come from your export or your manual entry.
- Export the order CSV from Tradesyncer into Downloads. **Import CSV** opens the existing Trades review. Check dates, accounts, proposed matches and totals before confirming. Resolve ambiguous matches manually. Repeating the same export should skip duplicates. Keep pages covering the whole session.
- Open a trade in Trades and choose **Review with Q**. Review the text before you send it. Photos require separate attachment for analysis.
- Say “Remember that I wait for a retest” or open **Memory** to add a rule, preference, selected note or reference file. You can edit and forget these items.

## Ask about your own trades

Try “Have I taken a long MES sweep before?”, “When am I most profitable by entry hour?”, “What stands out in my trading history?”, “How much did I give back?” or “What if I stopped after two losses?” Use **Stats** to check the entries behind each comparison.

- A trade copied across accounts counts as one decision. Its cash result can include multiple accounts. Use consistent sizes and compare net results, gross results or R separately. R measures the result relative to recorded risk.
- Q compares hours after at least two hours each have ten measured results. Look at the number of observations and compare across different periods. An unusual result can come from one outlier, a fee change or missing data.
- Check how much one day drove the total, your pace after a loss, time held, fees, size, direction, consistency and giveback. Results depend on the details you recorded.
- Replay a daily trade cap, consecutive loss limit, cooldown or drawdown rule. The comparison removes recorded trades according to the selected rule. It cannot simulate a new trade you never took. Q leaves out incomplete, overlapping or ambiguous days in this comparison.
- Under **Reminders**, set a local review time, trade or loss limits, upcoming US release notices and an optional historical-hour prompt. The app has to be running. Intraday alerts reflect the data you have already logged or imported. A nightly export cannot warn you about midday fills Q has never seen.

## Review your chart

**For a screenshot**, use **Chart** to capture a supported TradingView window, or paste, drop or attach two images through **+**. Include symbol, timeframe, session, price scale and enough earlier action to see the level form. Review the entire image for private information, including browser tabs. Nothing is sent until you ask. A configured vision model can suggest markers. Verify them on the original chart. Q does not continuously monitor your screen.

**For exact candle calculations**, use **+ → Check candle CSV**. Load TradingView chart data with time, open, high, low, close and optional volume. Use Unix timestamps or ISO timestamps with offsets. The last candle is skipped by default. Inspect the rules for pivots, sweeps, gaps, candidate blocks, structure changes, EMA, ATR and approximate file-anchored VWAP. These definitions are testable conventions. A wick or gap cannot establish institutional intent. **Ask Q about this** attaches a text summary.

**For actual order flow**, use **+ → Analyze tick CSV**. Bring time, price and size for executed market prints. Supply aggressor side for signed delta and imbalances. TPO describes visits across time brackets, volume profile counts quantity at price. Neither a personal execution log nor bar volume can reconstruct the entire market tape. No live depth feed is included.

## Study on the original sites

![Direction and entry using external charts](q/direction.png)

Open **Learn → Direction & entry** and choose MES, MNQ, ES or NQ. Start on the hourly chart, mark an upside and downside destination and use the 15-minute chart to check acceptance. Then test the five-minute entry against the room left before the next level. Write down the condition that would make you pass. Use TradingView’s [Bar Replay guide](https://www.tradingview.com/support/solutions/43000474024-how-do-i-turn-bar-replay-on/) to hide future bars. TradingView opens in a browser. Select a date yourself and check the interval and contract. Continuous contracts can roll. Intraday history, CME data and some chart types may require payment.

Each of 60 topics includes a short explanation, a link to its original worked example, a specific observation to make, an advanced test and a failure condition. The examples include other markets. Treat them as illustrations of a method. The sites can change their content, show ads or require sign-in. Study notes are saved on the device separately from trade results. Q cannot see the page you opened. Bring your observation or a screenshot back to discuss it.

A good first comparison is [the failure to hold above a high](https://innercircletrader.net/tutorials/ict-liquidity-sweep-vs-liquidity-run/) and [the ES order flow example](https://atas.net/blog/es-order-flow-trading/#h-2-look-for-signs-of-absorption). On the first chart, identify which candle first closed back inside the range. On the ES footprint, compare the 10:51 probe with 10:58. How much further did selling move the price? Write your answer before reading the author’s explanation.

## Voice and AI

![Play and choose are separate controls](q/voices.png)

Open **Voices**. The round play button previews each of six recordings locally without selecting it. Live speech starts muted. Installed Windows voices need no Q API key. George is an original British Kokoro voice, with live speech requiring a [local Kokoro service](../src/renderer/src/q/voice/samples/README.md). The other five previews are OpenAI voices. Live cloud speech requires a configured OpenAI key and sends reply text for synthesis.

Open **Q settings → AI** for open-ended conversation. The built-in option handles logging, reminders, local statistics, rule-based analysis and study links. It cannot interpret a picture. Choose a compatible installed local Ollama model or configure OpenAI and a supported model. Image understanding needs vision capability. Updates and model access are separate from ChatGPT. Your ChatGPT history, subscription and memories do not transfer.

With OpenAI configured, **Ctrl + M** starts or stops a recording. A deliberate stop sends audio to OpenAI for transcription. Escape or Discard cancels. At 90 seconds the microphone stops and keeps the clip in memory until you choose Transcribe or discard it. Leaving Q discards a pending clip. Check the text before asking or saving. Windows dictation uses Windows speech settings independently. API charges are separate from ChatGPT.

## Privacy and backups

A cloud question sends the prompt, attachments, any attached analysis summary, recent messages with the same provider and model, and enabled context. Sharing journal statistics and saved memory with OpenAI starts off. Enable either switch under AI when you want that context included. The Stats tab always works locally. Review drafts can include raw trade notes, even with statistics disabled. Speech and transcription have separate data flows. API keys use operating-system protected storage. Never put keys in notes or chat.

The Trades library retains journal entries and attached trade photos. Q keeps the latest 400 chat messages as text locally, and up to two recent chart replies in session memory. Saved rules and references persist separately from chat. **Memory → Export JSON** backs up Q text, saved items, settings and reminder history. Restore merges items and chat history while retaining current settings. The file is sensitive plain text. It excludes the trading database, photos, study notes, voice settings and keys. Keep an additional full copy of your closed app profile and original exports.
