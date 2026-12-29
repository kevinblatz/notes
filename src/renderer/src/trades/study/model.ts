/**
 * Study and compare as plain functions (no React, no store): what the three doors hold, what the
 * player shows before the reveal and what it keeps for after, and what two entries share in words.
 *
 * Nothing here judges or scores. "In common" and "Only here" are the facts themselves, named the
 * way the rest of the tab names them (query.ts `labelOf`); the weights in similar.ts decide what
 * counts as a fact, never how it is shown. No percentage, no score.
 */
import { isSaidOnly, markOf, planOf, pointsOf, realizedR, entryNet, type Mark } from '@shared/trades/math'
import { compareWhen, dayLabel, labelOf, sessionKey } from '@shared/trades/query'
import { headingOf, HEADINGS } from '@shared/trades/reader/writeUp'
import { featuresOf, similarity, type Feature, type FeatureKind, type SharedFeature } from '@shared/trades/similar'
import { SHOT_ROLES, type Entry, type EntryData, type HeadingKey, type Hundredths, type JournalConfig, type Outcome, type Scope, type Shot, type ShotRole } from '@shared/trades/types'
import { result, toneOf, toneOfR, type Tone, type Unit } from '../format'

// ---------------------------------------------------------------- the doors

export type Door = 'replay' | 'unseen' | 'model'

export interface Doors {
  replay: string[]
  unseen: string[]
  model: string[]
  /** How many of the trades showing have nothing to look at, so the player leaves them out. */
  bare: number
}

/** Whether there is something of a trade to look at again: a picture, his words, or (`drawn`) the day's chart with the trade on it. */
export function hasSomethingToStudy(data: Pick<EntryData, 'shots' | 'rawText' | 'writeUp'>, drawn = false): boolean {
  return drawn || data.shots.length > 0 || data.rawText.trim() !== '' || !!data.writeUp?.sections.some((section) => section.sentences.length > 0)
}

/**
 * The three doors over the entries the Log shows (the lens and the search), each oldest first:
 * the player always goes forward in time, whatever column the Log is sorted by. A trade with
 * nothing but its numbers is not among them (`bare` counts those); one he marked as a model
 * example himself always is. `drawn` tells whether the day's chart shows an entry.
 */
export function doorsOf(rows: readonly Entry[], zone: string, drawn: (entry: Entry) => boolean = () => false): Doors {
  const oldest = [...rows].sort((a, b) => compareWhen(a, b, zone))
  const worth = oldest.filter((entry) => hasSomethingToStudy(entry.data) || drawn(entry))
  return {
    replay: worth.map((entry) => entry.id),
    unseen: worth.filter((entry) => entry.data.review.lookedAt === null).map((entry) => entry.id),
    model: oldest.filter((entry) => entry.data.review.model).map((entry) => entry.id),
    bare: oldest.length - worth.length
  }
}

export const DOOR_TITLES: Record<Door, string> = {
  replay: 'Replay these',
  unseen: 'Not looked at yet',
  model: 'Model trades'
}

// ---------------------------------------------------------------- the starred shelf

/**
 * The trades he starred to come back to (DAY.md 5.7), newest star first; two starred in the same
 * instant keep the later trade first. Every one of them, whatever the lens is set to: the shelf
 * is his own selection, not a view of the list. Drafts, Trash and day records are never on it.
 */
export function starredOf(entries: readonly Entry[], zone: string): Entry[] {
  return entries
    .filter((entry) => entry.deletedAt === null && !entry.data.draft && entry.data.kind !== 'day' && entry.data.starredAt != null)
    .sort((a, b) => b.data.starredAt! - a.data.starredAt! || compareWhen(b, a, zone))
}

/** The picture a shelf tile leads with: the entry picture when there is one, else the first; null when it has none. */
export function shelfCover(data: Pick<EntryData, 'shots'>): Shot | null {
  return data.shots.find((shot) => shot.role === 'entry') ?? data.shots[0] ?? null
}

