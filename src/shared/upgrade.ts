/**
 * The safety copy made when a new version of Trading Notes first starts, and the way back to it:
 * what the main process tells the window (Settings → Backup and import), and the words both use.
 *
 * The copy itself is made and restored in the main process (src/main/store/upgradeCopy.ts), before
 * the notes database is opened and before the window loads, so nothing can write in between.
 */

import { ctClockLabel, ctParts, daysBetween, whenLabel } from './bias/clock'

/** The things of his a copy holds, each by the place it has in the profile folder (upgradeCopy.ts ITEMS). */
export const COPY_ITEM_IDS = ['notes', 'localStorage', 'indexedDB', 'provider', 'videoLinks', 'replayFolder'] as const

export type CopyItemId = (typeof COPY_ITEM_IDS)[number]

/**
 * What each item is, in his words as they read inside a sentence ("Holds: your notes, …"), and the
 * name it has on disk (said with it, so the folder can be read by hand).
 */
export const COPY_ITEM_LABELS: Record<CopyItemId, { label: string; name: string }> = {
  notes: { label: 'your notes, trade journal and settings', name: 'library\\notes.db' },
  localStorage: { label: 'Q’s memory and check-ins, your drafts and window choices', name: 'Local Storage' },
  indexedDB: { label: 'what you told Q at the chart, chart frames and saved prices', name: 'IndexedDB' },
  provider: { label: 'Q’s AI setting', name: 'q-provider.json' },
  videoLinks: { label: 'the links to your trade videos', name: 'trade-videos.sqlite' },
  replayFolder: { label: 'where your replays are kept', name: 'q-replay-location.json' }
}

/** A label at the start of a line: "Your notes, …". */
export const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** Several items in one sentence: "Q’s AI setting; the links to your trade videos". */
export const labelsOf = (ids: readonly CopyItemId[]): string => ids.map((id) => COPY_ITEM_LABELS[id].label).join('; ')

/**
 * copied   in the copy, every file with its size and SHA-256
 * skipped  left where it is and not copied: a folder over the size limit for a copy made at
 *          start-up, or (in a copy made before a restore) a thing that restore did not replace
 * absent   the profile had none (a 0.6.x profile has no Q stores, for example)
 */
export type CopyItemState = 'copied' | 'skipped' | 'absent'

export interface UpgradeCopyItem {
  id: CopyItemId
  state: CopyItemState
  /** Bytes on disk: copied, or found and left in place. */
  bytes: number
  files: number
  /** Why it was skipped, in plain words. */
  note: string | null
}

/**
 * upgrade         made the first time a version started on a profile another version last ran
 * before-restore  what was there just before a restore put a copy back, so the restore can be undone
 * daily           made once every trading day, by itself (src/main/store/dailyCopy.ts)
 */
export type CopyKind = 'upgrade' | 'before-restore' | 'daily'

/**
 * Why an update's copy was made:
 *   first     the first time this version started on the profile
 *   returned  this version started again after another version (an older one, which writes no
 *             version down) used the notes: he went back to 0.8.1, then forward again
 *   late      at a later start of this version: an earlier one could not make the copy and he
 *             started without it, so it holds what this version changed since too
 */
export type CopyOccasion = 'first' | 'returned' | 'late'

export interface UpgradeCopy {
  /** The folder's name in the backups folder, which is also how it is asked for: "upgrade-0.8.1-to-0.9.0-2026-12-15_093012". */
  name: string
  kind: CopyKind
  /** An update's copy: why it was made. Null for a copy made before a restore. */
  occasion: CopyOccasion | null
  /** The version that ran before; null when it was not recorded (0.8.1, 0.6.x and older recorded none). */
  from: string | null
  to: string
  createdAt: number
  /** Bytes copied, in all. */
  bytes: number
  items: UpgradeCopyItem[]
  /** His screenshots: never changed by an update, so they stay where they are; counted here. */
  pictures: { files: number; bytes: number }
  /** His replay videos: listed in the manifest by name and size, never copied. */
  recordings: { files: number; bytes: number }
  /** A daily copy: what its notes hold. */
  counts: CopyCounts | null
}

/** What came of the daily copy: none was due, it was made, or why it could not be. */
export type DailyState = { state: 'none' } | { state: 'made' } | { state: 'failed'; error: string }

/** Live notes, and entries that are neither a day page nor an unsent draft. */
export interface CopyCounts {
  notes: number
  trades: number
}

