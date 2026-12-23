/**
 * The q switch at the top of an open note, with its one plain line beside it:
 *
 *   on    "q keeps this note in its logs"   (q reads it, links it, counts it)
 *   off   "q leaves this note alone"        (q reads nothing of it)
 *
 * What on and off mean everywhere is decided in one place, shared/qSwitch.ts. This is only the
 * control: a small pill with a "q" on its thumb. It is a button with the switch role, so Tab
 * reaches it and Space or Enter flips it; its name is "q" and the line describes it. A click never
 * takes the keyboard from his words: typed on, a space after "off" would turn it on again.
 */
import { useId } from 'react'
import { qLine } from '@shared/qSwitch'

export function QSwitch({ on, onChange }: { on: boolean; onChange: (next: boolean) => void }) {
  const lineId = useId()
  return (
    <div className="note-q" data-testid="q-row" data-on={on}>
      <button type="button" role="switch" aria-checked={on} aria-label="q" aria-describedby={lineId} className="q-switch" data-testid="q-switch" onMouseDown={(event) => event.preventDefault()} onClick={() => onChange(!on)}>
        <span className="q-switch-thumb" aria-hidden>
          q
        </span>
      </button>
      <span id={lineId} className="note-q-line" data-testid="q-line">
        {qLine(on)}
      </span>
    </div>
  )
}
