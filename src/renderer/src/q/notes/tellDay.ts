/**
 * What the lines he wrote on one trading day tell of his trading: the setups let go and the trades taken, each once,
 * in his order. Pure: the same lines and the same journal tell the same on both of his computers. It runs beside the
 * window (tell.worker.ts), since a day of paragraphs is more work than fits between two keys.
 */
import { readMarket } from '@shared/marketRead'
import { markOf } from '@shared/notMissed'
import { everydayEnd, stopCameTo } from '@shared/reading/everydayEnd'
import { everydayWhy, ofThen } from '@shared/reading/everydayWhy'
import { goesOnPlanning, headsAList, headsAPlan } from '@shared/reading/listHead'
import { reasonIn } from '@shared/reading/reason'
import { namesOf, plainlyOne, type SetupTold } from '@shared/reading/sameSetup'
import type { Speller } from '@shared/spelling'
import { dayTradesFor, planDay, readDay, type DayContext, type DayPiece, type DayReading, type WordPass } from '@shared/trades/dayreader'
import { outcomeOf } from '@shared/trades/math'
import { journalClock } from '@shared/trades/time'
import type { DayKey, Entry, EntryData, JournalConfig, Outcome } from '@shared/trades/types'
import type { EntryRef } from './collect'
import type { DayLine, Pointed } from './dayLines'
import type { Told } from './told'

/** He writes live while he trades: from 7 AM to 3 PM on the journal's clock. */
const LIVE_FROM = 7 * 60
const LIVE_TO = 15 * 60

export interface DayJournal {
  /** That day's entries of both calendars, each trade once. */
  entries: readonly Entry[]
  config: JournalConfig
  /** `dayContextFor` of the day, from his journal up to it: what he traded later never changes how it is read. */
  context: DayContext
  speller: Speller | null
}

