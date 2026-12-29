/**
 * Study (spec 6.7, DAY.md 5.7): the Starred shelf on top (Shelf.tsx: every trade he starred, on
 * its own), and under it three doors over the trades the list shows (the lens and its search).
 *
 *   Replay these N        those with a picture or words, oldest first; how many have neither is said quietly
 *   Not looked at yet     those Study has not been through: the review queue
 *   Model trades          those he marked as model examples
 *
 * Each door says how many it holds; a door that holds none is disabled and says why, quietly.
 * A door opens the player with `openStudy(ids, 0)`. An empty journal gets one calm line.
 */
import '../../styles/trades-study.css'
import { ChevronRight, Star } from 'lucide-react'
import { useMemo } from 'react'
import { openStudy } from '../actions'
import { feedDayOf, useFeed, useFeedDays } from '../chart/feed'
import { hasEntryChart } from '../chart/TradeChart'
import { useAllEntries, useBookEntries, useConfig, useLogRows } from '../select'
import { getTrades } from '../store'
import { EmptyState } from '../ui/EmptyState'
import { DOOR_TITLES, doorsOf, hasSomethingToStudy, type Door } from './model'
import { Shelf } from './Shelf'
import { studyFrom } from './session'

const DOOR_ORDER: readonly Door[] = ['replay', 'unseen', 'model']

const WHAT: Record<Door, string> = {
  replay: 'What is showing, oldest first.',
  unseen: 'The ones Study has not been through yet.',
  model: 'The ones you marked as model examples.'
}

/** Why a door holds nothing, said without a judgement. */
const WHY_EMPTY: Record<Door, string> = {
  replay: 'Nothing matches the filters right now.',
  unseen: 'You have been through every one of these.',
  model: 'Mark a trade as a model example while studying it.'
}

export function StudyView() {
  const rows = useLogRows().entries
  const zone = useConfig().profile.timeZone
  // Anything logged in the calendar showing.
  const anyEntries = useBookEntries().length > 0
  // The day's charts are on other entries: read again when any of them changes.
  const all = useAllEntries()
  // A trade with neither a picture nor words is worth a look when the app kept the candles of its day.
  useFeedDays(useMemo(() => [...new Set(rows.filter((entry) => !hasSomethingToStudy(entry.data)).map((entry) => feedDayOf(entry.data)))].filter((day) => day !== null), [rows]))
  const kept = useFeed((s) => s.days)
  const doors = useMemo(() => doorsOf(rows, zone, (entry) => hasEntryChart(entry, getTrades())), [rows, zone, all, kept])

  if (!anyEntries) {
    return (
      <div className="study" data-testid="study">
        <EmptyState testId="study-empty">Your trades come here to be looked at again, one at a time, once you have logged some.</EmptyState>
      </div>
    )
  }

  return (
    <div className="study" data-testid="study">
      <Shelf />
      <p className="study-intro">One trade at a time: your pictures and words first, the result after you have judged it.</p>
      <ul className="study-doors" aria-label="Study">
        {DOOR_ORDER.map((door) => {
          const ids = doors[door]
          const empty = ids.length === 0
          const title = DOOR_TITLES[door]
          const what =
            doors.bare > 0 && doors.replay.length === 0 && door !== 'model'
              ? 'None of these has a picture or words yet.'
              : empty
                ? WHY_EMPTY[door]
                : door === 'replay' && doors.bare > 0
                  ? `${WHAT[door]} ${doors.bare} without a picture or words.`
                  : WHAT[door]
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
                  studyFrom(title)
                  openStudy(ids, 0)
                }}
              >
                <span className="study-door-title">
                  {title}
                  {door === 'model' ? <Star size={13} className="study-door-star" aria-hidden="true" /> : null}
                </span>
                <span className="study-door-count num">{ids.length}</span>
                <span className="study-door-what" id={`study-door-${door}-what`}>
                  {what}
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
