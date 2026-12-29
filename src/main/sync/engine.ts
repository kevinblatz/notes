/**
 * Keeps his computers the same through a cloud folder both can see. How it works and why: docs/SYNC.md.
 *
 * One round (`tick`) is look, take, send, and rounds never overlap. The folder is only ever asked
 * between his saves, never while the notes file is being written: everything that changes notes.db is
 * done in one go without waiting for anything, and each item is looked at again right there, so what
 * he typed in the meantime is never written over.
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isContentEmpty, isValidId } from '@shared/content'
import { canon } from '@shared/sync/canon'
import type { ItemKey, SyncApplied, SyncPeer, SyncPlace, SyncState, SyncTrouble } from '@shared/sync/types'
import { saysMore } from '@shared/trades/together'
import type { Entry } from '@shared/trades/types'
import type { BoardValue, EntryValue, NoteValue, PictureRef } from '@shared/sync/values'
import { sha256Hex, sniffImage } from '../store/attachments'
import { BACKUP_EXTENSION, exportBackup, timestampForFile } from '../store/backup'
import type { AttachmentRow } from '../store/db'
import { PUT_BACK_FILE } from '../store/recover'
import type { Sync, SyncHost, SyncOptions } from './api'
import { CloudAway, CloudFolder, countersIn, headOf, isFull, isGone, isHanging, isRefused, packState, stateName, STATE_FORMAT, TooSlow, unpackState, type StateHead, type StateItem } from './folder'
import { idOf, Items, kindOf, settleTwins, spareId } from './items'
import { foundPlaces } from './places'
import { type Based, hashOf, knows, short, verdict, Versions, type Change, type Kept, type Named } from './versions'

/** He has paused: what he wrote goes over. At most this long after the first change. */
const QUIET_MS = 8_000
const LONGEST_MS = 45_000
/** An item waits this long for its pictures, then it comes in without them. */
const PICTURES_MS = 120_000
/** The main process is held no longer than this at a time (his typing, his hotkeys). */
const BREATH_MS = 25
const MOST_BASES = 4
/** And as many versions written at once as take no longer. */
const BREATH_ITEMS = 500
/** Pictures of one round, in real time: then what is ready goes in, and the rest goes on at once. */
const PICTURE_ROUND_MS = 20_000
/** Moving more notes or trades than this to Trash is done after a whole backup. */
const MANY_TO_TRASH = 20
const KEEP_STATES = 3
/** Backups made before many notes went to Trash: the first one there is, and as many of the newest. */
const KEEP_BACKUPS = 2
/** A picture the folder did not give in time is left alone this long: one that never comes must not hold up the rest. */
const SLOW_MS = 5 * 60 * 1000
/** Another computer was on and has not taken what was sent for this long: it never arrived there. */
const NOT_ARRIVING_MS = 24 * 60 * 60 * 1000
/** When none has come for this long, those that are missing are not on their way: the other computer has lost them too. */
const PICTURES_COME_MS = 60 * 60 * 1000
/** Nothing was looked at for this long: the computer slept or the app was closed. */
const AWAY_MS = 5 * 60 * 1000
/** A picture whose own file is held goes with one of the next rounds, this many times. */
const HELD_TIMES = 3
/** Beside its states: he pressed "Stop syncing" there. */
const STOPPED = 'stopped'
/** A round longer than this is said to be under way. */
const SLOWLY_MS = 3000
/** Whether a folder holds his notes has to be answered this fast, or it is offered like any other. */
const HOLDS_MS = 8000
const GONE_TEXT = 'null'
const GONE = hashOf(GONE_TEXT)

interface Place {
  name: string
  path: string
}

/** What is known of another computer, also when its folder cannot be read. */
interface Peer {
  id: string
  name: string
  /** Its newest state that was taken in whole. */
  taken: number
  /** When that computer wrote the newest one that was read. */
  at: number
  /** And the version of the app that wrote it. */
  app?: string
  lastTakenAt: number | null
  was: StateHead['was']
  /** The newest state of ours it has taken in. */
  has?: number
  stopped?: boolean
  /** Worked out at the end of a round (`behind`). */
  behind?: boolean
}

/** A state of another computer that still has something for this one. */
interface Incoming {
  counter: number
  items: StateItem[]
}

/** What comes of it within `ms`, else nothing. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined
  return Promise.race([work, new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)))]).finally(() => clearTimeout(timer))
}

/** The app was closed in the middle of a round. */
class Stopped extends Error {}

const isLater = (a: Named, b: Named): boolean => a.at !== b.at ? a.at > b.at : a.v > b.v
const nameHere = (platform: NodeJS.Platform): string => (platform === 'darwin' ? 'Mac' : 'PC')

export function openSync(host: SyncHost, options: SyncOptions): Sync {
  return new Engine(host, options)
}

class Engine implements Sync {
  private readonly versions: Versions
  private readonly items: Items
  private place: Place | null
  private places: SyncPlace[] = []
  private folder: CloudFolder | null = null
  private prepared = false
  private computer: string
  private counter: number
  private peers: Record<string, Peer>
  private readonly incoming = new Map<string, Incoming>()
  /** States that could not be read, by path: looked at again when they change, or after a while. */
  private readonly unread = new Map<string, { stamp: string; until: number }>()
  private readonly waiting = new Map<string, number>()
  private twins = new Set<ItemKey>()
  /** Notes one of the two deleted for good and the other went on with: they live, and so does their pin. */
  private readonly alive = new Set<string>()
  /** The board and the pins as they were before notes began to come in, and which came: what that did to them is not a change of his. */
  private before: { board: BoardValue; pins: string[]; put: Set<string> } | null = null
  private working: SyncState['working'] = null
  private trouble: SyncTrouble | null = null
  private notArriving = false
  private newer = false
  private seenWrites = ''
  /** Of Q's memory, what an older copy of the notes did not have: it goes in again. */
  private readonly lost = new Map<string, string>()
  private seenDay = 0
  private unsent = true
  private dirtyAt: number | null = null
  private changedAt = 0
  private running: Promise<void> | null = null
  private next: 'quiet' | 'now' | null = null
  private closed = false
  private closing = false
  private told = ''
  /** What came in and has not been told to the window. */
  private news: SyncApplied = nothingNew()
  private toldAt = 0
  /** A picture came late: the window asks again for the ones it could not show. */
  private mended = false
  /** Pictures the folder did not give in time, and until when they are left alone. */
  private readonly slow = new Map<string, number>()
  /** Pictures that are damaged in the folder, and whether the others have been told. */
  private readonly bad = new Set<string>()
  private tellBad = false
  /** Pictures another computer found damaged there. */
  private readonly again = new Set<string>()
  private readonly asked = new Set<string>()
  /** Pictures that something in the folder waits for before it comes in. */
  private awaited = 0
  /** Pictures that are missing here: when one of them last came or was found missing, and those given up since. */
  private late: { at: number; lost: string[] }
  /** When they were last looked for. */
  private lateLookedAt = 0
  /** Pictures whose file here could not be read when they were to go, and how many times. */
  private readonly held = new Map<string, number>()
  private swept = false
  /** The cloud folders have been looked for since the start. */
  private looked = false
  /** They are being looked for: the panel asks again and again while it is open. */
  private looks: Promise<SyncState> | null = null
  /** A round has gone all the way through since the start. */
  private checked = false
  /** The round under way takes long: whether all is the same is not known. */
  private slowly = false
  private waits = false
  /** The notes file is an older copy that took the place of a damaged one. */
  private putBackFile: string
  /** Whether the files of the pictures were looked for since the start. */
  private filesSeen = false

  constructor(
    private readonly host: SyncHost,
    private readonly options: SyncOptions
  ) {
    this.versions = new Versions(options.stateFile)
    this.items = new Items(host.library, this.versions, () => host.now())
    this.place = this.versions.get<Place | null>('place') ?? null
    this.computer = this.versions.get<string>('computer') ?? this.newComputer()
    this.counter = this.versions.get<number>('counter') ?? 0
    this.peers = this.versions.get<Record<string, Peer>>('peers') ?? {}
    this.late = this.versions.get<{ at: number; lost: string[] }>('late') ?? { at: 0, lost: [] }
    if (this.place) this.folder = new CloudFolder(this.place.path)
    this.putBackFile = join(dirname(options.stateFile), PUT_BACK_FILE)
    // What the record knows is from before he stopped: nothing to go by.
    if (!this.place) rmSync(this.putBackFile, { force: true })
    this.versions.keepPlace(this.place, this.computer)
  }

  // ---------------------------------------------------------------- what the panel asks

  state(): SyncState {
    const own = nameHere(this.host.platform)
    const was = [...this.was(), ...Object.values(this.peers).flatMap((peer) => peer.was)]
    // A name a computer gave up is not a computer, unless something still writes under it.
    const real = Object.values(this.peers).filter((peer) => !was.some((old) => old.id === peer.id && peer.at <= old.at))
    const pictures = this.picturesToCome()
    const since = real.some((peer) => peer.behind && !peer.stopped) ? (this.versions.get<number | null>('behindAt') ?? undefined) : undefined
    return {
      on: this.place !== null,
      app: this.host.appVersion,
      place: this.place && { name: this.place.name, path: this.place.path },
      places: this.place ? [] : this.places,
      ...(!this.place && !this.looked ? { looking: true as const } : {}),
      ...(this.place && (!this.checked || this.slowly) ? { checking: true as const } : {}),
      ...(this.place && this.waits ? { waiting: true as const } : {}),
      ...(this.place && this.checked && this.unsent ? { unsent: true as const } : {}),
      ...(pictures > 0 ? { pictures } : {}),
      ...(since === undefined ? {} : { behindSince: since }),
      peers: real.map((peer): SyncPeer => ({ id: peer.id, name: peer.name === own ? `other ${peer.name}` : peer.name, lastTakenAt: peer.lastTakenAt, wroteAt: peer.at, ...(peer.app ? { app: peer.app } : {}), ...(peer.stopped ? { stopped: true as const } : peer.behind ? { behind: true as const } : {}) })),
      working: this.working,
      trouble: this.trouble ?? (this.newer ? 'older-app' : this.notArriving ? 'not-arriving' : null)
    }
  }