const BREAK = '\n\n'
/** "Missed trades:", "took", "setups i missed today": a line that is the name of a list and nothing else. */
const NAMES_A_LIST = /^(?:(?:the|my|todays?|today[’']s|all|trades?|setups?|ones?|what|that|which|longs?|shorts?|i|ive|i[’']ve|\d{1,2}|two|three|four|five)\s+)*(?:missed|misses|miss|skipped|passed(?: on)?|let go|not taken|didn?[’']?t take|never took|watched|took|taken|traded|lost|won|trades?|wins?|loss(?:es)?|winners?|losers?)(?:\s+(?:trades?|setups?|ones?|today|this morning|longs?|shorts?))*\s*:?$/i
/** One of the list: short, with a side or a time in it, and no telling of how he got on. */
const OF_A_LIST = /^(?!(?:then|so|and|but|now|recap|ok|i|im|i[’']m|we|took|got|bought|sold|lost|won)\b)(?=.*(?:\b(?:longs?|shorts?|buy|sell)\b|\d{1,2}:\d{2}))/i
const ITEM_WORDS = 24
/** Lines of one plan are written one after the other. */
const PLANNED_BY = 20 * 60_000
/** A sentence of no more words than this may be the reason for the setup it stands behind. */
const REASON_WORDS = 8
/** "Reason: too late", under the line that tells the setup. */
const GIVES_A_REASON = /^(?:the\s+)?(?:reason|why|because|cause|cuz|bc)\b/i
/** What stands between his lines: each is a paragraph of its own, and those under the name of a list are one list. */
function breaksOf(lines: readonly DayLine[]): string[] {
  let under: 'list' | 'today' | 'to come' | null = null
  return lines.map(({ text, noteId, live }, i) => {
    const above = lines[i - 1]
    // (What is written an hour after the plan is no line of it.)
    const soon = !above || live === null || above.live === null || live - above.live < PLANNED_BY
    const item = under !== null && noteId === above!.noteId && text.trim().split(/\s+/).length <= ITEM_WORDS && (under === 'list' ? OF_A_LIST.test(text) : soon && (goesOnPlanning(text) || (under === 'to come' && OF_A_LIST.test(text))))
    under = headsAPlan(text) ?? (item ? under : NAMES_A_LIST.test(text) || headsAList(text, lines[i + 1]?.noteId === noteId ? lines[i + 1]!.text : '') ? 'list' : null)
    return i === 0 ? '' : item ? '\n' : BREAK
  })
}

/** `pointed`: the sentences he said himself tell of a setup he let go, by their line in `given`. */
export function tellDay(day: DayKey, given: readonly DayLine[], { entries, config, context: known, speller }: DayJournal, pointed: readonly Pointed[] = []): Told[] {
  // In time order; two notes' lines of one moment by their note, so both computers read them alike.
  const inOrder = given.map((line, i) => ({ line, i })).sort((a, b) => a.line.order - b.line.order || (a.line.noteId < b.line.noteId ? -1 : a.line.noteId > b.line.noteId ? 1 : a.i - b.i))
  const lines = inOrder.map(({ line }) => line)
  const starts: number[] = []
  const breaks = breaksOf(lines)
  let text = ''
  for (const [i, line] of lines.entries()) {
    text += breaks[i]
    starts.push(text.length)
    text += line.text
  }
  if (!text) return []
  const zone = config.profile.timeZone
  const written = lines.flatMap((line, i) => (line.live === null ? [] : [{ from: starts[i]!, to: starts[i]! + line.text.length, minute: journalClock(line.live, zone).minutes, at: line.live }]))
  const context = { ...known, written }
  const reading = onHisWord(
    readDay(text, dayTradesFor(entries, day, config), context),
    text,
    pointed.map(({ line, start, end }) => {
      const at = starts[inOrder.findIndex(({ i }) => i === line)]!
      return { start: at + start, end: at + end, until: at + given[line]!.text.length }
    }),
    entries.flatMap(({ id, data }) =>
      data.missed ? [{ id, setup: setupIn(data.rawText, { side: data.direction, price: data.entryPrice, minute: data.origins.entryMin?.from === 'default' ? null : data.entryMin }) }] : []
    ),
    (words) => readDay(words, [], known)
  )

  /** Where a piece stands in his notes: each line it has words in, once, and first the one that says he let it go. */
  const placesOf = (piece: DayPiece): Told['at'] => {
    const at: Array<{ noteId: string; ref: EntryRef; words: string }> = []
    let says: (typeof at)[number] | null = null
    let i = 0
    for (const { start, end } of [...piece.spans].sort((a, b) => a.start - b.start)) {
      while (i > 0 && starts[i]! > start) i--
      for (; i < lines.length && starts[i]! < end; i++) {
        const { noteId, ref, text: own } = lines[i]!
        const words = own.slice(Math.max(0, start - starts[i]!), Math.max(0, end - starts[i]!)).trim()
        // ("Missed trades:", over the line that tells it, and the dash of the next one, say nothing of it.)
        if (!/\w/.test(words) || (NAMES_A_LIST.test(own) && breaks[i + 1] === '\n')) continue
        const last = at.at(-1)
        if (last && last.noteId === noteId && last.ref === ref) last.words += ` ${words}`
        else at.push({ noteId, ref, words })
        if (piece.cue && piece.cue.start >= starts[i]! && piece.cue.start < starts[i]! + own.length && !GIVES_A_REASON.test(own)) says ??= at.at(-1)!
      }
      i = Math.min(i, lines.length - 1)
    }
    return says && says !== at[0] ? [says, ...at.filter((one) => one !== says)] : at
  }
  const liveAt = ({ noteId, ref }: Told['at'][number]): boolean => {
    const line = lines.find((one) => one.noteId === noteId && one.ref === ref)
    const clock = line?.live ? journalClock(line.live, zone) : null
    return clock !== null && clock.date === day && clock.minutes >= LIVE_FROM && clock.minutes < LIVE_TO
  }

  /** The short sentence right behind it on its line that tells of nothing else: "missed the short at 9:40. stop was too big". */
  const rightBehind = (piece: DayPiece): string => {
    const end = Math.max(...piece.spans.map((span) => span.end))
    const [all, words] = /^[ \t.!,;–—-]*([^.!?\n]+)/.exec(text.slice(end)) ?? ['', '']
    const until = end + all.length
    const others = reading.pieces.some((one) => one !== piece && one.to.type !== 'day' && one.spans.some((span) => span.start < until && span.end > end))
    return others || words!.trim().split(/\s+/).length > REASON_WORDS ? '' : ofThen(words!)
  }
  const mine = reading.pieces.filter(({ to }) => (to.type === 'passed' ? !!reading.passed[to.index] : to.type === 'new' && !!reading.made[to.index]))
  const made = entriesFrom(mine, reading, text, { entries, config, context, speller }, lines)
  const told: Told[] = []
  const ids = new Map<string, number>()
  const add = (piece: DayPiece, rest: Pick<Told, 'kind' | 'known' | 'entry'>, passed?: WordPass): void => {
    const at = placesOf(piece)
    if (!at.length) return
    const base = idOf(at[0]!)
    const again = ids.get(base) ?? 0
    ids.set(base, again + 1)
    const id = again ? `${base}:${again}` : base
    const data = rest.entry.data
    const named = data.entryMin !== null && data.origins.entryMin?.from !== 'default'
    // In the words it is told in, or where he says it paragraphs later, or of two in one sentence.
    const own = passed ? reasonIn(data) : null
    const why = own?.why ?? (!passed ? null : passed.why !== 'said' ? passed.why : passed.counted ? null : everydayWhy(rightBehind(piece)).why)
    const ran = passed?.after === undefined ? (own?.ran ?? null) : Math.round(passed.after * 100)
    told.push({ id, at, timeFrom: named ? 'said' : !passed?.counted && liveAt(at[0]!) ? 'written' : null, why, ran, ...rest, entry: rest.known === null ? { ...rest.entry, id } : rest.entry })
  }
  for (const piece of reading.pieces) {
    const nth = mine.indexOf(piece)
    if (nth >= 0) add(piece, { kind: piece.to.type === 'passed' ? 'missed' : 'taken', known: null, entry: made[nth]! }, piece.to.type === 'passed' ? reading.passed[piece.to.index] : undefined)
    else if (piece.to.type === 'trade') {
      const id = piece.to.id
      const entry = entries.find((one) => one.id === id)
      if (entry) add(piece, { kind: entry.data.missed || piece.letGo ? 'missed' : 'taken', known: id, entry })
    }
  }
  return told
}

type Span = DayPiece['spans'][number]
/** In order, and those that touch as one. */
function together(spans: readonly Span[]): Span[] {
  const all: Span[] = []
  for (const { start, end } of [...spans].sort((a, b) => a.start - b.start)) {
    const last = all.at(-1)
    if (last && start <= last.end) last.end = Math.max(last.end, end)
    else all.push({ start, end })
  }
  return all
}
const wordsAt = (text: string, spans: readonly Span[]): string => spans.map(({ start, end }) => text.slice(start, end).trim()).join(' ')
/** The same, each stretch on a line of its own: "+12" and what is said of it two trades later are no one sentence. */
const apart = (text: string, spans: readonly Span[]): string => spans.map(({ start, end }) => text.slice(start, end).trim()).join('\n')
/** What tells a setup from another one, with the words it is told in. */
const setupIn = (words: string, { side, price, minute }: Pick<WordPass, 'side' | 'price' | 'minute'>): SetupTold => ({ side, price, minute, names: namesOf((readMarket(words)?.features ?? []).map(({ key }) => key)), told: 'plain' })

/**
 * The sentences he pointed at ("Count as a missed trade"), each as a setup he let go on his word alone: from there to
 * the end of its line, or to where the next one is told. One that is told as let go there anyway stays the one it is,
 * and so does one that is plainly the same as another of the day, in his notes or in the journal (`had`). A trade read
 * out of that sentence was none, and all its words are of the setup.
 */
function onHisWord(reading: DayReading, text: string, places: ReadonlyArray<{ start: number; end: number; until: number }>, had: ReadonlyArray<{ id: string; setup: SetupTold }>, read: (words: string) => DayReading): DayReading {
  let { pieces } = reading
  const passed = [...reading.passed]
  for (const { start, end, until: lineEnd } of places) {
    const there = pieces.filter(({ spans }) => spans.some((span) => span.start < end && span.end > start))
    if (there.some(({ to, letGo }) => letGo || to.type === 'passed' || (to.type === 'trade' && had.some(({ id }) => id === to.id)))) continue
    const next = pieces.filter((piece) => piece.to.type !== 'day' && !there.includes(piece)).flatMap(({ spans }) => spans.map((span) => span.start))
    const until = Math.min(lineEnd, ...next.filter((from) => from >= end))
    const trades = there.filter(({ to }) => to.type === 'new')
    const none = trades.length === 1 ? trades : trades.filter(({ spans }) => spans.every((span) => span.start >= start && span.end <= until))
    const spans = together([...none.flatMap((piece) => piece.spans), { start, end: until }])
    const words = wordsAt(text, spans)
    const pass = passOf(words, read)
    const setup = setupIn(words, pass)
    pieces = pieces.filter((piece) => !none.includes(piece))
    const known = had.find((one) => plainlyOne(one.setup, setup))
    const told = known ? undefined : pieces.find(({ to, text: own }) => to.type === 'passed' && plainlyOne(setupIn(own, passed[to.index]!), setup))
    let to: DayPiece['to']
    if (known) to = { type: 'trade', id: known.id }
    else if (told?.to.type === 'passed') {
      to = told.to
      const one = passed[to.index]!
      // What he says of it here is said of it: "the 9:40 long. ran 30 without me".
      passed[to.index] = { ...pass, ...one, side: one.side ?? pass.side, price: one.price ?? pass.price, minute: one.minute ?? pass.minute, market: one.market ?? pass.market, why: one.why === 'said' ? pass.why : one.why }
    } else {
      to = { type: 'passed', index: passed.length }
      passed.push({ ...pass, index: passed.length })
    }
    const same = told ?? pieces.find((piece) => piece.to.type === 'trade' && piece.to.id === known?.id)
    const all = together([...(same?.spans ?? []), ...spans])
    pieces = [...pieces.filter((piece) => piece !== same), { ...(same ?? { why: ['cue'], sure: true, cue: { start, end } }), spans: all, text: wordsAt(text, all), to }]
  }
  if (pieces === reading.pieces) return reading
  return { ...reading, pieces: pieces.sort((a, b) => a.spans[0]!.start - b.spans[0]!.start), passed }
}

/** What he says of a setup in words that do not say it was let go. He knows it was: nothing there is a question. */
function passOf(pointed: string, read: (words: string) => DayReading): Omit<WordPass, 'index'> {
  const words = pointed.replace(/\?/g, '.')
  const { passed, made } = read(`Missed trade: ${words}`)
  if (passed[0]) return passed[0]
  // "The trade today was the short at 9:05 and i was in the shower": told as if he was in it.
  const [as] = made
  if (as) return { side: as.direction, price: as.entry, minute: as.entryMin, market: as.market?.from === 'words' ? as.market.key : null, why: 'said' }
  // No side: the rest of it is still his.
  const [named] = read(`Missed the long${/^\d{1,2}:\d{2}\b/.test(words) ? ' at' : ':'} ${words}`).passed
  return named ? { ...named, side: null } : { side: null, price: null, minute: null, market: null, why: 'said' }
}

/** Of the line that says it: its note, when he wrote it, and its words, so it is the same after a line is added above it. */
const idOf = ({ noteId, ref, words }: Told['at'][number]): string => `note:${noteId}:${ref.at.toString(36)}:${markOf(ref.at, words).slice(-HASH)}`
const HASH = 8

/** Each of these pieces as the day's box would keep it (dayreader/plan.ts), on no account and with no money. */
function entriesFrom(pieces: DayPiece[], reading: DayReading, text: string, input: { entries: readonly Entry[]; config: JournalConfig; context: DayContext; speller: Speller | null }, lines: readonly DayLine[]): Entry[] {
  if (!pieces.length) return []
  const { entries, config, context, speller } = input
  const now = lines.at(-1)!.order
  let n = 0
  // The trades the journal has are not read again: only what it does not have is made here, and none of it is kept.
  const plan = planDay({ ...reading, pieces, lift: [] }, text, { entries, dayRecord: null, config, context }, { now, newId: () => `told-${context.day}-${n++}`, speller })
  return pieces.map((piece, i): Entry => ({ id: '', revision: 0, createdAt: now, updatedAt: now, deletedAt: null, data: bare(plan.create[i]!, apart(text, piece.spans), config, piece.to.type === 'new' ? reading.made[piece.to.index] : undefined) }))
}
const bare = (data: EntryData, words: string, config: JournalConfig, made: DayReading['made'][number] | undefined): EntryData => ({ ...data, outcome: made?.toldApart ? data.outcome : endOf(data, words, config, made?.seems), legs: [], rules: [] })

/** How it ended goes by all he says of it: a word for it first ("up 10 points, then be"), then its points and its money, which only the journal keeps. */
function endOf(data: EntryData, words: string, config: JournalConfig, seems: DayReading['made'][number]['seems']): Outcome | null {
  if (data.missed || data.kind === 'run') return data.outcome
  const said = everydayEnd(words)
  // ("10:01 long again, +15 / yesterdays loss was still in my head": the word on another line is not how this one ended.)
  if (seems && (said === seems.ended || (said === null && seems.own))) return seems.ended
  // ("Long from 9:42, +15 / mike called a short, i skipped it / it lost": what is not said of this one says nothing of it.)
  if (seems?.own && [null, seems.ended].includes(everydayEnd(seems.words) as Outcome | null)) return seems.ended
  if (said === 'unclear') return null
  return ((data.outcome === null || stopCameTo(words) !== null) && said ? said : outcomeOf(data, { config })) ?? (STILL_ON.test(words) ? null : seems?.ended ?? null)
}
/** "Stop in profit, still running". */
const STILL_ON = /\b(?:still|running|stop (?:(?:is|was|now) )?in)\b/i
