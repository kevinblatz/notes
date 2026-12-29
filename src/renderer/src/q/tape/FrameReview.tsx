import { useEffect, useRef, useState } from 'react'
import type { Entry } from '@shared/trades/types'
import { CT } from '@shared/bias/clock'
import { toast } from '../../state/actions'
import { getTrades } from '../../trades/store'
import { saveFrames, type ReviewFrame } from '../clip/saveFrames'
import { useTape, withProblem } from './controller'
import { extractFrame } from './frameCapture'
import { frameKey, frameName, framePlan, type FrameTarget, type FrameRole } from './framePlan'
import { type Clip, clock } from './timeline'
import './frames.css'

const preference = 'tn.q.replay.preview-on-open'
function autoEnabled() {
  try {
    return localStorage.getItem(preference) === '1'
  } catch {
    return false
  }
}
type Item = ReviewFrame & { url: string; observed: number }
interface Props {
  entry: Entry
  clip: Clip
  targets: FrameTarget[]
  stamp: string
}

export function FrameReview({ entry, clip, targets, stamp }: Props) {
  const [auto, setAuto] = useState(autoEnabled)
  const [busy, pending] = useState<'' | 'read' | 'write'>('')
  const [frames, preview] = useState<Item[]>([])
  const [skipped, missing] = useState<string[]>([])
  const [selected, select] = useState<FrameRole[]>([])
  const [status, report] = useState('')
  const [large, zoom] = useState<Item>()
  const dialog = useRef<HTMLDialogElement>(null)
  const urls = useRef<string[]>([])
  const session = useRef<AbortController | undefined>(undefined)
  const tried = useRef('')
  const available = targets.some((t) => t.source)
  function release() {
    session.current?.abort()
    for (const url of urls.current) URL.revokeObjectURL(url)
    urls.current = []
  }
  function clear() {
    release()
    if (dialog.current?.open) dialog.current.close()
    zoom(undefined)
    select([])
    preview([])
    missing([])
    pending('')
    report('')
  }
  function assertCurrent(signal: AbortSignal) {
    signal.throwIfAborted()
    const state = useTape.getState()
    if (
      getTrades().entries[entry.id] !== entry ||
      getTrades().importing ||
      state.updating ||
      !state.info ||
      frameKey(state.info.folder, framePlan(clip, state.info.segments)) !== stamp
    )
      throw Error('The trade or recording changed. Get the charts again.')
  }
  async function verify(signal: AbortSignal) {
    assertCurrent(signal)
    const latest = await window.qReplay.list()
    assertCurrent(signal)
    if (frameKey(latest.folder, framePlan(clip, latest.segments)) !== stamp)
      throw Error('The recording folder or video changed. Open Session replay to refresh.')
  }
  async function load() {
    clear()
    tried.current = entry.id
    const controller = new AbortController()
    session.current = controller
    const signal = controller.signal
    pending('read')
    try {
      await verify(signal)
      const seen = new Set<number>()
      const found: Item[] = [],
        skipped: string[] = []
      for (const target of targets) {
        assertCurrent(signal)
        const name = frameName[target.role]
        if (!target.source) {
          skipped.push(name + ' · ' + target.reason)
          continue
        }
        try {
          const frame = await extractFrame(target, signal)
          signal.throwIfAborted()
          if (seen.has(frame.observed)) {
            skipped.push(name + ' · Same video frame as entry')
            continue
          }
          seen.add(frame.observed)
          const url = URL.createObjectURL(frame.file)
          urls.current.push(url)
          found.push({ ...frame, url })
        } catch {
          signal.throwIfAborted()
          skipped.push(name + ' · No clear frame at this time')
        }
      }
      await verify(signal)
      signal.throwIfAborted()
      preview(found)
      missing(skipped)
      pending('')
    } catch (error) {
      if (!signal.aborted) {
        clear()
        report(withProblem(error))
      }
    }
  }
  useEffect(() => {
    clear()
    if (available && auto && tried.current !== entry.id) {
      // Defer one tick so a StrictMode mount check never starts two reads.
      const timer = window.setTimeout(() => {
        tried.current = entry.id
        void load()
      }, 0)
      return () => {
        window.clearTimeout(timer)
        release()
      }
    }
    return release
    // Extraction depends on the entry and *target* files, not unrelated
    // segments being appended in the background or toggles during review.
  }, [entry, stamp])

  async function save() {
    const signal = session.current?.signal
    const chosen = frames.filter((item) => selected.includes(item.role))
    if (busy || !signal || signal.aborted || !chosen.length) return
    pending('write')
    report('')
    try {
      await verify(signal)
      const ids = targets.filter((t) => t.source && selected.includes(t.role)).map((t) => t.source!.id)
      if (!(await window.qReplay.verify([...new Set(ids)])))
        throw Error('Could not verify the selected recordings. No pictures saved.')
      assertCurrent(signal)
      const count = await saveFrames(
        entry.id,
        chosen.map(({ role, at, file }) => ({ role, at, file }))
      )
      if (count) toast(count === 1 ? 'Saved one replay picture.' : 'Saved ' + count + ' replay pictures.')
      if (!signal.aborted) {
        clear()
        if (!count) report('These charts are already on the trade.')
      }
    } catch (error) {
      if (!signal.aborted) {
        pending('')
        report(withProblem(error))
      }
    }
  }
  const contract = entry.data.imported?.contract || entry.data.instrument || 'this trade'
  return (
    <div className="qt-extract">
      <div className="qt-extract-actions">
        <button className="link-button" type="button" disabled={!available || !!busy} onClick={() => void load()}>
          Get charts from replay
        </button>
        <label>
          <input
            type="checkbox"
            checked={auto}
            onChange={(e) => {
              const enabled = e.target.checked
              try {
                if (enabled) localStorage.setItem(preference, '1')
                else localStorage.removeItem(preference)
                setAuto(enabled)
              } catch {
                report('Could not save the auto-preview preference.')
              }
            }}
          />
          Preview automatically when I open an imported trade
        </label>
      </div>
      {!available && <small>No reliable recording at the requested chart times.</small>}
      {busy === 'read' && (
        <div className="qt-extract-actions">
          <span role="status">Reading local frames…</span>
          <button type="button" className="link-button" onClick={clear}>
            Cancel
          </button>
        </div>
      )}
      {frames.length > 0 && (
        <>
          <p>
            Check the symbol and time for <b>{contract}</b>. Click a picture to enlarge it. Select Before only if no entry, exit
            or result is visible.
          </p>
          <div className="qt-frames">
            {frames.map((item) => (
              <div key={item.role} className="qt-frame">
                <button
                  type="button"
                  aria-label={'Enlarge ' + frameName[item.role] + ' chart'}
                  onClick={() => {
                    zoom(item)
                    dialog.current?.showModal()
                  }}
                >
                  <img src={item.url} alt={frameName[item.role] + ' replay frame'} />
                </button>
                <div>
                  <b>{frameName[item.role]}</b>
                  {item.role === 'before' ? ' · 1 min earlier' : ''}
                </div>
                <time title={clock(item.at, CT, true) + ' CT'}>{clock(item.at, CT)} CT</time>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.includes(item.role)}
                    disabled={!!busy}
                    aria-label={'Confirm ' + frameName[item.role] + ' chart'}
                    onChange={(e) =>
                      select(e.target.checked ? [...selected, item.role] : selected.filter((r) => r !== item.role))
                    }
                  />
                  {item.role === 'before' ? 'Correct chart, no fill or result' : 'Correct chart'}
                </label>
              </div>
            ))}
          </div>
          <small>
            Times are from the export. Video frames are approximate. Only selected pictures will be added to this trade.
          </small>
        </>
      )}
      {skipped.length > 0 && <small>{skipped.join(' / ')}</small>}
      {(frames.length > 0 || skipped.length > 0) && (
        <div className="qt-extract-actions">
          {frames.length > 0 && (
            <button type="button" className="qt-save-frames" disabled={!!busy || !selected.length} onClick={() => void save()}>
              {busy === 'write' ? 'Saving…' : 'Save selected charts'}
            </button>
          )}
          <button className="link-button" type="button" disabled={!!busy} onClick={clear}>
            Dismiss
          </button>
        </div>
      )}
      {status && <div role="status">{status}</div>}
      <dialog className="qt-enlarged" ref={dialog} onClose={() => zoom(undefined)}>
        {large && (
          <>
            <div className="qt-extract-actions">
              <b>
                {frameName[large.role]} · {clock(large.at, CT, true)} CT
              </b>
              <button className="link-button" type="button" onClick={() => dialog.current?.close()}>
                Close
              </button>
            </div>
            <img src={large.url} alt={'Enlarged ' + frameName[large.role] + ' chart'} />
          </>
        )}
      </dialog>
    </div>
  )
}
