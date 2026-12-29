/**
 * The copies made when Trading Notes was updated (Settings → Backup and import), and the way back.
 *
 * The first time a new version starts, the app copies his notes database and Q's stores before
 * anything changes (src/main/store/upgradeCopy.ts). Here he sees each copy, what it holds and what
 * it left in place, and can restore one: the app restarts and puts it back before anything opens,
 * after copying aside what is there now, so a restore can itself be undone.
 */
import { useEffect, useState } from 'react'
import { capitalized, COPY_ITEM_LABELS, copyTitle, copyWhen, countsLine, doubledLine, forgottenWordsLine, remarkedLine, restoreWarning, startNotice, typedSaidLine, type RestoreReport, type UpgradeCopy, type UpgradeStatus } from '@shared/upgrade'
import { flushAll, openPanel, toast } from '../state/actions'
import { cleanMessage } from '../state/saver'
import { appNow } from '../state/store'

const UNSAVED = 'What you were writing could not be saved yet, so nothing was restored. Go back to it and try again first.'

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`
const megabytes = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)
/** Chicago's clock, like every other time he sees. */
const when = (ms: number): string => new Date(ms).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

async function readStatus(): Promise<UpgradeStatus | null> {
  return window.tnUpgrade ? window.tnUpgrade.status() : null
}

/** "Restored the copy …", in the words Settings and the start-up notice both use. */
function restoreLine(report: RestoreReport, copies: UpgradeCopy[]): string {
  if (!report.ok) return `The restore did not happen: ${report.error}`
  const copy = copies.find((item) => item.name === report.name)
  const what = copy ? `the copy “${copyTitle(copy)}” from ${when(copy.createdAt)}` : 'the copy you chose'
  return `Restored ${what}. What was here just before is kept as a copy too, so this can be undone.`
}

let announced = false

/**
 * Once, after the window first loads: a quiet line when this start made a copy, restored one, or
 * could not make one, and when it marked trades said only again that an older version had saved
 * without the mark. Nothing when no new version started. And once in a journal's life, at the
 * first start with the rule that a typed trade is said only until its file comes in, how many of
 * his that is (`typedSaidLine`): a plain line he closes with its X, never said again. The same when a
 * start took second copies of a trade out of his figures (`doubledLine`), and once for the slips taken
 * out of his dictionary (`forgottenWordsLine`).
 */
export async function announceUpgrade(): Promise<void> {
  if (announced) return
  announced = true
  let status: UpgradeStatus | null
  try {
    status = await readStatus()
  } catch {
    return
  }
  if (!status) return
  const show = { label: 'Show', run: () => openPanel('backup') }
  if (status.restore) {
    toast(restoreLine(status.restore, status.copies), { kind: status.restore.ok ? 'info' : 'error', action: show, duration: 12_000 })
  }
  const notice = startNotice(status.atStart)
  if (notice) toast(notice.text, { kind: notice.error ? 'error' : 'info', action: show, duration: 12_000 })
  if (status.remarked > 0) toast(remarkedLine(status.remarked), { kind: 'info', duration: 12_000 })
  if (status.forgottenWords.length > 0) toast(forgottenWordsLine(status.forgottenWords), { kind: 'info', duration: 12_000 })
  // Longer than the others: it says his totals changed, and why.
  if (status.typedSaid > 0) toast(typedSaidLine(status.typedSaid), { kind: 'info', duration: 30_000 })
  if (status.doubled > 0) toast(doubledLine(status.doubled), { kind: 'info', duration: 30_000 })
}

/** The OpenAI setting an earlier version saved and this one keeps without using: null when there is none. */
export function useCloudKept(): UpgradeStatus['cloudKept'] {
  const [kept, setKept] = useState<UpgradeStatus['cloudKept']>(null)
  useEffect(() => {
    let live = true
    readStatus().then(
      (status) => {
        if (live) setKept(status?.cloudKept ?? null)
      },
      () => undefined
    )
    return () => {
      live = false
    }
  }, [])
  return kept
}

/** What putting a copy back does, and the box he ticks before it can be done. */
function RestoreConfirm({ copy, busy, onRestore, onCancel }: { copy: UpgradeCopy; busy: boolean; onRestore: (name: string) => void; onCancel: () => void }) {
  const [understood, setUnderstood] = useState(false)
  return (
    <div className="copy-confirm">
      <p className="setting-warning" data-testid="restore-copy-warning">
        {restoreWarning(copy, when(copy.createdAt))}
      </p>
      <label className="confirm-line">
        <input type="checkbox" checked={understood} onChange={(event) => setUnderstood(event.target.checked)} data-testid="confirm-restore-copy" />
        I understand that what I wrote since then is replaced.
      </label>
      <div className="button-row">
        <button type="button" className="danger-button" disabled={busy || !understood} onClick={() => onRestore(copy.name)} data-testid="restore-copy">
          Restore and restart
        </button>
        <button type="button" className="small-button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/** One line: when the last copy was made. Restore… opens it, with the days before it to choose from. */
export function DailyCopy({ status, busy, restore }: Copies) {
  const [chosen, setChosen] = useState<string | null>(null)
  if (!status) return null
  const last = status.copies.find((copy) => copy.kind !== 'before-restore')
  const days = status.copies.filter((copy) => copy.kind === 'daily' || copy === last)
  const copy = days.find((item) => item.name === chosen)
  const now = appNow()
  if (!last && status.daily.state !== 'failed') return null
  return (
    <section className="setting-section copy-row" data-testid="daily-copies">
      <div className="copy-text">
        {status.daily.state === 'failed' ? <p className="setting-warning" role="alert">Today’s copy could not be made. {status.daily.error}</p> : null}
        {last ? <div className="setting-label" data-testid="last-copy">Last copy: {copyWhen(last.createdAt, now)}</div> : null}
      </div>
      {last ? (
        <div className="button-row copy-actions">
          <button type="button" className="small-button" disabled={busy} aria-expanded={!!copy} onClick={() => setChosen(copy ? null : last.name)}>
            Restore…
          </button>
        </div>
      ) : null}
      {copy ? (
        <>
          {days.length > 1 ? (
            <label className="copy-day">
              From{' '}
              <select className="select" value={copy.name} disabled={busy} onChange={(event) => setChosen(event.target.value)} data-testid="copy-day">
                {days.map((item) => (
                  <option key={item.name} value={item.name}>
                    {copyWhen(item.createdAt, now)}{item.counts ? ` · ${countsLine(item.counts)}` : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <RestoreConfirm key={copy.name} copy={copy} busy={busy} onRestore={restore} onCancel={() => setChosen(null)} />
        </>
      ) : null}
    </section>
  )
}

function CopyRow({ copy, busy, onRestore }: { copy: UpgradeCopy; busy: boolean; onRestore: (name: string) => void }) {
  const [confirming, setConfirming] = useState(false)
  const copied = copy.items.filter((item) => item.state === 'copied')
  const skipped = copy.items.filter((item) => item.state === 'skipped' && item.bytes > 0)
  const holds = copied.map((item) => COPY_ITEM_LABELS[item.id].label)
  return (
    <li className="copy-row" data-testid="upgrade-copy" data-name={copy.name}>
      <div className="copy-text">
        <div className="setting-label">{copyTitle(copy)}</div>
        <div className="setting-help">
          {when(copy.createdAt)} · {megabytes(copy.bytes)} copied
        </div>
        <div className="setting-help">Holds: {holds.length > 0 ? holds.join('; ') : 'nothing (the profile was empty)'}.</div>
        {skipped.map((item) => (
          <div key={item.id} className="setting-help copy-skipped" data-testid="upgrade-copy-skipped">
            {capitalized(COPY_ITEM_LABELS[item.id].label)} ({COPY_ITEM_LABELS[item.id].name}, {megabytes(item.bytes)}): {item.note ?? 'not copied.'}
          </div>
        ))}
        {copy.kind === 'upgrade' ? (
          <div className="setting-help">
            Left where they are: {plural(copy.pictures.files, 'screenshot file')} and {plural(copy.recordings.files, 'replay video')} (named in the copy, not copied).
          </div>
        ) : null}
      </div>
      <div className="button-row copy-actions">
        <button type="button" className="small-button" disabled={busy} onClick={() => void window.tnUpgrade.reveal(copy.name)}>
          Show folder
        </button>
        <button
          type="button"
          className="small-button"
          disabled={busy}
          aria-expanded={confirming}
          onClick={() => setConfirming(!confirming)}
        >
          Restore…
        </button>
      </div>
      {confirming ? <RestoreConfirm copy={copy} busy={busy} onRestore={onRestore} onCancel={() => setConfirming(false)} /> : null}
    </li>
  )
}

export interface Copies {
  status: UpgradeStatus | null
  /** The app is restarting to put a copy back. */
  busy: boolean
  error: string | null
  restore: (name: string) => void
}

/** The copies there are, read when Backup opens, and the way back to one. */
export function useCopies(): Copies {
  const [status, setStatus] = useState<UpgradeStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    readStatus().then(
      (next) => {
        if (live) setStatus(next)
      },
      (problem) => {
        if (live) setError(cleanMessage(problem))
      }
    )
    return () => {
      live = false
    }
  }, [])

  const putBack = async (name: string): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      if (!(await flushAll())) throw new Error(UNSAVED)
      const result = await window.tnUpgrade.restore(name)
      if (!result.ok) throw new Error(result.error)
      // The app is restarting to put the copy back.
    } catch (problem) {
      setError(cleanMessage(problem))
      setBusy(false)
    }
  }

  return { status, busy, error, restore: (name) => void putBack(name) }
}

/** The copies updates and restores made; the daily ones have a line of their own (DailyCopy). */
export function UpgradeCopies({ status, busy, error, restore }: Copies) {
  const copies = (status?.copies ?? []).filter((copy) => copy.kind !== 'daily')
  const start = status?.atStart
  return (
    <section className="setting-section" data-testid="upgrade-copies">
      <h2>Copies made by updates</h2>
      <p className="setting-help">
        The first time a new version starts, Trading Notes copies your notes, trade journal and settings, Q’s memory and AI setting and what you told Q into the backups folder,
        before anything changes. The last 3 are kept, but a copy made again for the same update never pushes out its first one. Screenshots and replay videos stay where they are.
      </p>
      {start?.state === 'failed' ? (
        <p className="setting-warning" role="alert">
          {startNotice(start)?.text}
        </p>
      ) : null}
      {status?.restore ? (
        <p className={status.restore.ok ? 'setting-success' : 'setting-warning'} role="status" data-testid="upgrade-restore-result">
          {restoreLine(status.restore, copies)}
          {status.restore.ok && status.restore.kept.length > 0
            ? ` Kept as it was here, because that copy did not hold it: ${status.restore.kept.map((id) => COPY_ITEM_LABELS[id].label).join('; ')}.`
            : ''}
          {status.restore.ok && status.restore.missingPictures > 0
            ? ` ${plural(status.restore.missingPictures, 'picture')} those notes use ${status.restore.missingPictures === 1 ? 'was' : 'were'} deleted for good after the copy was made, and ${status.restore.missingPictures === 1 ? 'shows' : 'show'} an empty frame.`
            : ''}
        </p>
      ) : null}
      {status && copies.length === 0 ? <p className="setting-help">None yet: the first one is made when the next version starts.</p> : null}
      {copies.length > 0 ? (
        <ul className="copy-list">
          {copies.map((copy) => (
            <CopyRow key={copy.name} copy={copy} busy={busy} onRestore={restore} />
          ))}
        </ul>
      ) : null}
      {busy && !error ? (
        <p className="setting-help" role="status">
          Restarting to restore…
        </p>
      ) : null}
      {error ? (
        <p className="setting-warning" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}