/** The notes file as a start finds it, when it is not as it should be: gone, with nothing in it, or not readable. */
export type NotesDamage = 'missing' | 'empty' | 'damaged'

/**
 * What happened to the upgrade copy at this start. `skipped`: folders over the size limit, left in
 * place and not copied. `from` is null when the version before was not recorded: 0.8.1 and 0.6.x
 * recorded none, and an older version that ran after this one (he went back to 0.8.1, then
 * forward again) leaves only its changes behind.
 */
export type CopyAtStart =
  | { state: 'none' }
  | { state: 'made'; name: string; from: string | null; to: string; occasion: CopyOccasion; skipped: CopyItemId[] }
  | { state: 'failed'; from: string | null; to: string; error: string }

/**
 * An OpenAI engine an earlier version saved, still in q-provider.json and never used while the
 * developer setting is off: 'setting-and-key' (OpenAI chosen, with its key), 'setting' (chosen,
 * no key), 'key' (another engine chosen since, the key still in the file).
 */
export type CloudKept = 'setting' | 'setting-and-key' | 'key'

/** What came of a restore asked for in the last run (it is done at the next start, before anything opens). */
export type RestoreReport =
  | {
      ok: true
      name: string
      /** The copy of what was there just before, so the restore can be undone. */
      safety: string
      /** Things the restored copy did not hold (too big to copy then): what is here now was kept. */
      kept: CopyItemId[]
      /** Pictures the restored notes use whose files were deleted for good after the copy was made. */
      missingPictures: number
    }
  | { ok: false; name: string; error: string }

export interface UpgradeStatus {
  version: string
  /** Newest first. */
  copies: UpgradeCopy[]
  atStart: CopyAtStart
  restore: RestoreReport | null
  /**
   * An engine saved as OpenAI by an earlier version (0.8.1) is still in q-provider.json, with its
   * key when it had one, and stays unused: this app has no OpenAI path (src/shared/qAi.ts). Null
   * when there is none, or in a developer's `npm run dev` with TRADING_NOTES_Q_OPENAI=1.
   */
  cloudKept: CloudKept | null
  /**
   * Trades he only told Q that an older version saved without their said-only mark (0.8.1 knows
   * no such mark), marked said only again at this start (store/db.ts `restoreSaidMarks`).
   */
  remarked: number
  /**
   * At the first start with the rule that a trade he typed is said only until a file confirms it
   * (math.ts `isSaidOnly`): how many trades he typed with no file behind them then (store/db.ts
   * `noticeTypedSaid`), said once (`typedSaidLine`). 0 at every other start.
   */
  typedSaid: number
  /** Copies of a trade of a file that the journal held twice, moved to Trash at this start (store/db.ts `settleDoubled`), said once (`doubledLine`). */
  doubled: number
  /** What came of today's copy; an earlier failure is gone once one is made. */
  daily: DailyState
  /**
   * The slips autocorrect always fixes (teh, didnt) that an earlier version had learned as his
   * words, taken out of his dictionary at this start (store/library.ts `forgetListedSlips`), said
   * once (`forgottenWordsLine`). Empty at every other start.
   */
  forgottenWords: string[]
}

export type UpgradeResult = { ok: true } | { ok: false; error: string }

export const UPGRADE_CHANNEL = {
  status: 'tn:upgrade:status',
  /** Restore a copy: the app checks it, writes down the request and restarts to do it. */
  restore: 'tn:upgrade:restore',
  /** Show a copy's folder in Explorer. */
  reveal: 'tn:upgrade:reveal'
} as const

export interface UpgradeApi {
  status(): Promise<UpgradeStatus>
  restore(name: string): Promise<UpgradeResult>
  reveal(name: string): Promise<void>
}

/**
 * "0.8.1 → 0.9.0"; "before 0.9.0 → 0.9.0" when the version before was not recorded; "another
 * version → 0.9.0" when 0.9.0 started again after an older one used the notes; "an earlier 1.0.0 →
 * 1.0.0" from one build of a version to the next; and "(made after 0.9.0 had run)" on a copy an
 * earlier start could not make.
 */
export function copyTitle(copy: Pick<UpgradeCopy, 'kind' | 'from' | 'to'> & { occasion?: CopyOccasion | null }): string {
  if (copy.kind === 'before-restore') return 'Before a restore'
  if (copy.kind === 'daily') return 'Daily copy'
  if (copy.occasion === 'returned') return `another version → ${copy.to}`
  const title = `${copy.from === copy.to ? `an earlier ${copy.to}` : (copy.from ?? `before ${copy.to}`)} → ${copy.to}`
  return copy.occasion === 'late' ? `${title} (made after ${copy.to} had run)` : title
}

