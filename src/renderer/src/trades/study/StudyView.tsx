/**
 * Study (spec 6.7): three doors over the entries the Log shows (the lens and its search).
 *
 *   Replay these N        every one of them, oldest first
 *   Not looked at yet     those Study has not been through: the review queue
 *   Model trades ★        those he starred as examples
 *
 * Each door says how many it holds; a door that holds none is disabled and says why, quietly.
 * A door opens the player with `openStudy(ids, 0)`. An empty journal gets one calm line.
 */
import '../../styles/trades-study.css'
import { ChevronRight, Star } from 'lucide-react'
import { useMemo } from 'react'
import { openStudy } from '../actions'
import { count } from '../format'
import { useConfig, useLogRows } from '../select'
import { useTrades } from '../store'
import { EmptyState } from '../ui/EmptyState'
import { DOOR_TITLES, doorsOf, type Door } from './model'
import { studyFrom } from './session'

const DOOR_ORDER: readonly Door[] = ['replay', 'unseen', 'model']

const WHAT: Record<Door, string> = {
  replay: 'Every entry showing, oldest first.',
  unseen: 'The ones Study has not been through yet.',
  model: 'The ones you starred as examples.'
}

/** Why a door holds nothing, said without a judgement. */
const WHY_EMPTY: Record<Door, string> = {
  replay: 'Nothing matches the filters right now.',
  unseen: 'You have been through every one of these.',
  model: 'Star a trade while studying it to keep it here.'
}

export function StudyView() {
  const rows = useLogRows().entries
  const zone = useConfig().profile.timeZone
  const anyEntries = useTrades((s) => Object.keys(s.entries).length > 0)
  const doors = useMemo(() => doorsOf(rows, zone), [rows, zone])

  if (!anyEntries) {
    return (
      <div className="study" data-testid="study">
        <EmptyState testId="study-empty">Your trades come here to be looked at again, one at a time, once you have logged some.</EmptyState>
      </div>
    )
  }

  return (
    <div className="study" data-testid="study">
      <p className="study-intro">One trade at a time: your pictures and words first, the result after you have judged it.</p>
      <ul className="study-doors" aria-label="Study">
        {DOOR_ORDER.map((door) => {
          const ids = doors[door]
          const empty = ids.length === 0
          const title = DOOR_TITLES[door]
          const name = door === 'replay' ? `${title} ${ids.length}` : `${title} (${ids.length})`
          return (
            <li key={door}>
              <button
                type="button"
                className="study-door"
                data-testid={`study-door-${door}`}
                data-count={ids.length}
                disabled={empty}
                aria-label={name}
                aria-describedby={`study-door-${door}-what`}
                onClick={() => {
                  studyFrom(door === 'replay' ? `${title}` : title)
                  openStudy(ids, 0)
                }}
              >
                <span className="study-door-title">
                  {title}
                  {door === 'model' ? <Star size={13} className="study-door-star" aria-hidden="true" /> : null}
                </span>
                <span className="study-door-count num">{ids.length}</span>
                <span className="study-door-what" id={`study-door-${door}-what`}>
                  {empty ? WHY_EMPTY[door] : door === 'replay' ? `${count(ids.length, 'entry', 'entries')} showing, oldest first.` : WHAT[door]}
                </span>
                <ChevronRight size={16} className="study-door-go" aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      <p className="study-hint">In the player: 1 2 3 answer, Space shows the result, → moves on. Nothing there is required.</p>
    </div>
  )
}
