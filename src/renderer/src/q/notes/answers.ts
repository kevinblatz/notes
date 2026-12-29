/**
 * Q's answers about his notes. They are built here, on this computer, even when a model is set up:
 * nothing he wrote is sent to a model or put in its context. An answer keeps ids and times only
 * (memory.ts); its card reads the words again each time it is shown (NoteCards.tsx).
 *
 *   timelineAnswer(window)              what happened in a window: what he wrote and the pictures he
 *                                       put in (shared notes only), his trades, what he told Q
 *   readsAnswer(question, lastLine)     the earlier reads like "this" (the note he had open, else his
 *                                       last message), or the reads that name what he asks about
 *
 * The rules: an observation is never a trade and is never counted; a trade he only said, or a
 * setup he missed, is labelled so and never called a fill; counts come with what they count and no
 * rate is given; every time names its clock (Chicago, CT); an entry's time is when he wrote it, and
 * a read from before times were kept is never given its note's time as when he wrote it.
 */
import { readMarket } from '@shared/marketRead'
import { ctStamp, type TimeWindow, type WindowRefusal } from '@shared/timeWindow'
import { bookOf } from '@shared/trades/book'
import { isLive } from '@shared/trades/query'
import { joinTwins } from '@shared/trades/twins'
import type { Entry } from '@shared/trades/types'
import { allEntries } from '../../trades/select'
import { getTrades } from '../../trades/store'
import type { ReadsAnswer, TimelineAnswer } from '../memory'
import { toldApart } from './around'
import { allReads, besideQ, entriesBetween, noteShared, readsIn, sharedCount } from './collect'
import { picturesOver, underNamed } from './items'
import { count, journalWords, tally, tradeMoment } from './journal'
import { askedLabels, latestRead, readsAbout, similarReads, writtenWhen, type MarketReadItem, type ReadMatch } from './reads'

export interface NoteAnswer {
  text: string
  timeline?: TimelineAnswer
  reads?: ReadsAnswer
}

/** At most this many rows in one timeline. */
export const MAX_ROWS = 100
/** At most this many earlier reads in one answer. */
export const MAX_READS = 5

/** Notes Q could not read: say how many it can, and how a note becomes one. */
function notesSearched(): string {
  const shared = sharedCount()
  const which = 'Q reads only notes with the q switch on; session logs and notes headed like “12/17 trades” are on by default.'
  return shared === 0 ? `No note has the q switch on, so I read none of your notes. ${which}` : `I searched the ${count(shared, 'note')} Q can see. ${which}`
}

// ---------------------------------------------------------------- what happened between X and Y

export async function timelineAnswer(window: TimeWindow | WindowRefusal): Promise<NoteAnswer> {
  if ('problem' in window) return { text: window.problem }
  const items: TimelineAnswer['items'] = []
  let entries = 0
  let pictures = 0
  for (const { noteId, entry, n } of entriesBetween(window.from, window.to)) {
    const twin = n ? { n } : {}
    if (entry.kind === 'picture') {
      pictures++
      items.push({ kind: 'picture', at: entry.at, noteId, attachmentId: entry.attachmentId, ...twin })
    } else {
      entries++
      items.push({ kind: 'entry', at: entry.at, noteId, ...twin })
    }
  }
  const { loaded: journalRead, config, entries: stored } = getTrades()
  const zone = config.profile.timeZone
  const trades: Entry[] = []
  // One trade, one row, also when his Eval and Funded calendars each hold it.
  for (const entry of joinTwins(allEntries(), bookOf(config.ui ?? {}))) {
    const at = isLive(entry) ? tradeMoment(entry.data, zone) : null
    if (at === null || at < window.from || at >= window.to) continue
    trades.push(entry)
    items.push({ kind: 'trade', at, entryId: entry.id })
  }
  let told = 0
  let toldRead = true
  try {
    const { loadMoments, readMoments } = await import('../research/moments')
    await loadMoments()
    for (const moment of toldApart(readMoments(), (id) => stored[id]?.data.rawText ?? '')) {
      if (moment.at < window.from || moment.at >= window.to) continue
      told++
      items.push({ kind: 'moment', at: moment.at, momentId: moment.id })
    }
  } catch {
    toldRead = false
  }
  items.sort((a, b) => a.at - b.at)
  const found = [entries > 0 && count(entries, 'note entry', 'note entries'), pictures > 0 && count(pictures, 'picture'), ...journalWords(tally(trades, told))].filter(Boolean)
  const lines = [found.length ? `${window.label} · ${found.join(', ')}` : `${window.label} · Nothing written, pictured or logged in this window. ${notesSearched()}`]
  if (items.length > MAX_ROWS) lines.push(`Showing the first ${MAX_ROWS} of ${items.length}.`)
  if (!journalRead) lines.push('I couldn’t read your journal this time.')
  if (!toldRead) lines.push('I couldn’t read what you told Q this time.')
  const timeline: TimelineAnswer = { from: window.from, to: window.to, label: window.label, items: items.slice(0, MAX_ROWS) }
  return { text: lines.join('\n'), ...(items.length ? { timeline } : {}) }
}

