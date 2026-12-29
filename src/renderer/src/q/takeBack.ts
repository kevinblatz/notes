/**
 * What Q kept last, taken back by the button on its receipt or in his words: "undo that", "scratch that".
 * Only the last thing kept in this chat, and by words only for ten minutes. What he puts right of it
 * instead ("actually it was mnq") is read in capture/right.ts.
 */
import { MINUTE_MS } from '@shared/bias/clock'
import { getTrades } from '../trades/store'
import { canUndoCapture, undoCapture } from './capture/log'
import { SOFT } from './capture/right'
import { forget, patch, q, save, type Line } from './memory'

export const FRESH_MS = 10 * MINUTE_MS
const THAT = String.raw`(?:that|this|it|the last (?:one|thing|trade)|last (?:one|trade)|that (?:one|trade|last one))`
const BACK = new RegExp(`^${SOFT}(?:(?:undo|scratch|delete|remove|cancel)(?: ${THAT})?|take ${THAT} (?:back|out|off)|take back ${THAT})(?:[\\s,.!]+(?:please|pls|q|my bad|sorry|lol))*[\\s.!]*$`, 'i')
/** "Undo that", and nothing else in it. */
export const takesBack = (words: string): boolean => BACK.test(words.trim().replace(/[’]/g, "'"))

/** The receipt of what Q kept last in this chat: null when it kept nothing, or that was taken back already. */
export function lastKept(lines: readonly Line[], thread: string): Line | null {
  const last = lines.findLast((line) => line.thread === thread && line.who === 'Q' && (line.source === 'Undone' || !!(line.entry && line.source === 'Journal') || !!line.fact || !!line.decision))
  return last && last.source !== 'Undone' ? last : null
}

const replaced = (line: Line, text: string): void =>
  patch({ lines: q().lines.map((item) => (item.id === line.id ? { ...item, entry: undefined, decision: undefined, fact: undefined, source: 'Undone', text } : item)) })

/** Forgets what he told Q to remember. */
export function unremember(line: Line): void {
  forget(line.fact!)
  replaced(line, 'Taken out of memory.')
  save()
}
/** Takes the trade back as the receipt's own Undo does; false when it could not, and why is in the warning. */
export async function undoNote(line: Line): Promise<boolean> {
  if (q().busy || !line.entry) return false
  patch({ busy: 'Undoing', warning: '' })
  try {
    if (!(await undoCapture(line.entry))) {
      patch({ warning: 'I couldn’t undo this change. Check the entry in Trades.' })
      return false
    }
    if (line.decision)
      await import('./research/moments')
        .then((m) => m.removeMoment(line.decision!))
        .catch(() => patch({ warning: 'Removed from Trades. Your words to Q could not be taken back: they still stand on that day.' }))
    replaced(line, 'Removed this change from Trades.')
    const { link, lane } = q()
    if (link === line.entry) patch({ link: '', lane: lane === 'followup' ? 'ask' : lane })
    save()
    return true
  } finally {
    patch({ busy: '' })
  }
}

/** "Undo that": what the button does, and what Q says to it. */
export async function takeBack(line: Line | null, now: number): Promise<string> {
  if (!line) return 'There’s nothing left of mine to take back.'
  if (now - line.at > FRESH_MS) return line.fact ? 'That was more than ten minutes ago. Q settings has my memory.' : 'That was more than ten minutes ago. Open the trade in Trades to change it.'
  if (line.fact) {
    unremember(line)
    return 'Taken back. It’s out of my memory.'
  }
  if (!line.entry) {
    await (await import('./research/moments')).removeMoment(line.decision!)
    replaced(line, 'Taken back.')
    save()
    return 'Taken back. It’s off your notes.'
  }
  if (!canUndoCapture(line.entry)) return 'Something changed since I kept it. Open the trade in Trades to change it.'
  const id = line.entry
  if (!(await undoNote(line))) return 'I couldn’t take that back. Open the trade in Trades to change it.'
  // His words went onto a trade that was there before: that trade stays, and only they are gone.
  const there = getTrades().entries[id]
  return there && there.deletedAt === null ? 'Taken back. The trade is as it was before.' : 'Taken back. It’s out of Trades.'
}