/**
 * The points a tile of numbers shows beside In → Out ("6104.00 → 6120.00 · +16 pts"). A trade only
 * said (typed, or told to Q) has no result until a file confirms it, and its points are one: none.
 * A setup he did not take keeps its points, what it would have made, which is why he starred it.
 */
export function shelfPoints(data: EntryData): Hundredths | null {
  return isSaidOnly(data) ? null : pointsOf(data)
}

// ---------------------------------------------------------------- what the player shows first

/** Pictures that come before the result is known: the higher timeframe, before, and the entry. */
const SHOWN_FIRST: ReadonlySet<ShotRole> = new Set(['htf', 'before', 'entry'])

/** An entry's pictures in role order (HTF, Before, Entry, Exit, After), split at the reveal. */
export function picturesOf(data: Pick<EntryData, 'shots'>): { first: Shot[]; later: Shot[] } {
  const ordered = [...data.shots].sort((a, b) => SHOT_ROLES.indexOf(a.role) - SHOT_ROLES.indexOf(b.role))
  return { first: ordered.filter((shot) => SHOWN_FIRST.has(shot.role)), later: ordered.filter((shot) => !SHOWN_FIRST.has(shot.role)) }
}

export interface WordsPart {
  heading: HeadingKey | null
  /** "What I saw", or null for sentences under no heading. */
  label: string | null
  text: string
}

/** Headings shown before the reveal: what he saw and why he took it. */
const SHOWN_HEADINGS: ReadonlySet<HeadingKey> = new Set(['saw', 'why'])

/** Sentences as he typed them, cut after . ! ? and at line breaks. */
export function sentencesIn(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
}

/** What the reader reads in a sentence, as field names ('pnl', 'r', 'setup'): reader/read.ts `readEntry`. */
export type SentenceFields = (sentence: string) => readonly string[]

/** Fields that tell how it went: a sentence in which the reader finds one waits for the reveal. */
const RESULT_FIELDS: ReadonlySet<string> = new Set(['pnl', 'r', 'outcome', 'winners', 'losers', 'breakevens', 'exitPrice', 'exitTime', 'resultPoints', 'leg'])

/**
 * His words, split at the reveal. With a write-up that has headings, "What I saw" and "Why I took
 * it" come first and the rest after. Without one (or when the write-up could not tell its
 * sentences apart) each sentence is asked the write-up's own question, `headingOf`: sentences
 * about the setup, and those it cannot place, come first; a result, a feeling or a lesson waits.
 * Either way a sentence shown first in which the reader finds a result (`fieldsOf`: "net -80
 * each", "+2r", "first two were losers") waits too, under its own heading. Nothing is reworded
 * and nothing is dropped: every sentence is in one half, in its order.
 */
export function wordsOf(data: Pick<EntryData, 'rawText' | 'writeUp'>, fieldsOf: SentenceFields = () => []): { first: WordsPart[]; later: WordsPart[] } {
  const tellsResult = (sentence: string): boolean => fieldsOf(sentence).some((field) => RESULT_FIELDS.has(field))
  const first: WordsPart[] = []
  const later: WordsPart[] = []
  const add = (to: WordsPart[], heading: HeadingKey | null, sentences: string[]): void => {
    if (sentences.length === 0) return
    const last = to[to.length - 1]
    if (last && last.heading === heading) last.text = `${last.text} ${sentences.join(' ')}`
    else to.push({ heading, label: heading ? HEADINGS[heading] : null, text: sentences.join(' ') })
  }
  const sections = data.writeUp?.sections.filter((section) => section.sentences.length > 0) ?? []
  if (sections.some((section) => section.heading !== null)) {
    const held: Array<{ heading: HeadingKey | null; sentences: string[] }> = []
    for (const section of sections) {
      if (section.heading !== null && SHOWN_HEADINGS.has(section.heading)) {
        add(first, section.heading, section.sentences.filter((sentence) => !tellsResult(sentence)))
        const kept = section.sentences.filter(tellsResult)
        if (kept.length > 0) held.push({ heading: section.heading, sentences: kept })
      } else held.push({ heading: section.heading, sentences: section.sentences })
    }
    for (const section of held) add(later, section.heading, section.sentences)
    return { first, later }
  }
  const sentences = sections.length > 0 ? sections.flatMap((section) => section.sentences) : sentencesIn(data.rawText)
  const shown: string[] = []
  const kept: string[] = []
  for (const sentence of sentences) {
    const heading = headingOf(sentence)
    if ((heading === null || SHOWN_HEADINGS.has(heading)) && !tellsResult(sentence)) shown.push(sentence)
    else kept.push(sentence)
  }
  add(first, null, shown)
  add(later, null, kept)
  return { first, later }
}