// ---------------------------------------------------------------- reads like this one

/** A read as an answer keeps it: its note and its time. */
const kept = (read: MarketReadItem): ReadsAnswer['items'][number] => ({ noteId: read.noteId, at: read.at, ...(read.timeKnown ? {} : { timeKnown: false }) })
const listed = (matches: ReadMatch[]): MarketReadItem[] => matches.slice(0, MAX_READS).map(({ read }) => read)

const shownBelow = (n: number): string => (n > MAX_READS ? ` The ${MAX_READS} closest are below.` : '')
/** What the times listed are: when he wrote them, only when every read listed has one. */
const clockLine = (reads: readonly MarketReadItem[]): string =>
  reads.every((read) => read.timeKnown) ? 'Times are when you wrote them, Chicago time (CT).' : 'Times are Chicago time (CT). A read from before times were kept has no time of its own.'

/** He points at something: "have I seen this before?", "anything like it". A time ("this week", "that morning") points at nothing. */
const POINTS = /\b(?:this|that|these|those|it)\b(?! (?:week|month|year|morning|afternoon|evening|night|session|day|weekend|time)\b)/i

/**
 * Earlier reads like "this", or reads that name what he asks about. Null when there is nothing
 * to compare: no market feature in the question, and nothing he points at ("this" is the note he
 * had open when Q came up, else his last message); the question then goes on to Q's other answers.
 */
export function readsAnswer(question: string, lastLine: string | undefined, now: number): NoteAnswer | null {
  const asked = readMarket(question)
  if (asked) {
    const about = askedLabels(asked.features).join(', ')
    // "When did I last see …": the latest first.
    const lastOne = /\blast\b/i.test(question)
    const matches = readsAbout(asked.features, allReads(), lastOne)
    if (!matches.length) return { text: `I didn’t find a read in your notes that names ${about}. ${notesSearched()}` }
    const newest = matches[0]!.read
    // Words he changed on it later are hindsight: said with its time, never passed off as written then.
    const changed = newest.changed === null ? '' : `; its words were changed ${ctStamp(newest.changed)}`
    const under = underNamed(picturesOver(newest.noteId, newest.entries[0]!), newest.at)
    const latest = lastOne ? ` The latest is ${writtenWhen(newest)}${under}${changed}.` : ''
    return { text: `${count(matches.length, 'read')} in your notes ${matches.length === 1 ? 'names' : 'name'} ${about}.${latest}${shownBelow(matches.length)}\n${clockLine(listed(matches))}`, reads: { items: listed(matches).map(kept) } }
  }
  if (!POINTS.test(question)) return null
  const open = besideQ()
  const state = open ? noteShared(open) : 'gone'
  if (open && state === 'off') return { text: 'The note you had open isn’t shared with Q: its q switch is off. Switch it on, and Q can compare it with your other notes.' }
  if (open && state === 'on') {
    const target = latestRead(readsIn(open) ?? [])
    if (!target) return { text: 'I don’t see a market read in the note you had open: no gap, level, pattern, sweep or candle close I recognise.' }
    const matches = similarReads(target, allReads())
    const written = target.timeKnown ? `written ${ctStamp(target.at)}` : 'its time is not known'
    const head = { target: kept(target) }
    if (!matches.length) return { text: `I didn’t find an earlier read like the latest one in the note you had open (${written}). ${notesSearched()}`, reads: { ...head, items: [] } }
    return {
      text: `Q has seen this before: ${count(matches.length, 'earlier read')} like the latest one in the note you had open (${written}).${shownBelow(matches.length)}\n${clockLine([target, ...listed(matches)])}`,
      reads: { ...head, items: listed(matches).map(kept) }
    }
  }
  const last = lastLine ? readMarket(lastLine) : null
  if (!last) return null
  const matches = similarReads({ at: now, features: last.features }, allReads())
  if (!matches.length) return { text: `I didn’t find an earlier read like your last message. ${notesSearched()}` }
  return { text: `${count(matches.length, 'earlier read')} in your notes like your last message.${shownBelow(matches.length)}\n${clockLine(listed(matches))}`, reads: { items: listed(matches).map(kept) } }
}
