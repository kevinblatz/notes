import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useTape, busy, endCapture, tickSchedule } from './controller'
import { duration } from './timeline'
import './watch.css'
export { captureTapeFrame } from './controller'

// The recorder belongs to the app window. Closing replay or switching tabs
// never unmounts it. Stopping in this strip also disarms the schedule.
export function TapeWatch() {
  const phase = useTape((s) => s.phase)
  const warning = useTape((s) => s.warning)
  const seconds = useTape((s) => s.seconds)
  useEffect(() => {
    const off = window.qReplay?.onStop?.((reason) => {
      const state = useTape.getState()
      if (!busy(state.phase) && !state.scheduled) return
      if (reason === 'Stopped from tray.') void endCapture()
      else void endCapture(reason, 'error')
    })
    const check = () => {
      if (useTape.getState().scheduled) tickSchedule()
    }
    const offMinute = window.qReplay?.onMinute?.(check)
    const timer = window.setInterval(check, 2000)
    const shutdown = () => {
      if (busy(useTape.getState().phase)) void endCapture()
    }
    window.addEventListener('pagehide', shutdown)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('pagehide', shutdown)
      off?.()
      offMinute?.()
    }
  }, [])
  useEffect(() => {
    // Keep journal / IndexedDB code off the normal window's startup path.
    const check = () => {
      try {
        if (localStorage.getItem('tn.q.replay.queue') && useTape.getState().phase === 'idle')
          void import('./cleanup').then((m) => m.runDue()).catch(() => {})
      } catch {
        /* The Settings screen reports unavailable storage. */
      }
    }
    const startup = window.setTimeout(check, 20_000)
    const timer = window.setInterval(check, 300_000)
    return () => {
      window.clearTimeout(startup)
      window.clearInterval(timer)
    }
  }, [])
  if (!busy(phase) && phase !== 'armed') return null
  const bar = document.querySelector('.titlebar-drag')
  if (!bar) return null
  const active = phase !== 'armed'
  const label = active ? 'Stop recording' : 'Disable recording schedule'
  const caption =
    phase === 'armed'
      ? 'Scheduled'
      : phase === 'recording'
        ? duration(seconds * 1000)
        : phase === 'starting'
          ? 'Starting'
          : 'Saving'
  return createPortal(
    <div className="qt-indicator">
      <button
        type="button"
        aria-label={label}
        title={[label, caption, warning].filter(Boolean).join(' · ')}
        data-active={active}
        data-warning={!!warning}
        disabled={phase === 'stopping'}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={() => void endCapture()}
      >
        <i />
        <span>{warning ? 'Check chart' : caption}</span>
      </button>
    </div>,
    bar
  )
}
