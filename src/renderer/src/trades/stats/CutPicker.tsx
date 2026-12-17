/**
 * The picker of cuts for the Edge page's breakdown (DAY.md 5.8): a short list under four plain
 * headings (When, What, Me, Accounts), no search. ↑ ↓ move through the cuts (Home and End to the
 * ends), a letter jumps to the next cut starting with it, Enter or Space takes, Esc closes.
 *
 * The caller owns the anchor, `open` and the cut; nothing is stored here.
 */
import { Check } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { Cut } from '@shared/trades/stats'
import { Popover } from '../../components/ui'
import { cutName, type CutGroup } from './cuts'

export interface CutPickerProps {
  anchor: HTMLElement | null
  open: boolean
  onClose: () => void
  groups: readonly CutGroup[]
  selected: Cut
  onPick: (cut: Cut) => void
}

export function CutPicker({ anchor, open, onClose, groups, selected, onPick }: CutPickerProps) {
  const cuts = useMemo(() => groups.flatMap((group) => group.cuts), [groups])
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => {
    if (open) setActive(Math.max(0, cuts.indexOf(selected)))
  }, [open, cuts, selected])

  useEffect(() => {
    if (open) list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    const last = cuts.length - 1
    if (event.key === 'ArrowDown') setActive(active >= last ? 0 : active + 1)
    else if (event.key === 'ArrowUp') setActive(active <= 0 ? last : active - 1)
    else if (event.key === 'Home') setActive(0)
    else if (event.key === 'End') setActive(last)
    else if (event.key === 'Enter' || event.key === ' ') {
      const cut = cuts[active]
      if (cut) onPick(cut)
    } else if (event.key.length === 1) {
      const letter = event.key.toLowerCase()
      const from = [...cuts.slice(active + 1), ...cuts.slice(0, active + 1)]
      const next = from.find((cut) => cutName(cut).toLowerCase().startsWith(letter))
      if (next) setActive(cuts.indexOf(next))
      else return
    } else return
    event.preventDefault()
  }

  return (
    <Popover anchor={anchor} open={open} onClose={onClose} label="Break my results down by" className="picker cut-picker">
      <div
        ref={list}
        className="picker-list cut-list"
        role="listbox"
        aria-label="Break my results down by"
        aria-activedescendant={cuts[active] ? `${id}-${cuts[active]}` : undefined}
        tabIndex={0}
        data-autofocus
        onKeyDown={onKeyDown}
        data-testid="edge-cuts"
      >
        {groups.map((group) => (
          <div key={group.name} role="group" aria-labelledby={`${id}-g-${group.name}`} className="cut-group">
            <div id={`${id}-g-${group.name}`} className="cut-group-name">
              {group.name}
            </div>
            {group.cuts.map((cut) => {
              const isActive = cuts[active] === cut
              const chosen = cut === selected
              return (
                <button
                  key={cut}
                  id={`${id}-${cut}`}
                  type="button"
                  role="option"
                  aria-selected={chosen}
                  tabIndex={-1}
                  className={`picker-row${isActive ? ' is-active' : ''}`}
                  data-active={isActive}
                  data-cut={cut}
                  onMouseMove={() => setActive(cuts.indexOf(cut))}
                  onClick={() => onPick(cut)}
                >
                  <span className="picker-check">{chosen ? <Check size={13} aria-hidden="true" /> : null}</span>
                  <span className="picker-label">{cutName(cut)}</span>
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </Popover>
  )
}
