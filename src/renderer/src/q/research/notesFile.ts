/**
 * What he told Q he did ("I'm in", "passing on this one") is kept in the window's research store
 * (db.ts), which only a copy of the whole profile has. Here it goes into the notes file too, a row for
 * each trading day (@shared/qDays.ts), so every copy and every backup has his words. The chart frames
 * stay behind. When the store comes up without them, they are put back.
 */
import { dayKeyOf, type DayChanges } from '@shared/qDays'
import { api } from '../../lib/api'
import { mirrorSoon, mirrorsQ } from '../../state/pageStore'
import { whenSettled } from '../../state/settled'
import { initial } from '../memory'
import { readMoment, type Moment } from './decisions'
import { addMoments, loadMoments, replaceMoments, storedMoments, whenMomentsChange } from './moments'

/** What the notes file has, by id, as it went there. */
const sent = new Map<string, { at: number; as: string }>()
const asSent = (row: Moment) => ({ at: row.at, as: JSON.stringify(row) })
/** The rows of the last write: until they change there is nothing to compare. */
let written: Moment[] | null = null

const known = (async () => {
  const [stored] = await Promise.all([api.loadDays('decided'), loadMoments()])
  const kept = stored.flatMap((row) => readMoment(row) ?? [])
  for (const row of kept) sent.set(row.id, asSent(row))
  // One that is gone here while others are there: an older version, when one ran since, deleted it.
  if (!initial.older || storedMoments().length === 0) await addMoments(kept)
  mirrorsQ(changes)
  whenMomentsChange(mirrorSoon)
  mirrorSoon()
})()
// With no store to read, the notes file keeps what it has.
known.catch(() => undefined)

function changes(): { days: DayChanges; done: () => void } {
  const rows = storedMoments()
  if (rows === written) return { days: {}, done: () => undefined }
  const days: DayChanges = {}
  const day = (at: number): DayChanges[string] => (days[dayKeyOf('decided', at)] ??= { put: [], drop: [] })
  const put = rows.map((row) => ({ row, ...asSent(row) })).filter(({ row, as }) => sent.get(row.id)?.as !== as)
  const here = new Set(rows.map((row) => row.id))
  const drop = [...sent].filter(([id]) => !here.has(id))
  for (const { row, at } of put) day(at).put.push(row)
  for (const [id, { at }] of drop) day(at).drop.push(id)
  return {
    days,
    done: () => {
      for (const { row, at, as } of put) sent.set(row.id, { at, as })
      for (const [id] of drop) sent.delete(id)
      written = rows
    }
  }
}

/** Those of a backup, put with the ones here. */
export async function restoreDecisions(rows: unknown[]): Promise<void> {
  await known
  await addMoments(rows.flatMap((row) => readMoment(row) ?? []))
}

/** The rows there were when something was last let in: only these can have been taken away on his other computer. */
let settled = new Set<string>()
whenSettled(() => {
  settled = new Set(sent.keys())
})

/** Days of it as his other computer has them, also without what he took back there. */
export async function replaceDecisions(days: ReadonlyArray<{ key: string; rows: unknown[] }>): Promise<void> {
  await known
  const theirs = days.flatMap(({ rows }) => rows.flatMap((row) => readMoment(row) ?? []))
  const [ids, keys] = [new Set(theirs.map((row) => row.id)), new Set(days.map(({ key }) => key))]
  await replaceMoments(theirs, (row) => !ids.has(row.id) && settled.has(row.id) && keys.has(dayKeyOf('decided', row.at)))
}