  private picturesToCome(): number {
    if (!this.place) return 0
    let count = this.awaited
    const lost = new Set(this.late.lost)
    for (const [id, picture] of this.versions.pictures) if (picture.missing && !lost.has(id) && this.host.library.db.isAttachmentReferenced(id)) count++
    return count
  }

  /** Something came in without these. */
  private areLate(ids: ReadonlySet<string>): void {
    this.versions.set('late', (this.late = { at: this.host.now(), lost: this.late.lost.filter((id) => !ids.has(id)) }))
  }

  /**
   * These are looked for now and may not have come. An hour without any of them, and they are lost, not late. But not when
   * the computer slept in that hour or the app was closed: nothing could come then, and they get another half of it.
   */
  private areAwaited(missing: string[]): void {
    const now = this.host.now()
    const wasAway = Math.abs(now - this.lateLookedAt) > AWAY_MS
    this.lateLookedAt = now
    if (Math.abs(now - this.late.at) <= PICTURES_COME_MS) return
    const lost = new Set(this.late.lost)
    if (missing.every((id) => lost.has(id))) return
    this.versions.set('late', (this.late = wasAway ? { at: now - PICTURES_COME_MS / 2, lost: this.late.lost } : { at: this.late.at, lost: missing }))
  }

  /** One that was missing has come: was it given up, the others may come too. */
  private hasCome(id: string): void {
    this.versions.set('late', (this.late = { at: this.host.now(), lost: this.late.lost.includes(id) ? [] : this.late.lost }))
  }

  look(): Promise<SyncState> {
    return (this.looks ??= this.lookAround().finally(() => (this.looks = null)))
  }

  private async lookAround(): Promise<SyncState> {
    if (!this.place && !this.closed) {
      const found = await (this.options.places ?? foundPlaces)().catch(() => [])
      const places: SyncPlace[] = []
      const newest = new Map<string, { place: SyncPlace; at: number }>()
      for (const place of found) {
        const holds = await within(this.holds(place.path).catch(() => null), HOLDS_MS)
        const one = { ...place, holds: holds && holds.name }
        places.push(one)
        if (!holds) continue
        // He changed folders there: only the one it goes through now is his notes.
        const other = newest.get(holds.computer)
        if (other && other.at >= holds.at) one.holds = null
        else {
          if (other) other.place.holds = null
          newest.set(holds.computer, { place: one, at: holds.at })
        }
      }
      this.places = places
      // None, and one has not answered: it may well be there.
      this.looked = places.length > 0 || !isHanging()
      this.say()
    }
    return this.state()
  }

  /** The other computer whose notes are in a folder already. */
  private async holds(path: string): Promise<StateHead | null> {
    const folder = new CloudFolder(path)
    let newest: StateHead | null = null
    for (const id of await folder.computers()) {
      if (id === this.computer) continue
      const counter = countersIn(await folder.list('computers', id)).here[0]
      const head = counter === undefined ? null : await headOf(await folder.readStart(4096, 'computers', id, stateName(counter))).catch(() => null)
      if (head && head.at > (newest?.at ?? -1)) newest = head
    }
    return newest
  }

  async start(folder: string, name: string): Promise<SyncState> {
    await this.pause()
    if (this.closed) return this.state()
    const known = this.versions.get<Place>('last')
    this.versions.together(() => {
      this.place = { name, path: folder }
      this.versions.set('place', this.place)
      this.versions.set('last', this.place)
      // The first thing that comes in is put beside a whole backup of what is here.
      this.versions.set('backedUp', false)
      if (known?.path !== folder) {
        this.peers = {}
        this.versions.set('peers', {})
      }
    })
    this.versions.keepPlace(this.place, this.computer)
    this.folder = new CloudFolder(folder)
    this.prepared = false
    this.unsent = true
    this.incoming.clear()
    this.trouble = null
    this.checked = this.waits = false
    this.say()
    return this.state()
  }

  async stop(): Promise<SyncState> {
    this.place = null
    if (!this.closed) {
      this.versions.set('place', null)
      this.versions.keepPlace(null, this.computer)
    }
    await this.pause()
    // The other computer says so, instead of that all is the same.
    if (this.folder && !this.closed) await within(this.folder.write(join('computers', this.computer), STOPPED, Buffer.from('')).catch(() => undefined), 3000)
    this.folder = null
    this.working = null
    this.trouble = null
    this.newer = false
    this.notArriving = false
    this.incoming.clear()
    this.say()
    return this.state()
  }

  /** The round under way ends first. */
  private async pause(): Promise<void> {
    this.next = null
    await this.running?.catch(() => undefined)
  }

  private say(): void {
    if (this.closed) return
    const state = this.state()
    const text = JSON.stringify(state)
    if (text === this.told) return
    this.told = text
    this.host.changed(state)
  }

  private at(way: 'in' | 'out' | null, from: string | null = null, pictures = 0): void {
    this.working = way && { way, from, pictures }
    this.say()
  }

  // ---------------------------------------------------------------- a round

  tick(send: 'quiet' | 'now'): Promise<void> {
    if (this.closed || !this.place) return Promise.resolve()
    if (this.running) {
      // One more after this one, for what he has just done.
      if (send === 'now') this.next = 'now'
      return send === 'now' ? this.running.then(() => this.running ?? undefined) : this.running
    }
    this.running = this.rounds(send).finally(() => (this.running = null))
    return this.running
  }

  private async rounds(send: 'quiet' | 'now'): Promise<void> {
    let how: 'quiet' | 'now' | null = send
    while (how && !this.closed && this.place) {
      this.next = null
      const more = await this.round(how)
      how = this.next ?? (more ? how : null)
    }
  }

