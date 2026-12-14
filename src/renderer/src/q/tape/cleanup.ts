import { z } from 'zod'
import { create } from 'zustand'
import { ensureJournalLoaded } from '../../trades/actions'
import { getTrades } from '../../trades/store'
import { readMoments, loadMoments } from '../research/moments'
import { refresh, useTape, withProblem } from './controller'
import { momentPlans, tradePlans, reviewForCleanup, playable, sessions, type Clip } from './timeline'

const KEY = 'tn.q.replay.queue'
const idList = z.array(z.string().min(1)).min(1).max(5000)
const job = z.object({
  session: z.string().regex(/^session-\d+$/),
  after: z.number().int().positive(),
  ids: idList,
  keep: idList
})
type Job = z.infer<typeof job>
const read = () => {
  try {
    return z.array(job).parse(JSON.parse(localStorage.getItem(KEY) ?? '[]'))
  } catch {
    return []
  }
}
export const useCleanups = create<{ jobs: Job[] }>(() => ({ jobs: read() }))
function write(jobs: Job[]) {
  if (jobs.length) localStorage.setItem(KEY, JSON.stringify(jobs))
  else localStorage.removeItem(KEY)
  useCleanups.setState({ jobs })
}
export function cancelCleanup(id: string) {
  write(read().filter((j) => j.session !== id))
}

function safetyCheck() {
  const journal = getTrades()
  if (
    !journal.loaded ||
    journal.loadError ||
    journal.importing ||
    Object.keys(journal.saving).length ||
    Object.keys(journal.failed).length
  )
    throw Error('Finish journal edits and imports before reviewing footage.')
}

const get = useTape.getState
const show = useTape.setState
// This confirmation covers only the IDs shown for one session. New files
// recorded later can never become eligible by sharing a timestamp.
export async function approveCleanup(session: Clip, remove: string[], keep: string[]) {
  const { keepDays } = get().prefs
  if (!remove.length || !keep.length) return
  const ticket: Job = job.parse({ session: session.id, ids: remove, keep, after: Date.now() + keepDays * 86_400_000 })
  if (keepDays) {
    write([...read().filter((x) => x.session !== session.id), ticket])
    show({ message: 'Review saved. Only the approved spare footage can be removed after ' + keepDays + ' days.' })
  } else await run(ticket)
}
async function run(ticket: Job, automatic = false) {
  if (get().phase !== 'idle' || get().updating) throw Error('Finish recording or disable the schedule before trimming.')
  show({ updating: true, problem: '', message: 'Checking saved footage…' })
  try {
    await Promise.all([ensureJournalLoaded(), loadMoments()])
    safetyCheck()
    const before = getTrades().entries
    const moments = readMoments()
    const snapshot = JSON.stringify(moments)
    const zone = getTrades().config.profile.timeZone
    const { before: pre, after: post } = get().prefs
    const plans = [...tradePlans(Object.values(before), moments, zone, pre, post), ...momentPlans(moments, pre, post)]
    const info = await window.qReplay.list()
    const session = sessions(playable(info.segments), moments).find((s) => s.id === ticket.session)
    if (!session) throw Error('That session changed or moved. Keep the footage and review the active folder.')
    const { saved, remove, completed, open } = reviewForCleanup(session, plans)
    if (!completed || open || !saved.length) throw Error('Waiting for all imported positions to be closed and matched.')
    const ids = new Set(saved.map((f) => f.id))
    if (ticket.keep.some((id) => !ids.has(id)))
      throw Error('A previously protected segment is missing or no longer linked. Review this session again.')
    const allowed = new Set(ticket.ids)
    const cleanup = remove.filter((f) => allowed.has(f.id)).map((f) => f.id)
    if (!cleanup.length) return
    // Digest the retained video bytes on disk. Any unreadable/recovered file
    // prevents deletion. Re-check after slow I/O in case the journal changed.
    for (let i = 0; i < saved.length; i += 100) {
      if (!(await window.qReplay.verify(saved.slice(i, i + 100).map((f) => f.id))))
        throw Error('Unable to verify the retained video. Kept all footage.')
    }
    safetyCheck()
    if (
      before !== getTrades().entries ||
      snapshot !== JSON.stringify(readMoments()) ||
      zone !== getTrades().config.profile.timeZone ||
      get().prefs.before !== pre ||
      get().prefs.after !== post ||
      get().phase !== 'idle'
    )
      throw Error('The linked trades or settings changed. Review before trimming.')
    if (automatic && (!get().prefs.keepDays || !read().some((job) => JSON.stringify(job) === JSON.stringify(ticket))))
      throw Error('The cleanup approval changed. Kept all footage.')
    const removed = await window.qReplay.purge(cleanup)
    show({ message: 'Removed ' + removed + ' unused video files. Journal entries and linked clips remain.' })
    await refresh()
  } finally {
    show({ updating: false })
    if (get().message === 'Checking saved footage…') show({ message: '' })
  }
}
export async function runDue() {
  if (get().phase !== 'idle' || get().updating || !get().prefs.keepDays) return
  const ticket = read().find((j) => j.after <= Date.now())
  if (!ticket) return
  try {
    await run(ticket, true)
  } catch (e) {
    show({ problem: 'Automatic trim skipped. ' + withProblem(e) })
  } finally {
    cancelCleanup(ticket.session)
  }
}
