import { CT } from '@shared/bias/clock'
import { readDecision, type Moment } from './research/decisions'
import { registerFinisher } from '../state/finishers'
import { appNow } from '../state/store'
import { storedSymbol } from '../news/useBias'
import { ensureJournalLoaded } from '../trades/actions'
import { captureTrade, correctTrade, followupTrade, placeTold, rightHere, toldHere } from './capture/log'
import type { Right } from './capture/right'
import type { ToTrades } from './capture/tells'
import { ask, getStatus } from './QProvider'
import { teachingMoment } from './insights/model'
import { getEvidence } from './insights/evidence'
import { findLesson } from './learn/catalog'
import { isSpeechEnabled, speak, stopSpeaking } from './voice/VoicePicker'
import { addLine, hasDraft, patch, putBack, q, relevant, remember, type Box, type Lane, type Line } from './memory'
import { NOTES_ANSWER, NOTES_AROUND_HEADER, quotesNotes, withoutQuotedNotes } from '@shared/trades/quotedNotes'
import { NOT_GOT } from './ask/answer'
import { askQ } from './ask/chat'
import type { Want } from './ask/types'
import { asksBrief } from './lanes'
import { FRESH_MS, lastKept, takeBack, takesBack } from './takeBack'

/** The patterns of the calendars a question is asked of, each by itself; '' when it asks for none. */
async function patternsFor(asked: string, ev: ReturnType<typeof getEvidence>): Promise<string> {
  const [{ patternBrief }, { findingsNow }] = await Promise.all([import('./insights/patterns'), import('./findings/now')])
  return ev.each().map((part) => patternBrief(part.journal, asked, findingsNow(part.book))).filter(Boolean).join('\n')
}
const PAST = /\b(?:\w{2,}ed|took|got|made|lost|hit|swept|ran|had|was|were|did|didn[’']?t|broke|held|blew|went|bought|sold|came|gave|saw)\b/i
/**
 * He asks about something that was: "remember when I shorted the high", "remember that trade on
 * Tuesday", "Remember, how did I do?". Only "remember" and a statement is for Q's memory: "remember
 * that I wait for a retest", "remember when in doubt stay out".
 */
export function asksBack(text: string): boolean {
  const [, doYou, about] = /^(?:hey\s+)?(?:q[,.:]?\s+)?(?:please\s+)?(do (?:you|u) (?:still )?)?remember\b[\s,:]*(.*)$/is.exec(text.trim()) ?? []
  if (about === undefined) return false
  return (
    (/^when\b/i.test(about) && PAST.test(about)) ||
    /^(?:how|what) (?:i|we|happened)\b/i.test(about) ||
    /^(?:that|the|this|last) (?:time|trade|day|one|week|morning)(?:\s+(?:when|where|i|we|on|in|at|with|from|last|that)\b|\W*$)/i.test(about) ||
    (!doYou && /\?\W*$/.test(about))
  )
}
export function intent(text: string, lane: Lane) {
  // Reviewing an unsent voice question must never reinterpret it as a journal command.
  const held = q().pendingVoice
  if (held?.lane === 'ask' && lane === 'ask' && held.draft === text) return { lane, body: text.trim() }
  // His notes around the trade (shared/trades/quotedNotes.ts), put in the draft by "Add context with
  // Q": a follow-up that quotes them goes onto the trade, whatever his notes, or his own words
  // before or after them, start or end with. Never a question, and never a fact for Q's memory.
  if (lane === 'followup' && quotesNotes(text)) return { lane, body: text.trim() }
  if (
    lane === 'followup' &&
    (/^(explain|describe|analy[sz]e|review|what|when|how|can|did|have|show|compare|why|where|teach|do|does|is|should|could|would)\b/i.test(
      text.trim()
    ) ||
      text.trim().endsWith('?') ||
      asksBack(text))
  )
    return { lane: 'ask' as const, body: text.trim() }
  const prefix =
    /^(?:(?:hey|yo+|alright|aight|so|ok(?:ay)?|well|um+|uh+|and)[\s,.!]+)*(?:q[,.:]?\s+)?(?:please\s+)?(log(?:\s+(?:this|my|a|that))?(?:\s+trade)?|journal this|record (?:a|this|my) trade|remember(?: that)?)\b(?:[\s:,]|\.(?!\d)|-(?=\s))*/i.exec(
      text.trim()
    )
  const fact = !!prefix?.[1]!.toLowerCase().startsWith('remember')
  if (!prefix || lane === 'remember' || (fact && (lane === 'log' || asksBack(text)))) return { lane, body: text.trim() }
  return { lane: (fact ? 'remember' : 'log') as Lane, body: text.trim().slice(prefix[0].length) }
}
export function issue(e: unknown) {
  return e && typeof e === 'object' && 'message' in e && typeof e.message === 'string'
    ? e.message.slice(0, 550)
    : 'That did not go through. Please try again.'
}
/** `after`: the question it answers, when he may have gone on since. */
function reply(text: string, extra: Partial<Line> = {}, after?: Line) {
  // He deleted the question, or went to another chat, while a model was at it: what he does not see is not read out.
  const { lines, thread } = q()
  const seen = extra.thread === thread && (!after || lines.some((line) => line.id === after.id))
  addLine('Q', text, extra, after)
  if (seen && isSpeechEnabled() && document.visibilityState === 'visible') void speak(extra.shown ?? text).catch((e) => patch({ warning: issue(e) }))
}
function time(at: number) {
  return new Date(at).toLocaleString('en-US', {
    timeZone: CT,
    timeZoneName: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
}
async function marketNotes(text: string) {
  try {
    const symbol = /\b(MNQ|NQ)\b/i.test(text) ? 'MNQ' : /\b(MES|ES)\b/i.test(text) ? 'MES' : storedSymbol()
    const data = await window.tn.bias({ mode: 'cached', symbol })
    const next = data.events
      .filter((e) => e.country === 'USD' && e.impact === 'high' && e.at > appNow())
      .sort((a, b) => a.at - b.at)[0]
    const quotes = data.quotes
      .filter((x) => x.key === symbol || x.key === 'vix')
      .map((x) => x.label + ' ' + x.last + ' as of ' + time(x.at) + (x.standIn ? ' via ' + x.standIn : ''))
    const notes = [
      ...quotes,
      ...(next ? ['Upcoming US release · ' + next.title + ' · ' + time(next.at)] : []),
      ...(data.read
        ? [
            'Levels as of ' +
              time(data.read.asOf) +
              ' · ' +
              data.read.groups
                .flatMap((g) => g.items)
                .filter((i) => i.key && i.text)
                .slice(0, 5)
                .map((i) => i.text)
                .join(' ')
          ]
        : []),
      ...data.headlines.slice(0, 3).map((x) => x.source + ' · ' + time(x.at) + ' · ' + x.title)
    ]
    if (notes.length) return 'News tab · Delayed data, Chicago time.\n' + notes.join('\n')
  } catch {
    /* local-only */
  }
  return 'No market snapshot is available. Check News for feed status.'
}
/** Whether the page of matches would list just the trades an answer counted: "View matches" is offered for no other. */
function sameTrades(asked: string, counted: readonly string[]): boolean {
  const { loaded, matches } = getEvidence(asked)
  return loaded && matches.length === counted.length && matches.every((row) => counted.includes(row.id))
}

interface Sent {
  /** Out of the box at once, so that is his again while Q works on it. */
  box: Box
  thread: string
  body: string
  /** What Q is asked: with no words of his, what a picture or an analysis alone asks. */
  question: string
  /** His words as they were heard, when he spoke. */
  heard?: string
  /** Heard and sent, with no look at the words. */
  unseen: boolean
  /** A trade or a setup let go that he told without "log" in front, and where it goes. */
  told?: ToTrades
}
/** What he does with what Q kept last: takes it back, or puts one value of it right. */
type OfLast = { back: true } | { right: Right; id: string }

/** Whatever goes wrong in reading them for this, his words are asked and kept as ever. */
function read<T>(how: () => T | null): T | undefined {
  try {
    return how() ?? undefined
  } catch {
    return undefined
  }
}
/** "Undo that", "actually it was mnq": of what Q kept last in this chat. */
function ofLast(words: string, lines: readonly Line[], thread: string): OfLast | undefined {
  if (takesBack(words)) return { back: true }
  const last = lastKept(lines, thread)
  const right = last?.entry && appNow() - last.at <= FRESH_MS ? read(() => rightHere(words)) : undefined
  return right && { right, id: last!.entry! }
}

/** What Q is doing, in a word under the box. Nothing waits for it. */
const jobs: string[] = []
async function doing<T>(word: string, job: Promise<T>): Promise<T> {
  jobs.push(word)
  patch({ working: word })
  try {
    return await job
  } finally {
    jobs.splice(jobs.indexOf(word), 1)
    patch({ working: jobs.at(-1) ?? '' })
  }
}

/** What he sends is done in its order, but what is to be saved never waits for a question. */
let saves: Promise<unknown> = Promise.resolve()
let all = saves
// Told, and the app closed at once: it is kept first.
registerFinisher(() => saves.then(() => true, () => true), 'end')
export async function send(spoken?: { lane: 'log' | 'ask' | 'followup'; body: string; raw: string }) {
  const { thread, busy, draft, lane, link, images, flow, pendingVoice, review, lines } = q()
  const box: Box = { draft, lane, link, images, flow, pendingVoice, review }
  // A picture on its way belongs to it.
  if (busy || (!draft.trim() && !images.length && !flow)) return
  const meant = spoken ?? intent(draft, lane)
  const { body } = meant
  const alone = !images.length && !flow
  const own = withoutQuotedNotes(body)
  const ofKept = alone ? ofLast(own, lines, thread) : undefined
  // A decision is in his own words: his notes quoted in them are what he wrote then.
  const kind = alone && !ofKept && meant.lane !== 'remember' && meant.lane !== 'log' ? readDecision(own) : undefined
  // What he typed. Of what he said aloud, the words that are heard decide (capture/spoken.ts).
  const typed = !spoken && !(pendingVoice && pendingVoice.draft === draft) && !flow && !quotesNotes(body)
  const told = typed && !ofKept && (meant.lane === 'log' || (meant.lane === 'ask' && kind !== 'pass' && kind !== 'note')) ? read(() => toldHere(own)) : undefined
  const mode = told ? 'log' : meant.lane
  if (!body && mode !== 'ask') {
    patch({
      lane: mode,
      draft: '',
      warning: mode === 'remember' ? 'What should I remember?' : 'Tell me the instrument, direction and what you saw.'
    })
    return
  }
  const question =
    body ||
    (flow.startsWith('Candle review')
      ? 'Check the chart levels and explain what lines up. What is missing?'
      : flow
        ? 'Walk me through this profile.'
        : 'Review the visible confluences. What evidence is missing?')
  if (mode === 'ask' && question.length > 12000) {
    patch({ warning: 'Use up to 12,000 characters.' })
    return
  }
  stopSpeaking()
  patch({ draft: '', images: [], flow: '', pendingVoice: undefined, review: undefined, lane: 'ask', warning: '' })
  const heard = spoken?.raw ?? (pendingVoice?.lane === mode && pendingVoice.draft === draft ? pendingVoice.raw : undefined)
  const sent: Sent = { box, thread, body, question, heard, unseen: !!spoken, told }
  const decision = kind && { kind, at: appNow() }
  const saving = !!decision || !!ofKept || mode !== 'ask'
  const work = (saving ? saves : all).then(() => (ofKept ? afterwards(sent, ofKept) : handle(sent, mode, decision)))
  if (saving) saves = work
  all = Promise.all([all, work])
  const model = await doing(saving ? 'Saving' : 'Checking', work)
  if (model) await doing('Checking', model())
}

/** "Undo that", "actually it was mnq": done to what Q kept last, and said. */
async function afterwards({ box, thread, body, heard }: Sent, of: OfLast): Promise<void> {
  try {
    const last = lastKept(q().lines, thread)
    addLine('You', body, { thread, source: heard ? 'Voice' : undefined, heard })
    if ('back' in of) return reply(await takeBack(last, appNow()), { thread, source: 'Journal' })
    const { entryId, message } = await correctTrade(of.id, withoutQuotedNotes(body), of.right)
    reply(message, { thread, source: 'Journal', entry: entryId })
  } catch (e) {
    putBack(box, issue(e))
  }
}

/** Behind a trade he tells, these are no question to his journal: "why didn't I wait", "should I stop now". */
const ALOUD: ReadonlySet<Want> = new Set<Want>(['why', 'should', 'future', 'feeling', 'act', 'chat', 'define', 'memory', 'good', 'me'])
/** All of it is saved or answered when this is done, but for a model's answer: that is what it returns, for later. */
async function handle(sent: Sent, mode: Lane, decision: { kind: Moment['kind']; at: number } | undefined): Promise<(() => Promise<void>) | void> {
  const { box, thread, body, question, heard, unseen, told } = sent
  const { images, flow, link } = box
  const candle = flow.startsWith('Candle review')
  try {
    if (decision && !told) {
      const { tell } = await import('./capture/told')
      // His notes quoted in his message stay in his notes: what is kept is his own words.
      const kept = await tell(decision.kind, withoutQuotedNotes(body).slice(0, 12000), decision.at)
      addLine('You', body, { thread, source: heard ? 'Voice' : 'Decision', heard })
      if (!hasDraft()) patch({ link: '' })
      reply(kept.message, { thread, source: 'Journal', decision: kept.decision, entry: kept.entryId })
      return
    }
    if (mode === 'log' || mode === 'followup') {
      // With a picture it is Q's own entry, which has pictures; alone it goes the way of the day's box.
      const saved = mode === 'followup' ? await followupTrade(link, body, images) : told && !images.length ? await placeTold(told) : await captureTrade(told?.words ?? body, images, heard ? 'voice' : 'typed')
      if (saved.none) {
        addLine('You', body, { thread, source: heard ? 'Voice' : undefined, heard })
        return reply(saved.message, { thread, source: 'Built-in' })
      }
      if (!saved.entryId) return putBack(box, saved.message)
      let decisionId: string | undefined
      // The replay bookmark keeps his own words: his notes quoted in them (Add context with Q) stay
      // in his notes, so a message of nothing but them makes none.
      const own = withoutQuotedNotes(body)
      if (!saved.message.startsWith('Already saved') && !saved.several && own.trim()) {
        try {
          const { logDecision } = await import('./research/moments')
          decisionId = (await logDecision(decision?.kind ?? 'note', (told?.words ?? own).slice(0, 12000), decision?.at ?? appNow(), saved.entryId)).id
        } catch {
          patch({ warning: 'The trade is saved. Its separate replay bookmark could not be stored.' })
        }
      }
      addLine('You', body, {
        thread,
        source: heard ? 'Voice note' : mode === 'log' ? 'Trade note' : 'Follow-up',
        heard: heard?.slice(0, 12000),
        chartCount: images.length
      })
      // What he has typed since is for what he had in mind then.
      if (!hasDraft()) patch({ link: saved.entryId, lane: mode === 'log' && saved.message.endsWith('?') ? 'followup' : 'ask' })
      reply(saved.message, {
        thread,
        entry: saved.entryId,
        source: 'Journal',
        decision: decisionId,
        // A lesson his own words name, never one his notes do.
        topic: findLesson(own)?.id ?? findLesson(saved.message)?.id
      })
      if (told?.asked) {
        const { ask: behind, answer } = await askQ(told.asked, [])
        const { text, counted: _, lost, ...extra } = answer
        if (!lost && behind.missed.length === 0 && !ALOUD.has(behind.want)) reply(text, { thread, source: 'Built-in', ...extra })
      }
      return
    }
    if (mode === 'remember') {
      // Q remembers his own words: his notes quoted in them stay in his notes.
      const fact = withoutQuotedNotes(body)
      if (!fact) {
        patch({ lane: 'remember', warning: 'What should I remember? Your notes around this trade stay in your notes.' })
        return
      }
      const kept = remember(fact, 'Rule')
      addLine('You', body, { thread, source: 'Remember' })
      reply(q().error || (kept ? 'Saved on this device · “' + (fact.length > 160 ? fact.slice(0, 159).trimEnd() + '…' : fact) + '”' : 'That is already in my memory.'), {
        thread,
        source: 'Memory',
        fact: kept?.id
      })
      // A rule is words: a picture or an analysis stays in the box.
      const rest: Box = { ...box, draft: '', lane: 'ask' }
      if (hasDraft(rest)) putBack(rest)
      return
    }
    await ensureJournalLoaded()
    const { facts, prefs, lines } = q()
    const before = lines.filter((l) => l.thread === thread)
    const history = before.slice(-8)
    // What he asks is in his own words: his notes quoted in the message (a review draft, Add context
    // with Q) are what he wrote then, never a time, a market, a lesson or a stat to route by. A model
    // on this PC reads them with his question; a cloud model never does.
    const quoted = quotesNotes(question)
    const asked = quoted ? withoutQuotedNotes(question) : question
    const pictured = images.length > 0 || flow !== ''
    const target = box.review
    if (target && target.id === link && question.split('\n')[0] === target.header && !pictured) {
      const { journal, loaded } = getEvidence(target.header)
      const answer = loaded ? teachingMoment(journal, target.header, target.id) : ''
      const { entryById } = await import('../trades/store')
      const trade = entryById(target.id)
      if (!trade || !answer) return putBack(box, 'Open the saved trade again before reviewing it.')
      // A check-in he saved before Q stopped asking stays readable. It is local: never in the model conversation.
      let check = ''
      try {
        const { readCheckins, tradeKey, checkinText } = await import('./behavior/checkins')
        const note = readCheckins(localStorage).trades[tradeKey(trade)]
        if (note) check = checkinText(note)
      } catch {
        check = 'Couldn’t read the local check-in.'
      }
      // His notes around the trade (q on only), counted: their words are in his message, with their times.
      const [{ notesAroundTrade }, { placeCounts }, { getTrades }] = await Promise.all([import('./notes/collect'), import('./notes/around'), import('../trades/store')])
      const around = placeCounts(notesAroundTrade(trade.data, getTrades().config))
      addLine('You', question, { thread, source: 'Trade review' })
      reply([answer, check && 'Earlier check-in · ' + check, around && 'Your notes around this trade · ' + around].filter(Boolean).join('\n\n'), { thread, source: 'Journal', entry: trade.id })
      return
    }
    /** What he asked and what Q says to it, all of it from this PC. */
    const answered = (text: string, extra: Partial<Line> = {}): void => {
      addLine('You', question, { thread, chartCount: images.length || undefined, source: heard ? 'Voice' : undefined })
      reply(text, { thread, source: 'Built-in', ...extra })
    }
    // A message that quotes his notes is about the trade they are around: no figure answers it, unless he names what else he asks of.
    const own = asked.trim() && !flow && !(quoted && /\b(?:this|that|it|these|those|here)\b/i.test(asked)) ? await askQ(asked, before) : null
    // The news, when nothing in the question is his: "how did I do on CPI" and "right to sit out CPI" are about his trades.
    const brief = asksBrief(asked) && !quoted
    if (brief && own && !pictured && !/\b(?:i|i[’']?m|my|me|mine)\b/i.test(asked) && (own.answer.lost || own.ask.missed.length > 0 || own.ask.want === 'future')) return answered(await marketNotes(asked))
    if (own && !own.answer.lost && !pictured) {
      const { text, counted, lost: _, ...extra } = own.answer
      return answered(text, { ...extra, ...(counted && sameTrades(asked, counted) ? { evidence: asked } : {}) })
    }
    const cue = /\b(this setup|this trade|like that|it look|i taken this|taken it|this set up)\b/i.test(asked) ? history.filter((l) => l.who === 'You').at(-1)?.text : ''
    const ev = getEvidence(asked + ' ' + (cue || ''))
    if (!flow && ev.loaded && !quoted) {
      const { researchAnswer, similarityRequest } = await import('./research/answers')
      // Only an already authorized, currently recording chart may supply an automatic frame.
      const frame =
        !images.length && similarityRequest(asked)
          ? await import('./tape/TapeWatch').then((t) => t.captureTapeFrame()).catch(() => undefined)
          : undefined
      const compared = frame ? [frame] : images
      const local = await researchAnswer(asked, ev.each(), compared, cue ?? '')
      if (local)
        return answered((frame ? 'Compared the current recording frame locally.\n' : '') + local.text, {
          source: 'Lab',
          research: local.panel,
          researchQuery: local.query ?? asked,
          images: compared.length ? compared : undefined,
          chartCount: compared.length
        })
    }
    const status = await getStatus(true)
    if (unseen && status.provider === 'openai') return putBack({ ...box, lane: 'ask' }, 'Review your words before sending this question to OpenAI.')
    // His notes around a trade, put in a draft for him (review.ts), never go to a cloud model: with
    // their first line, after words of his on its line, or with it taken away.
    if (status.provider === 'openai' && (question.includes(NOTES_AROUND_HEADER) || quoted))
      return putBack({ ...box, lane: 'ask' }, 'Your notes around this trade stay on this PC. Take them out of the message, or turn OpenAI off, to send it.')
    /** What Q says by itself: with no model, and when the model fails or takes too long. */
    const builtIn = (): string => {
      if (candle) return flow + '\n\nWhat would have to hold on a higher timeframe for this reading to make sense?'
      if (flow) return flow + '\n\nA busy price tells us where activity concentrated. It doesn’t say which side will win. Was price accepted back inside value or did it stay outside?'
      if (images.length) return ['I can’t read a picture without the local AI (Q settings → AI). Or use + to check a candle CSV.', own && !own.answer.lost && own.answer.text].filter(Boolean).join('\n\n')
      return own?.answer.text ?? NOT_GOT
    }
    const lesson = findLesson(asked)
    const extra: Partial<Line> = { source: 'Built-in', evidence: ev.matches.length > 0 ? asked : undefined, topic: lesson?.id }
    const engine = { engine: status.provider, engineModel: status.model }
    const pictures = { images: images.length ? images : undefined, chartCount: images.length }
    const line = addLine('You', question, { thread, chartCount: images.length, source: heard ? 'Voice' : undefined, ...engine })
    if (status.provider === 'off') {
      reply(builtIn(), { thread, ...engine, ...extra, ...pictures })
      return
    }
    // For a model only: the rules nearest to his question, never all of them (memory.ts).
    const refs = relevant(facts, asked)
    const market = brief ? await marketNotes(asked) : ''
    const canUseMemory = status.provider === 'ollama' || prefs.cloudMemory
    // An answer Q did not keep is not sent again either: it could repeat his notes.
    const recent = history.filter((l) => l.engine === status.provider && l.engineModel === status.model && l.text !== NOTES_ANSWER && l.shown === undefined)
    // What beat luck in his trades, for a model: the one place a "better" may be taken from (findings/level.ts).
    const found = status.provider === 'ollama' || prefs.cloudStats ? await patternsFor(asked, ev).catch(() => '') : ''
    const context = JSON.stringify({
      journal:
        status.provider === 'ollama' || prefs.cloudStats
          ? [ev.context, found].filter(Boolean).join('\n')
          : 'Journal context disabled.',
      reference: canUseMemory ? refs : [],
      plan: canUseMemory ? prefs.plan : '',
      conversation: recent.map((l) => [l.who, l.text.slice(0, 1700)]),
      market,
      profile: flow,
      lesson: lesson?.summary,
      coaching:
        'Use Chicago time (America/Chicago) for output. Use one direct question at a time. Check higher timeframe and invalidation before evaluating an entry. Distinguish hindsight. Identify which timestamped levels are observations and which are interpretations. Consider two possible paths, the visible level or event that would support each, and when to wait. Never assume the next move. Use only observed confluences. Do not infer order flow or a volume profile from candles.'
    })
    return async () => {
      try {
        const result = await ask(question, context, images)
        // A label a model puts on his chart can repeat his notes' words: it is shown with the answer, and kept no more than it.
        if (!quoted && images.length && result.annotations.length && !ev.matches.length) {
          const auto = result.annotations.map((a) => a.label).join(' ')
          if (getEvidence(auto).matches.length) extra.evidence = auto
        }
        // A model's answer to his notes can repeat their words: Q shows it here and keeps only that it answered.
        reply(
          quoted ? NOTES_ANSWER : result.text,
          { thread, ...engine, ...extra, source: status.model, marks: result.annotations, ...(quoted ? { shown: result.text } : {}), ...pictures },
          line
        )
      } catch (e) {
        if (status.provider === 'openai') patch({ warning: issue(e) })
        reply(builtIn(), { thread, ...extra, ...pictures }, line)
      }
    }
  } catch (e) {
    putBack(box, issue(e))
  }
}
