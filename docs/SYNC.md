# Sync: two computers that always hold the same notes

Losing or garbling a word is the worst thing that can happen here; being a minute late is nothing. When in doubt both versions are kept.

## How it works

No server, no account of ours, nothing paid: a **cloud folder both computers already have** (OneDrive, iCloud Drive, Google Drive, Dropbox, or any folder he picks). The app only reads and writes files there; the cloud's own program carries them. notes.db itself never goes into that folder.

In the folder: `Trading Notes Sync/`
- `Read me.txt` (one paragraph: what this is, leave it alone)
- `computers/<device id>/state-<counter, 10 digits>.tnsync`: everything that computer has, whole: gzip JSON with a format number, a checksum of the content and the list of pictures it needs. **Once under its name, a state never changes.** A computer writes only in its own folder, so the cloud never sees two writers of one file. It keeps its newest 3: the next one is written over the oldest, which then gets the new name (one that cannot be opened or renamed just now is left alone, and the next is a file of its own). (What is deleted lies in OneDrive's own bin for a month and takes room, 90 MB for a day of writing and twice that with both open; of a file that changes it keeps the last 25 at most.)
- `pictures/<sha256>`: a picture (or its small preview), written once, named by its content.

**Items.** What is kept the same, each on its own (key = `kind/id`): `note/<id>`, `entry/<id>` (trades, missed setups, day pages, the box's draft excluded), `config/all` (journal setup: accounts, both calendars), `board/all` (arrangement: rows of note ids), `pins/all`, `page/<key>` (Q's memory, check-ins, lessons, and the day rows of its chat and of what he told it), `candles/<day>|<symbol>` (finished trading days only).
**Not synced** (each computer's own, and the panel says so): window size, colours, hotkeys and all other preferences, unsent drafts, earlier versions of notes, videos, Lab files, whatever a page key keeps only for this window.

**Versions.** For each item a computer keeps, in a file of its own beside notes.db (`library/sync.db`, NOT in notes.db and NOT in the daily copies): `v` (unique name of this version), `h` (hash of what it says, canonical JSON without revision / updatedAt / collapsed), `at`, `seen` (names of the versions it was made from, at most 200), and `bases` (with its value, for each other computer, the newest version it knows that one has had too, and the last one of its own that may be there; they go along in the state). A name is `<run>.<n>`, a new run at each start: a later one of a run was made from the earlier ones, so `seen` holds only the last of each run.
Before every round the computer compares its library with that record: an item whose hash is new gets a new version, `seen` gains the old name. An item that vanished becomes "deleted for good" (`value: null`, `binned: true` if it was in Trash at the time).
Against the other computer's newest whole state, item by item:
- same `h` → the same; each keeps its own `v` with the union of `seen` (under the other's name nobody would know what came before it here, and it could come back). Two put together always get a new name, also when the outcome is what one of them said.
- ours is in their `seen`, theirs not in ours → take theirs. The other way round → keep ours. Each in the other's → the greater `v`.
- neither → **clash**: both changed it. Merge (below); the result is a new version whose `seen` has both. Merges are symmetrical: both computers, each on its own, must come to the same words.
- unknown here → it comes in. We have it and they never heard of it → they get it from our next state.
- `value: null`: unchanged here since → in Trash here, or `binned` → deleted for good here too; live here and not `binned` → **moved to Trash, never deleted**. Changed here since → ours stays and lives on.

**Clashes**
- Note: three-way by blocks (`base`, here, theirs): what only one side changed is taken, and where both changed the same place both stand, the older first. No base known → what both have once, what one has besides stays in its place (two histories of one restored backup must give the longer one, not doubles). Title: the changed one, else the later. Tags: union. No second "copy" notes.
- Trade / day page: three-way by field. His own words of both stand, the older first (`bothWords`; a lesson is one line, joined with " · "). Of any other field both changed the later one counts, and the other version goes to Trash as it was (a deterministic id).
- One in Trash on one side only: words written since on the other bring it back. No base known and nothing more said on the other side → it stays in Trash.
- "Says no more than the other" (`shared/sync/holds.ts`, `onlyLonger`) goes by whole words and numbers: `3` is not the beginning of `30`.
- Setup: three-way, lists by id. An account both made on their own (`sameAccounts`) is one: the smaller id stays, and the trades, groups and views here are renamed (kept in sync.db as `accounts`). The setup goes in before the trades, and they wait while it waits. Tags: all of both. Board: the later arrangement, rows it lacks after the neighbour they had. Pins: three-way set. Candles: the fuller day.
- Q's memory, check-ins, lessons: only one side changed → that one, whole (a rule he removed stays removed). Both changed → the computer with the smaller device id merges with the app's own additive merge (`takePageStore`), the other waits for the result. Look at which page keys change by themselves (stamps, "seen" marks) and leave those out: two idle computers must not talk to each other for ever.

**The same thing made twice**: today's session log is made by each computer on its own. From now on its id comes from its day (`session-log-<day>`, next free number when that one is in Trash), so both make the same note. Logs of one day that already have different ids, day pages of one day, and one trade imported from the same file on both: the smaller id stays, the writing of both goes into it, the other goes to Trash (an empty one just goes). Use what the app has (`shared/trades/together.ts`, `insertImportedEntry`, `settleDoubled`).

Undo of an import (Ctrl+Z) finds such a trade by its orders when it now has the other's id (`takeInJournal`).

**A round** (`tick`): look → take → send. Every 10 s while linked, when the window is shown, and at quit (at most 1.5 s: quitting must never hang; what was not sent goes at the next start). Sends wait for 8 s of quiet, 45 s at most. Idle computers send nothing.
- Take: first the window stores what he is typing (`requestFlush`). He is typing, dragging, in a dialog or in the very note that would change → that item waits for the next round. All database changes in ONE transaction, then notes.db is committed, and only then sync.db: after a crash in between, the comparison above sees "same h" and nothing is wrong.
- An item whose pictures are not all here yet waits, at most 2 minutes; then it comes in with the picture marked missing and it is mended when it arrives. A picture the cloud is slow with is set aside for 5 minutes: it holds up nothing else. A damaged one is named in the state (`bad`), and the computer that has it whole writes it again, once for each that asks: one that nobody has whole is no reason to write for ever. One whose record is gone here while something shows it comes out of the folder like one that is late. Board and pins only when no note is waiting.
- Before the first merge into a computer that is not empty, and before anything that would move more than 20 live notes or trades to Trash: a whole safety backup in `library/backups/before-sync-<time>` with the app's own `exportBackup`. Made only once the window lets something in, once for what is coming; the first and the newest 2 are kept.
- A note that is overwritten leaves its earlier version in the history, as a save does.
- Reading failed (no internet, and the other's file is only a name here): what he wrote is sent into the folder all the same.
- Opening the panel starts a round that sends at once: he looks because he is about to shut the lid.

**The cloud folder is somebody else's.** Only async calls, each with a time limit (opening an "online-only" file downloads it): the app never freezes. Half-arrived, damaged, foreign, renamed ("state-… (1)", "conflicted copy") and newer-format files are left alone and looked at again; `.name.icloud` placeholders: ask macOS for them (`brctl download`). Files arrive late and in any order. Folder gone, disk full, cloud off, file held (EBUSY/EPERM on Windows): say it in the panel, keep working, try again. Write to a temporary name in the same folder, then rename. On Windows our folder is marked "Always keep on this device" (`attrib +P`), so OneDrive brings the files by itself, without a message from Windows for each.
- Our own device folder holding a state we did not write (a copied or restored profile): take a new device id.
- notes.db was damaged and the app put an older copy in its place (`store/recover.ts` leaves `sync-put-back`): that is no change of his. What the other computer has since comes back in, nothing here goes over it.
- sync.db damaged: `sync-place.json` beside it says which folder, and the record is begun anew.
- Stop: an empty `stopped` in its own folder tells the others; turning it on takes it away. Two folders that hold his notes: per computer only its newest place is offered.
- This computer's clock put right: times ahead of it are brought back to now.
- He puts an older backup or daily copy back: that is a change like any other. It goes over, and what it lacks lands in Trash on the other computer.
- A state in a newer format → "Update Trading Notes on this computer."

## In the window

`src/renderer/src/state/sync.ts` answers the main process (`src/main/syncHost.ts`).
- **Before**: "may something come in?" No, while he typed in the last 3 s, composes, drags, records, or has a backup (being made, or looked into), an import or a dialog open. Otherwise everything typed is stored first, and the answer names what has to wait: a note under the drawing sheet, the trade whose box he is in, a trade that could not be stored, the setup while its sheet is open. The day's own boxes take words in with the caret in them, once no key was pressed for 20 s.
- **After**: only the notes that came in are read again. The card at the top of what he sees stays there; tab, menu, page and scroll place stay. An open note changes block by block (`editor/inPlace.ts`): the caret stays in its words, and Ctrl+Z only takes back what is his. An empty line he has clicked (`editor/freeLine.ts`) is in no stored note: it stays above the same picture. When there are words now on an empty line of the note he stands on, he gets one under it. What he reads stays at its height, by its place in the note. An open note that went to Trash on the other closes, and a line at the bottom says so with **Bring it back**.
- **The panel** (`components/syncWords.ts`): "Same as" only once every other computer has taken in what is here. Otherwise it says which it is: looking, waiting for a pause, about to go, waiting for the other to open, or stopped there. While it is open and nothing is on, it looks for the folders again every 3 seconds: the Mac may still be asking him whether the app may use the folder (the call hangs until he answers, so it says "Looking", not "Install OneDrive"), and the other computer's notes may still be on their way. When he said no there (`EPERM` on a Mac: `not-allowed`), it says where to change that. Pictures that are missing are "still on their way" (also in the box where one belongs, in a note or on a trade) until none of them has come for an hour; that is kept over a restart, and one that is lost by then is not waited for again because another one is late. A cloud program that is paused, full or signed out gives no error, so only time tells: after a day the panel says as of when it is the same, or since when nothing was taken in there, and where to look.
- **Both at once**: a save that finds the note or trade changed is put together with it (`state/merging.ts`, `state/together.ts`), never written over it.
- **Q's memory** is the window's: `replacePageStore` (state/pageStore.ts) takes the other computer's whole, also what was removed there; `takePageStore('merge')` adds. A chat that shows is never swapped for another.
- **Pictures** that were missing are asked for again after everything that comes in (`lib/latePictures.ts`).
