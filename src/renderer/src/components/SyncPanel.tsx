/**
 * "Sync computers": his PC and his Mac keep the same notes, through a cloud folder both have. One
 * button turns it on; after that the panel only says how it stands. How it works: docs/SYNC.md.
 */
import { useEffect, useState } from 'react'
import type { SyncPlace } from '@shared/sync/types'
import { cleanMessage } from '../state/saver'
import { appNow, useStore } from '../state/store'
import { lookAgain, startSyncWith, stopSync } from '../state/sync'
import { Sheet } from './Sheet'
import { list, syncWords, troubleWords, versionWords } from './syncWords'

const LOOK_AGAIN_MS = 3000

export function SyncPanel() {
  const state = useStore((s) => s.sync)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isOff = state?.on === false
  useEffect(() => {
    if (!isOff) return
    const timer = setInterval(lookAgain, LOOK_AGAIN_MS)
    return () => clearInterval(timer)
  }, [isOff])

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
          <p className="setting-help" data-testid="sync-version">{versionWords(state)}</p>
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
