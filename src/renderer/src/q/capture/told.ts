/**
 * What he tells Q at the chart in a word or two: "Looking at an MES long", "I'm in", "I'm out", "Bookmark
 * this". It is kept by its moment (research/moments.ts) and stands with his notes: on that day's page, and
 * on the page of the trade it turns out to be about once his file is in.
 *
 * A setup he passes on is more: it is the "Didn't take it" entry the day box makes of one (pass.ts), in
 * Trades at once and once only, with the words of the idea he told Q before it. The moment is kept
 * beside it with its time, which is the proof that he said it then (behavior/report.ts), and Undo takes
 * both back. When the entry cannot be made, the moment alone is kept.
 */
import { ctStamp } from '@shared/timeWindow'
import { appNow } from '../../state/store'
import { buildDecision, names, type Moment } from '../research/decisions'
import { loadMoments, logDecision, readMomentImage, readMoments, writeMoment } from '../research/moments'
import { capturePass } from './log'

export interface Told {
  message: string
  /** The moment it is kept as (`Moment.id`). */
  decision?: string
  /** The entry in Trades it is, for a setup he passed on. */
  entryId?: string
}

async function tellPass(text: string, at: number): Promise<Told | null> {
  const writtenAt = appNow()
  await loadMoments()
  const before = readMoments()
  const pass = buildDecision('pass', text, at, before, crypto.randomUUID())
  const idea = before.find((moment) => moment.kind === 'idea' && moment.group === pass.group)
  const { captureTapeFrame } = await import('../tape/TapeWatch')
  const frames = await Promise.all([idea?.image ? readMomentImage(idea.id).catch(() => undefined) : undefined, captureTapeFrame().catch(() => undefined)])
  const { entryId, message } = await capturePass(text, { ...pass, idea: idea?.text }, frames.filter((frame) => frame !== undefined))
  if (!entryId) return null
  // Told twice, by a second Enter or a voice heard twice: kept once.
  const again = readMoments().find((moment) => moment.kind === 'pass' && moment.entryId === entryId)
  const kept = again ?? (await writeMoment({ ...pass, writtenAt, entryId }).catch(() => undefined))
  return { entryId, message, decision: kept?.id }
}

export async function tell(kind: Moment['kind'], text: string, at: number): Promise<Told> {
  const passed = kind === 'pass' ? await tellPass(text, at).catch(() => null) : null
  if (passed) return passed
  const moment = await logDecision(kind, text, at)
  const what = [names[kind], [moment.symbol, moment.direction].filter(Boolean).join(' '), ctStamp(at)].filter(Boolean).join(' · ')
  const next = kind === 'idea' ? 'Say “I’m in” or “I’m passing” when you decide.' : kind === 'entry' || kind === 'exit' ? 'I’ll check the time against your imported fills.' : ''
  return { decision: moment.id, message: [what, moment.image ? 'Saved with your notes, with the chart you had up.' : 'Saved with your notes.', next].filter(Boolean).join('\n') }
}