/** A folder's name with what it holds: "the IndexedDB folder (what you told Q at the chart, chart frames and saved prices)". */
const folderOf = (id: CopyItemId): string => `the ${COPY_ITEM_LABELS[id].name} folder (${COPY_ITEM_LABELS[id].label})`

/** What a copy made at this start is, in one sentence, by why it was made. */
function madeLine(atStart: Extract<CopyAtStart, { state: 'made' }>): string {
  if (atStart.occasion === 'returned') {
    return `Another version of Trading Notes used your notes since ${atStart.to} last ran, so before starting, Trading Notes made a fresh safety copy of your notes, journal and Q data.`
  }
  if (atStart.occasion === 'late') {
    return `Trading Notes made the safety copy it could not make before ${atStart.to} first ran. It also holds what ${atStart.to} changed since then.`
  }
  return `Before starting ${atStart.to}, Trading Notes made a safety copy of your notes, journal and Q data.`
}

/**
 * The quiet line once the window has loaded, when this start made the update's copy or could not:
 * "Before starting 0.9.0, Trading Notes made a safety copy of your notes, journal and Q data." A
 * folder left out for its size is said there too. Null when no new version started.
 */
export function startNotice(atStart: CopyAtStart): { text: string; error: boolean } | null {
  if (atStart.state === 'made') {
    const left = atStart.skipped.map(folderOf)
    const note =
      left.length === 0
        ? ''
        : ` Not in it, because it was too big to copy at start-up: ${left.join(' and ')}. ${left.length === 1 ? 'It stays' : 'They stay'} where ${left.length === 1 ? 'it is' : 'they are'}, unchanged.`
    return { text: `${madeLine(atStart)}${note}`, error: false }
  }
  if (atStart.state === 'failed') return { text: `The safety copy before ${atStart.to} could not be made: ${atStart.error} It is tried again at the next start.`, error: true }
  return null
}

/**
 * What Restore… says before he confirms (`date` as the window shows it): what goes back, what the
 * copy had none of (the ones made since are set aside too, since a restore puts the profile back
 * as it was), and that what is here now is copied aside first.
 */
export function restoreWarning(copy: Pick<UpgradeCopy, 'items'>, date: string): string {
  const back = copy.items.filter((item) => item.state === 'copied').map((item) => item.id)
  const none = copy.items.filter((item) => item.state === 'absent').map((item) => item.id)
  const one = back.length === 1
  return [
    back.length > 0
      ? `Restoring puts back ${labelsOf(back)} exactly as ${one ? 'it was' : 'they were'} on ${date}. What you wrote in ${one ? 'it' : 'them'} since then is replaced.`
      : `Restoring puts the profile back as it was on ${date}.`,
    none.length > 0 ? `This copy has none of these, so any you have now are set aside too: ${labelsOf(none)}.` : null,
    'What is here now is copied aside first, so the restore can be undone. Trading Notes restarts to do it.'
  ]
    .filter((part): part is string => part !== null)
    .join(' ')
}

/**
 * Once, after a start that put the said-only mark back on trades an older version had saved
 * without it: "2 trades you only told Q were saved by an older version …".
 */
export function remarkedLine(count: number): string {
  const one = count === 1
  return `${one ? 'A trade' : `${count} trades`} you only told Q ${one ? 'was' : 'were'} saved by an older version of Trading Notes without the “said only” mark. ${one ? 'It is' : 'They are'} said only again: in no figure until your file confirms ${one ? 'it' : 'them'}.`
}

/**
 * Once, at the first start with the rule that only a broker or copier import makes a trade, when
 * he has trades from his own words that no file confirmed: "12 trades from your own words have no
 * copier file behind them, so they now count as said only. Only trades from a copier file count:
 * import your files and they count." From his words, not "typed": a trade he told Q in 0.8.1 kept
 * no mark of it. What counts is the files' trades: an import fills a trade of his that fits one,
 * and brings the rest (a run's trades, a day whose file came in before he typed) as trades of
 * their own. Always with the number: a count carries its n.
 */