/**
 * The pictures shown before the reveal, with any caption that tells how it went held back ("hit tp
 * +2r", "stopped out"): asked the same question as his words. The caption itself is untouched;
 * the player shows it whole after the reveal.
 */
export function captionsBeforeReveal(shots: readonly Shot[], fieldsOf: SentenceFields = () => []): Shot[] {
  return shots.map((shot) => (shot.caption !== '' && wordsOf({ rawText: shot.caption, writeUp: null }, fieldsOf).later.length > 0 ? { ...shot, caption: '' } : shot))
}

/**
 * The context of a trade, without its result: "Thu Nov 19 · NQ · Short · NY AM · 5m · Judas ·
 * Sweep, SMT, FVG 5m". Only what the entry holds.
 */
export function contextOf(data: EntryData, config: JournalConfig, today: string): string[] {
  const ctx = { config, today }
  const parts = [dayLabel(data.day, today)]
  if (data.missed) parts.push('Didn’t take it')
  if (isSaidOnly(data)) parts.push('Said only')
  if (data.kind === 'run') parts.push('Several trades')
  if (data.instrument) parts.push(data.instrument)
  if (data.direction) parts.push(labelOf('direction', data.direction, ctx))
  const session = sessionKey(data, config)
  if (session) parts.push(labelOf('session', session, ctx))
  if (data.timeframes.length > 0) parts.push(data.timeframes.map((tf) => tf.id).join(', '))
  if (data.setup) parts.push(labelOf('setup', data.setup, ctx))
  if (data.confluences.length > 0) parts.push(data.confluences.map((item) => `${labelOf('confluence', item.id, ctx)}${item.tf ? ` ${item.tf}` : ''}`).join(', '))
  return parts
}

/** The rules he left unanswered when he logged it: asked before the reveal. */
export function unansweredRules(data: Pick<EntryData, 'rules'>): string[] {
  return data.rules.filter((rule) => rule.answer === null).map((rule) => rule.ruleId)
}

// ---------------------------------------------------------------- how it went

export interface HowItWent {
  mark: Mark
  /** One trade's win, loss or breakeven, for its pill; null for several logged as one, and with no result. */
  outcome: Outcome | null
  /** The figure's colour, by what it says. */
  tone: Tone
  /** The one figure in the lens's unit ("+$480", or "+2R" when dollars are hidden, its points without an R); null when none. */
  figure: string | null
  /** R beside the money, when the figure is money. */
  r: string | null
  /** "plan 3 of 3", only when a rule was answered. */
  plan: string | null
  /** In words, for the line's accessible name and when there is no figure: "Win", "No result logged". */
  words: string
}

const MARK_WORDS: Record<Mark, string> = { up: 'Win', down: 'Loss', flat: 'Breakeven', none: 'No result logged' }

/** How an entry went, in the lens's unit and scope. Something he did not take has no result of his. */
export function howItWent(data: EntryData, config: JournalConfig, scope: Scope, unit: Unit): HowItWent {
  const plan = planOf(data)
  const planText = plan.answered > 0 ? `plan ${plan.followed} of ${plan.answered}` : null
  if (data.missed) return { mark: 'none', outcome: null, tone: 'flat', figure: null, r: null, plan: planText, words: 'Didn’t take it' }
  if (isSaidOnly(data)) return { mark: 'none', outcome: null, tone: 'flat', figure: null, r: null, plan: planText, words: 'Said only: no result until your file confirms it' }
  const view = { config, scope }
  const mark = markOf(data, view)
  const net = entryNet(data, view)
  const rValue = realizedR(data, view)
  const points = pointsOf(data)
  const figure = result(net, rValue, unit, points)
  const showsMoney = unit === 'money' && net.known
  const outcome = data.kind !== 'trade' || mark === 'none' ? null : mark === 'up' ? 'win' : mark === 'down' ? 'loss' : 'breakeven'
  const tone = showsMoney ? toneOf(net.cents) : rValue !== null ? toneOfR(rValue) : unit === 'r' && points !== null ? toneOf(points) : 'flat'
  return { mark, outcome, tone, figure, r: showsMoney && rValue !== null ? result(null, rValue, 'r') : null, plan: planText, words: MARK_WORDS[mark] }
}

