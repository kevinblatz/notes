# Trading Notes

A Windows notepad and trade journal that stays beside your chart. **Notes**, **Trades**, **News**
and [**Q**](docs/Q.md) share one window. Your library is local. News reads public feeds, and
Q opens external study links on request. Q needs no account and no API key, and never asks for
one: it runs on your PC with its built-in rules, the chart reader and candle checks, and an
optional free local model (Ollama). See the [Q guide](docs/Q.md) for privacy and backups.

## Review a trade in 1.0.0

Open a saved trade in **Trades** to add notes and pictures, check your execution, watch
available footage and compare similar setups: Q reads what you wrote before the entry by itself.
**Add a video** links a local file without copying or cutting it.

**Opening TradingView alone never starts recording.** Each time you launch Trading Notes,
go to **Q → Lab → Session replay → Choose chart**, then choose **Record now** or enable the
schedule. The recorder saves the entire selected window silently, including time you spend
watching without trading. Stop it in the app or from the tray. Import your Tradesyncer
fills to match video by time. Use **Get charts from replay** to review and save pictures from
one minute before entry, at entry and at exit. Q cannot infer fills from video.

Q and Session replay default to **Chicago time (CT)**. The [Trading lab guide](docs/LAB.md)
covers setup comparisons, What if, Behavior, storage limits and cleanup. These tools need
no paid API key. For random practice in TradingView, open **Bar Replay → Random bar**
on the chart and press **Play**. [TradingView's instructions](https://www.tradingview.com/support/solutions/43000712747-bar-replay-how-and-why-to-test-a-strategy-in-the-past/)
explain replay controls. Intraday practice requires a qualifying TradingView plan.

## Talk to Q

On Windows x64, click the **Q** tab, press **Ctrl + Alt + Q** from your chart while the app
is running, or launch **Q - Trading Notes** from Start. Wait for **Listening**, then say
“Log a trade. I went long MES after the London low sweep.” Pause to finish. Q keeps a clear
report in **Trades** as **said only**: your words are not a fill, so it counts in no stat until
your Tradesyncer import confirms it, and then it is that trade, counted once. A setup you say you
passed on is kept as a missed setup, never a trade. Check the receipt and use **Undo** straight
away if it’s wrong. Ambiguous details can appear in an editable draft. If the import can’t tell
which trade you meant, open the said-only trade and choose **Link** beside the trade from your file.

The built-in English microphone transcribes on your PC without a key or an AI setup.
**Esc** discards the recording. To start with typing instead, turn off **Q settings → Voice →
Listen when I open Q**. You can still click the mic or press **Ctrl + M** in Q.

For optional local chat and screenshot review, choose **Set it up** under **Q settings → AI**, or
run **Q - Local AI Setup** from Start after opening Trading Notes once. If Ollama already runs on
your PC with a model, Q finds it by itself. The [Q guide](docs/Q.md) covers voice commands, privacy,
hardware checks, and the separate Ollama and model downloads.

## The q switch on each note

Every open note has a small switch marked **q** at its top, with one plain line beside it:

- **On:** *q keeps this note in its logs.* The note is part of Q's logs and your track record.
- **Off:** *q leaves this note alone.* Q reads nothing of it.

Until you flip it, a note picks for itself. A session log is on. So is a note headed like a
trading day: it starts with the day and then *trade*, *trades*, *trading*, *session* or *journal*
(*3/9 Trade notes*, *12-14 trades*, *Mar 9 session*, *Monday trades*, *Wed NY AM trades*), or
with that word and then the day (*Trades 12/14*, *Journal: Fri*). Market, session and news words
may come first (*London session 12/14*, *FOMC Dec 18 trading notes*). Everything else is off:

- study and rule notes: *Order block lecture notes*, *Trading psychology book notes*, *Monday's
  trading lecture*, *Sunday open trading rules*;
- numbers that are a size, a part or a time, not a date: *Take 1/2 off at first target*,
  *9/21 EMA trading strategy*, *Silver bullet 10-11 AM*;
- a weekday inside an idea or a span of days: *Monday range as a trading filter*, *Mon-Fri
  trading routine*.

Words after a break stay an aside once the day and its trading word lead: *12/14 trades + lecture
recap* is on. The heading is the note's title; with no title, its first line; with no words, its
first picture caption, the same name the board shows.

Once you flip it, your choice stays, even if you rename the note. It is saved with the note, so it
survives a restart, a backup and a restore. When a merge restore finds a note both here and in the
backup, your later choice of the two holds for the note and for any older copy the merge brings
in. Flipping it never changes your words and is not an edit. On the board, a note's menu has the
same switch: **Keep in q’s logs**.

Today, any note you switch off leaves **Your notes** on the day's page, **Your notes around this trade**
on every trade's page, the pictures those pages show from it, the calendar's **Notes**, the links of
that day's trades, Q's review drafts and Similar setups. Switch it on and it is back at once. What you do yourself works on any note:
opening it, linking it to a trade, or **Log as a trade**.

Q also reads the notes that are on, on this computer and never through a model. Write your day in
paragraphs and it tells a setup you let go from a trade, a plan and talk, and counts it with the
missed trades of your journal: ask “What am I missing?”, “What am I doing good?” or “What are my
rules on stops?”. Nothing is added to your journal, and a trade only a note tells of is in no
figure. When Q took something for a missed trade that is none, **Not a missed trade** under the note
takes it out. It also answers two more questions: whether it has seen a market read like this one before (a quiet *q has seen this before*
line under the note, and “Have I seen this before?” in Q), and what happened between two times
(“Give me what happened between 9:30 and 10:15”, on Chicago time). Switch a note off and it leaves
all of these answers at once. The [Q guide](docs/Q.md#ask-about-your-notes) has the details.

## Install

**From a build** (no tools needed): download one of the two files from the repository's
*Releases* page on GitHub. (A run of the *Build and test* workflow that passed every check has
them too, each by itself: *Trading-Notes-Setup* and *Trading-Notes-Portable*. One that did not has
neither.)

| File | Use it when |
| --- | --- |
| `Trading-Notes-Setup-x.y.z.exe` | You want a normal install with Start menu and desktop shortcuts and an uninstaller. It installs just for you, needs no administrator rights and asks nothing. (On a computer that has it installed for everyone, it asks which of the two you mean.) |
| `Trading-Notes-Portable-x.y.z.exe` | You want a single file you can run from anywhere without installing. |

The app is not code-signed, so the first time you run it Windows SmartScreen may show
"Windows protected your PC". Choose **More info**, then **Run anyway**.

### On a Mac

1. Download the file for your Mac: `Trading-Notes-Mac-x.y.z-apple-chip.dmg`, or
   `Trading-Notes-Mac-x.y.z-intel.dmg` for an older one. (Apple menu, **About This Mac**: it says
   *Chip Apple M…* or *Processor … Intel*. It needs macOS 13 or newer.)
2. Open it and drag **Trading Notes** onto **Applications**.
3. Open it from Applications. The first time the Mac says it cannot check the app: choose **Done**,
   then go to **System Settings, Privacy & Security**, scroll down and choose **Open Anyway**.
   After that it opens like any other.
4. For **Snapshot** the Mac asks once to let the app see your screen: **System Settings, Privacy &
   Security, Screen Recording**, turn on *Trading Notes*, then quit it and open it again.

Every Ctrl key is ⌘ there. The hotkeys from any app are ⌃⌥ (Control and Option) with the same letters.

Your notes from the PC come over by themselves: see **Two computers** below.

To speak instead of type, use the Mac's own dictation: it types into any box.

### Two computers

Your PC and your Mac can hold the same notes. It goes through a cloud folder both already have
(OneDrive, iCloud Drive, Google Drive, Dropbox, or any folder you pick), in your own account. There
is no server and no account of this app's.

1. Install this version on both.
2. On the one with your notes: gear, **Sync computers**, **Use OneDrive** (or the one you have).
3. On the other, once the cloud program there has caught up: gear, **Sync computers**, **Bring them here**.
   The panel may stay open meanwhile: the button shows up in it by itself. A Mac asks once whether
   Trading Notes may use that folder: choose **Allow**.

From then on what you write, log or tell Q on one is on the other within about a minute, while both
are open or the next time they are. It shows up by itself, also in a note you have open.

- **Kept the same**: notes, pictures, the board's order, pins, Trash, trades, both calendars, the
  journal's setup, and what Q remembers with its chat.
- **Each computer's own**: window size, colors, hotkeys and the other settings, unsent words, earlier
  versions of notes, replay videos and Lab files.
- **Written on both at once**: both stay. Every word of either is kept, in notes and on trades. Where
  both changed another field of a trade the later one counts, and the other version is in Trash.
- **The same Tradesyncer file on both**: each trade and each account is there once.
- **Deleted on one**: it is in Trash on the other. If you had it open there, it says so, and you can
  bring it back.
- Before anything big happens (the first time two computers with notes meet) each makes a backup of
  its own in `library/backups/before-sync-...`. The first and the newest two are kept.
- No internet, or the cloud program is off: everything keeps working and goes over later. The panel
  says how it stands: "Same as your Mac" only once the Mac has everything. **Stop syncing on this computer** deletes nothing anywhere.
- "Same as your PC as of Mon, 2:41 PM": nothing has come from it for a day. If you wrote there since, look
  at the OneDrive icon there: it may be paused, full or signed out, and it tells the app nothing about it.
- The panel names the version on each: "Version 1.1.1 on both", or which one still needs the newer one.
  With two different versions your notes stay the same on both; what is new works where the new one is.
- The folder `Trading Notes Sync` in your cloud is the app's. Leave it as it is.

### From source

On Windows x64, install Node.js 22 or newer, Go 1.23 or newer and curl.
The first Windows build downloads and verifies the local speech engine and English model.

```bash
npm ci
```

```bash
npm run package:win
```

The installer and the portable app are written to `release/`. On a Mac it is `npm run package:mac`.

## Upgrading

Install the new version over the one you have the usual way: run `Trading-Notes-Setup-1.1.1.exe`, or use
the new portable file in place of the old one. It is the same app with the same data folder, so it
opens everything where the version before left it (0.9.0, 0.8.1 or 0.6.x).

The notes can stay open while you do. The setup has them store what you are typing and quit, also
the versions before 1.0.0, puts the new version into the same folder and opens it at the end if you
leave that ticked. Your pinned taskbar icon stays where it is, and a desktop icon you deleted does
not come back. Only if the notes do not end (they are asking you about something that could not be
saved, say) does the setup ask before it closes them.

**A safety copy comes first.** The first time 1.0.0 starts, before it opens your notes or shows
its window, it copies your notes and Q's data into the `backups` folder inside the notes folder:
`%APPDATA%\Trading Notes\library\backups\upgrade-0.9.0-to-1.0.0-<date>_<time>\`. (0.8.1 and
0.6.x did not write their version down, so a copy of theirs is named `upgrade-before-1.0.0-…`.) It
takes seconds, once for each new version and for each new build of one, and a short line says so
when the window opens. Your own files are only read.
It holds:

| What | Where it lives in `%APPDATA%\Trading Notes` |
| --- | --- |
| Your notes, trade journal, every setting, and words you typed in a box and had not placed yet | `library\notes.db`, with anything still in its `-wal` file folded into the copy |
| Q's memory and chat, check-ins, voice, recorder and study settings | `Local Storage\`, and again in `library\notes.db`, which has all of the chat |
| What you told Q at the chart, the chart frames with it, saved prices and picture matches | `IndexedDB\`; what you told Q again in `library\notes.db` |
| Q's AI setting | `q-provider.json` |
| Links from your trades to your own videos | `trade-videos.sqlite` |
| The folder you chose for replays | `q-replay-location.json` |

Not copied, because an update never changes them: your screenshots (`library\attachments\`), the
earlier versions of your notes (`library\note-history.sqlite`) and
your replay videos (`Q Replays\`, or the folder you chose). The copy lists every video by name and
size. A folder bigger than 512 MB is not copied either, so a start never waits long: it stays
where it is, untouched, and the line at start, the copy and Settings name it. In each copy,
`manifest.json` lists every file with its size and SHA-256, and `READ ME.txt` says what the copy
holds and how to put it back by hand.

Three copies are kept, the newest. A copy made again for the same update (after going back to
0.8.1 and forward again, for example) never pushes out the first one, which holds your notes as
the version before left them. If a copy cannot be made (a full disk, for example), the app says
so before it opens anything: quit and make room, or start without it. It tries again at the
next start, and that copy says it was made after 1.0.0 had already run, so it is not mistaken
for your notes as the version before left them.

**Going back to the copy.** Gear, then **Backup and import**. Under **Copies made by updates**,
choose **Restore…** beside a copy, tick the box, then **Restore and restart**. The app quits,
puts the copy back before anything opens, and starts again (if it does not open by itself, start
it as usual: the restore is written down and done at that start). It puts your stores back
exactly as the copy has them: anything the copy has none of (Q's stores, in a copy made from
0.6.x) is set aside too, and the box you tick names it. What you had just before is copied
aside first and listed as **Before a restore**, so a restore can be undone the same way. If
another program holds a file while the copy goes back (a virus scan, for example) and the app
cannot finish or undo it, it does not open your notes: it asks you to **Try again** or **Quit**,
and the next start puts everything back as it was first. If that keeps happening, restart the
computer, then start Trading Notes.

**Going back to 0.8.1.** Restore the copy first, and wait until the app has started again and
says "Restored the copy". Then quit and install 0.8.1. A restore you asked for that has not run
yet is not done later, once 0.8.1 has used your notes: 1.0.0 says so and changes nothing, so
the weeks you wrote in 0.8.1 are never replaced by an old copy. Ask for it again if you still
want it.

0.8.1 knows nothing of trades kept as **said only** (a trade you told Q that no file has
confirmed yet). It shows such a trade as a taken trade, counts it in its money and win figures,
and drops the "said only" mark when it saves the trade (an edit, a follow-up, or a file's
numbers). 1.0.0 keeps every mark beside your trades as well, where 0.8.1 leaves it alone, and
puts each one back the next time it starts, before the window opens: the trade is in no figure
again until your file confirms it, and a short line says how many. A trade whose fill a file
brought in 0.8.1 gets its mark back too, as the record that you told Q first, and stays counted.

**Trades you typed count once their file is in.** Since 0.9.0, a trade from your own words with no
copier file behind it is **said only**, like one you told Q, so your totals, win rate and R drop to
what your imports show. The first time 0.9.0 or later starts, one line says how many ("12 trades from your
own words have no copier file behind them, so they now count as said only. Only trades from a
copier file count: import your files and they count."), once, with its X to close it. A thought
or a market observation ("nice fvg on the 1m") is not a trade and is not in that number. Nothing in
your journal is changed for it: the rule is worked out from each trade every time, so 0.8.1 still
reads your trades as it always did.

When you install 1.0.0 again after 0.8.1 has run, it sees that 0.8.1 used your notes (1.0.0
writes its name into the notes each time it starts, and 0.8.1 drops it when it starts) and makes
a fresh copy first, listed as "another version → 1.0.0". That works however 1.0.0 last ended: a
quit, Windows shutting down, or an installer closing it.

**By hand**, if the app will not start (each copy's `READ ME.txt` lists exactly what to move for
that copy):

1. Quit Trading Notes: right-click its tray icon, then **Quit**.
2. Type `%APPDATA%\Trading Notes` in the Explorer address bar.
3. Make a new folder there, for example `before restore`, and move into it whichever of these
   are there: `library\notes.db` with the `library\notes.db-wal`, `-shm` and `-journal` files
   beside it, `Local Storage`, `IndexedDB`, `q-provider.json`, `q-replay-location.json`, and
   `trade-videos.sqlite` with any `trade-videos.sqlite-…` file beside it. Leave in place any
   folder the copy's `READ ME.txt` says it does not hold. Nothing is deleted, so you can go back.
4. Open `library\backups\upgrade-…` and copy everything in it except `manifest.json` and
   `READ ME.txt` into `%APPDATA%\Trading Notes`.
5. Start Trading Notes.

**Q's OpenAI setting.** If you saved OpenAI with a key in 0.8.1, 1.0.0 keeps the file and the
key but never uses them: Q runs on your PC with no API key. Settings says so in one line. (The
app you install has no code that could: that path is left out when it is built.)

## Keeping Chrome beside the notepad

Trading Notes opens on the **right half** of the screen your mouse is on, and stays on top of
other windows. It never moves or resizes Chrome for you. To give the chart the other half:

1. Click the Chrome window.
2. Press **Win + Left arrow**. Chrome snaps to the left half.

The whole chart is now visible next to your notes. (If you prefer notes on the left, choose
*Left half* in Settings and snap Chrome with **Win + Right arrow**.)

Clicking the chart gives Chrome the keyboard, as usual. The notes stay where they are, the same
size, with any half-written note still open; they only take the keyboard when you click them or
ask for them with the shortcut.

## Everyday controls

**Opening and hiding**

| Do this | To |
| --- | --- |
| **`` ` ``** (the backtick key, left of 1; from any app) | Show or hide the notes. Press it again to put them back down. While it is the hotkey, `` ` `` types nothing in any app; change it in Settings. Installs that were still on the old default, Ctrl + Shift + Space, move to `` ` `` once. Not on a US keyboard? See below. |
| Click the tray icon | Show or hide the notes. Right-click for a quick note, a chart snapshot, dock side, always-on-top, opacity and Quit. |
| Close button, or Alt + F4 | Hide to the tray. Your notes are saved first. |
| Gear, then **Quit Trading Notes** | Actually exit. |
| **Ctrl + ,** | Open Settings: hotkeys, dock side, always on top, opacity, start with Windows, candle chime, risk calculator defaults, theme, font and size. |

Hiding the notes with the shortcut, the close button or Alt + F4 gives the keyboard back to the
app you came from, so you can keep typing in Chrome without clicking it first.

**Hotkeys for trading**

These work from any app, including while Chrome and your chart have the keyboard. They use
Ctrl + Alt because Chrome already uses Ctrl + Shift + N, T, R and O, and a global hotkey would
take those away from Chrome. Each one can be given another combination, or switched off, in
Settings (**Ctrl + ,**) → *Hotkeys*.

| Press | To |
| --- | --- |
| **Ctrl + Alt + Q** | Open Q and listen for one message if voice on open is enabled. **Ctrl + 4** does the same inside Trading Notes. |
| **Ctrl + Alt + N** | **Quick note.** A slim one-line strip opens at the top of the notes. Type and press **Enter**: the line goes into today's session log as `10:32:14 — your text` (your local time, 24-hour). **Esc** closes the strip and keeps what you typed for the next time you press the hotkey; if you quit with a line still in it, the line goes into the log of the day you typed it. Either way the keyboard goes back to where it was: hidden notes hide again, and if Chrome had the keyboard, Chrome gets it back. A note you were writing stays exactly as it was, with the caret where you left it. |
| **Ctrl + Alt + S** | **Snapshot the chart.** The TradingView page in your Chrome window is captured at full size and added to today's log as a picture, captioned with the time and the symbol and price from the tab title (`10:32:14 · ES1! 6,123.25`; just the time if the title does not show them). Only the web page is kept: Chrome's tabs, address bar and bookmarks bar, and any side panel, are cut away, while TradingView's own toolbars and watchlist stay in the picture. Where the page sits is read from the layout of the Chrome window as Windows reports it, and matched to the part of the window the picture shows; the app never presses keys or clicks in Chrome. If that cannot be worked out (for example with two pages side by side in Chrome's split view or the developer tools docked wide beside the page, with the Chrome window completely covered by other windows, or when the picture Windows gives is not the size the window's layout says), the whole Chrome window is kept, tabs and all, as before. The notes do not take the keyboard. Without a TradingView window in sight, the screen under the pointer is captured instead, minus the notes when they are docked beside the chart; the message says so, and its **Undo** takes the picture out again (out of the log, and off the trade it went onto). Otherwise a short message confirms it (or, while the notes are hidden, the tray icon's tooltip shows *Last chart snapshot*); if capturing is not possible, the message says so. TradingView's own **Ctrl + Shift + S**, pressed on the TradingView tab, still copies a picture of the chart alone. |
| **Ctrl + Alt + R** | **Risk calculator.** Pick MES, ES, MNQ or NQ, type the dollars you are willing to lose and the stop distance in points (or ticks: the *pts / ticks* toggle), or type an entry and a stop price to fill the distance. It shows the number of contracts (risk ÷ (stop × point value), rounded down), what that size really risks, and the risk per contract; if not even one contract fits it says *Stop too wide for this risk*. A stop between ticks is rounded up to the next tick. **Enter** copies the contract count to the clipboard and closes; **Esc** closes. The keyboard goes back as for a quick note. The dollar risk, the unit and the instrument are remembered. It only does the arithmetic: it never places or suggests an order. |
| **Ctrl + Alt + T** | **Candle timer.** Shows or hides a small countdown in the title bar to the next candle close, for example `5m 2:13`. Click it to choose 1, 5 or 15 minutes or 1 hour (remembered; 5 minutes at first), to turn the chime off, or to hide it. Candles close on the minute boundaries of your computer's clock (1-hour candles on the hour). The last 10 seconds show in teal; at the close there is a short soft chime and a brief pulse (no pulse with Reduced motion). It keeps time while the notes are hidden or minimised. While the futures are closed (the weekend, 4 to 5 PM Chicago, holidays) it says `closed` and is silent. Off at first; nothing runs while it is off. |
| **Ctrl + Alt + O** | **See-through on/off.** Switch between solid and the see-through opacity you chose last (70 % until you choose one). The keyboard stays where it is. |
| **Ctrl + Alt + L** | **Open today's log.** Shows the notes, ready to type at the end of today's session log. If the quick note strip is open with text in it, that line is added to the log first. |
| **Ctrl + Alt + J** | **Log a trade.** The trade box opens at the top of the notes: type what happened, messy is fine, and press **Enter** to save it to the trade journal (**Shift + Enter** for a new line). What you type is kept as you type it, so **Esc**, or hiding the notes, loses nothing: the words are still in the box next time. When the **Trades** tab is already in front, the caret goes into the box at the top of the Log instead. Afterwards the keyboard goes back to where it was, as for a quick note. |

*Today's session log* is one ordinary note per day, titled like *Session log · Wed 25 Nov* and
placed at the top of the board the first time you use it that day. A quick note on a Saturday, or on a
Sunday before 5:00 PM Chicago, goes into Friday's; from Sunday 5:00 PM on it goes into Monday's. Its lines are normal
paragraphs: searchable, editable and movable like any note. Delete it and the next quick note
starts a new one. If the log is open in the editor when a quick note or snapshot arrives, it is
added right there, below what you are typing.

On some keyboard layouts (German, French, Polish and others) **Ctrl + Alt** is the same as
**AltGr**, so Ctrl + Alt + a letter may be a key you type characters with. If a hotkey types a
character instead of doing its job, or takes a character you need, give it another combination
in Settings. When Windows or another app already owns a combination, Settings says so and the
hotkey keeps the combination it had.

The show/hide key, `` ` ``, is the key left of 1 on a US keyboard. Windows ties it to one key
code, and on many other layouts that code belongs to a key you type with: **ö** on German, **ñ**
on Spanish, **ù** on French, the **' @** key on UK. There, pressing that key shows or hides the
notes instead of typing it, in every app. If that happens, give show/hide another combination in
Settings (Ctrl + Shift + Space was the default before).

**Writing**

| Do this | To |
| --- | --- |
| Click the **+** beside the tabs | Start a note, from wherever you are: the board, an open note (it is logged first), Trades, News or Q. Then **Ctrl + V** puts your chart in it. |
| Click empty space on the board | Start a note right there: between two notes, beside one, or at the end. |
| **Enter** on the board (no note chosen), or **Ctrl + N** | Start a note at the end without the mouse. In an open note, **Ctrl + N** logs it and starts the next one. |
| Click a note | Open it for editing, with the caret where you clicked. On one of its pictures: under that picture, after its words. The button in the picture's corner opens it bigger instead. |
| Click anywhere in the open note | Write there: on a line, at its start when you click left of it and at its end right of it (its time counts too), right under a picture, or on a new line in the free room above, between and under them. |
| **Enter** | New paragraph. |
| **Tab** | Move a list item in (**Shift + Tab** moves it out). In any other line it does nothing, so it never takes the keyboard out of your words. |
| **Ctrl + Enter**, *Log note*, *Back*, or **Esc** | Return to the board, or to the note you were in when you opened this one from Find, a trade or Q. The note is kept either way. |
| **Trades**, **News** or **Q** while a note is open | Look, and come back: the note is as you left it, with the caret in the same place. |
| **Ctrl + V** | Paste text, or a screenshot you just took (Win + Shift + S). On the board it starts a new note with it; with the caret in the title a picture goes in at the top of the note, in a caption right after that picture and its words. A table (a fills list, cells from Excel) goes in as one line for each row, the cells apart. |
| **Ctrl + Shift + V** | Paste as plain text. |
| Drag an image file in | Onto empty board space: a new image note there. Onto a note: at its end. Into an open note: a line shows where it lands, never in the middle of your words. |
| Drop your copier's CSV anywhere on the notes | The import sheet of Trades opens with it. |
| Select text | A small bar appears for bold, italic, underline, strikethrough, colour, highlight and links. |
| Bar under the note | Paragraph style, font, size, Draw, Organize, lists, checklists, link, add image, undo and redo. The small arrow on its edge folds it away. |
| **Organize** (the wand beside Draw), or **Ctrl + Shift + O** | Fix the spelling, grammar and punctuation of the whole note, and put back together a thought that strayed off and came back. See *Organize and spelling* below. |
| Right-click an underlined word | Pick one of up to four suggestions, or *Add to dictionary*. |
| Click an image, drag its corner | Resize it (the proportions are kept). Type in the field right under it to add a caption. |
| Drag an image | Move it. The words under it go with it: see *A picture and the words under it* below. |
| Right-click an image, in the note or on its card | *Open bigger*, *Copy picture* (or click it and press **Ctrl + C**) to paste it in any other app, *Save picture as*. In the bigger view its words stand under it with their times, and the arrow keys go through the note's other pictures. Click those words, or the pencil at the top, to write on in the note. |
| Point at an image in an open note, then the pencil (**Draw on this**) | Mark it up: see *Drawing* below. |
| Type a long title or caption | It wraps onto as many lines as it needs, so all of it stays readable in a narrow window (on the board too). It is still one line of text: **Enter** in the title goes on to the note text (so does **↓** on the title's last line), **Enter** in a caption goes back to the note text, and a pasted line break becomes a space. **Ctrl + Z** there takes back only what was typed or pasted there, never the note text. |
| **Ctrl + click** a link while editing | Open it in your browser. On the board a plain click opens it. |
| *Add tag*, under the note | Label the note (Rules, Setups and Journal are suggested; any word works). The suggestions narrow as you type and **Enter** takes the first. **Ctrl + Z** right after takes the change back. Find can filter by tag. |

Type and the words go into the note, whatever you clicked just before: the q switch, a tag, a button of
the bar. *-*, *\** or *1.* and a space starts a list once a letter follows; before a number it stays what you
typed, so `- 2R`, `830.` and `> 7410` are left alone. An address becomes a link as you type only when it
starts with `http://`, `https://` or `www.`. An e-mail link opens your mail app.

Notes save themselves as you type (within about half a second). *Log note* is just the way back to the board; it is not the
only thing that saves. A new note you leave completely empty is thrown away; a note with only a
screenshot is kept. A note you emptied goes to Trash with the words it had, with *Undo* in the message.

**A picture and the words under it** are one thing. What you type right under a chart lies with it on
one lighter sheet, up to the first empty line, heading or next picture. Nothing to press, and your
older notes have it when you open them.

- Paste, type, paste, type: each chart has its own words. **Enter** goes on under the same chart;
  **Enter** twice starts something new. Charts pasted right after each other share the words under
  the last one.
- Click on the sheet and you write on it: a line down its left side shows that what you type goes with
  that chart. No line, and you are writing on none of them.
- Between two sheets, and between a sheet and a line, there is room to write. Point there and a thin
  mark shows where; click, once or twice, and you get a line of its own right there. Leave that line
  empty and it is gone again. Only under a last chart that has no words yet, a click writes its words.
- Drag the chart and its words come along. Delete it and the words stay where they are, and never
  end up under the chart above. One **Ctrl + Z** takes any of it back.
- A line you write hours later, straight under a chart or its words, is one of its words too, and
  keeps its own time.
- To take a line off the sheet, press **Enter** at its start. **Backspace** at the start of the line under
  a sheet puts it back on.
- **Backspace** or **Delete** pressed against a picture outlines it first; pressed again it removes it.

They stand together everywhere: close to each other on the board's card, under the chart in the
bigger view, in Find, on the day's page, around a trade and in what Q says. It is only how the note is
shown, so the note itself, your backups and older versions of the app are as they were.

**Log as a trade**, chosen on a chart, takes that chart and its words, on the day you put it in;
anywhere else on the note it takes the whole note. A chart you copy here and paste on a trade or a day
has its words there as its caption.

Right-click a note, then **Earlier versions**, to get back what it said before you deleted or typed over
part of it. Pick one and it is in the note again, and **Ctrl + Z** takes that back too. They are kept on this computer only,
and go when the note is deleted from Trash for good.

**Organize and spelling**

Notes are checked by the app's own spelling checker. It works offline and knows how traders
write. A misspelled word gets a soft wavy underline once you have finished typing it (in the
note, its title, image captions, tags and the quick note strip). Never underlined:

- ICT and trading terms: NWOG, NDOG, FVG, IFVG, BISI, SIBI, BPR, OB, BB, MB, RB, VI, OTE, SMT, MSS,
  BOS, CHoCH, CISD, CE, MT, POI, PD array, IDM, ITH/ITL, STH/STL, LTH/LTL, SFP, LV, RDRB, IB, DR/IDR,
  RTO, MSB, IOFED, LOKZ/NYKZ, ORG, PDH, PDL, PWH, PWL, PDA, EQH, EQL, ERL, IRL, DOL, HTF, LTF, SSL,
  BSL, ADR, AMD, PO3, CBDR, IPDA, MMXM, MMBM, MMSM, SB, KZ, FOMC, CPI, NFP, PPI, VWAP, aVWAP, RTH,
  ETH, DXY, SPX, VIX, VVIX, CVD, TPO, VPOC, nPOC, VAL, DOM, IV, DTE, 0DTE, OPEX, GEX, ES, NQ, MES,
  MNQ, YM, RTY and more, with their plurals and possessives (FVGs, IFVG's); platforms and prop
  firms (TradingView, Tradovate, NinjaTrader, Topstep, Rithmic, Bookmap, Quantower).
- Thousands of plain trading words: killzone, Judas swing, turtle soup, unicorn, silver bullet,
  displacement, rebalance, premarket, backtest, journaling, fakeout, rangebound, gapped, wicky,
  trendline, runup, meltup, doji, harami, marubozu, bollinger, keltner, ichimoku, heikin ashi,
  contango, backwardation, vanna, emini, absorption, iceberg, hodl, btfd, bagholder, and the
  joined forms traders type (orderblock, silverbullet, turtlesoup, stophunt, gapfill, gapup,
  scalein, priceaction, takeprofit, stoploss, propfirm, papertrade, afterhours).
- A hyphenated word that is one word without its hyphens: intra-day, pre-market, e-mini.
- Trader's and texting shorthand, left exactly as typed: acct, avg, max, vol, prev, liq, cont, mkt,
  pos, qty, approx, sec, vid, lon, ldn, eod, eval, r:r, lol, tho, tbh, ngl, rn, bro, rekt and more.
- Correct British spellings (colour, behaviour, realised, analysed, centre, travelled, grey).
- Numbers, prices ($500, -$120, 6,123.25), times (9:30, 09:31:05, 10am), percentages,
  timeframes and R multiples (5m, 4H, M15, +2R), tickers (ES1!), web addresses and emails, text
  in a link or in code.
- Common first names, cities, brands and AI tools (tyler, chicago, claude, reuters), and the way
  people talk (shoulda, imma, waitin).
- Acronyms of two to six capitals, words with a capital inside (TradingView), a capitalised name
  in the middle of a sentence (Powell), and the words you added to your dictionary.

| Do this | To |
| --- | --- |
| Right-click an underlined word | See up to four suggestions at the top of the menu, also for a badly misspelled word (opertunaty → opportunity) and two words run together (atleast → at least). Click one to replace the word (one **Ctrl + Z** puts it back). **Add to dictionary** means the word is never underlined or changed again. |
| **Backspace** or **Ctrl + Z** right after a word was fixed as you typed | Put back what you typed (the space or comma stays). Once you keep it (type on, leave it, or Organize), the word goes into your dictionary, so it is never changed again; delete it instead (Backspace held down) and nothing is added. A slip that is always one (teh, didnt, im) stays as typed there and is fixed the next time: only *Add to dictionary* makes it a word. **Backspace** and then a comma or a full stop means you wanted the space gone, not the fix: the word stays fixed. **Ctrl + Backspace** right after a fix deletes the word, as it does any other. |
| **Organize** (the wand beside Draw in the bar under the note), or **Ctrl + Shift + O** | Fix the whole note in one go, and regroup thoughts that strayed. The shortcut also works while the formatting bar is folded away. A message says what was done (*Organized: 25 fixes, 1 thought regrouped*, *Fixed 6 words*, or *Already tidy*); the words that changed glow for a moment. |
| **Ctrl + Z** right after, or *Undo* in the message | Put the note back exactly as it was, title included. **Ctrl + Y** does it again. |
| Settings (**Ctrl + ,**) → *Spelling* | Switch the underlines off or on, switch *Fix spelling as I type* off or on, and see or remove the words you added. |

**Fixing as you type** (on unless you switch it off). When you finish a word with a space, a
comma, ; ! ? a closing bracket or quote, or Enter, and the checker is sure, the word is fixed at
once and glows for a moment: teh → the, dont → don't, a lone i → I, london → London, fvg → FVG,
displacment → displacement, opertunaty → opportunity. After a full stop or a colon the word is
fixed at the next space or Enter, once the whole of it is there, so web addresses
(tradingview.com) and i.e. stay as typed. Sure means: a known slip, contraction or shorthand
(the same ones Organize fixes, below); the usual capitals of a known word or trading term; or a
misspelling of five letters or more that is clearly one word: the same first letter, closer
than any other word, not the word with another ending and not made of known words, and only
ever into an everyday word or a core trading word, never a rarer word, a place or a word you
kept, because a word the list lacks is as often a name as a slip (tyler stays tyler, not tiler).
At the start of a sentence, where a name has its capital too, a misspelling is only fixed into
a core trading word (Displacment → Displacement; Tyler stays). Never changed as you type: the
trading words above (a code only gets its capitals), the words in your dictionary, a code that
is also a word (am, es, ob, val: the rest of the sentence is not typed yet), a capitalised name
in the middle of a sentence, ALL-CAPS words of up to six letters, words with digits, and text in
a link or in code. It works in notes, the note title, picture captions, the quick note strip
and the trade boxes, never in the tag field or Find. Until the word list has loaded, only what
needs no list is fixed (teh, dont, fvg, a lone i); what you typed meanwhile is gone through once it is in.
Several words put in at once (voice typing) are fixed together.

What Organize does, all on your computer (it is a set of fixed rules, not an AI service). It is
deliberately light: your note keeps its wording and its shape, it is only fixed and, where a
thought wandered off and came back, put back together.

1. **Fixes words** it is sure about, in the text and in picture captions: displacment →
   displacement, imapatient → impatient, tommorow → tomorrow; a word badly misspelled but
   looking and sounding like one everyday or core trading word only (opertunaty →
   opportunity; never a name into a place or a rare word: brittany and madeleine stay), and a
   wrong ending (opportunitys → opportunities); dont → don't, im → I'm, thats →
   that's, a lone i → I; day and month names (friday → Friday, november → November; *may*,
   *march*, *wed*, *sat* and *sun* only as dates: "may 5th" → "May 5th", "in march" → "in
   March", never "the trade I'm in may run"); trading terms in their usual form (fvg → FVG, ifvgs → IFVGs, nwog → NWOG,
   choch → CHoCH, ce → CE, asia → Asia, +2r → +2R); a few shorthands (bc and b/c → because, w/ →
   with, w/o → without, tmrw → tomorrow, b4 → before). A short code that is also a word (am, es,
   ob, org, mt ...) is only written as a term in a sentence about the market: "ny am killzone"
   becomes "NY AM killzone", "I am late" stays; one that is also a name or a title (Val, Dom,
   Dr, Mt) stays as typed when it is capitalised in the middle of a sentence ("Val said"). A
   word of four letters or fewer is only changed when two letters were swapped (lnog → long),
   and a word made of known parts (backtest,
   rewatched, journaling) is kept, so shorthand like avg, vol or eval is never turned into
   another word. A word it is not sure about stays as you typed it, still underlined. Bold,
   links, highlights and colours are kept.
2. **Fixes grammar slips** where there is no doubt: "re entered" → "re-entered", "to early" →
   "too early" (also too nervous, too tired, too scared ...), "should of waited" → "should have
   waited", "its not" → "it's not" (only before words that can never follow *its*: "its just",
   "its a", "its been", "its hard to"; "its range" and "its wild swings" stay), "don't want to
   loose" → "lose", "a IFVG" → "an IFVG" (before
   a code that starts with A, E, I or O), "new york" → "New York", "the the" → "the".
