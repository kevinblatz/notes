/**
 * "Sync computers": his PC and his Mac keep the same notes, through a cloud folder both have. One
 * button turns it on; after that the panel only says how it stands. How it works: docs/SYNC.md.
 */
import { useState } from 'react'
import type { SyncPeer, SyncPlace, SyncState, SyncTrouble } from '@shared/sync/types'
import { cleanMessage } from '../state/saver'
import { appNow, useStore } from '../state/store'
import { startSyncWith, stopSync } from '../state/sync'
import { Sheet } from './Sheet'

const NAMES = ['OneDrive', 'iCloud Drive', 'Google Drive', 'Dropbox']
/** On his other computer the same button is there only for a place both find by themselves. */
const isKnown = (name: string): boolean => NAMES.some((known) => name.startsWith(known))

const pictures = (count: number): string => (count > 0 ? `: ${count.toLocaleString('en-US')} ${count === 1 ? 'picture' : 'pictures'} to go.` : '…')

/** "2:41 PM", with its day when that is not today. */
export function lastChange(at: number, now: number): string {
  const time = new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const day = (moment: number): string => new Date(moment).toDateString()
  return day(at) === day(now) ? time : `${new Date(at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`
}

const list = (names: string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and your ${names[names.length - 1]}`)

function troubleWords(trouble: SyncTrouble, place: string, other: string): string {
  if (trouble === 'older-app') return 'Update Trading Notes on this computer. Your other one has a newer version, and until then nothing new comes from it.'
  if (trouble === 'not-arriving') return `What you write here hasn't reached your ${other} for a day. Check that ${place} is running on both computers and has room.`
  if (trouble === 'full') return `${place} is full. What you write is safe on this computer and goes over when there is room.`
  return `${place} can't be reached. What you write is safe on this computer and goes over when it's back.`
}

/** How it stands, in a sentence or two. */
export function syncWords(state: SyncState, now: number): string[] {
  const place = state.place?.name ?? 'The folder'
  const said: string[] = []
  const working = state.working
  if (state.peers.length > 0) {
    const names = (those: SyncPeer[]): string => list(those.map((peer) => peer.name))
    const [stopped, behind] = [state.peers.filter((peer) => peer.stopped), state.peers.filter((peer) => peer.behind && !peer.stopped)]
    const calm = !working && !state.trouble
    const same = calm && !state.checking && !state.waiting && !state.unsent && stopped.length + behind.length === 0
    const last = (peer: SyncPeer): string => `Last change from ${state.peers.length === 1 && same ? 'it' : `your ${peer.name}`}: ${lastChange(peer.lastTakenAt!, now)}.`
    if (same) said.push(`Same as your ${names(state.peers)}.`)
    else if (calm) {
      if (state.waiting) said.push(`Something new from your ${names(state.peers)} comes in when you pause.`)
      else if (state.checking) said.push(`Looking in ${place} for what is new…`)
      else if (state.unsent) said.push(`What you just wrote goes to ${place} in a moment.`)
      if (stopped.length > 0) said.push(`Syncing is stopped on your ${names(stopped)}. What you write waits in ${place} until you turn it on there again.`)
      if (behind.length > 0 && !state.unsent) said.push(`What you wrote is in ${place}. Your ${names(behind)} takes it in when Trading Notes is open there.`)
    }
    if (working?.way !== 'in') said.push(...state.peers.filter((peer) => peer.lastTakenAt !== null).map(last))
  } else if (!working && !state.trouble && (state.checking || state.unsent)) {
    said.push(state.checking ? `Looking in ${place}…` : `Your notes go to ${place} in a moment.`)
  } else if (!working && !state.trouble) {
    said.push(`Your notes are in ${place} now. On your other computer: gear, Sync computers, ${isKnown(place) ? `Use ${place}` : 'Choose another folder, and pick this same one'}.`)
  }
  if (working?.way === 'in') said.unshift(`Bringing in your ${working.from ?? 'other computer'}'s notes${pictures(working.pictures)}`)
  if (working?.way === 'out') said.unshift(`Putting your notes in ${place}${pictures(working.pictures)}`)
  return said
}

export function SyncPanel() {
  const state = useStore((s) => s.sync)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = (work: () => Promise<void>): void => {
    setBusy(true)
    setError(null)
    void work()
      .catch((problem: unknown) => setError(cleanMessage(problem)))
      .finally(() => setBusy(false))
  }

  const holding = state?.places.filter((place) => place.holds !== null) ?? []
  const use = (place: SyncPlace) => (
    <button key={place.id} type="button" className={holding.length === 0 ? 'primary-button' : 'small-button'} disabled={busy} onClick={() => run(() => startSyncWith(place))} data-testid={`sync-use-${place.id}`}>
      Use {place.name}
    </button>
  )

  return (
    <Sheet title="Sync computers" testId="sync">
      {state === null ? null : state.on ? (
        <section className="setting-section">
          <div role="status" data-testid="sync-status">
            {syncWords(state, appNow()).map((words, index) => (
              <p key={words} className={index === 0 ? 'setting-label' : 'setting-help'}>{words}</p>
            ))}
          </div>
          {state.trouble ? <p className="setting-warning" role="alert" data-testid="sync-trouble">{troubleWords(state.trouble, state.place?.name ?? 'The folder', list(state.peers.map((peer) => peer.name)) || 'other computer')}</p> : null}
          <p className="setting-help">Each computer keeps its own size, colors and hotkeys.</p>
          <p className="setting-help">Replay videos stay on the computer they were made on.</p>
          <button type="button" className="link-button" disabled={busy} onClick={() => run(stopSync)} data-testid="sync-stop">
            Stop syncing on this computer
          </button>
          <p className="setting-help">Stopping deletes nothing, here or on your other computer.</p>
        </section>
      ) : (
        <section className="setting-section">
          {holding.map((place) => (
            <div key={place.id} className="sync-holds">
              <p className="setting-label">Your {place.holds}'s notes are in {place.name}.</p>
              <button type="button" className="primary-button" disabled={busy} onClick={() => run(() => startSyncWith(place))} data-testid="sync-bring">
                Bring them here
              </button>
            </div>
          ))}
          <p className="setting-help">
            Keep your PC and your Mac the same: notes, trades, pictures and what Q remembers. It goes through a cloud folder you already have, in your own account.
          </p>
          {state.looking ? (
            <p className="setting-help" role="status" data-testid="sync-looking">Looking for your cloud folders…</p>
          ) : state.places.length === 0 ? (
            <p className="setting-help" data-testid="sync-none">Install OneDrive, iCloud Drive, Google Drive or Dropbox on both computers and sign in, then come back here.</p>
          ) : null}
          {state.looking ? null : <div className="button-row sync-places">
            {state.places.filter((place) => place.holds === null).map(use)}
            <button type="button" className="small-button" disabled={busy} onClick={() => run(() => startSyncWith(null))} data-testid="sync-choose">
              Choose another folder…
            </button>
          </div>}
        </section>
      )}
      {error ? <p className="setting-warning" role="alert">{error}</p> : null}
    </Sheet>
  )
}
