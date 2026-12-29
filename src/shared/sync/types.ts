/**
 * Keeping his computers the same, through a cloud folder both can see (OneDrive, iCloud Drive…).
 * What the parts of it say to each other. How it works: docs/SYNC.md.
 */
import type { PageStore } from '../pageStore'
import type { BoardLayout, Note } from '../types'

/** One thing that is kept the same on its own. */
export type ItemKind = 'note' | 'entry' | 'config' | 'board' | 'pins' | 'page' | 'candles'
/** `kind/id`; the setup, the arrangement and the pins have the id `all`. */
export type ItemKey = `${ItemKind}/${string}`

/** What tells one version of an item from another. */
export interface VersionMark {
  /** Its own name: two different moments never share one. */
  v: string
  /** Of what it says: two computers that say the same have the same. */
  h: string
  /** When it was changed, by the clock of the computer it was changed on. */
  at: number
  /** The versions it was made from, the newest last: a computer that still has one of these takes this one. */
  seen: string[]
}

export interface ItemVersion extends VersionMark {
  /** Null: deleted for good. */
  value: unknown
  /** Deleted for good while it was in Trash, so it is meant. */
  binned?: true
}

/** What to do with an item that both computers have (sync/decide.ts). */
export type Verdict = 'same' | 'take' | 'keep' | 'clash'

/** Both changed it. `base`: the newest version both have had, when it is known. */
export interface Sides<T> {
  base: T | null
  here: T
  hereAt: number
  theirs: T
  theirsAt: number
}

/** `spare`: a version that says something `value` does not. It is kept in Trash, so nothing he wrote is lost. */
export interface Merged<T> {
  value: T
  spare?: T
}

/** A cloud folder found on this computer. */
export interface SyncPlace {
  id: string
  /** "OneDrive", "iCloud Drive"… as he knows it. */
  name: string
  path: string
  /** The other computer whose notes are in it already: "PC", "Mac". */
  holds: string | null
}

/** Another of his computers. */
export interface SyncPeer {
  id: string
  /** "PC" or "Mac"; "other PC" when this is one too. */
  name: string
  /** When something of it was last taken in here. */
  lastTakenAt: number | null
  /** When it wrote the newest that has come: what it wrote since is not known here. */
  wroteAt?: number
  /** The version of the app that wrote it: "1.1.1". */
  app?: string
  /** It has not taken in yet what was sent last: the app is closed there. */
  behind?: true
  /** He pressed "Stop syncing" there. */
  stopped?: true
}

export type SyncTrouble =
  /** The folder is not there or cannot be read or written just now. */
  | 'unreachable'
  /** The Mac does not let the app into the folder: it asked him, and he said no. */
  | 'not-allowed'
  /** The disk of this computer is full. A cloud account without room says nothing here: that is `not-arriving`. */
  | 'full'
  /** The other computer has a newer version of the app. */
  | 'older-app'
  /** What this one writes never gets to the other computer, although that one was on: the cloud is full, or off. */
  | 'not-arriving'

export interface SyncState {
  on: boolean
  /** The version of the app on this computer. */
  app?: string
  /** The place it goes through, and its folder. Null when off. */
  place: { name: string; path: string } | null
  /** Off: the cloud folders found here. */
  places: SyncPlace[]
  /** Off: they are still being looked for. */
  looking?: true
  /** The folder has not been looked through yet, or that takes long just now: whether all is the same is not known. */
  checking?: true
  /** Something new is there and comes in once he pauses. */
  waiting?: true
  /** Something he has just written goes over once he pauses. */
  unsent?: true
  /** Pictures that are still on their way here. */
  pictures?: number
  /** Since when what was written here has not been taken in there (`behind`). */
  behindSince?: number
  peers: SyncPeer[]
  /** Something is being brought in or sent; `pictures`: how many are still to go. */
  working: { way: 'in' | 'out'; from: string | null; pictures: number } | null
  trouble: SyncTrouble | null
}

/** The window's answer to 'sync-settle'. `busy`: nothing may change now; `leave`: the items (ItemKey) that may not. */
export interface SyncSettled {
  token: string
  busy: boolean
  leave: string[]
}

/** The notes that came in as they are stored now, with the board around them. */
export interface SyncNotes {
  notes: Note[]
  layout: BoardLayout
  pins: string[]
  trashCount: number
}

/** What came in, for the open window: it shows these again and leaves everything else as it is. */
export interface SyncApplied {
  notes: string[]
  /** Notes that are no longer on the board: in Trash, or gone. */
  notesGone: string[]
  board: boolean
  pins: boolean
  /** Trades, day pages or the journal's setup. */
  journal: boolean
}

/** Q's memory goes in through the window, which holds it: `replace` takes it whole, `merge` adds what is not here. */
export interface SyncPage {
  token: string
  mode: 'replace' | 'merge'
  page: PageStore
  /** Keys the other computer no longer has (only with `replace`). */
  gone: string[]
}
