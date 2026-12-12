import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Entry } from '@shared/trades/types'
import { isLive } from '@shared/trades/query'
import { useStore } from '../../state/store'
import { checkinText, tradeKey } from './checkins'
import { TradeEditor, useCheckins } from './Editor'
import './trade-checkin.css'

// A jump from Behavior may open a new entry page or return to a mounted one.
// Carry only a short-lived focus request. The journal and notes stay untouched.
let focus: { key: string; until: number } | undefined
export function requestTradeCheckin(entry: Entry) {
  focus = { key: tradeKey(entry), until: Date.now() + 10_000 }
}

export function TradeCheckin({ entry }: { entry: Entry }) {
  if (!isLive(entry) || entry.data.kind !== 'trade' || entry.data.missed) return null
  return <Checkin key={tradeKey(entry)} entry={entry} />
}

function Checkin({ entry }: { entry: Entry }) {
  const id = tradeKey(entry)
  const input = useCheckins()
  const saved = input.notes.trades[id]
  const active = useStore((s) => s.tab === 'trades')
  const panel = useRef<HTMLDetailsElement>(null)
  const [editing, edit] = useState(false)
  useEffect(() => {
    if (!active || focus?.key !== id || Date.now() > focus.until) return
    const frame = requestAnimationFrame(() => {
      const node = panel.current
      if (!node || node.closest('[hidden]') || focus?.key !== id) return
      focus = undefined
      node.open = true
      node.querySelector('summary')?.focus({ preventScroll: true })
      node.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [active, id])
  return (
    <details className="trade-checkin" ref={panel} onToggle={(e) => edit(e.currentTarget.open)}>
      <summary>
        <ChevronDown size={15} aria-hidden="true" />
        <b>Trade check-in</b>
        <span>{saved ? checkinText(saved) : 'Confidence, feeling and execution'}</span>
      </summary>
      {input.error && <p role="alert">{input.error}</p>}
      {input.ok && editing && (
        <TradeEditor
          key={saved?.at}
          entry={entry}
          notes={input.notes}
          save={input.save}
          close={() => {
            if (panel.current) panel.current.open = false
          }}
        />
      )}
    </details>
  )
}
