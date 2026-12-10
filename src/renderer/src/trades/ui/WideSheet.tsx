/**
 * A wide side sheet inside the window (560 px, the full width under 600): the frame of Journal
 * setup. Like the Settings sheet it traps Tab, closes on Esc or a click beside it, and gives the
 * keyboard back to where it was. The caller says how it closes; nothing is stored here.
 *
 * With `back` it also has a Back button in words at the top left, for a sheet that is more a
 * page than a panel: the same close as Esc and the X.
 */
import { ArrowLeft, X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { IconButton, useFocusTrap } from '../../components/ui'
import { useEscape } from '../../lib/escape'
import { useStore, type Tab } from '../../state/store'

export function WideSheet({
  title,
  onClose,
  testId,
  tab = 'trades',
  back = false,
  children
}: {
  title: string
  onClose: () => void
  testId?: string
  tab?: Tab
  back?: boolean
  children: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  // Left open behind another tab it holds neither Esc nor Tab: those are that tab's then.
  const shown = useStore((s) => s.tab === tab)
  useEscape(shown, onClose)
  useFocusTrap(panel, shown)
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('[data-autofocus], button')?.focus({ preventScroll: true })
  }, [])
  return (
    <div
      className="sheet-layer"
      data-overlay
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div ref={panel} className="sheet is-wide" role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
        <header className={`sheet-head${back ? ' has-back' : ''}`}>
          {back ? (
            <button type="button" className="small-button sheet-back" onClick={onClose} data-testid="sheet-back">
              <ArrowLeft size={15} />
              Back
            </button>
          ) : null}
          <h1>{title}</h1>
          <IconButton label="Close" hint="Esc" onClick={onClose}>
            <X size={16} />
          </IconButton>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  )
}