// ---------------------------------------------------------------- compare

/** A fact in words, as the rest of the tab says it: "FVG 5m", "NY AM", "Long", "Nasdaq". */
function factLabel(kind: FeatureKind, id: string, tf: string | null, config: JournalConfig): string {
  const ctx = { config, today: '' }
  switch (kind) {
    case 'confluence':
      return `${labelOf('confluence', id, ctx)}${tf ? ` ${tf}` : ''}`
    case 'direction':
      return labelOf('direction', id, ctx)
    case 'timeframe':
      return id
    default:
      return labelOf(kind, id, ctx)
  }
}

/** The order facts are named in: the heavy ones first, as the look-alike line names them. */
const KIND_ORDER: readonly FeatureKind[] = ['setup', 'session', 'confluence', 'mistake', 'state', 'market', 'direction', 'timeframe']
const byKind = <T extends { kind: FeatureKind }>(items: readonly T[]): T[] => [...items].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))

export interface Comparison {
  common: string[]
  /** What only the pinned entry has. */
  onlyLeft: string[]
  /** What only the other entry has. */
  onlyRight: string[]
}

/** What two entries share and what only one has, in words, from similar.ts (never a score). */
export function compareFacts(left: Entry | EntryData, right: Entry | EntryData, config: JournalConfig): Comparison {
  const both = similarity(left, right, config)
  const key = (item: { kind: FeatureKind; id: string }): string => `${item.kind}:${item.id}`
  const shared = new Set(both.shared.map(key))
  const only = (features: Feature[]): string[] => byKind(features.filter((feature) => !shared.has(key(feature)))).map((feature) => factLabel(feature.kind, feature.id, feature.tfs[0] ?? null, config))
  return {
    common: byKind<SharedFeature>(both.shared).map((item) => factLabel(item.kind, item.id, item.tf, config)),
    onlyLeft: only(featuresOf(left, config)),
    onlyRight: only(featuresOf(right, config))
  }
}

/** Preferred role when both sides have it: the entry picture is the one he compares. */
const PAIR_ORDER: readonly ShotRole[] = ['entry', 'before', 'htf', 'exit', 'after']

/** One picture for each side: the same role where both have it, else each side's first. */
export function pairedPictures(left: Pick<EntryData, 'shots'>, right: Pick<EntryData, 'shots'>): { left: Shot | null; right: Shot | null } {
  const role = PAIR_ORDER.find((each) => left.shots.some((shot) => shot.role === each) && right.shots.some((shot) => shot.role === each))
  const pick = (data: Pick<EntryData, 'shots'>): Shot | null => {
    if (role) return data.shots.find((shot) => shot.role === role) ?? null
    for (const each of PAIR_ORDER) {
      const shot = data.shots.find((item) => item.role === each)
      if (shot) return shot
    }
    return null
  }
  return { left: pick(left), right: pick(right) }
}

/** "Wed Nov 25 · MES long · Silver Bullet": the day and the trade, as the entry page heads it. */
export function titleOf(data: EntryData, config: JournalConfig, today: string): string {
  const parts = [dayLabel(data.day, today)]
  const what = [data.instrument ?? '', data.direction ?? ''].filter(Boolean).join(' ')
  if (what) parts.push(what)
  if (data.setup) parts.push(labelOf('setup', data.setup, { config, today }))
  if (data.missed) parts.push('didn’t take it')
  if (isSaidOnly(data)) parts.push('said only')
  return parts.join(' · ')
}