  async close(ms: number): Promise<void> {
    if (this.closed) return
    this.closing = true
    if (this.place && ms > 0) {
      let timer: NodeJS.Timeout | undefined
      await Promise.race([this.tick('now').catch(() => undefined), new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))])
      clearTimeout(timer)
    }
    this.closed = true
    this.versions.close()
  }

  /** Something that takes a while. The app may have been closed meanwhile: then nothing here goes on. */
  private async wait<T>(work: Promise<T>): Promise<T> {
    const result = await work
    if (this.closed || !this.place) throw new Stopped()
    return result
  }

  private breathe(): Promise<void> {
    return this.wait(new Promise((resolve) => setImmediate(resolve)))
  }

  /** True when there is more to do at once. */
  private async round(send: 'quiet' | 'now'): Promise<boolean> {
    let more = false
    const timer = setTimeout(() => {
      this.slowly = true
      this.say()
    }, SLOWLY_MS)
    try {
      await this.lookHere()
      const folder = this.folder!
      if (!this.prepared) {
        await this.wait(folder.prepare())
        await this.wait(folder.remove('computers', this.computer, STOPPED))
        this.prepared = true
      }
      const own = await this.wait(this.ownStates(folder))
      if (!this.swept && !this.closing) {
        await this.wait(folder.sweep(this.computer))
        this.swept = true
      }
      // A file from there that cannot be read (no internet, OneDrive is off) holds back nothing of his here.
      let unread: unknown = null
      if (!this.closing) {
        try {
          await this.readOthers(folder)
          more = await this.take(folder)
          if (!more) more = await this.mend(folder)
        } catch (error) {
          if (!isCloud(error) || isFull(error)) throw error
          unread = error
        }
      }
      if (await this.send(folder, own, send)) more = true
      if (unread) throw unread
      this.trouble = null
      this.checked = !more
      this.waits = this.incoming.size > 0
      this.findBehind()
    } catch (error) {
      more = false
      if (error instanceof Stopped || this.closed) return false
      this.prepared = false
      this.trouble = isFull(error) ? 'full' : isCloud(error) ? (this.host.platform === 'darwin' && isRefused(error) ? 'not-allowed' : 'unreachable') : this.trouble
      if (!isFull(error) && !isCloud(error)) throw error
    } finally {
      clearTimeout(timer)
      this.slowly = false
      if (!this.closed) {
        this.tell(true)
        this.at(null)
      }
    }
    return more
  }

  /** Which of the others have not taken in what was sent. One that says the same has it, whether it has said so or not. */
  private findBehind(): void {
    for (const peer of Object.values(this.peers)) {
      peer.behind = false
      if (this.counter === 0 || (peer.has ?? 0) >= this.counter) continue
      for (const [key, item] of this.versions.items) {
        const kind = kindOf(key)
        if (item.sent !== item.v || item.gone || (kind !== 'note' && kind !== 'entry') || item.bases.some((base) => base.of === peer.id && base.h === item.h)) continue
        peer.behind = true
        break
      }
    }
    const behind = Object.values(this.peers).some((peer) => peer.behind && !peer.stopped)
    if (behind !== ((this.versions.get<number | null>('behindAt') ?? null) !== null)) this.versions.set('behindAt', behind ? this.host.now() : null)
  }

  // ---------------------------------------------------------------- look: what changed here

  private async lookHere(): Promise<void> {
    const writes = this.host.library.db.writes()
    // A trading day that is over since is an item now.
    const quarter = Math.floor(this.host.now() / (15 * 60 * 1000))
    if (writes === this.seenWrites && quarter === this.seenDay) return
    const { versions, items } = this
    if (this.seenWrites === '' && existsSync(this.putBackFile)) await this.putBack()
    const here = items.stamps()
    for (const id of [...this.host.library.thrownAway]) if (here.has(`note/${id}`) || here.has(`entry/${id}`)) this.host.library.isBack(id)
    if (this.isLost(here)) this.startOver()
    const changes = new Map<ItemKey, Change>()
    let since = performance.now()
    const breath = async (): Promise<void> => {
      if (performance.now() - since < BREATH_MS && changes.size < BREATH_ITEMS) return
      versions.write(changes)
      changes.clear()
      await this.breathe()
      since = performance.now()
    }
    // The program was stopped after these were put in and before it was written down: they are no words of his.
    for (const [key, change] of versions.expected()) {
      const now = items.read(key)
      if (now && versions.items.get(key)?.v !== change.v && hashOf(now.text) === (change.local ?? change.h)) changes.set(key, { ...change, stamp: now.stamp })
    }
    versions.write(changes, true)
    changes.clear()
    // Nothing of his is here yet: the setup and the rest are what every app starts with, and never stand against another computer's.
    const fresh = ![...here.keys()].some((key) => key.startsWith('note/') || key.startsWith('entry/')) && ![...versions.items.keys()].some((key) => key.startsWith('note/') || key.startsWith('entry/'))
    for (const [key, stamp] of here) {
      const known = versions.items.get(key)
      if (known && !known.gone && known.stamp === stamp) continue
      const read = items.read(key)
      if (read && known && !known.gone && this.seenWrites === '') this.keepLater(key, known, read)
      if (read) this.changed(changes, key, known, read, fresh && kindOf(key) !== 'note' && kindOf(key) !== 'entry')
      await breath()
    }
    for (const [key, known] of versions.items) {
      if (known.gone || here.has(key) || items.stampOf(key) !== null) continue
      const kind = kindOf(key)
      // The setup and the market's own minutes are never thrown away by anybody: what was put back had none, so they go in again.
      if (kind === 'config' || kind === 'candles') items.put(key, JSON.parse(versions.value(key)!), known.at)
      if (kind !== 'note' && kind !== 'entry' && kind !== 'page') continue
      if (kind === 'page' && this.seenWrites === '') {
        // Gone since the last time the app ran: an older copy of the notes was put back. Only what he takes away himself is taken away.
        this.lost.set(idOf(key), JSON.parse(versions.value(key)!) as string)
        continue
      }
      const value = kind === 'page' ? null : (JSON.parse(versions.value(key) ?? GONE_TEXT) as { deletedAt?: number | null } | null)
      const binned = this.host.library.thrownAway.has(idOf(key)) || (value?.deletedAt ?? null) !== null
      this.mark(this.host.now())
      changes.set(key, { ...this.after(key, known), h: GONE, at: this.host.now(), gone: true, binned, local: null, stamp: '' })
      await breath()
    }
    versions.write(changes)
    this.seenWrites = writes
    this.seenDay = quarter
  }

  /**
   * The notes file was damaged, and an older copy took its place (store/recover.ts). He did not go
   * back to it: what he wrote since is in the record here, as it was at the last look, and goes in
   * again. What the damaged file still gave can be newer than that, and stays.
   */
  private async putBack(): Promise<void> {
    const { versions, items } = this
    const { db } = this.host.library
    let since = performance.now()
    for (const last of [false, true]) {
      for (const [key, known] of [...versions.items]) {
        const kind = kindOf(key)
        // The arrangement goes by the notes there are.
        if ((kind === 'board' || kind === 'pins') !== last || kind === 'candles') continue
        const here = items.read(key)
        if (known.gone) {
          if (kind === 'note' && here && here.at! <= known.at) db.trashNote(idOf(key))
          if (kind === 'entry' && here && here.at! <= known.at) db.trashEntry(idOf(key))
          continue
        }
        if (here && (hashOf(here.text) === (known.local ?? known.h) || (here.at !== null && here.at > known.at))) continue
        const text = versions.value(key)!
        if (kind === 'page') {
          this.lost.set(idOf(key), JSON.parse(text) as string)
          continue
        }
        const value: unknown = JSON.parse(text)
        db.transaction(() => {
          if (kind === 'note' || kind === 'entry') {
            for (const [id, ref] of Object.entries((value as NoteValue).pictures)) {
              if (db.getAttachment(id)) continue
              db.insertAttachment({ ...ref, id, fileName: `${id}${EXTENSIONS[ref.mime] ?? '.png'}`, previewName: null })
              // Its file is still there, or comes out of the folder again.
              versions.keepPicture(id, ref, !existsSync(join(this.host.library.attachments.dir, `${id}${EXTENSIONS[ref.mime] ?? '.png'}`)))
            }
          }
          items.put(key, value, known.at)
        })
        if (performance.now() - since > BREATH_MS) {
          await this.breathe()
          since = performance.now()
        }
      }
    }
    rmSync(this.putBackFile, { force: true })
  }

  /** An older copy of the notes was put back while the app was closed: a change like any other, but a trade has no earlier versions, so what it said since goes to Trash. */
  private keepLater(key: ItemKey, known: Kept, read: { text: string; at: number | null }): void {
    if (kindOf(key) !== 'entry' || read.at === null || read.at >= known.at || hashOf(read.text) === (known.local ?? known.h)) return
    const entry = (text: string, updatedAt: number): Entry => ({ ...(JSON.parse(text) as EntryValue), id: idOf(key), revision: 0, updatedAt })
    const [now, later] = [entry(read.text, read.at), entry(this.versions.value(key)!, known.at)]
    if (now.deletedAt === null && later.deletedAt === null && saysMore(now, later)) this.keepSpare(key, JSON.parse(this.versions.value(key)!), known.at, this.news)
  }

  /** A version of an item that was made here from the one before it. */
  private after(key: ItemKey, known: Kept | undefined): Pick<Change, 'v' | 'seen' | 'bases' | 'sent'> {
    const v = this.versions.nextName()
    if (!known) return { v, seen: [], bases: [], sent: null }
    return { v, seen: short([...known.seen, known.v], v), bases: this.versions.mayBeThere(known) ? basesWith(known, ownBase(known)) : known.bases, sent: known.sent }
  }

  private changed(changes: Map<ItemKey, Change>, key: ItemKey, known: Kept | undefined, read: { text: string; stamp: string; at: number | null }, fresh: boolean): void {
    const h = hashOf(read.text)
    if (known && !known.gone && h === (known.local ?? known.h)) {
      changes.set(key, { ...known, stamp: read.stamp })
      return
    }
    const now = this.host.now()
    // Notes that came or went are no arrangement of his: which one is the later goes by what he moved himself.
    const kept = kindOf(key) === 'board' && known !== undefined && sameOrder(JSON.parse(this.versions.value(key) ?? '[]') as BoardValue, JSON.parse(read.text) as BoardValue)
    // Its own time when that has moved on, as when an older copy is put back it has not.
    const at = fresh ? 0 : kept ? known!.at : read.at !== null && read.at > (known?.at ?? -1) ? read.at : now
    this.mark(read.at !== null && at === read.at ? Math.min(at, now) : now)
    changes.set(key, { ...this.after(key, known), h, at, gone: false, binned: false, local: null, stamp: read.stamp, value: read.text })
  }

  /** Something has to go over, and this is when he did it. */
  private mark(at: number): void {
    this.unsent = true
    this.changedAt = Math.max(this.changedAt, at)
    this.dirtyAt ??= this.host.now()
  }

  /** The notes file is a new one: his notes were not deleted, they are lost here, and come back from the folder. */
  private isLost(here: ReadonlyMap<ItemKey, string>): boolean {
    let live = 0
    for (const key of here.keys()) if (key.startsWith('note/') || key.startsWith('entry/')) return false
    for (const [key, known] of this.versions.items) if (!known.gone && (key.startsWith('note/') || key.startsWith('entry/')) && !this.host.library.thrownAway.has(idOf(key))) live++
    if (live <= 3) return false
    let binned = 0
    for (const [key, known] of this.versions.items) {
      if (known.gone || !(key.startsWith('note/') || key.startsWith('entry/'))) continue
      if ((JSON.parse(this.versions.value(key) ?? GONE_TEXT) as { deletedAt?: number | null } | null)?.deletedAt != null) binned++
    }
    return live - binned > 3
  }

  private startOver(): void {
    this.versions.together(() => {
      this.versions.forget()
      this.rename()
      for (const peer of Object.values(this.peers)) peer.taken = 0
      this.versions.set('peers', this.peers)
    })
    this.incoming.clear()
    this.unsent = true
  }

  private newComputer(): string {
    const id = randomBytes(8).toString('hex')
    this.versions.set('computer', id)
    return id
  }

  private was(): StateHead['was'] {
    return this.versions.get<StateHead['was']>('was') ?? []
  }

  /** This profile was copied or put back: from now on it is a computer of its own, and what is under its old name is another's. */
  private rename(): void {
    this.versions.together(() => {
      this.versions.set('was', [...this.was(), { id: this.computer, at: this.host.now() }].slice(-20))
      this.computer = this.newComputer()
      this.counter = 0
      this.versions.set('counter', 0)
      this.versions.set('written', null)
      this.versions.set('unheard', null)
    })
    this.versions.keepPlace(this.place, this.computer)
    this.unsent = true
  }

  // ---------------------------------------------------------------- the folder: what is there

  /** Our own states there. One we did not write says that somebody else has our name. */
  private async ownStates(folder: CloudFolder): Promise<number[]> {
    const { here, away } = countersIn(await folder.list('computers', this.computer))
    const all = [...here, ...away].sort((a, b) => b - a)
    const newest = all[0]
    if (newest === undefined) return []
    const written = this.versions.get<{ counter: number; size: number } | null>('written')
    let foreign = newest > this.counter
    if (!foreign && written?.counter === newest && here.includes(newest)) {
      const found = await folder.stampOf('computers', this.computer, stateName(newest))
      foreign = found !== null && found.size !== written.size
    }
    if (!foreign) return all
    if (!this.closed) this.rename()
    return []
  }

  private async readOthers(folder: CloudFolder): Promise<void> {
    let newer = false
    let arriving = !this.notArriving
    for (const id of await this.wait(folder.computers())) {
      if (id === this.computer) continue
      const names = await this.wait(folder.list('computers', id))
      const { here, away } = countersIn(names)
      if (this.peers[id]) this.peers[id].stopped = names.includes(STOPPED)
      const had = this.incoming.get(id)?.counter ?? this.peers[id]?.taken ?? 0
      const newestAway = away[0]
      if (newestAway !== undefined && newestAway > Math.max(had, here[0] ?? 0)) folder.fetch('computers', id, stateName(newestAway))
      for (const counter of here) {
        if (counter <= had) break
        const path = ['computers', id, stateName(counter)] as const
        const found = await this.wait(folder.stampOf(...path))
        const bad = this.unread.get(path.join('/'))
        if (!found || (bad && bad.stamp === found.stamp && bad.until > this.host.now() && bad.until <= this.host.now() + 60_000)) continue
        const read = await this.wait(folder.read(...path).then(unpackState, (error: unknown) => {
          if (isGone(error)) return null
          throw error
        }))
        if (read?.is === 'newer') {
          newer = true
          break
        }
        if (read?.is !== 'whole' || read.head.computer !== id || read.head.counter !== counter) {
          this.unread.set(path.join('/'), { stamp: found.stamp, until: this.host.now() + 60_000 })
          continue
        }
        const { head } = read
        const before = this.peers[id]
        this.peers[id] = { id, name: head.name, taken: before?.taken ?? 0, at: head.at, app: head.app, lastTakenAt: before?.lastTakenAt ?? null, was: head.was, has: head.took[this.computer] ?? 0, stopped: names.includes(STOPPED) }
        this.versions.set('peers', this.peers)
        for (const item of read.items) item.from = id
        // Once for each computer that asks: a picture nobody has whole is no reason to go on writing.
        for (const sha of head.bad ?? []) {
          if (this.asked.has(`${id} ${sha}`)) continue
          this.asked.add(`${id} ${sha}`)
          this.again.add(sha)
          this.unsent = true
        }
        this.incoming.set(id, { counter, items: read.items })
        for (const key of [...this.unread.keys()]) if (key.startsWith(`computers/${id}/`)) this.unread.delete(key)
        arriving = this.heard(head) ?? arriving
        break
      }
      // Taken in by 1.1.0, which kept no version: its newest state says it in its first bytes, and a new one may be long in coming.
      const peer = this.peers[id]
      if (peer && peer.app === undefined && here[0] !== undefined) {
        const head = await this.wait(folder.readStart(4096, 'computers', id, stateName(here[0])).then(headOf).catch(() => null))
        peer.app = head?.computer === id ? head.app : ''
        this.versions.set('peers', this.peers)
      }
    }
    this.newer = newer
    this.notArriving = !arriving
  }

  /** Whether what we sent arrives there, going by what that computer says it has taken. Null: nothing to tell. */
  private heard(head: StateHead): boolean | null {
    const open = this.versions.get<{ counter: number; at: number } | null>('unheard')
    if (!open) return true
    if ((head.took[this.computer] ?? 0) >= open.counter) {
      this.versions.set('unheard', null)
      return true
    }
    return head.at - open.at > NOT_ARRIVING_MS ? false : null
  }

  // ---------------------------------------------------------------- take: what the others have

  /** True when something is still on its way that a next round could go on with at once. */
  private async take(folder: CloudFolder): Promise<boolean> {
    let more = false
    this.awaited = 0
    if (this.lost.size > 0 && (await this.settled()) && (await this.wait(this.host.takePage({ mode: 'merge', page: Object.fromEntries(this.lost), gone: [] })))) {
      this.lost.clear()
      await this.lookHere()
    }
    // What this computer said under an earlier name first: with that it knows again what came before what.
    const before = new Set(this.was().map((one) => one.id))
    for (const [id, state] of [...this.incoming].sort(([a], [b]) => Number(before.has(b)) - Number(before.has(a)))) {
      await this.settleSame(state)
      if (state.items.length > 0 && (await this.takeFrom(folder, id, state))) more = true
      if (state.items.length === 0) {
        this.incoming.delete(id)
        const peer = this.peers[id]!
        peer.taken = Math.max(peer.taken, state.counter)
        this.versions.set('peers', this.peers)
      }
    }
    if (this.incoming.size === 0) this.alive.clear()
    if (this.twins.size > 0 && this.incoming.size === 0) {
      const settled = await this.settled()
      if (settled) this.putTwins(settled.leave)
    }
    return more
  }

  /** What needs no change of the library: the same words, or older ones. What is left has to come in. */
  private async settleSame(state: Incoming): Promise<void> {
    const changes = new Map<ItemKey, Change>()
    const left: StateItem[] = []
    let since = performance.now()
    for (const item of state.items) {
      const known = this.versions.items.get(item.key)
      const is = verdict(known, item)
      if (known && (is === 'same' || is === 'keep')) this.agree(changes, item, known, is)
      else if (!known && item.gone) changes.set(item.key, this.tombstone(item, known))
      else left.push(item)
      if (performance.now() - since > BREATH_MS || changes.size >= BREATH_ITEMS) {
        this.versions.write(changes)
        changes.clear()
        await this.breathe()
        since = performance.now()
      }
    }
    this.versions.write(changes)
    state.items = left
  }

  /** The other computer says the same, or what we said before: both have had that one. */
  private agree(changes: Map<ItemKey, Change>, item: StateItem, known: Kept, is: 'same' | 'keep'): void {
    // The same words again, but he had others in between: ours comes after theirs, and they have to hear so.
    if (is === 'keep' || (known.v !== item.v && knows(known, item.v) && !knows(item, known.v))) {
      // Made from it, and newer than the last one we knew of.
      if (known.bases.some((base) => base.of === item.from && knows(base, item.v))) return
      changes.set(item.key, { ...known, bases: basesWith(known, theirBase(item)) })
      return
    }
    // Said on both without either knowing: each keeps its own name for it. Under the other's, what
    // came before it here would be forgotten, and could come back.
    const v = knows(item, known.v) && !knows(known, item.v) ? item.v : known.v
    const seen = short([...known.seen, ...item.seen, known.v, item.v], v)
    if (v === known.v && known.bases.some((base) => base.of === item.from && knows(base, item.v)) && seen.length === known.seen.length && seen.every((name) => known.seen.includes(name))) return
    // They have these words already: a new name for them alone is no reason to write.
    changes.set(item.key, { ...known, v, at: v === item.v ? item.at : known.at, seen, bases: settledBases(basesWith(known, theirBase(item))), sent: known.sent === known.v ? v : known.sent })
  }

  private tombstone(item: StateItem, known: Kept | undefined): Change {
    return { v: item.v, h: item.h, at: item.at, seen: short([...(known ? [...known.seen, known.v] : []), ...item.seen], item.v), gone: true, binned: item.binned, bases: basesWith(known, theirBase(item)), local: null, stamp: '', sent: known?.sent ?? null }
  }

  private async takeFrom(folder: CloudFolder, from: string, state: Incoming): Promise<boolean> {
    const name = this.state().peers.find((peer) => peer.id === from)?.name ?? null
    this.at('in', name)
    const pictures = await this.fetchPictures(folder, state, name)
    let settled = await this.settled()
    // Only once something can go in: a backup for every try would fill his disk.
    if (settled && (await this.backUp(state))) settled = await this.settled()
    if (!settled) return false
    const { rows, notHere, rushed } = pictures
    await this.breathe()
    this.before = this.boardNow()
    const waits = (item: StateItem): boolean => notHere.has(item.key) || settled.leave.has(item.key)
    // A trade is on accounts of the setup: it waits for that one.
    const setupWaits = (): boolean => state.items.some((item) => kindOf(item.key) === 'config' && waits(item))
    const ready = (item: StateItem): boolean => !waits(item) && !(kindOf(item.key) === 'entry' && setupIsOpen)
    let setupIsOpen = setupWaits()
    const rank = (item: StateItem): number => ['config', 'note', 'entry', 'candles', 'page', 'board', 'pins'].indexOf(kindOf(item.key))
    const todo = state.items.filter(ready).sort((a, b) => rank(a) - rank(b))
    // The arrangement goes by the notes there are: it waits for one that is still to come or to go.
    const open = state.items.some((item) => kindOf(item.key) === 'note' && !ready(item) && this.movesBoard(item))
    const pages = todo.filter((item) => kindOf(item.key) === 'page')
    const jobs = todo.filter((item) => kindOf(item.key) !== 'page' && !(open && ['board', 'pins'].includes(kindOf(item.key))))
    const done = new Set<StateItem>()
    let lastSettled = performance.now()
    while (jobs.length > 0) {
      if (performance.now() - lastSettled > 1000) {
        // This takes a while: he may have gone somewhere else meanwhile.
        const again = await this.wait(this.host.settle())
        if (!again) break
        for (const key of again.leave) settled.leave.add(key)
        lastSettled = performance.now()
        setupIsOpen = jobs.some((item) => kindOf(item.key) === 'config') && setupWaits()
        const left = jobs.filter(ready)
        const noteWaits = jobs.some((item) => kindOf(item.key) === 'note' && !ready(item))
        jobs.splice(0, jobs.length, ...left.filter((item) => !(noteWaits && ['board', 'pins'].includes(kindOf(item.key)))))
        if (jobs.length === 0) break
      }
      this.putSome(jobs, done, settled.leave, rows)
      this.tell(false)
      await this.breathe()
    }
    for (const item of await this.takePages(pages, from)) done.add(item)
    const before = state.items.length
    state.items = state.items.filter((item) => !done.has(item))
    if (state.items.length < before) {
      this.peers[from]!.lastTakenAt = this.host.now()
      this.versions.set('peers', this.peers)
    }
    // What was put together or moved to Trash here on account of it are versions of ours.
    await this.lookHere()
    return rushed
  }

  /** The window has stored what he typed, and the library has been looked at since. */
  private async settled(): Promise<{ leave: Set<ItemKey> } | null> {
    const settled = await this.wait(this.host.settle())
    if (!settled) return null
    await this.lookHere()
    return { leave: new Set(settled.leave) }
  }

  private movesBoard(item: StateItem): boolean {
    const here = this.host.library.db.getNote(idOf(item.key))
    const live = item.value !== null && (JSON.parse(item.value) as NoteValue).deletedAt === null
    // One in Trash that is not here yet may have a pin.
    return live !== (here !== null && here.deletedAt === null) || (item.value !== null && here === null)
  }

  /** A whole backup before the first thing that comes in beside what is here, and before many go to Trash. True: one was made, which took a while. */
  private async backUp(state: Incoming): Promise<boolean> {
    const { library, appVersion } = this.host
    if (library.db.countEntries() === 0 && library.db.countLive() === 0) {
      this.versions.set('backedUp', true)
      return false
    }
    const going: string[] = []
    for (const item of state.items) {
      const kind = kindOf(item.key)
      if ((kind !== 'note' && kind !== 'entry') || (item.value !== null && !item.value.includes('"deletedAt":'))) continue
      const known = this.versions.items.get(item.key)
      if (!known || known.gone || verdict(known, item) !== 'take') continue
      const there = item.value === null ? null : (JSON.parse(item.value) as NoteValue | EntryValue)
      if (there !== null && there.deletedAt === null) continue
      if ((JSON.parse(this.versions.value(item.key) ?? GONE_TEXT) as { deletedAt?: number | null } | null)?.deletedAt === null) going.push(known.v)
    }
    const first = this.versions.get<boolean>('backedUp') !== true
    if (!first && going.length <= MANY_TO_TRASH) return false
    // Once for these, however many rounds it takes and whatever else comes meanwhile.
    const saved = this.versions.get<unknown>('backedUpFor')
    const had = new Set(Array.isArray(saved) ? saved : [])
    if (!first && going.every((v) => had.has(v))) return false
    mkdirSync(library.backupDir, { recursive: true })
    const stem = join(library.backupDir, `before-sync-${timestampForFile(this.host.now())}`)
    let path = `${stem}.${BACKUP_EXTENSION}`
    for (let n = 2; existsSync(path); n++) path = `${stem}-${n}.${BACKUP_EXTENSION}`
    await this.wait(exportBackup(library, path, appVersion))
    this.versions.set('backedUp', true)
    this.versions.set('backedUpFor', going)
    const older = readdirSync(library.backupDir).filter((name) => name.startsWith('before-sync-') && name.endsWith(`.${BACKUP_EXTENSION}`)).sort()
    for (const name of older.slice(1, -KEEP_BACKUPS)) rmSync(join(library.backupDir, name), { force: true })
    return true
  }

  // ---------------------------------------------------------------- pictures coming in

  private refsOf(item: StateItem): Array<[string, PictureRef]> {
    const kind = kindOf(item.key)
    if (item.value === null || (kind !== 'note' && kind !== 'entry') || !item.value.includes('"sha256"')) return []
    const value: unknown = JSON.parse(item.value)
    return this.items.fits(item.key, value) ? Object.entries((value as NoteValue).pictures) : []
  }

  private async fetchPictures(folder: CloudFolder, state: Incoming, from: string | null): Promise<{ rows: Map<string, AttachmentRow>; notHere: Set<ItemKey>; rushed: boolean }> {
    const { db } = this.host.library
    const rows = new Map<string, AttachmentRow>()
    const wanted = new Map<string, PictureRef>()
    const users = new Map<ItemKey, string[]>()
    let since = performance.now()
    for (const item of state.items) {
      if (performance.now() - since > BREATH_MS) {
        await this.breathe()
        since = performance.now()
      }
      const refs = this.refsOf(item).filter(([id]) => !db.getAttachment(id))
      if (refs.length === 0) continue
      users.set(item.key, refs.map(([id]) => id))
      for (const [id, ref] of refs) wanted.set(id, ref)
    }
    const notHere = new Set<ItemKey>()
    if (wanted.size === 0) return { rows, notHere, rushed: false }
    const names = new Set(await this.wait(folder.list('pictures')))
    const until = performance.now() + PICTURE_ROUND_MS
    let left = wanted.size
    let rushed = false
    for (const [id, ref] of wanted) {
      this.at('in', from, left--)
      if (performance.now() > until) {
        rushed = true
        break
      }
      const row = await this.fetchPicture(folder, names, id, ref)
      if (row) rows.set(id, row)
    }
    for (const [key, ids] of users) {
      if (ids.every((id) => rows.has(id))) continue
      const item = state.items.find((one) => one.key === key)!
      const mark = `${key}:${item.v}`
      const since = Math.min(this.waiting.get(mark) ?? this.host.now(), this.host.now())
      this.waiting.set(mark, since)
      // Long enough: it comes in, and its pictures when they arrive (`mend`).
      if (this.host.now() - since < PICTURES_MS) notHere.add(key)
      else this.waiting.delete(mark)
    }
    this.awaited += new Set([...notHere].flatMap((key) => users.get(key)!.filter((id) => !rows.has(id)))).size
    return { rows, notHere, rushed }
  }

  /** One picture out of the folder into the attachments; null when it is not there yet, or not whole. `late`: also without its small one, which may never come. */
  private async fetchPicture(folder: CloudFolder, names: ReadonlySet<string>, id: string, ref: PictureRef, late = false): Promise<AttachmentRow | null> {
    const load = async (sha: string): Promise<Buffer | null> => {
      if ((this.slow.get(sha) ?? 0) > performance.now()) return null
      if (!names.has(sha)) {
        if (names.has(`.${sha}.icloud`)) folder.fetch('pictures', sha)
        return null
      }
      try {
        const bytes = await this.wait(folder.read('pictures', sha))
        const whole = sha256Hex(bytes) === sha && sniffImage(bytes) !== null
        this.slow.delete(sha)
        if (whole) this.bad.delete(sha)
        else if (!this.bad.has(sha)) {
          this.bad.add(sha)
          this.tellBad = this.unsent = true
        }
        return whole ? bytes : null
      } catch (error) {
        if (error instanceof Stopped) throw error
        // One that is still coming down does not stop the others.
        if (error instanceof TooSlow) this.slow.set(sha, performance.now() + SLOW_MS)
        return null
      }
    }
    const bytes = await load(ref.sha256)
    if (!bytes) return null
    const preview = ref.preview ? await load(ref.preview) : null
    if (ref.preview && !preview && !late) return null
    return this.wait(
      this.host.library.attachments.bring({ id, bytes, sha256: ref.sha256, name: ref.originalName, width: ref.width, height: ref.height, createdAt: ref.createdAt, preview: preview && { bytes: preview, width: 0, height: 0 } })
    )
  }

  /** A picture whose file is gone from this disk (an older copy of the notes put back, a file deleted by hand) comes out of the cloud folder again. Once after each start. */
  private async lookForFiles(): Promise<void> {
    const { db, attachments } = this.host.library
    const names = await this.wait(readdir(attachments.dir).catch(() => null))
    if (!names) return
    this.filesSeen = true
    const files = new Set(names)
    for (const [id, { ref, missing }] of [...this.versions.pictures]) {
      const row = missing || files.has(`${id}${EXTENSIONS[ref.mime] ?? '.png'}`) ? null : db.getAttachment(id)
      if (row && !files.has(row.fileName)) this.versions.keepPicture(id, ref, true)
    }
  }

  /** Pictures that had not come when their note did. */
  private async mend(folder: CloudFolder): Promise<boolean> {
    if (!this.filesSeen) await this.lookForFiles()
    const missing = [...this.versions.pictures].filter(([, picture]) => picture.missing)
    if (missing.length === 0) return false
    const { db } = this.host.library
    const names = new Set(await this.wait(folder.list('pictures')))
    this.areAwaited(missing.map(([id]) => id))
    const until = performance.now() + PICTURE_ROUND_MS
    for (const [id, { ref }] of missing) {
      if (performance.now() > until) return true
      const row = await this.fetchPicture(folder, names, id, ref, true)
      if (!row) continue
      if (db.getAttachment(id)) db.mendAttachment(row)
      else if (db.isAttachmentReferenced(id)) db.insertAttachment(row)
      this.versions.keepPicture(id, ref)
      this.hasCome(id)
      this.mended = true
      this.tell(false)
    }
    return false
  }

  // ---------------------------------------------------------------- putting it in

  /** As many of the jobs as fit in a breath, in one transaction; the versions are written after it (docs/SYNC.md, "A round"). */
  private putSome(jobs: StateItem[], done: Set<StateItem>, leave: ReadonlySet<ItemKey>, rows: ReadonlyMap<string, AttachmentRow>): void {
    const { library } = this.host
    const changes = new Map<ItemKey, Change>()
    const purge: Array<{ key: ItemKey; item: StateItem | null }> = []
    const news = nothingNew()
    const taken: StateItem[] = []
    const twins = new Set<ItemKey>()
    const pictures = new Map<string, { ref: PictureRef; missing: boolean }>()
    let left = 0
    library.db.transaction(() => {
      const since = performance.now()
      let boardIsOld = this.before !== null && jobs.length > 0 && ['board', 'pins'].includes(kindOf(jobs[0]!.key))
      while (left < jobs.length && (left === 0 || performance.now() - since < BREATH_MS)) {
        const item = jobs[left]!
        const kind = kindOf(item.key)
        if ((kind === 'board' || kind === 'pins') && boardIsOld) {
          // Of thousands of notes that alone is a breath.
          if (left > 0 && performance.now() - since > BREATH_MS / 5) break
          library.db.saveLayout(library.db.getLayout())
          boardIsOld = false
        }
        left++
        const live = (): boolean => kind === 'note' && library.db.getNote(idOf(item.key))?.deletedAt === null
        const was = live()
        if (!this.putOne(item, changes, purge, news, twins, rows, pictures)) continue
        taken.push(item)
        if (live() !== was) boardIsOld = true
      }
      const settled = settleTwins(library, this.items, [...twins, ...this.twins], leave)
      this.twins = new Set(settled.later)
      for (const key of settled.touched) this.note(news, key)
      for (const key of settled.drop) purge.push({ key, item: null })
      // At the last of them, or a board of thousands is put right again and again.
      if (left === jobs.length && (boardIsOld || settled.touched.length > 0)) library.db.saveLayout(library.db.getLayout())
      this.versions.expect(changes)
    })
    const late = new Set([...pictures].flatMap(([id, picture]) => (picture.missing ? [id] : [])))
    if (late.size > 0) this.areLate(late)
    for (const [id, { ref, missing }] of pictures) this.versions.keepPicture(id, ref, missing)
    this.purge(purge, changes, taken)
    this.versions.write(changes, true)
    // They have to hear that this one has it: what both have had is the base of the next merge.
    if (taken.length > 0) this.mark(this.host.now())
    jobs.splice(0, left)
    for (const item of taken) {
      done.add(item)
      this.waiting.delete(`${item.key}:${item.v}`)
    }
    this.gather(news)
  }

  private putTwins(leave: ReadonlySet<ItemKey>): void {
    this.putSome([], new Set(), leave, new Map())
  }

  /** Deleted for good there, or put together with its twin: it goes from here with its pictures. */
  private purge(purge: ReadonlyArray<{ key: ItemKey; item: StateItem | null }>, changes: Map<ItemKey, Change>, taken: StateItem[]): void {
    if (purge.length === 0) return
    this.host.library.purge(purge.map(({ key }) => idOf(key)))
    for (const { key, item } of purge) {
      if (item === null) continue
      changes.set(key, this.tombstone(item, this.versions.items.get(key)))
      taken.push(item)
    }
  }

  private note(news: SyncApplied, key: ItemKey): void {
    const kind = kindOf(key)
    const id = idOf(key)
    if (kind === 'note') {
      const live = this.host.library.db.getNote(id)?.deletedAt === null
      ;(live ? news.notes : news.notesGone).push(id)
      if (!live) news.board = true
    } else if (kind === 'board') news.board = true
    else if (kind === 'pins') news.pins = true
    else if (kind === 'entry' || kind === 'config') news.journal = true
  }

  /** Whether it is in. Not when he changed it since it was looked at: then it is another question, for the next round. */
  private putOne(item: StateItem, changes: Map<ItemKey, Change>, purge: Array<{ key: ItemKey; item: StateItem | null }>, news: SyncApplied, twins: Set<ItemKey>, rows: ReadonlyMap<string, AttachmentRow>, pictures: Map<string, { ref: PictureRef; missing: boolean }>): boolean {
    const { key } = item
    const { db } = this.host.library
    const known = this.versions.items.get(key)
    const kind = kindOf(key)
    const stamp = this.items.stampOf(key)
    if ((known && !known.gone ? stamp !== known.stamp : stamp !== null) && !this.isOurs(key)) return false
    const is = verdict(known, item)
    if (known && (is === 'same' || is === 'keep')) {
      this.agree(changes, item, known, is)
      return true
    }
    if (!known && item.gone) {
      changes.set(key, this.tombstone(item, known))
      return true
    }
    const seen = known ? [...known.seen, known.v, ...item.seen, item.v] : [...item.seen]
    if (item.gone) {
      if (kind !== 'note' && kind !== 'entry') {
        changes.set(key, { ...known!, seen: short(seen, known!.v) })
        return true
      }
      if (is === 'clash') {
        // He went on with it here: it stays, and lives on there too.
        const v = this.versions.nextName()
        changes.set(key, { ...known!, v, seen: short(seen, v), bases: [] })
        this.alive.add(idOf(key))
        return true
      }
      return this.takeAway(item, known!, changes, purge, news)
    }
    const theirs: unknown = JSON.parse(item.value ?? GONE_TEXT)
    // Nothing of ours, or of an app that knows more kinds of it: left alone.
    if (!this.items.fits(key, theirs)) return true
    for (const [id, ref] of this.refsOf(item)) {
      if (db.getAttachment(id)) continue
      const row = rows.get(id)
      db.insertAttachment(row ?? { ...ref, id, fileName: `${id}${EXTENSIONS[ref.mime] ?? '.png'}`, previewName: null })
      pictures.set(id, { ref, missing: !row })
      // The values read back below show it already.
      this.versions.pictures.set(id, { ref, missing: !row })
    }
    let value = this.items.onAccountsHere(key, theirs)
    let mine: { v: string; at: number } | null = null
    let was: WithValue[] = []
    const ours = known && !known.gone ? this.versions.value(key) : null
    // Of a day of the market the fuller one stays, whichever is the later: an older copy of the notes can have fewer minutes.
    if ((is === 'clash' || kind === 'candles') && ours !== null) {
      // The setup every app starts with never stands against one he has made. A day of the market has no such time.
      if (kind !== 'board' && kind !== 'pins' && kind !== 'candles' && known!.at > 0 !== item.at > 0) {
        if (known!.at > 0) {
          changes.set(key, { ...known!, seen: short(seen, known!.v) })
          return true
        }
      } else {
        const { value: base, before } = this.baseOf(key, known!, item)
        was = before
        const merged = this.items.merge(key, { base, here: JSON.parse(ours), hereAt: known!.at, theirs, theirsAt: item.at })!
        const h = hashOf(canon(merged.value))
        const at = Math.max(known!.at, item.at)
        if (merged.spare !== undefined) this.keepSpare(key, merged.spare, at, news)
        if (h === known!.h && !(kind === 'pins' && this.alive.size > 0)) {
          const v = is === 'clash' ? known!.v : this.versions.nextName()
          changes.set(key, { ...known!, v, seen: short(seen, v), bases: basesWith(known, theirBase(item), ...was) })
          return true
        }
        // Also when it comes out as they have it: under their name nobody would know that ours is in it.
        value = h === item.h ? theirs : merged.value
        if (is === 'clash') mine = { v: this.versions.nextName(), at }
      }
    }
    if (kind === 'note') this.before?.put.add(idOf(key))
    if (known?.gone) this.alive.add(idOf(key))
    if (kind === 'pins') {
      const pinned = withPins(value as string[], ours === null ? [] : (JSON.parse(ours) as string[]), theirs as string[], this.alive)
      if (pinned !== value && hashOf(canon(pinned)) !== item.h) mine ??= { v: this.versions.nextName(), at: Math.max(known?.at ?? 0, item.at) }
      value = pinned
    }
    if (kind === 'config') value = this.items.withUsedAccounts(value)
    // Not as they have it: they have to hear so.
    if ((kind === 'config' || kind === 'entry') && value !== theirs && mine === null && hashOf(canon(value)) !== item.h) mine = { v: this.versions.nextName(), at: Math.max(known?.at ?? 0, item.at) }
    this.items.put(key, value, mine?.at ?? item.at)
    this.note(news, key)
    if (kind === 'note' || kind === 'entry') twins.add(key)
    const now = this.items.read(key)
    if (!now) return true
    const h = hashOf(now.text)
    const at = mine?.at ?? item.at
    const bases = basesWith(known, theirBase(item))
    const sent = known?.sent ?? null
    if (mine || ((kind === 'board' || kind === 'pins') && h !== item.h)) {
      // Made out of both. (Of the board: with the notes that are only here.)
      const v = mine?.v ?? this.versions.nextName()
      changes.set(key, { v, h, at, seen: short([...seen, item.v], v), gone: false, binned: false, bases: known && this.versions.mayBeThere(known) ? basesWith(known, theirBase(item), ownBase(known), ...was) : basesWith(known, theirBase(item), ...was), local: null, stamp: now.stamp, sent, value: now.text })
    } else {
      changes.set(key, { v: item.v, h: item.h, at, seen: short(seen, item.v), gone: false, binned: false, bases: settledBases(bases), local: h === item.h ? null : h, stamp: now.stamp, sent, value: item.value! })
    }
    return true
  }

  /** The board and the pins, when they are what was looked at last. */
  private boardNow(): Engine['before'] {
    const is = (key: ItemKey): boolean => this.items.stampOf(key) === this.versions.items.get(key)?.stamp
    if (!is('board/all') || !is('pins/all')) return null
    return { board: JSON.parse(this.versions.value('board/all') ?? '[]') as BoardValue, pins: JSON.parse(this.versions.value('pins/all') ?? '[]') as string[], put: new Set() }
  }

  /** Whether the board or the pins are other than they were only by the notes that came in and went. */
  private isOurs(key: ItemKey): boolean {
    const { before } = this
    const { db } = this.host.library
    if (!before) return false
    if (key === 'pins/all') {
      const pins = db.getAllPins()
      return canon(before.pins.filter((id) => pins.includes(id))) === canon(pins)
    }
    if (key !== 'board/all') return false
    const board = db.getLayout().rows.map((row) => row.notes)
    const had = new Set(before.board.flat())
    return board.flat().every((id) => had.has(id) || before.put.has(id)) && sameOrder(before.board, board)
  }

  /**
   * The newest version both have had. Where there are two and neither was made from the other (both
   * computers put the same two together, and went on), it is the two of them in one: what either
   * had, and is not in one side any more, was taken away there. Both computers find the same.
   */
  private baseOf(key: ItemKey, known: Kept, item: StateItem): { value: unknown; before: WithValue[] } {
    const found = new Map<string, { base: Based; value: unknown }>()
    const add = (bases: readonly Based[], values: () => unknown[], own: { h: string; value: () => string | null }): void => {
      let list: unknown[] | null = null
      for (const [nth, base] of bases.entries()) {
        if (found.has(base.v) || !knows(known, base.v) || !knows(item, base.v)) continue
        const said = base.h === own.h ? own.value() : null
        const value: unknown = said !== null ? JSON.parse(said) : (list ??= values())[nth]
        if (value !== null && value !== undefined) found.set(base.v, { base, value })
      }
    }
    add(known.bases, () => this.versions.baseValues(key), { h: known.h, value: () => this.versions.value(key) })
    add(item.bases, () => (item.baseValues ? (JSON.parse(item.baseValues) as unknown[]) : []), { h: item.h, value: () => item.value })
    const all = [...found.values()]
    const last = all.filter(({ base }) => !all.some((other) => other.base.v !== base.v && knows(other.base, base.v) && !(knows(base, other.base.v) && base.v > other.base.v))).sort((a, b) => (isLater(a.base, b.base) ? 1 : -1))
    if (last.length === 0) return { value: null, before: [] }
    const kept = ({ base, value }: { base: Based; value: unknown }): WithValue[] => [{ ...base, of: BEFORE, value: canon(value) }]
    if (last.length === 1) return { value: last[0]!.value, before: kept(last[0]!) }
    // What those came from themselves, where it is known: what one of them had taken away is not in the two of them in one.
    const first = all.filter(({ base }) => !last.some((one) => one.base.v === base.v) && last.every((one) => knows(one.base, base.v))).sort((a, b) => (isLater(a.base, b.base) ? -1 : 1))[0]
    const { value } = last.reduce((one, { base, value }) => ({ base, value: this.items.merge(key, { base: first?.value ?? null, here: one.value, hereAt: one.base.at, theirs: value, theirsAt: base.at })?.value ?? value }))
    return { value, before: first ? kept(first) : [] }
  }

  /** What one of them wrote and the one value has no place for: in Trash, under the same id on both. */
  private keepSpare(key: ItemKey, spare: unknown, at: number, news: SyncApplied): void {
    const { db } = this.host.library
    const kind = kindOf(key)
    const id = spareId(key, spare)
    if ((kind !== 'note' && kind !== 'entry') || (kind === 'note' ? db.getNote(id) : db.getEntry(id))) return
    this.items.put(`${kind}/${id}`, { ...(spare as NoteValue | EntryValue), deletedAt: at, ...(kind === 'note' ? { trashOrigin: null } : {}) }, at)
    this.note(news, `${kind}/${id}`)
  }

  /** Deleted for good there, and unchanged here since. */
  private takeAway(item: StateItem, known: Kept, changes: Map<ItemKey, Change>, purge: Array<{ key: ItemKey; item: StateItem | null }>, news: SyncApplied): boolean {
    const { db } = this.host.library
    const { key } = item
    const id = idOf(key)
    const isNote = kindOf(key) === 'note'
    const note = isNote ? db.getNote(id) : null
    const here = isNote ? note : db.getEntry(id)
    if (!here) {
      changes.set(key, this.tombstone(item, known))
      return true
    }
    if (isNote) news.notesGone.push(id)
    else news.journal = true
    news.board ||= isNote
    if (note && note.deletedAt === null && isContentEmpty(note.title, note.content)) {
      // A note left empty goes without a trace, as it did there.
      db.discardEmptyNote(id)
      changes.set(key, this.tombstone(item, known))
      return true
    }
    if (here.deletedAt === null) {
      if (isNote) db.trashNote(id)
      else db.trashEntry(id)
    }
    if (here.deletedAt !== null || item.binned) {
      purge.push({ key, item })
      // Counted as taken once it is gone.
      return false
    }
    // It was not thrown away there, it was not in what was put back: it stays in Trash, here and there (`lookHere` makes that a version).
    changes.set(key, this.tombstone(item, known))
    return true
  }

  // ---------------------------------------------------------------- Q's memory

  private async takePages(pages: StateItem[], from: string): Promise<StateItem[]> {
    if (pages.length === 0) return []
    const done: StateItem[] = []
    const replace: Record<string, string> = {}
    const gone: string[] = []
    const add: Record<string, string> = {}
    const written: StateItem[] = []
    const added: StateItem[] = []
    const changes = new Map<ItemKey, Change>()
    for (const item of pages) {
      const id = idOf(item.key)
      const known = this.versions.items.get(item.key)
      const stamp = this.items.stampOf(item.key)
      if (known && !known.gone ? stamp !== known.stamp : stamp !== null) continue
      const is = verdict(known, item)
      const theirs: unknown = item.value === null ? null : JSON.parse(item.value)
      if (theirs !== null && !this.items.fits(item.key, theirs)) {
        done.push(item)
        continue
      }
      const ours = known && !known.gone ? this.versions.value(item.key) : null
      const fresh = known?.at === 0 && item.at > 0
      if (is === 'take' || ours === null || fresh) {
        if (theirs === null) gone.push(id)
        else replace[id] = theirs as string
        written.push(item)
      } else if (theirs === null || (item.at === 0 && known!.at > 0)) {
        // Ours has gone on since, or theirs is only what every app starts with.
        const v = theirs === null ? this.versions.nextName() : known!.v
        changes.set(item.key, { ...known!, v, seen: short([...known!.seen, known!.v, ...item.seen, item.v], v), bases: [] })
        done.push(item)
      } else {
        const merged = this.items.merge(item.key, { base: this.baseOf(item.key, known!, item).value, here: JSON.parse(ours), hereAt: known!.at, theirs, theirsAt: item.at })
        if (merged) {
          replace[id] = merged.value as string
          written.push(item)
        } else if (this.computer < from) {
          add[id] = theirs as string
          added.push(item)
        } else {
          // The other computer puts the two together, and we take what comes of it.
          done.push(item)
        }
      }
    }
    if (written.length > 0 && (await this.wait(this.host.takePage({ mode: 'replace', page: replace, gone })))) {
      for (const item of written) this.tookPage(item, changes, done)
    }
    if (added.length > 0 && (await this.wait(this.host.takePage({ mode: 'merge', page: add, gone: [] })))) {
      for (const item of added) this.tookPage(item, changes, done)
    }
    this.versions.write(changes)
    if (done.length > 0) this.mark(this.host.now())
    return done
  }

  private tookPage(item: StateItem, changes: Map<ItemKey, Change>, done: StateItem[]): void {
    const known = this.versions.items.get(item.key)
    const now = this.items.read(item.key)
    const is = verdict(known, item)
    const seen = [...(known ? [...known.seen, known.v] : []), ...item.seen]
    const bases = basesWith(known, theirBase(item))
    const sent = known?.sent ?? null
    done.push(item)
    if (is !== 'clash' || known!.at === 0) {
      if (item.gone || !now) {
        // Still here in another way: a version of ours at the next look.
        if (item.gone) changes.set(item.key, this.tombstone(item, known))
        return
      }
      const h = hashOf(now.text)
      changes.set(item.key, { v: item.v, h: item.h, at: item.at, seen: short(seen, item.v), gone: false, binned: false, bases: settledBases(bases), local: h === item.h ? null : h, stamp: now.stamp, sent, value: item.value! })
      return
    }
    const v = this.versions.nextName()
    const text = now?.text ?? GONE_TEXT
    const h = hashOf(text)
    changes.set(item.key, { v, h, at: Math.max(known!.at, item.at), seen: short([...seen, item.v], v), gone: !now, binned: false, bases: this.versions.mayBeThere(known!) ? basesWith(known, theirBase(item), ownBase(known!)) : basesWith(known, theirBase(item)), local: null, stamp: now?.stamp ?? '', sent, value: text })
  }

  // ---------------------------------------------------------------- telling the window

  private gather(news: SyncApplied): void {
    this.news.notes.push(...news.notes)
    this.news.notesGone.push(...news.notesGone)
    this.news.board ||= news.board || news.notes.length > 0
    this.news.pins ||= news.pins
    this.news.journal ||= news.journal
  }

  /** What came in is shown: at once, or once a second while a lot comes in. */
  private tell(now: boolean): void {
    const { notes, notesGone, board, pins, journal } = this.news
    if (notes.length + notesGone.length === 0 && !board && !pins && !journal && !this.mended) return
    if (!now && performance.now() - this.toldAt < 1000) return
    this.toldAt = performance.now()
    this.news = nothingNew()
    this.mended = false
    const gone = new Set(notesGone.filter((id) => this.host.library.db.getNote(id)?.deletedAt !== null))
    this.host.applied({ notes: [...new Set(notes)].filter((id) => !gone.has(id)), notesGone: [...gone], board, pins, journal })
  }

  // ---------------------------------------------------------------- send: everything this one has

  /** True when there is more to send at once. */
  private async send(folder: CloudFolder, own: readonly number[], how: 'quiet' | 'now'): Promise<boolean> {
    const { versions } = this
    const now = this.host.now()
    // His clock was fast and is right again: nothing was written later than now.
    this.changedAt = Math.min(this.changedAt, now)
    if (this.dirtyAt !== null) this.dirtyAt = Math.min(this.dirtyAt, now)
    // Someone emptied the folder: it is filled again.
    const missing = !own.includes(this.counter) || this.counter === 0
    if (!this.unsent && !missing) return false
    // The app was updated: the other computer shows which version is here.
    let dirty = missing || this.tellBad || this.again.size > 0 || versions.get('app') !== this.host.appVersion
    for (const item of versions.items.values()) if (item.sent !== item.v) dirty = true
    if (!dirty) {
      this.unsent = false
      this.dirtyAt = null
      return false
    }
    if (how === 'quiet' && !missing && now - this.changedAt < QUIET_MS && now - (this.dirtyAt ?? now) < LONGEST_MS) return false
    if (versions.items.size === 0) return false
    this.at('out')
    const pictures = await this.sendPictures(folder)
    if (!pictures) return true
    const counter = this.counter + 1
    const names = new Map<ItemKey, string>()
    for (const [key, item] of versions.items) names.set(key, item.v)
    const head: StateHead = {
      format: STATE_FORMAT, computer: this.computer, counter, name: nameHere(this.host.platform), app: this.host.appVersion, at: now,
      took: Object.fromEntries(Object.values(this.peers).map((peer) => [peer.id, peer.taken])), was: this.was(),
      ...(this.bad.size > 0 ? { bad: [...this.bad] } : {})
    }
    this.tellBad = false
    const bytes = await this.wait(packState(head, pictures, this.all()))
    const home = join('computers', this.computer)
    const old = own.filter((number) => number <= counter - KEEP_STATES).sort((a, b) => a - b)
    // The oldest one is the same as the last time: it was not to be written over, or it never opened, and the app has
    // been started again since. A new file goes then.
    const isStuck = old.length > 0 && old[0] === versions.get<number | null>('oldest')
    // Known as ours before it is there: a crash in between never makes it a stranger's.
    versions.together(() => {
      this.counter = counter
      versions.set('counter', counter)
      versions.set('written', { counter, size: bytes.length })
      versions.set('app', this.host.appVersion)
      versions.set('oldest', old[0] ?? null)
    })
    const over = old.length > 0 && !isStuck && (await this.wait(folder.writeOver(home, stateName(old[0]!), stateName(counter), bytes)))
    if (over) old.shift()
    else await this.wait(folder.write(home, stateName(counter), bytes))
    const sent = [...names]
    for (let from = 0; from < sent.length; from += 4 * BREATH_ITEMS) {
      if (from > 0) await this.breathe()
      versions.allSent(sent.slice(from, from + 4 * BREATH_ITEMS))
    }
    if (!versions.get('unheard')) versions.set('unheard', { counter, at: now })
    this.unsent = this.again.size > 0 || [...versions.items].some(([key, item]) => names.get(key) !== item.v)
    this.dirtyAt = this.unsent ? now : null
    // One at a time as new ones come: OneDrive has something to say when many files go at once.
    for (const number of old.slice(0, 2)) await this.wait(folder.remove('computers', this.computer, stateName(number)))
    return false
  }

  private async *all(): AsyncIterable<StateItem> {
    let after = ''
    for (;;) {
      const rows = this.versions.page(after, 50)
      if (rows.length === 0) return
      for (const { key, value, base } of rows) {
        const { v, h, at, seen, gone, binned, bases } = this.versions.items.get(key)!
        yield { key, v, h, at, seen, gone, binned, bases, value, baseValues: base }
      }
      after = rows[rows.length - 1]!.key
      await this.breathe()
    }
  }

  /** The pictures every item needs, there before the state that needs them. Null: not all yet, go on at once. */
  private async sendPictures(folder: CloudFolder): Promise<string[] | null> {
    const { db, attachments } = this.host.library
    const needed: string[] = []
    const held: string[] = []
    const files = new Map<string, string>()
    for (const [id, { ref, missing }] of this.versions.pictures) {
      const row = db.getAttachment(id)
      if (!row || !db.isAttachmentReferenced(id)) continue
      needed.push(ref.sha256, ...(ref.preview ? [ref.preview] : []))
      if (missing || row.sha256 !== ref.sha256) continue
      files.set(ref.sha256, attachments.originalPath(row))
      if (ref.preview && row.previewName) files.set(ref.preview, attachments.pathOf(row.previewName))
    }
    if (files.size > 0) {
      const names = new Set(await this.wait(folder.list('pictures')))
      const open = [...files].filter(([sha]) => this.again.has(sha) || (!names.has(sha) && !names.has(`.${sha}.icloud`)))
      const until = performance.now() + PICTURE_ROUND_MS
      let left = open.length
      for (const [sha, path] of open) {
        if (performance.now() > until) return null
        this.at('out', null, left--)
        const bytes = await this.wait(
          readFile(path).catch((error: unknown) => {
            if (!isGone(error)) held.push(sha)
            return null
          })
        )
        // Damaged or gone here: whoever has it whole sends it.
        if (!bytes || sha256Hex(bytes) !== sha) continue
        await this.wait(folder.write('pictures', sha, bytes))
        this.again.delete(sha)
      }
    }
    // The others are not whole here either.
    this.again.clear()
    // Only held just now (a virus scanner): it goes with the next round. Not for ever, for every time a whole state goes with it.
    for (const sha of held) {
      const times = (this.held.get(sha) ?? 0) + 1
      this.held.set(sha, times)
      if (times <= HELD_TIMES) this.again.add(sha)
    }
    return [...new Set(needed)]
  }
}