3. **Fixes punctuation**: a capital at the start of each sentence (a code there in its own
   capitals: "es was slow" → "ES was slow"), single spaces, no doubled commas, no space before a
   comma or full stop, a full stop at the end of a sentence that has none, and a colon after a
   label ("lesson dont chase the first push wait for mss" → "Lesson: don't chase the first push,
   wait for MSS"). A long sentence typed without any punctuation (20 words or more) is split,
   carefully: only before words like *then*, *but* or *so*, or after *lol*, where both parts are
   at least five words long, never after a word like *at* or *and* and never inside an *if ...
   then*; a trade's levels in it get commas ("in the IFVG, stop 6096, TP 6130, got stopped out").
   Headings, list items, short labels and session log lines get no full stop.
4. **Puts a stray thought back.** When your writing leaves a thought for a sentence or two and
   comes back to it, the stray moves out of the way, as a paragraph of its own after the one you
   came back in. This only happens close by, and only when you clearly came back: with *anyway*,
   *back to ...*, or by naming the same level again, in its code or in words (*NWOG* and *new
   week opening gap*, *FVG* and *fair value gap*, *BSL* and *buy side liquidity*, *PDH* and
   *previous day high* are the same level), and then only when the stray has nothing to do
   with the market, like "ugh my neighbor is drilling again". A story told in order (trade,
   how you felt, the next trade) is never taken apart, and your paragraphs stay as they are. No
   headings or bullets are added.

For example, *"nwog at 6120 was the draw ... ugh my neighbor is drilling again cant focus. anyway i
was bullish bias from premarket bc pdh 6135 unswept. took long at 6104 in the ifvg stop 6096 tp
6130 got stopped out first time lol felt fomo and re entered to early. second entry worked +2r.
lesson dont chase the first push wait for mss ..."* becomes *"NWOG at 6120 was the draw ... Anyway
I was bullish bias from premarket because PDH 6135 unswept. Took long at 6104 in the IFVG, stop
6096, TP 6130, got stopped out first time lol. Felt FOMO and re-entered too early. Second entry
worked +2R. Lesson: don't chase the first push, wait for MSS ..."*, with *"Ugh my neighbor is
drilling again can't focus."* as a paragraph of its own under it.

Never moved and never merged: your own headings, lists, checklists, quotes and code (their text
is fixed, nothing else), pictures and drawings, session log lines (`09:31:05 — London high
taken` stays one line per entry, in time order), lines you broke with Shift + Enter, and a line
that is only a label (*Lessons:*) together with the lines under it, up to the next blank line.
A stray is only moved between these, and never past a paragraph that starts a new day
(*Tuesday ...*, *Nov 25 ...*). Organizing an organized note changes nothing.

The word lists (about 77,000 English words and 3,000 trading words) load in the background the
first time a note opens; until they are in, nothing is underlined. Chromium's own spelling
checker is switched off, so it never underlines trading terms and never downloads dictionaries.

**Arranging**

| Do this | To |
| --- | --- |
| Hover a note, drag the grip handle | Move it. The other notes move aside and show where it will land before you let go. |
| Drop in the middle of a row | Place it above or below that row. |
| Drop at the left or right edge | Put two notes side by side. A row holds at most two: if it is already full, the note that no longer fits moves to its own row next to the pair. Nothing is ever replaced or merged. |
| **Alt + Arrow keys** on a focused note | The same moves from the keyboard (Tab reaches each note). |
| **Ctrl + Z** on the board, or *Undo* in the message | Take back the last thing you did there: a move, a tick, a pin, a fold, the q switch, a delete. A short line says which. Once you have written in a note, only deletes from before that come back. |
| Right-click a note | Its menu, where you clicked. |
| **Delete** on a focused note | Move it to Trash. |
| Gear, then **Trash** | Get a deleted note back (*Restore* puts it where it was), or delete it for good. Nothing leaves Trash by itself. |

The app opens at the note you wrote in last. A click on the faded foot of a long note opens it at its
end.

When the window is narrow, a side-by-side pair is shown stacked; it goes back to side by side
when the window is wide enough again.

**Finding**

| Do this | To |
| --- | --- |
| **Ctrl + F** or **Ctrl + K**, or gear then *Find notes* | Search titles, text, image captions and tags. Enter shows the note on the board, or opens it at the words when its card does not show them; Ctrl + Enter opens it there. The words glow for a moment. |
| Hover a note, click the pin | Pin it. Pinning adds it to the pinned list; the note does not move. |
| Gear then *Pinned notes* | Jump to a pinned note, or drag to reorder the list. |

Write it the way you type: *didnt* finds *didn't*, *fair value gap* finds *FVG* and *orderblock* finds
*order block*, *4hr* finds *4H*. A day (*today*, *monday*, *12/21*, *dec 21*) finds the notes you started
or wrote in on that Chicago day, and those that name it. When nothing has a word, one wrong letter is
allowed for (*londn*). Words found under a chart come with that chart, small, beside them. Search looks
at the words you typed. It does not read text inside screenshots.

**When a note was written.** Every note carries two tiny stamps at its foot, on the board and
under the tags when it is open: **Created**, when it was first written down, and **Edited**, when
its words, title, tags or a ticked box last changed (collapsing, pinning or moving a note is not
an edit). They read the way your computer's clock does, for example `Created Tue Dec 8, 9:41 AM`
and `Edited Wed Dec 9, 2:15 PM`; a year other than this one is said, and a note that was never
changed shows Created alone. On the board they are very faint until you point at the card. Hover a
stamp for the moment to the second.

**When you wrote it.** Each entry in a note (a line, a heading, a list or checklist item, a
picture) keeps the moment you first wrote it. Open the note and a faint time sits in the margin
beside each one, for example `9:41 AM`; entries written in the same minute share one. When the
day changes it is said too, small above the time: the weekday within a week (`Wed`), the date
further off (`Tue Dec 8`). Hover a time for the moment to the second. In a narrow window the time
sits at the end of the entry's first line instead. Session log lines and snapshot captions start
with their own time, so they get no second one. The times are drawn beside the text, never in it:
copying, Find and Organize see only your words, and the board shows only the note's own stamps.

A line keeps its time when you add to it, split it, or make it a heading or a list item; a line
you empty and write again is new. Words you add to a line, or take from it, more than five minutes
after you wrote it are marked as changed then, so Q never shows them as written at the line's time.
Undo brings a time back with its words, and Organize keeps every time as it was. A picture gets
the moment it was put in, and keeps it when you caption or resize it or draw on it again. Dragging
an entry to another place keeps its time, and so does cutting or
copying it out of an open note and pasting it into that note or another; text copied from a card
on the board, or from anywhere else, gets the moment it was pasted. Writing from before this
version has no times and is given none: nothing is guessed. The times are part of the note, so
backups and restores carry them, and a computer clock that is behind takes none away; an older
version of the app (0.9.0 or before) shows the note without them and drops them from a note it
saves.

**The daily banner.** At 8:30 AM Chicago, every day, a big banner comes up across the top of the
screen your pointer is on, above every other window:

> **If you’re not patient, you’ll never make it.**
> Read your rules. Take a breath.

It stays until you click its **X**, and then it is done until 8:30 the next morning. Nothing else
closes it. It never takes the keyboard: it cannot be typed into at all, so a key pressed the
moment it appears still goes to your chart, and clicking it does not pull the keyboard away
either. Trading Notes has to be running for it (it sits in the tray; **Start with Windows** in
Settings keeps it there, and says so when Windows itself has it switched off). If the computer is off or asleep at 8:30, the banner comes up as soon
as it is back that day, and quitting the app with the banner still up does not count as closing
it. It wears the app's theme. Switch it off or on in Settings (**Ctrl + ,**) under **Daily
banner**.

**Drawing**

| Do this | To |
| --- | --- |
| **Draw** (the brush beside Font and Size in the bar under the note), or **Ctrl + Shift + D** | Open a blank drawing sheet that covers the whole window below the title bar. The shortcut works from the text, the title or a caption, and also while the formatting bar is hidden. |
| Draw with the mouse, a pen or a finger | Get smooth ink with slightly tapered ends that follows the pointer. A tap leaves a dot. A pen's pressure changes how thick the line is, and the pen's eraser end erases. The pointer shows as a dot the size and colour of the brush (a ring when erasing). |
| Colour dots | Pick the ink colour: the note's text colour, then muted, red, orange, amber, green, teal, blue, violet and pink. When the dots have the keyboard, the arrow keys move between them. |
| *Fine*, *Medium*, *Bold*, or **1**, **2**, **3** | Set the brush size. The eraser uses it too. |
| *Eraser*, or **E** | Rub out ink. Press it again, or pick a colour, to go back to drawing. |
| **Ctrl + Z**, then **Ctrl + Y** or **Ctrl + Shift + Z** (or *Undo* and *Redo*) | Undo and redo strokes. |
| *Clear* | Start over. *Undo* brings it all back. |
| **Done**, or **Ctrl + Enter** | Put the drawing in the note at the caret, the same way a pasted screenshot goes in. It is cropped to what you drew and scaled to the note: a drawing that used the whole width of the sheet fills the note's width, and a smaller sketch keeps its size relative to the sheet. Like any image it can be resized, captioned and opened larger. In the note, one **Ctrl + Z** takes it out again. If nothing was drawn, Done just closes. While the sheet is open, Ctrl + Enter finishes the drawing and does not log the note. |
| **Cancel**, or **Esc** | Close without adding anything. If you drew something it asks *Discard this drawing?* first, with *Keep drawing* and *Discard*. Pressing Esc again keeps drawing. Quitting with the sheet open puts the drawing in the note; after a crash the sheet opens again as it was. |
| Point at a drawing in a note, then the pencil (**Edit drawing**) | Reopen it at the size it was drawn and keep drawing on top; the eraser works on it too. It opens on the sheet and in the colours of the theme it was drawn in, even if you have changed theme since, so it stays readable. Done replaces it in place and keeps its width and caption. Cancel leaves it as it was. If you clear it and press Done, it is removed from the note, and Ctrl + Z brings it back. |
| Point at any other picture in a note, then the pencil (**Draw on this**) | The picture lies under the sheet. Done puts a copy with your ink on it in the note right under the picture, which itself stays as it was. The eraser and *Clear* take ink away, never the picture. If nothing was drawn, nothing is added. |

Resizing the window while the sheet is open never loses or stretches anything you drew. While the sheet is open, the title bar can still move, minimise or hide the window, and the drawing is still there when the window comes back. The menu, Find (Ctrl + K) and Settings (Ctrl + ,) wait until you are done, and Tab moves only between the sheet's own controls.

**Folding away the formatting bar**

| Do this | To |
| --- | --- |
| The small arrow tab on the top-right edge of the bar under a note (*Hide formatting*) | Fold the bar away so the note gets the room. A small tab stays at the bottom-right edge; click it (*Show formatting*) to bring the bar back. Your choice is remembered for every note and after a restart. Every keyboard shortcut, the selection bar, Ctrl + Shift + D (Draw) and Ctrl + Shift + O (Organize) keep working while the bar is hidden. |

**See-through notes**

If the notes cover something you need to see, such as a chart or a video you are taking notes on, make them see-through. They stay see-through while you write in them.

| Do this | To |
| --- | --- |
| Click the drop icon next to the gear | Open the opacity control: a slider from 30 % to 100 % (the window changes as you drag it), quick choices for 50 %, 70 %, 85 % and 100 %, and a *Solid while I use it* switch. The drop shows the current state at a glance: it is full when the notes are solid, and it drains and turns teal as they become see-through. |
| Arrow keys on the slider | Change it by 5 % per press. Page Up / Page Down change it by 10 %. Home goes to 30 %, End to 100 %. |
| Scroll the mouse wheel over the drop | Change it by 5 % per notch (scroll up for more solid). A small readout under the drop shows the new value. You don't need to click the notes first. |
| **Ctrl + Shift + Minus** / **Ctrl + Shift + Plus** (the = key) | Make the notes 5 % more see-through or more solid, from anywhere in the notes window. The shortcut is shown in the drop's tooltip. |
| Right-click the tray icon, then **Opacity** | Choose 100 %, 85 %, 70 % or 50 %. A value you set in between is listed too, with a check mark. |
| Settings (**Ctrl + ,**), *Window* section | The same slider and *Solid while I use it* switch. |

The value is saved when you stop adjusting and is kept across restarts. See-through notes open see-through, without flashing solid first. The lowest setting is 30 %, so the notes never get lost on the screen.

*Solid while I use it* is off by default. Turn it on if you want the notes see-through only while you are not using them. They then turn fully solid while the pointer is over them or you are typing in them, and fade back to your chosen opacity shortly after the pointer leaves and you click back into another window. Brushing past the edge of the window does not make them flicker. While you adjust the opacity, the notes show exactly the value you are choosing, even with this switch on.

Changing the opacity never takes the keyboard away from your chart and never changes which window is on top. With Reduced motion the change is instant; otherwise it is a short fade.

**Under the pointer**

The green line that used to follow the pointer over empty board space is gone, and nothing replaces it. The pointer itself now shows what a click will do. These pointers are the app's own, drawn to match the theme (Charcoal, Midnight or Paper) and sharp at 100 to 200 % display scaling. Window edges keep the normal Windows resize pointers, and the title bar and scrollbars show the normal Windows arrow.

| Pointer | Where | Means |
| --- | --- | --- |
| Pen nib (teal) | Empty board space | Click to start a note right there: between two notes, beside one, or at the end. |
| Nib with a drop of ink | While the mouse button is held down on empty space | The pen is touching the page. Move away more than a few pixels before letting go and nothing is written. |
| Pointing hand | A note's sheet, its title and tags; buttons and links | Click to open or press. |
| I-beam | A note's text on the board; the note text, title and other text fields in the editor | Click to put the caret exactly there. |
| Open hand / closed hand | A note's grip handle / while carrying a note (anywhere on screen) | Drag to move the note. |
| Magnifier + / − | Images in notes and in the image preview | Zoom in or out. When zoomed in, the open and closed hand pan the image. |
| Arrow | Everywhere else | |

The app's pointers are always the standard size. If you have made the Windows mouse pointer larger or changed its colour (Settings → Accessibility → Mouse pointer and touch), that setting applies only to the window edges, the title bar and the scrollbars.

**Small touches** (all turn off with Settings (**Ctrl + ,**) → *Motion* → *Reduced*; *Follow Windows* uses the Windows animation setting):

- Clicking empty space leaves a quick drop of ink where you clicked, and the new note opens outward from that point.
- Buttons give slightly when pressed and spring back when you let go. A press that starts right at the edge of a button still counts.
- Ticking a checklist item makes the box spring and a small ring spread around it; the item's text fades and a line fades in through it. Items that are not done carry no strike, so copying a checklist into another app keeps them plain.
- Pinning a note gives the pin a small "pushed in" pop. Unpinning doesn't.

Nothing keeps moving afterwards: each effect stops by itself within about half a second.

## The trade journal (the Trades tab)

The **Trades** tab (**Ctrl + 2**) is
your journal, built around the trading day: a month of days with what each one made, a day with
its trades in order, and a page for each trade.

**Logging a day (about a minute)**

1. In Tradesyncer, open **Orders history** and export it. The file (`orders_history_1.csv`) holds
   every account the copier trades and lands in your Downloads folder.
2. Open **Trades**. The journal notices the new file in Downloads and offers it ("New in
   Downloads: orders_history_1.csv · Import · Not now"). You can also drop the file anywhere on
   the Trades tab, or use **⋯ → Import trades…**.
3. Look over the review: the day's money, each account's own total, every trade. The first time,
   the file's accounts are new: give them short names ("Eval 1"), see that each one's kind is right
   (**Evaluation**, **Funded**: it says which calendar its trades go to) and press **Import**
   (**Enter**).
4. The day's page opens with the keyboard in the box. Tell it about the day, trade by trade or all
   at once, as fast and messy as you like, and press **Enter** (**Shift + Enter** for a new line).
   Each part of what you wrote goes onto the trade it is about. A trade the file did not have is
   made from your words, in the market you name or whose prices they are. Rows (`8:41 s 6951.25 >
   6944`), a list of results with a list of times, and "2 micros on everything" are read too, and
   "6 trades, 2w 4l" is kept as one entry of six. One line says what happened, with **Undo**.
5. Paste your morning charts and plan under **Before the open**. Then paste the day's TradingView
   screenshot under it (**Ctrl + V**, drop, or choose a file): the journal reads the chart's own
   price and time labels and draws every trade on its candles, numbered like the cards.

Good to know:

- A Tradesyncer export **can stop at 100 orders**, newest first (some hold more). With four accounts
  that is about eight trades. When a file starts in the middle of a trade, the review tells you from
  what time it is complete: export the earlier orders too and drop both files together. Or filter
  Tradesyncer to your lead account before exporting, and tick the copy accounts in the review. Their
  money is worked out by size, and the review says so. A file that holds two or more accounts speaks
  for itself: nothing is added to it.
- An order that filled in several pieces is one row with an average price, like 6902.527777778. It
  comes in with its exact money. If the review says a filled order **could not be read**, the trades
  it touches are left out and named: the day's money is then without them.
- Exported while a trade is still open? That one waits, in one line: "1 trade is still open: import
  again after it closes." Drop the next file and it comes in whole.
- The large figure in the review is the money the day's page shows after **Import**.
- The file has no commissions. **Journal setup → You → Fees per contract, per side** takes them
  off, on the days already here too; until then the money says "before fees". Fees you type on a
  trade stay yours.
- A trade is a win when the money shown is up and a loss when it is down, after your fees. Up or
  down by no more than the trade cost you is a breakeven (**BE**).
- Moved your stop? Where it ended is not the risk you took: R uses the stop you type, else the first
  one if the file still has it, else **My usual stop**. With none of them the trade has no R, and a
  total says how many have one ("4 of 8 trades have R") and stays without a colour.
- The same file twice changes nothing, and a fuller file adds only what is missing; what you wrote
  stays. One **Undo** takes back a whole import, and one **Undo** takes back a write-up that was
  placed.
- A trade you threw away is not brought back by its file: its line says **In Trash** and is unticked.
  Tick it and it comes back with your words. One trade is in the journal once, whichever way it
  comes back (the file, Trash, Undo, a backup).
- Your words never change a number that came from the file, and a word like "worked" never turns
  a trade whose numbers lost into a win.
- Check **Journal setup → You → My clock** before entering times. Your journal can have a
  different clock from Q or the chart. In Chicago, the US cash open is 8:30 AM CT and the
  index futures session rolls at 5 PM CT. Imported fills keep their original timestamps.
- Looking in Downloads means reading the first line of `.csv` files from the last two days on
  this computer, to see whether one is an export. Nothing leaves the computer.

**The Calendar** opens first: each day's money, large and coloured, its trades and wins and
losses, and a star when a trade that day is starred. A day without a trade that you wrote on says
**Notes**, and **No trades** when you wrote that you took none. Each week's total sits on the right, and the
month's total at the top. Click a day (or **Enter**) to open it.

**Eval | Funded: two calendars, one switch.** At the top of the calendar, before **Calendar ·
Trades · Stats · Study**, a tiny switch reads **Eval | Funded**. One click (or **Ctrl + Shift + E**
anywhere in Trades, when you are not typing in a field) flips the whole tab to the other calendar:
the knob springs across and the calendar fades up. Eval is plain. Funded is gold turning to money
green, and flipping to it lights the switch for a moment, with a few tiny glints; flipping back is
calm. With **Settings → Motion → Reduced** the colours change and nothing moves. Every number
follows the switch: the calendar, its money and counts, Trades, Stats, Study, each day's page and
each trade's page ("Trade 3 of 11"). It remembers where you left it. Everything you had before the
switch existed is in **Eval**; nothing was moved or changed.

- Your copier's file sorts itself, with evals and funded accounts in it together: each account's part
  of a trade goes to the calendar of that account's kind, and the review says where when it is not
  simply the calendar showing ("8 trades to Eval, 8 to Funded"). A new account whose platform name
  says it is funded starts as **Funded**.
- A trade the copier put on your evals and on your funded account is **one trade that stands in both
  calendars**. Each calendar counts its own accounts: their money, size, fees and wins. Your words,
  tags and pictures on it are the same in both.
- What you type goes to the calendar that is showing: the quick box (its corner says which), the
  day's box and Q's **Log a trade** (unless your words name one: "on my funded"). When the file
  brings that trade, it stands where its accounts are.
- Each calendar has its own day pages: the plan, About the day, pictures and write-ups of a date in
  Eval and in Funded never mix. A day's page and a trade's page say which calendar they are in. You
  write none of it twice: "Your plan is in Eval" opens the page that has it.
- On a trade's page, **⋯ → Move to Funded** (or **Move to Eval**) moves that one trade, with
  **Undo**. A trade that stands in both has no such item.
- Passed an eval and the account is funded now? Change its kind in **Journal setup → Accounts**: from
  then on its trades go to Funded. The days it already has stay where they are, and one click there
  takes them along if you want that, with **Undo**.
- A trade from the other calendar (a look-alike, one opened from Q) flips the switch to it; **Back**
  takes you to where you were, switch included. **Ctrl + Z** says so when what it took back is in the
  calendar you are not looking at.
- Shared by both: your notes, Q (it reads both calendars, counts a trade once and never adds the
  dollars of the two; name one and it answers for that one: "how did I do on Funded this week?":
  [Q guide](docs/Q.md#eval-and-funded-q-reads-both-calendars)), your
  accounts, Journal setup (rules, setups, lists, times), the period, filters and saved views. The
  Accounts menu's **Kind → Evals / Funded** still filters by account kind, not by calendar.
- Backups carry both calendars and the switch; **⋯ → Export CSV** exports both calendars, a row for
  each account of a trade with its own **calendar** (the list's own export is the calendar showing).

**The day's chart**: once read, each trade sits on its candles the way TradingView's long / short
position tool draws one: the target and stop zones, the entry, the exit, and its tags (In, Out with
the money, Stop, Target). Point at a trade to light its card; click it to open the trade. The line
under the chart says what was read ("6,176 to 6,236 · 8:30 to 10:45 · chart clock UTC−6 · 6 of 6
trades on their candles"). The picture itself is never changed. A chart it cannot read for sure is
kept as a picture, with one line saying why and **Set the scales by hand** (drag two lines onto two
price labels and two onto two time labels, type what they say). **Adjust** and **Remove** sit under
every chart; a second chart (a 5-minute and a 1-minute) can be added.

With no chart of yours on the day, it is drawn by itself from the one-minute prices kept of that day
([where they come from](#the-news-tab-and-the-chart), under **News data requests**), with your trades on
it and the words *Drawn from the free feed*. Only when it is sure: every fill of the day has to lie inside its own minute's candle, or there is no drawn chart
and nothing is said. These prices come 10 to 30 minutes late. A chart you put in always takes its place.

**A day's page**: the day's money and its accounts (click "on 4 accounts" for each one), then every
trade as a numbered card: time, long or short, size
and accounts ("8 MES × 4"), in and out, points, money, a **W** / **L** / **BE** mark, a star, its picture
small, and the start of what you wrote with its key words marked. "Go through them" walks the trades that have no
notes yet: type a line, **Enter** saves it and opens the next. Under them the box, one place for
pictures (paste or drop one anywhere on the page), and **Your notes**. **‹ ›** (or **Alt + ← / →**) go to
the days before and after. An old "several trades" entry offers **Split this into its trades**.

**Your notes** on a day's page: what you wrote and pictured in your notes that day (those with the q
switch on), and what you told Q at the chart, by the time you put it there. Click a line and its note
opens there; click a picture and it opens under that picture, to write on (the button in its corner
shows it large). What you wrote before 8:30 AM stands where the plan goes, unless you typed a plan on
the page. Once your file is in, the lines that already stand on its
trades' pages fold into one: "6 lines on your trades". Nothing here is a copy, and nothing here makes
or changes a trade. What you write on a Saturday, or on a Sunday before the open, is on Friday's page.

**A trade's page**: the trade drawn on the day's chart, or its own pictures, or the picture in your notes
nearest its entry ("From your notes, 8:40": a link to it there, and it is gone when you put a picture on the trade), large, with real zoom: the wheel zooms where you point, drag to
move, double-click to go close or back, **+ − 0**, **Fit**, **1:1** and **Full window** (its buttons show under it while you point at it). Beside it
the money with its mark, points and R, side and size, in and out with their times and how long it
was held, stop and target, session and killzone, and the accounts (click for each account's
numbers). Click any number to change it. Under it: **Name this trade** (a few words), your
**Confluences** as chips you tick on and off, **Setup**, **State of mind** and **Mistakes** as their
name and **+** until one is on the trade (**+** also adds a new one to your list), and **What I wrote**
with the key words marked: click a marked word to see how the trades with it did, and **Show them**. **S** stars the trade; **‹ ›**
(**Alt + ← / →**) step through the day.

**Your notes around this trade**, a quiet section on the trade's page: what you wrote in your notes
(those with the q switch on) from 30 minutes before the entry to 30 minutes after the exit, each
with the time you wrote it (CT), where it falls (before entry, at entry, in the trade, after exit;
before, at or after the setup for one you did not take), "written later" when you changed its
words long after, and **Open** to go to it in the note. Pictures from that stretch are listed too.
Change the minutes under **Journal setup → Times → Notes around a trade**. A note is never a
trade: these are the trade's context, and switched off a note leaves the section at once. Sent
with **Add context with Q**, they go onto the trade's words as your notes, quoted: nothing reads
them as what you say about the trade, and Q's chat keeps how many, never their words, nor a
model's answer to them (shown, never kept).

In a [saved trade review](docs/LAB.md#review-a-saved-trade) Q starts from your notes around the
trade; a chart picture is there if you want one. Trades is home: how you felt,
your mistakes and rules go on the trade's page and the plan and how the day went on the day's
page, and Q reads them there; it asks for no check-in (one you saved before shows read only as
**Earlier check-in**). The one **Q** button on the trade's page holds **Add context with Q**,
**Similar setups** and **Review with Q**. The first and the last put your notes around the trade in
their drafts, with their times. **Similar setups** compares saved trades automatically, with your market
reads and the charts you put in your notes from the last session’s close up to the entry as part of what
you saw. **Watch replay** is there when a recording holds the trade. **Add a video** links an existing
recording; keep the original file in place.

**Trades** lists every trade by day, each day with its money. Your tags sit above the list as
chips: pick several (say "London sweep", "IFVG" and "CISD") to see only the trades that have all of
them, and what they made. Search, **Filter**, table or pictures, and **⋯** for saved views, columns
and CSV export.

**The quick box** (**Ctrl + Alt + J** from the chart) is for a thought while trading: type it and
press **Enter**. It is saved to today ("Saved to today · Open the day"); a line that makes a trade
says "Saved: said only until your copier file confirms it". When the day's file comes in, the trade
it belongs to gets its numbers and keeps your words. Once that day's file is in, no import fills a
line you type about it, so the line says "Saved: said only. Your file for that day is in: open it
and choose Link"; a run ("took 2 longs both stopped") says the file's trades for those minutes are
the ones counted. A setup you saw and did not
take ("missed the short off the eqh sweep, didnt take it", "sat out the london long") is kept as
a missed setup, never as a trade, and no trade in the file is given to it: the line says "Kept as
a missed setup", and **I took it** makes it a trade after all. Words like "missed my alarm" stay
an ordinary thought.

**Said only until its file comes in.** Only a broker or copier import makes a trade. A trade you
type yourself (in the quick box, the day's box, a note's **Log as a trade**, **I took it**, or by
hand on a trade's page) is **said only**, exactly like one you tell Q: it shows with its words and
pictures and the tag **Said only**, the day and the list count it apart ("2 trades · 1 said only"),
and it is in no total, win rate, R, Stats figure or drill-down until your file confirms it, with no
money, points or R worked out for it on its page or in the export. Import the day's file and it
gets the fill's numbers and counts, once; when the file was in first, **Link** on its page puts
your words on the file's trade. What makes words a trade is something only a trade you took has:
a side, a price, a time, a result, a size, an account, a count of trades, or your say-so (**I took
it**, **One trade**, **Log as a trade**). A market, a setup or a confluence alone is what you saw
("nice fvg on the 1m", "silver bullet window opens at 10"): it stays a note, and so do words with
no trade in them ("felt tired today"); notes are in no figure and no count. A run you typed ("took
4-5 trades in the hour") stays said only: the file's trades of those minutes are the ones counted.
"Trade 2 of 3" on a trade's page counts only the trades that count; an entry that is not one says
what it is ("Said only", "Not taken", "Note"). An R from your words never turns the file's loss into
a win: "+2r" on a trade your file closed 5.5 points down counts as a loss with no R.

**Study** shows your **Starred** trades on top, each on its own, so the ones you want to see again
are one click away. Below, Study replays trades one at a time: the day's chart cut at the entry
candle (nothing after it shows) and what you saw, then whether you would take it again, and only
then the result, drawn on the chart. Trades with no picture and no words are left out, and counted.

**Stats** has four pages: Overview, Edge, Process and Accounts. Every figure comes from your own
trades, and how many there are is said once at the top. Under 10 trades it shows what you made and
how they went; averages come from 10, the win rate from 30. **Average per trade** is what one trade
makes, with what you made for each $1 lost under it. **Largest drawdown** is the deepest fall of the
line above it, inside a day too. On **Edge**,
**Break my results down by** splits your results by one thing (session, killzone, hour, setup,
confluence, **confluences together**, long or short, starred, your names for trades, state of mind,
mistake, account): each row is the trades that share it and what they made. Any row opens those
trades.

**Journal setup** (the gear menu, or **⋯** in Trades, shared by both calendars): your accounts (with the names the copier
uses), groups for the copier, your lists of setups, confluences, states of mind and mistakes
("also written as" teaches the journal your own spellings), **You** (what to call you, **My
clock**, fees per contract per side, my usual stop), your sessions and killzones with **Notes
around a trade** (how long before the entry and after the exit your notes count with a trade, 30
minutes each side to start), and **Track my rules** (off: the plan and its rules are shown
nowhere). Trash, Undo and Backup cover your trades
and days as well as your notes.

**Notes and trades:** a note's menu has **Log as a trade**; **Find** (**Ctrl + K**) has a Trades
tab. On the Notes board, **Compact cards** (Settings, on by default) shows each note without its
empty lines and cuts a long one with a fade until you open it.

## The News tab and the chart

**News** (the third tab, Ctrl+3) is one page for the market, and the news comes first: the
stories that matter most, then everything as it comes in. The calendar, the session levels, the
lean and the prices sit in a column beside the news. In a narrow window they are under it, and
what matters of them is over it in a few lines: the next release, what else is left of the day,
and the nearest level above and below that price has not taken (a click goes to the full card).
The page keeps itself up to date in the background, so it is already filled in when you open it,
and it is where you left it: an open story, your search and the folds stay as they were while the
app runs.

**The news**

- **Top stories.** The five that matter most right now. A story that several sources carry is
  listed once, from the minute it broke, and counts for more; the five are five different
  stories. The ranking weighs what usually moves index futures (the Fed,
  inflation, jobs, geopolitics, trade, oil…), a place on a front page, and how fresh the story
  is; a second story on one subject counts for less, and a story whose title names no market
  subject is not one of the five. Once a high-impact US release is out, a story written before
  it that was waiting for it ("investors await the Fed decision") is old news and leaves the
  five, and so does a wire's bare line of figures (those are under Just out as numbers).
- **Latest.** Every story of the last two hours, newest first: the wires' one-line drops, a
  stock running before the open or after the close, what is happening overseas, technology.
  Older news is folded away under it, one fold each for **2 to 6 hours ago**, **6 to 12 hours
  ago**, **12 to 24 hours ago** and **Over a day ago**; a click opens a fold.
- **A headline opens in place.** Click one and it unfolds: a paragraph or two of the story in
  its source's own words (when the source sent only a headline, another source's words for the
  same story, saying whose); **What it touches**, a line on what a story on that subject usually
  bears on (rates and yields, the dollar, oil, chip makers, ES or NQ…); **Also carried by**, the
  other sources that have it, each with its own title and time; a button that opens the article
  in your browser; and when it came out, to the second, Chicago time.
- **Sections.** All, Markets, Stocks, World, Tech and Energy. A chip shows how many stories came
  in since you last looked, and the page remembers the one you left it on. **Find in the news**
  searches every story; **Big only** hides the small ones.
- **Where it comes from.** 39 public feeds, read directly: a fast wire (FinancialJuice), with
  investingLive's own desk once an hour (its site asks for no more); the Federal Reserve; Bloomberg, the Wall Street Journal, MarketWatch and the
  BBC; Seeking Alpha and Benzinga for single stocks; Al Jazeera, DW and France 24 for the world;
  TechCrunch, The Verge, Ars Technica, Wired, MIT Technology Review, BleepingComputer, Schneier
  on Security and The Quantum Insider for technology; OilPrice.com; and Google News pages and
  searches (business, top stories, world, technology, the stock market, the Fed, the day's
  biggest movers, markets in Asia and Europe, quantum computing and post-quantum cryptography,
  AI chips, oil), from which only well-known outlets are kept. Posts on X (Twitter) are not
  read, because its feed costs money; the wires carry the same headline drops within seconds.
- **The words are the publishers' own.** What you read under a headline is what its source sent.
  "What it touches" is a fixed line per subject, written into the app. No AI service writes or
  summarises anything, and nothing is sent to one.

**At the top and beside the news**

- **The clock.** The date, Chicago time to the second, and where the day is (Asia session, London
  session, New York morning, the daily break, a holiday or an early close…), with when the page
  last heard from a source. When nothing has answered for ten minutes it says since when there is
  no connection; when only the prices, the calendar or the fast wire stop, that part of the page
  says so. A time that is not from today has its day in front of it.
- **Just out.** For 45 minutes after a high-impact US release, the release sits at the top with
  the headline that carries its result. A Federal Reserve rate decision is read from the Fed's
  own statement and written in plain words ("Fed holds rates at 3.75%–4.00%"), with the
  statement's sentence under it. Under the headline are the numbers as the wire gave them in
  the minutes around the release: each US figure's actual, forecast and previous value (up to
  six, the release's own first, the Fed's projections in the order of the years), a corrected
  number in place of the first one. When no wire has a number yet, the Bureau of Economic
  Analysis's or the Census Bureau's own page is read for theirs (GDP, personal income and
  spending; retail sales, durable goods, new home sales). When several releases come out in one
  minute, the one that moves the index most leads. The headline that leads here is not repeated
  among the five.
  A press conference or a speech does not push a release out before its 45 minutes are over:
  the decision and its numbers stay up while the chair starts to speak, then the press
  conference leads, since when the chair is speaking and the strongest headline since.
- **Next release.** The next high-impact US number, with a countdown.
- **Today.** The Forex Factory calendar for the day (every US release, and other countries'
  high-impact ones), each release that is out with its number, the high-impact releases left this week, and dates worth knowing: the
  contract roll, market holidays and early closes, and, in the last hour and a half, a "flat by
  3:45 PM" reminder for prop accounts that must be out by then.
- **Session levels.** PDH and PDL, Asia High and Low, London High and Low for the contract you
  picked (**MES** or **MNQ**): the price, when it was made, and whether it has been taken since.
- **The lean.** Bullish, Bearish or Mixed for that contract, with every reason written out: the
  index against yesterday's close; price against yesterday's range and the London and Asia
  ranges (above, below, inside, or took one side and came back); VIX; the 10-year yield; the
  dollar. Things to be careful about sit on their own lines: a high-impact release within 90
  minutes or just out, MES and MNQ disagreeing, VIX at 25 or more, old prices, a closed market.
  With the market closed, or prices more than an hour old, it calls no side: "No lean: the
  market is closed". A price of another trading day is not counted.
  It is a short list of fixed rules that you can read. It is not a prediction, there are no
  percentages, and no AI is involved.
- **Prices.** Crude oil, large, then MES, MNQ, VIX, the 10-year yield, the dollar and gold: the
  last price, the change since yesterday's close, a small line of the day and the price's age.
  They are delayed (see the end of this section), which is why they sit below the calendar and
  the levels and not at the top of the page.

**Chart** (top of the News tab) opens the chart's page: candles from yesterday's day session
until now with the six session levels drawn across, a ring where a level was taken, and the
levels as a list in price order with the last price in its place. **MES / MNQ** switches the
contract. **Back**, at the top left, returns to the news; so do Esc and the X.

Under the chart is the **Breakdown**: what the bars say, in words, as of their last minute. It
measures and does not forecast.

- **Where price is.** The last price and the part of the day, then the nearest highs above and
  lows below that nothing has traded through yet: today's levels, earlier days' Asia, London and
  New York sessions (as far back as the one-minute bars go, about seven trading days), this
  week's and last week's.
- **Session highs and lows.** Each level with what happened at it: swept (when it was taken, how
  far price ran through it, since when it is back inside, and how many finished five-minute bars
  closed beyond it), still beyond, holding, or still forming. Taken means traded through, not
  touched.
- **The week.** Its range so far and where price is in it, with the midpoint; the week's open;
  the weekend gap and when price traded back to last week's close; last week's high and low.
- **Opening prices.** 5:00 PM, midnight New York and 8:30 AM, each only when the feed has the bar
  of that exact minute. One it does not have is left out, and the page says so; it is never
  estimated.
- **Range.** Today's range so far against the usual day: the average of the last full trading
  days, a holiday's short day left out.
- **MES and MNQ.** The other index held against its own levels through the same minute: the
  levels both took, the ones only one took, and the ones neither did.

**Copy as text** puts the breakdown on the clipboard as plain text, to paste into a note.

**The same six lines on your TradingView chart.** No app can draw on a TradingView chart, so the
lines get there as an indicator that you add once. The chart's page has two buttons under
**TradingView indicators**. **Today's levels** copies the first one, Session Map:

1. Copy the code.
2. In TradingView open **Pine Editor**, replace what is there with the code, and choose **Add to
   chart**.
3. Save it as Session Map. The chart has to show the overnight session (ETH), or Asia and London
   have no bars.

From then on your chart is marked every day without a click. The indicator reads whatever symbol
the chart shows, so switching the chart from MES to MNQ redraws it. To hide or show the lines,
click the eye beside **Session Map** on the chart. The name of each line sits in the empty space
to the right of the newest candle and moves along with it, so it never covers a candle; two lines
that are close together put their names on opposite sides. Its settings hold the three time
windows, the look of the lines, where the names sit and the price tags on the scale.

**The week's draws on your TradingView chart.** **Key levels** copies a second indicator, Key
Levels. Add it the same way and save it under that name. It marks the highs and lows price has
not traded through yet, the ones it is likely to be drawn to:

- today's Asia and London highs and lows and PDH and PDL, in Session Map's colour;
- earlier days' Asia, London and New York highs and lows, up to five trading days back, in a
  second colour and each with its date ("Asia High 12/8"): the nearest three above price and the
  nearest three below;
- last week's high and low (PWH, PWL) and, when price is within one average day's range of them,
  the high and low of the week before (2W High, 2W Low) and of last month (PMH, PML);
- the opening gaps: the newest two of the week (NWOG, from Friday's 4:00 PM close to Sunday's
  5:00 PM open) and today's (NDOG), each a faint box with its middle marked.

A level leaves the chart the moment price trades through it, so what is left is what is still
there to be taken. Two levels at one price share a line and say both names ("PWH + PDH 12/4").
The corner names the nearest untaken high above price and the nearest untaken low below it, with
the distance, also when that level is too far away to be drawn. The date beside a level is its
trading day: Monday evening's Asia session belongs to Tuesday. From 4:00 PM, and through the
weekend, PDH and PDL are those of the session that just ended. Last week's and last month's
levels are only given once the whole week or month is in the chart's data.

Its settings change how many days back it looks, how many earlier levels it keeps each side, what
counts as near, how many gaps it shows, the form of the date, and whether today's levels stay on
the chart after they are taken. With Session Map on the same chart, switch **Today** off in Key
Levels, or those six lines are drawn twice. Key Levels measures on 30-minute bars whatever the
chart shows; every session starts and ends on a half hour, so the prices are exact. It reads the
last five months of them.

**How the levels are measured.** Every time is Chicago time and follows daylight saving. The
trading day starts at 5:00 PM, when CME reopens. Previous day is yesterday's day session (8:30 AM
to 4:00 PM; the market is shut from 4:00 to 5:00, so "8:30 to 5:00" is the same thing), Asia is
7:00 to 11:00 PM, London is 1:00 to 4:00 AM. A level counts as taken when a later bar trades
through it. Levels are measured on 1-minute bars, in the app and in the indicator, so they are
the same on any chart timeframe.

**News data requests** run while the app is open, including in the background. News uses three kinds of public pages. Q has separate optional connections.

- Forex Factory's weekly calendar, once an hour; every five minutes while it is missing or still
  last week's.
- The news feeds named above. With the News tab on screen: the wire every minute, the papers
  every two, the Google News pages every three, the world and technology desks every five and
  the sites that publish a few pieces a day every ten (investingLive just after the hour, when its
  feed is new). With the tab not on screen: every 5 to 30 minutes, by the kind of source. From 2
  minutes before a high-impact US release until 20 minutes after it: the wire and the Fed every 30
  seconds, the papers every minute, and the Fed's statement page until it answers when a rate
  decision is out. A statistics bureau's page is asked once a minute, and only while its own
  release is out and no wire has the number.
- Yahoo Finance's chart data. With the tab on screen, or around a high-impact US release: the
  one-minute bars of the contract you picked every minute and the other prices every three;
  otherwise every five. Once an hour the one-minute bars are asked for eight days back. For last week's
  levels and the usual day's range, a month of hourly bars for MES and MNQ every half hour with
  the tab on screen and every two hours without.
- The same source for your own days. When a trading day is over, its one-minute prices are kept in
  your notes file, because the source forgets them within a month. They are the ones News has loaded
  anyway, so an ordinary day asks for nothing more. The first time, and after days with the PC off,
  what is missing is asked for: up to four weeks back, a week at a time, one request at a time, a
  dozen a day at the most. When your own fills do not lie in those prices (the week the contract
  changes over), the contract your file names is asked for. Such a request names a contract and two
  times, and nothing else.

With the market closed, or with the News tab not opened for three days, all of it slows down
until you open the tab: the wire and the prices every 15 to 30 minutes, the rest once an hour. A
source that says no is asked less often. When
nothing answers at all, a few are tried every quarter minute, and the rest follow as soon as one
does. A source that can say "nothing new" is asked just that, and nothing is downloaded twice.

News requests carry an ordinary browser's name and not this app's. They exclude your notes and trades. They carry no account and no
cookies, and nothing they return is kept on disk beyond the last answers and each day's one-minute
prices. If a source does not
answer, the last numbers stay with their age beside them, and the foot of the page says which
source is quiet and why.

**Prices are delayed and unofficial.** They come from a free feed that can lag by ten minutes or
more and can change or stop without notice. They are there for context and for the lean. Your
TradingView chart is the real one: take entries, stops and exact levels from it.

## Backup and import

Gear, then **Backup and import**. Keep a [separate backup of the Lab data](docs/LAB.md#data-and-backup),
recording folder and original linked videos. A journal backup cannot restore those videos.

- **Export backup** writes one `.tnbackup` file containing every note (including Trash), every
  screenshot at full resolution, your arrangement, pins and settings, your trade journal with
  both calendars (Eval and Funded) and which one was showing, the one-minute prices kept of your
  trading days, and what Q remembers: your rules, the whole chat, what you told it at the
  chart, check-ins and lesson notes. Not in it: replay videos, price files you gave Q's lab, and earlier versions of
  notes. A screenshot whose file is gone or damaged is counted, and the rest
  is written. Keep a copy somewhere other than this computer.
- **Import** first shows what the chosen file contains. Then you choose:
  - **Add to my notes** keeps everything you have and adds the backup's notes at the bottom of
    the board. Notes you already have are skipped, also when you only wrote more in them since; if
    the wording differs, the backup's version is added as a separate copy, once. Nothing is
    overwritten. A trade, a day page or an account you have is never added a second time: what
    the backup has besides is filled in where yours is empty, and where the two say different
    things yours stays and the backup's version goes to Trash. What is in your Trash stays there;
    **Bring it back** in the result takes it out.
  - **Replace my notes with this backup** restores exactly what the backup holds. It asks for
    confirmation, and first saves what you have now to an automatic safety backup in the
    `backups` folder inside the notes folder. A quick note you write while it is at work is kept: it
    goes into the notes that are there afterwards.

- **Last copy** is the copy the app makes by itself, once every trading day (one begins at
  5:00 PM Chicago): your notes and journal, Q's memory, check-ins and what you told it at the chart, its AI setting and
  the links to your videos. It is read through before it counts, so a damaged file never takes the
  place of a good copy. The last 7 days and one a week for the 4 weeks before are kept, in
  `library\backups\daily-…`. **Restore…** puts one back, and can be undone. Screenshots are not
  in it: they never change, and one a kept copy still shows is never cleared away. It is on the
  same disk, so it is no replacement for **Export backup**.
- **Copies made by updates** lists the safety copies made the first time a new version starts,
  and puts one back ([Upgrading](#upgrading)).

**If the notes file is missing, empty or damaged** at a start, nothing is opened. One window says
so, with the time of the newest good copy and what is in it; its button puts that copy in place
and starts. The damaged file is kept beside it, in `library\backups\damaged-…`, and nothing is
thrown away.

A `.tnbackup` file is an ordinary zip (`manifest.json`, `data.json`, `attachments/`).

## Where your notes live

`%APPDATA%\Trading Notes\library\`, on a Mac `~/Library/Application Support/Trading Notes/library/`

| Item | Contents |
| --- | --- |
| `notes.db` | Notes, trades, arrangement, pins, settings, and the one-minute prices kept of each trading day (SQLite). A year of those days takes less than a megabyte. |
| `attachments\` | Your screenshots: the original file plus a smaller preview for large ones. |
| `attachments-small\` | Small copies of them, for the cards and tiles that show them small. Made again when missing, so no backup holds them. |
| `note-history.sqlite` | Earlier versions of your notes (up to 60 of each). Not in a `.tnbackup` file. |
| `backups\` | Automatic safety copies: every trading day, before a restore, before a data format upgrade, and the first time a new version starts ([Upgrading](#upgrading)). |
| `errors.log` | What went wrong inside the app lately, for finding out why: the time, the version and the error, nothing you wrote. It is there only once something did, and then Settings opens it (*Error log*). |

Settings shows this folder and can open it. Uninstalling the app does not delete it. The
folder around it, `%APPDATA%\Trading Notes`, also holds Q's stores and `last-run-version.json`,
the version that last ran there.

To keep notes somewhere else, set the environment variable `TRADING_NOTES_DATA_DIR` to a folder
before starting the app.

Screenshots that no note uses any more are kept for 14 days before the app tidies them away,
so an image you cut from one note can still be pasted into another later. One that a kept copy
still shows stays longer, until that copy is gone.

**What "saved" means.** While you type, a note is written about half a second after you pause,
at least every second and a half if you keep typing without a pause, and immediately when you
log it, hide the window or quit. If the app or Windows stops
unexpectedly, the next start opens the note you were writing as it was last saved; at most the
last moment of typing before the stop can be missing. If a save fails (for example the disk is
full), the note stays open with a "Not saved" message and a *Try again* button, and it never
claims to be saved. If you choose Quit while a save is failing, the app asks before closing
instead of dropping the text.

## What has been verified, and what has not

Every push builds the app on a real Windows machine and runs four things there
(`.github/workflows/build.yml`):

| Check | What it covers |
| --- | --- |
| Unit tests | Layout rules (no note is ever lost or overwritten), storage, stale-save rejection, Trash, backup round trip and import validation, search, window placement on made-up monitor arrangements, the spelling checker and autocorrect, and Organize (with a property test over 300 generated notes: no word or picture lost or duplicated, the same words between the same pictures, pictures kept in their order, and organizing twice gives the same note as once). The update's safety copy, on made-up profiles written the way Q 0.8.1 and 0.6.1 leave them: what it holds, byte for byte, with its manifest; every note, journal entry, setting row and Q store unchanged afterwards; the 3 kept, a copy made again for the same update never pushing out its first one, in the order they were made whatever the clock said; a folder over the size limit; a copy that cannot be made, and one a kill cut short; a full disk; a version record that cannot be written; an older version that ran in between, however this one last ended; a restore, its undo, one cut short by a crash, one stopped halfway by a file another program holds (nothing opens until a start has put it back), and one whose tidying is put off; a restore asked for before 0.8.1 ran, not done after it; Q's key file and video links readable by him alone in the copy and after a restore; and trades told to Q kept said only through a run of 0.8.1. |
| Desktop tests | The real app driven through the acceptance checks: writing and autosave, screenshots by paste, drop and file picker, formatting surviving a restart, rearranging, narrow and wide layouts, pins, search, Trash, backup and import, docking, hide and show, drafts surviving hide, quit and a crash, a failed save, an unavailable shortcut, a window left off screen, spelling underlines and suggestions, fixing spelling as you type (its undo by Backspace or Ctrl + Z, and its Settings switch), Organize and its undo (also on a session log and a 2,000-word dump), performance with 300 notes and 80 screenshots, the daily banner (up at 8:30 AM Chicago and not before, across the top of the screen, never focused, closed by its X only and then done for the day, back after a late start and the next morning, the Settings switch), and the update to 0.9.0 (a profile written the way Q 0.8.1 and 0.6.1 leave it, Chromium's own Local Storage and IndexedDB included, started in this version: the copy made before anything writes, every note, trade, Q memory and decision there, no OpenAI use, and Restore from Settings). |
| Native window check | `scripts/windows-native-check.ps1`, with real mouse and keyboard input against a real Chrome window: the notes are always-on-top and stay put; every click on Chrome gives Chrome the keyboard; the notes never take focus back; typing lands in Chrome; the notes stay above a maximized and a fullscreen Chrome; the global shortcut hides and shows the one window, and hiding gives the keyboard back to Chrome; a second launch does not open a second window; Alt+F4 hides to the tray and gives Chrome the keyboard; a click on the tray icon hides and shows the notes; a hotkey held down counts once; the trading hotkeys with real key presses (quick note and risk calculator give the keyboard back to Chrome, also from hidden notes; snapshot and see-through never take it; what was typed is in today's log; the snapshot takes the Chrome window and keeps only its page: the stored picture is shorter than the window by at least the tab strip and toolbar, and its top corners are the page's colour, also with Chrome maximized). A page whose process is ended comes back by itself, docked notes follow the screen to another resolution and back, and when Windows ends the session the app lets it and notes that it was closed properly. It also lists Chrome's child windows, to show where Chrome keeps the page. The daily banner is put up and checked the same way: across the top of the work area, above the notes also after they come forward, not able to take the keyboard when it appears or when it is clicked, and closed by a real click on its X. |
| The setup itself | `tests/install/setup.spec.ts`, with the finished files, used the way you use them: the version released last is installed and takes a note; this one is installed over it while it runs, with words typed a moment before; the note, the folder and the Start menu icon a pin hangs on are the same afterwards, a desktop icon that was deleted stays away, and the safety copy is there. Then the setup with its window, over the running notes: nothing to answer, one *Finish* button, and the notes open. *Start with Windows* is switched on, what Windows was told to start is started, and it is switched off the way Task Manager does it and on again. The portable file opens the same notes, the dictation runs on its own files, and uninstalling takes everything away but the notes, which are there when it is installed again. |

Not verified by automation, so worth a look on your own machine:

- **The tray icon where Windows puts it.** The check sends the app the click the way the taskbar
  sends it, but could not find the icon itself among the hidden icons.
- **More than one monitor, and scaling other than 100%.** The placement rules are unit-tested
  with multi-monitor and scaled arrangements, and the interface was reviewed at 125% and 150%,
  but the CI machine has a single 1920x1080 screen at 100%. To check: move the notes to a
  second monitor, quit, start again (they should reopen there); then unplug that monitor
  (they should move to the main screen).
- **Start with Windows at a real sign-in.** What the setting writes down for Windows is read and
  started the same way, but nobody signed in for it.
- **The daily banner over a real night, on more than one monitor, or at 125% or 150% scaling.**
  When it is due is unit-tested (8:30 AM Chicago to the millisecond, both clock changes, a late
  start, a clock that was changed) and the banner itself is driven in the desktop tests and, with
  real clicks, in the native check, on one screen at 100% (at 125% and 150% the check only reports
  how it looks, with the app told that scaling and not Windows). That it comes up by itself after the
  computer slept through 8:30, and that it picks the screen your pointer is on when there are
  several, were not watched on a real machine.
- **Drawing with a real pen or touch screen.** Pen pressure, the pen's eraser end and touch are
  handled in code; the tests draw with a mouse.
- **See-through notes with *Solid while I use it* switched on.** How Windows reports the pointer
  over the title bar strip and window edges was not exercised automatically. With the switch off
  (the default) this does not come into play.
- **The new pointers at 125% and 150% display scaling on a real screen.** They were checked at
  those scales on Linux, not on Windows hardware.
- **The chart snapshot at 125% or 150% scaling, or on a second monitor.**
  The native check cuts a real Chrome window at 100%; the other cases are unit-tested with the
  window layouts Windows reports for them (at a scale such as 125% or 150% the picture is cut a
  pixel inside the page, as Chrome may round the page's place outwards by that much). To check:
  press Ctrl + Alt + S and look at the picture's top edge for a line of Chrome's toolbar.
- **Installing 1.0.0 over 0.8.1 or 0.9.0.** The setup is tried over the version released last;
  for these two the desktop tests write a profile the way they leave it and start this version on
  it. Under test the app also does not start itself again after **Restore and restart** (the test
  starts it). To check: after installing, **Backup and import** lists the copy
  "0.9.0 → 1.0.0" (or "before 1.0.0 → 1.0.0"), and your notes, trades, Q's memory and decisions are all there.
- **Windows shutting down while you type.** The messages Windows sends then are sent in the native
  check; a real shutdown was not part of it.
- **Your own Tradesyncer exports.** The import was built and checked against one real "Orders
  history" export of four accounts (every price, time and dollar matched by hand) and against
  made-up files in the same layout. If an export ever looks different, the review says which
  columns it could not find and imports nothing. To check: export a day you know well and compare
  each account's total in the review with Tradesyncer's.
- **Reading your own chart screenshots.** Checked on one real TradingView screenshot of yours
  (every trade of that day on its candles) and on made-up charts in many themes, fonts and sizes.
  It only draws when it is sure; otherwise it says why and you set the scales by hand.
- **Money figures on Windows.** They are set in Windows' own font for plain zeros; the tests run
  on Linux, where the app's own font stands in.
- **The News tab on a real connection.** Its rules are unit-tested on made-up data (Chicago time
  through both clock changes, the 5:00 PM roll, each level against the bars in its window, no
  level using a bar from the future, the calendar, the headline ranking, the lean, pacing and
  backing off when a source says no, the background refresh and its faster pace around a release,
  reading a rate decision from a statement), and the desktop tests drive the tab with stand-in
  sources through the same request code the app uses. The session rules were also checked against
  real 1-minute ES bars, the decision reader against five real Fed statements, and the whole page
  was run against the live sources. If a tile stays empty on your computer, the foot of the page
  says why.
- **The breakdown under the chart.** Its rules are unit-tested on made-up bars (each sweep, the
  week, the openings, the range, MES against MNQ) and it was run against the live feed for both
  contracts. It reads the same free, delayed bars as the rest of the tab, so use it for what
  happened and where to look, and take the exact price from your own chart.
- **The TradingView indicator.** It runs on your own MES chart, where the previous-day low and
  the Asia high and low sat on the right candles. The previous-day high and London's two lines
  were not on screen that evening, so compare those with the lines you draw by hand on a day you
  know. The newest change (the names to the right of the newest candle, and on opposite sides
  for close lines) was proofread against TradingView's manual but has not been run there. If Pine
  Editor shows an error when you paste it, the red line of text is all that is needed to fix it.
- **The Key Levels indicator.** It has not been run in TradingView: nothing outside TradingView
  compiles Pine. What it works out was checked here another way. Its own code, turned into
  JavaScript statement for statement, was run on made-up half-hour bars and on real MES and MNQ
  half-hour bars, and at every moment tried (552 on each contract, twelve trading days) what it
  drew was the same as a separate search through the same bars for each session, week and month.
  Last week's high, Monday's London high, Friday's New York high, the previous day's low and the
  weekend gap also came out at the prices the app's own breakdown gave from other bars. That
  checks the levels, the dates and which ones are taken; it cannot check that Pine Editor accepts
  every line, or how the lines and boxes look on your chart. If Pine Editor shows an error when
  you paste it, the red line of text is all that is needed to fix it.
- **Your own session times.** Asia (7:00 to 11:00 PM) and the previous day (the day session
  rather than the whole day) are defaults; London (1:00 to 4:00 AM) matched your own chart. The
  indicator's settings change all three; the app follows the defaults.
- **The prop flat-by time.** 3:45 PM Chicago is what the page reminds you of, for prop accounts
  that must be flat by then. Check it against your own plan's rules.

Known limitations: the app is not code-signed (SmartScreen asks once); search does not read
text inside screenshots; the journal reads Tradesyncer's "Orders history" export (other
platforms' files are not read yet); a chart is read from its price and time labels, so a
screenshot without them (cut off, or a chart of days rather than hours) is set by hand; the preferences, replay videos and Lab files of one computer do not go to the other (see Two computers); the News tab's prices are delayed and come from a free, unofficial feed, and its calendar shows what is expected and what came before, not the number as it comes out. The
spelling checker knows US English (and accepts the common British spellings), and Organize tells
what a sentence is about from the words in it, so now and then it may leave a stray where it was
or move one you would have kept (one Ctrl + Z undoes it all).

## Development

```bash
npm ci
```

One package is held back on purpose, `prosemirror-view` at 1.42.9 (`overrides` in `package.json`):
from 1.43.0 on, text dragged to the empty last line of a note is not dropped there. Raise it only
when `tests/e2e/entryTimes.spec.ts` passes with the newer one.

For local microphone testing on Windows x64, run `npm run prebuild` once before
`npm run dev`. Windows production builds run this step automatically. See the
[Q development notes](docs/Q.md#development) for prerequisites and setup checks.

| Command | What it does |
| --- | --- |
| `npm run dev` | Run the app with live reload. Uses a separate "Trading Notes (dev)" data folder. |
| `npm run typecheck` | Type-check main process, window and tests, and name any promise nobody waits for. |
| `npm test` | Unit tests: layout rules, storage, backup, search, window placement, spelling and Organize. The ones that hold the app to a time run by themselves, after the others. |
| `npm run build` | Production build into `out/`. |
| `npm run test:e2e` | Build, then drive the real app through the acceptance checks (Playwright). On Linux run it under `xvfb-run -a --server-args="-screen 0 1920x1080x24"`: some checks need a full-size screen. One worker for each screen: two on the same one take the keyboard from each other, so to run parts side by side (`--shard=1/2`, `--shard=2/2`) give each its own `xvfb-run`. |
| `npm run package:win` | Build the Windows installer and portable app into `release/`. |
| `npm run icons` | Regenerate the icons from the SVG in `scripts/make-icons.cjs`. |
| `pwsh scripts/windows-native-check.ps1` | On Windows, after packaging: verify always-on-top, focus and shortcut behaviour against a real Chrome window. |
| `npx playwright test -c playwright.install.config.ts` | On a Windows PC without Trading Notes, after packaging and with the setup released last in `last-release/`: install, update, start with Windows, the portable file and uninstalling, for real. It refuses to run where the app or its notes are. |

Three unit tests read real files and run only where those are, since they are never committed: an
orders export, a day's write-up with its trades, and a chart screenshot. Before a version goes out:

```bash
IMPORT_REAL=<orders.csv> DAY_REAL=<folder> CHART_REAL=<chart.png> npx vitest run -t "real" tests/unit/trades
```

Layout of the source:

| Path | Role |
| --- | --- |
| `src/shared/` | Pure logic used everywhere: data model, board layout rules, click and drag targeting, content sanitising, search, window placement, the spelling checker (`spelling.ts`, `dictionary.ts`, `tradingTerms.ts`, `wordFixes.ts`, `autocorrect.ts`) and Organize (`organize.ts`). |
| `src/shared/words/` | The spelling word lists: the English one (`en-US.txt`), generated by `scripts/make-wordlist.mjs` (see *Credits*), and the trading vocabulary (`trading-en.txt`). |
| `src/main/` | Electron main process: the window, tray, global shortcut, startup entry, IPC handlers. |
| `src/main/store/` | Persistence: SQLite (Electron's built-in `node:sqlite`), managed image files, backup and import. No Electron imports, so it is unit-tested directly. |
| `src/preload/` | The only bridge to the window (`window.tn`). The page has no Node or file access. |
| `src/renderer/` | The React interface: board, editor (Tiptap), find and pins, settings, backup, trash. |
| `tests/unit/`, `tests/e2e/`, `tests/install/` | Unit tests, desktop tests, and the check of the finished setup. |

The stack is Electron, React, TypeScript, Tiptap (free extensions only), dnd-kit and SQLite.
Every dependency is bundled at build time except one: [koffi](https://koffi.dev/), which lets
the app ask Windows which window has the keyboard and give it back to that window, and where
the web page sits inside the Chrome window for a snapshot (Electron cannot do any of these).
It is shipped as its prebuilt Windows module, so nothing needs compiling. If it ever fails to
load, the notes still let go of the keyboard in a way that hands it to the app below them, and
a snapshot keeps the whole Chrome window.

**Growing into a trading journal.** A note has a `kind` (only `note` today) and a free-form
`extra` field, and the database has a schema version with a migration list
(`src/main/store/db.ts`). Trade fields can be added as a new kind plus a migration without
touching how notes are stored, arranged, pinned or searched.

## Credits

The spelling checker's word list is SCOWL (Spell Checker Oriented Word Lists) by Kevin Atkinson
and its contributors, as packaged in [wordlist-english](https://github.com/jacksonrayhamilton/wordlist-english)
1.2.1 by Jackson Ray Hamilton (MIT): levels 10 to 60 of its English and American lists, in
`src/shared/words/en-US.txt`, generated with `scripts/make-wordlist.mjs`. SCOWL's copyright and
permission notices, and wordlist-english's licence, are in `resources/licenses/wordlist-english.txt`,
which ships with the app. The trading vocabulary (`src/shared/words/trading-en.txt`) was compiled
for Trading Notes; it is not taken from a published list.