export function typedSaidLine(count: number): string {
  const one = count === 1
  return `${count} ${one ? 'trade' : 'trades'} from your own words ${one ? 'has' : 'have'} no copier file behind ${one ? 'it' : 'them'}, so ${one ? 'it now counts' : 'they now count'} as said only. Only trades from a copier file count: import your files and they count.`
}

/** Once, when slips an earlier version learned were taken out of his dictionary: "Took didnt, teh and im out of your dictionary, so they are fixed again." */
export function forgottenWordsLine(words: readonly string[]): string {
  const shown = words.length > 4 ? [...words.slice(0, 3), `${words.length - 3} more`] : [...words]
  const list = shown.length === 1 ? shown[0]! : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]!}`
  return `Took ${list} out of your dictionary, so ${words.length === 1 ? 'it is' : 'they are'} fixed again.`
}

/**
 * Once, at a start that found trades of a file in the journal twice (an older version let a trade
 * back from Trash after the same file had brought it again): his totals went down, and why.
 */
export function doubledLine(count: number): string {
  return count === 1
    ? '1 trade was in your journal twice, so its money counted twice. The extra copy is in Trash now.'
    : `${count} trades were in your journal twice, so their money counted twice. The extra copies are in Trash now.`
}

/**
 * What the app says before anything opens when a restore stopped halfway and could not be put
 * back yet (index.ts): it opens nothing until a start has put everything back.
 */
export const HALFWAY_TEXT = {
  message: 'Trading Notes could not finish putting a copy back.',
  detail:
    'Part of your notes folder is the copy and part is still yours, so Trading Notes does not open it: that way nothing you write can be lost. Another program is probably still reading a file there (a virus scan, for example). Try again in a moment: Trading Notes starts again and first puts everything back as it was. If this keeps happening, restart the computer, then start Trading Notes.'
} as const

const some = (count: number, one: string): string => `${count.toLocaleString('en-US')} ${one}${count === 1 ? '' : 's'}`
/** "61 notes, 214 trades" */
export const countsLine = (counts: CopyCounts): string => `${some(counts.notes, 'note')}, ${some(counts.trades, 'trade')}`

/** When a copy was made, as he says it: "today 8:02 AM", "yesterday 5:01 PM", "Fri 8:02 AM", "Dec 1, 8:02 AM". Chicago's clock. */
export function copyWhen(ms: number, now: number): string {
  const days = daysBetween(ctParts(ms).day, ctParts(now).day)
  return days === 0 ? `today ${ctClockLabel(ms)}` : days === 1 ? `yesterday ${ctClockLabel(ms)}` : whenLabel(ms, now)
}

/**
 * What the app says before anything opens when the notes file is missing, empty or damaged
 * (index.ts, store/recover.ts): what there is to go on with, and one button that does it.
 */
export function recoverText(found: { damage: NotesDamage; copyAt: number | null; counts: CopyCounts; since: CopyCounts }, now: number): { message: string; detail: string; button: string } {
  const { damage, copyAt, counts, since } = found
  const nothing = counts.notes + counts.trades === 0
  const later = [since.notes > 0 ? some(since.notes, 'note') : '', since.trades > 0 ? some(since.trades, 'trade') : ''].filter(Boolean).join(' and ')
  const kept = damage === 'damaged' ? 'The damaged file is kept beside your copies.' : null
  const lines =
    copyAt !== null
      ? [`Newest good copy: ${copyWhen(copyAt, now)}. With it you have ${countsLine(counts)}.`, later ? `That includes ${later} you wrote after it, which can still be read.` : null, kept]
      : [`There is no copy of it.${nothing ? ' Nothing in it can be read.' : ` What can still be read: ${countsLine(counts)}.`}`, kept]
  return {
    message: `Your notes file is ${damage}.`,
    detail: lines.filter(Boolean).join('\n'),
    button: copyAt !== null ? 'Use this copy' : nothing ? 'Start with no notes' : 'Use what can be read'
  }
}

/** The one line in Settings about an OpenAI engine or key an earlier version saved: kept, never used. */
export function cloudKeptLine(kept: CloudKept): string {
  if (kept === 'setting-and-key') return 'The OpenAI setting and key saved by an earlier version are kept on this computer and not used: Q runs without them.'
  if (kept === 'setting') return 'The OpenAI setting saved by an earlier version is kept on this computer and not used: Q runs without it.'
  return 'The OpenAI key saved earlier is kept on this computer and not used: Q runs without it.'
}

declare global {
  interface Window {
    tnUpgrade: UpgradeApi
  }
}