/** `pins` with the ones of notes that live on after all, where they were. */
function withPins(pins: string[], here: string[], theirs: string[], alive: ReadonlySet<string>): string[] {
  let out = pins
  for (const list of [here, theirs]) {
    for (const [index, id] of list.entries()) {
      if (!alive.has(id) || out.includes(id)) continue
      const after = out.indexOf(list[index - 1] ?? '')
      out = [...out.slice(0, after + 1), id, ...out.slice(after + 1)]
    }
  }
  return out
}

type WithValue = Change['bases'][number]
const theirBase = (item: StateItem): WithValue => ({ v: item.v, h: item.h, at: item.at, seen: item.seen, of: item.from!, value: item.value })
/** One of ours, before it goes on: another computer may have gone on from it too. */
const ownBase = ({ v, h, at, seen }: Kept): WithValue => ({ v, h, at, seen, of: '' })
/** Of each computer the newest. */
function basesWith(known: Kept | undefined, ...more: WithValue[]): WithValue[] {
  return [...more, ...(known?.bases ?? []).filter((base) => !more.some((one) => one.of === base.of))].slice(0, MOST_BASES)
}
/** What both had when two versions of it were put together: kept until both say the same again. */
const BEFORE = 'before'
const settledBases = (bases: WithValue[]): WithValue[] => bases.filter((base) => base.of !== BEFORE)

/** Whether two arrangements say the same of the notes that are in both. */
function sameOrder(a: BoardValue, b: BoardValue): boolean {
  const [one, two] = [new Set(a.flat()), new Set(b.flat())]
  const only = (rows: BoardValue, ids: ReadonlySet<string>): string => canon(rows.map((row) => row.filter((id) => ids.has(id))).filter((row) => row.length > 0))
  return only(a, two) === only(b, one)
}

const EXTENSIONS: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' }

function nothingNew(): SyncApplied {
  return { notes: [], notesGone: [], board: false, pins: false, journal: false }
}

/** What a Mac answers when he did not let the app into the folder. */
/** Something about the folder, not a mistake of ours. OneDrive that is off answers with codes of all kinds. */
const isCloud = (error: unknown): boolean => error instanceof CloudAway || (typeof (error as { code?: unknown } | null)?.code === 'string' && typeof (error as { syscall?: unknown }).syscall === 'string')
