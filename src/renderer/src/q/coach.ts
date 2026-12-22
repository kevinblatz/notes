import { CT } from '@shared/bias/clock'
import { parseTimeWindow } from '@shared/timeWindow'
import { readDecision, names, type Moment } from './research/decisions'
import { appNow } from '../state/store'
import { storedSymbol } from '../news/useBias'
import { ensureJournalLoaded } from '../trades/actions'
import { captureTrade, followupTrade } from './capture/log'
import { ask, getStatus } from './QProvider'
import { replayHelp, replayQuestion, teachingMoment } from './insights/model'
import { scenarioAnswer } from './insights/scenarioModel'
import { patternBrief } from './insights/patterns'
import { getEvidence } from './insights/evidence'
import { findLesson } from './learn/catalog'
import { isSpeechEnabled, speak, stopSpeaking } from './voice/VoicePicker'
import { addLine, hasDraft, patch, putBack, q, relevant, remember, type Box, type Lane, type Line } from './memory'
import { readsAsked, timelineAsked } from './notes/ask'
import { NOTES_ANSWER, NOTES_AROUND_HEADER, quotesNotes, withoutQuotedNotes } from '@shared/trades/quotedNotes'
import { asksBrief, personalStats } from './lanes'
import { answersOf, withoutCalendar } from './namedCalendar'

const PAST = /\b(?:\w{2,}ed|took|got|made|lost|hit|swept|ran|had|was|were|did|didn[’']?t|broke|held|blew|went|bought|sold|came|gave|saw)\b/i
/**
 * He asks about something that was: "remember when I shorted the high", "remember that trade on
 * Tuesday", "Remember, how did I do?". Only "remember" and a statement is for Q's memory: "remember
 * that I wait for the retest", "remember when in doubt stay out".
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
    /^(?:hey\s+)?(?:q[,.:]?\s+)?(?:please\s+)?(log(?:\s+(?:this|my|a|that))?(?:\s+trade)?|journal this|record (?:a|this|my) trade|remember(?: that)?)\b(?:[\s:,]|\.(?!\d)|-(?=\s))*/i.exec(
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
  addLine('Q', text, extra, after)
  if (isSpeechEnabled() && document.visibilityState === 'visible') void speak(extra.shown ?? text).catch((e) => patch({ warning: issue(e) }))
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
const historyQuestion =
  /\b(time|times|hours?|most profitable|mistakes?|results?|los(?:t|ses)|what if|how (?:much|did|many|am)|journal|performance|p&l|review|recap|replay|rule|stats|profit|taken|similar|compare|win rate|last month|this (?:month|week))\b/i
const preflight =
  /\b(about to|going to enter|thinking of|setup|set up|confluences?|evaluate|chart|look(?:s)? good|entry|enter|should i|confirm|trade plan|ready to|is this valid)\b/i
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
export async function send(spoken?: { lane: 'log' | 'ask' | 'followup'; body: string; raw: string }) {
  const { thread, busy, draft, lane, link, images, flow, pendingVoice, review } = q()
  const box: Box = { draft, lane, link, images, flow, pendingVoice, review }
  // A picture on its way belongs to it.
  if (busy || (!draft.trim() && !images.length && !flow)) return
  const { lane: mode, body } = spoken ?? intent(draft, lane)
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
  const sent: Sent = { box, thread, body, question, heard, unseen: !!spoken }
  // A decision is in his own words: his notes quoted in them are what he wrote then.
  const kind = !images.length && !flow && mode !== 'remember' && mode !== 'log' ? readDecision(withoutQuotedNotes(body)) : undefined
  const decision = kind && { kind, at: appNow() }
  const saving = !!decision || mode !== 'ask'
  const work = (saving ? saves : all).then(() => handle(sent, mode, decision))
  if (saving) saves = work
  all = Promise.all([all, work])
  const model = await doing(saving ? 'Saving' : 'Checking', work)
  if (model) await doing('Checking', model())
}

/** All of it is saved or answered when this is done, but for a model's answer: that is what it returns, for later. */
async function handle(sent: Sent, mode: Lane, decision: { kind: Moment['kind']; at: number } | undefined): Promise<(() => Promise<void>) | void> {
  const { box, thread, body, question, heard, unseen } = sent
  const { images, flow, link } = box
  const candle = flow.startsWith('Candle review')
  try {
    if (decision) {
      const { kind, at } = decision
      const { logDecision } = await import('./research/moments')
      // His notes quoted in his message stay in his notes: the bookmark keeps his own words.
      const bookmark = await logDecision(kind, withoutQuotedNotes(body).slice(0, 12000), at)
      addLine('You', body, { thread, source: heard ? 'Voice' : 'Decision', heard })
      if (!hasDraft()) patch({ link: '' })
      const ref = [bookmark.symbol, bookmark.direction].filter(Boolean).join(' ')
      const next =
        kind === 'idea'
          ? 'Say “I’m in” or “I’m passing” when you decide.'
          : kind === 'pass'
            ? 'Kept out of your trading results.'
            : kind === 'entry' || kind === 'exit'
              ? 'I’ll check the time against your imported fills.'
              : ''
      reply(
        [
          names[kind] + (ref ? ' · ' + ref : '') + ' · ' + time(at),
          bookmark.image ? 'Saved with a chart frame.' : 'Saved in Decisions.',
          next
        ]
          .filter(Boolean)
          .join(' '),
        { thread, source: 'Lab', decision: bookmark.id, research: 'moments' }
      )
      return
    }
    if (mode === 'log' || mode === 'followup') {
      const saved =
        mode === 'log' ? await captureTrade(body, images, heard ? 'voice' : 'typed') : await followupTrade(link, body, images)
      if (!saved.entryId) return putBack(box, saved.message)
      let decisionId: string | undefined
      // The replay bookmark keeps his own words: his notes quoted in them (Add context with Q) stay
      // in his notes, so a message of nothing but them makes none.
      const own = withoutQuotedNotes(body)
      if (!saved.message.startsWith('Already saved') && own.trim()) {
        try {
          const { logDecision } = await import('./research/moments')
          decisionId = (await logDecision('note', own.slice(0, 12000), appNow(), saved.entryId)).id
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
    const history = lines.filter((l) => l.thread === thread).slice(-8)
    // What he asks is in his own words: his notes quoted in the message (a review draft, Add context
    // with Q) are what he wrote then, never a time, a market, a lesson or a stat to route by. A model
    // on this PC reads them with his question; a cloud model never does.
    const quoted = quotesNotes(question)
    const asked = quoted ? withoutQuotedNotes(question) : question
    const cue = /\b(this setup|this trade|like that|it look|i taken this|taken it|this set up)\b/i.test(asked)
      ? history.filter((l) => l.who === 'You').at(-1)?.text
      : ''
    const search = asked + ' ' + (cue || '')
    const ev = getEvidence(/^review my .+ on [0-9]{4}-/.test(search.toLowerCase()) ? search.split('\n')[0]! : search)
    const target = box.review
    const reviewing = !!target && target.id === link && question.split('\n')[0] === target.header
    if (reviewing && !flow && ev.loaded && !images.length) {
      const answer = teachingMoment(ev.journal, target.header, target.id)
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
    // His notes: what happened in a window, or earlier reads like this one. Built here, never by a model.
    const when = !flow && !images.length && timelineAsked(asked) ? parseTimeWindow(asked, appNow()) : null
    // A time Q cannot read leaves a question about his reads to them: "what happened after I saw the triple top yesterday".
    const recall = !flow && !images.length && (!when || 'problem' in when) && readsAsked(asked)
    if (when || recall) {
      const notes = await import('./notes/answers')
      const reads = recall ? notes.readsAnswer(asked, history.filter((l) => l.who === 'You').at(-1)?.text, appNow()) : null
      const answer = reads ?? (when ? await notes.timelineAnswer(when) : null)
      if (answer) {
        addLine('You', question, { thread, source: heard ? 'Voice' : undefined })
        reply(answer.text, { thread, source: 'Built-in', timeline: answer.timeline, reads: answer.reads })
        return
      }
    }
    if (ev.loaded && !flow && !images.length && ev.timedStats) {
      addLine('You', question, { thread, source: heard ? 'Voice' : undefined })
      reply(ev.answer, { thread, source: 'Built-in', evidence: search })
      return
    }
    if (!flow && ev.loaded) {
      const { researchAnswer, similarityRequest } = await import('./research/answers')
      // Only an already authorized, currently recording chart may supply an automatic frame.
      const frame =
        !images.length && similarityRequest(asked)
          ? await import('./tape/TapeWatch').then((t) => t.captureTapeFrame()).catch(() => undefined)
          : undefined
      const compared = frame ? [frame] : images
      const local = await researchAnswer(asked, ev.each(), compared, cue ?? '')
      if (local) {
        addLine('You', question, { thread, chartCount: images.length, source: heard ? 'Voice' : undefined })
        reply((frame ? 'Compared the current recording frame locally.\n' : '') + local.text, {
          thread,
          source: 'Lab',
          research: local.panel,
          researchQuery: local.query ?? asked,
          images: compared.length ? compared : undefined,
          chartCount: compared.length
        })
        return
      }
    }
    const status = await getStatus()
    if (unseen && status.provider === 'openai') return putBack({ ...box, lane: 'ask' }, 'Review your words before sending this question to OpenAI.')
    // His notes around a trade, put in a draft for him (review.ts), never go to a cloud model: with
    // their first line, after words of his on its line, or with it taken away.
    if (status.provider === 'openai' && (question.includes(NOTES_AROUND_HEADER) || quoted))
      return putBack({ ...box, lane: 'ask' }, 'Your notes around this trade stay on this PC. Take them out of the message, or choose Built-in or Ollama, to send it.')
    const lesson = findLesson(asked) ?? (/review my|learn from this trade/i.test(asked) ? findLesson(ev.answer) : undefined)
    const refs = relevant(facts, asked)
    const brief = asksBrief(asked)
    const market = brief ? await marketNotes(asked) : ''
    const metric = personalStats(asked)
    const teaching =
      lesson &&
      !metric &&
      (/\b(explain|teach|learn|lesson|help me understand|what is|what are|how does|how do|define|walk me through|quiz)\b/i.test(
        asked
      ) ||
        asked.split(' ').length < 4)
    const journalRequest = ev.loaded && !images.length && !flow && !teaching && !brief
    // Made of whole days and their dollars: one calendar at a time, under its name (evidence.ts `each`).
    const plain = ev.calendars?.length ? withoutCalendar(asked) : asked
    const deep =
      journalRequest && replayQuestion.test(asked) && !/\b(chart|bar replay|candles?)\b/i.test(asked)
        ? answersOf(ev.each(), (part) => scenarioAnswer(part.journal, plain)) || replayHelp
        : journalRequest &&
            !/\b(chart|about to enter|where|target|entry|enter|confirmation|setups?|level|watch|read of)\b/i.test(asked)
          ? answersOf(ev.each(), (part) => scenarioAnswer(part.journal, plain) || patternBrief(part.journal, plain))
          : ''
    const back = asksBack(asked)
    const checkingHistory = metric || !!deep || back || historyQuestion.test(asked) || ev.matches.length > 0
    const needsCheck =
      images.length > 0 ||
      (preflight.test(asked) &&
        (!checkingHistory || /\b(about to|confluences?|evaluate|chart|looks? good|should i|going to enter)\b/i.test(asked)))
    const extra: Partial<Line> = {
      source: 'Built-in',
      ...(deep && replayQuestion.test(asked) ? { research: 'scenarios' as const, researchQuery: asked } : {}),
      evidence: checkingHistory || needsCheck ? search : undefined,
      topic: lesson?.id
    }
    // Keep locally computed stats out of both the request and later cloud conversation history.
    const localStats =
      status.provider !== 'ollama' &&
      !prefs.cloudStats &&
      journalRequest &&
      !needsCheck &&
      (metric ||
        !!deep ||
        (/\b(my|me|i|last week|this week|this month|last month|today|stats|win rate)\b/i.test(asked) && checkingHistory))
    /** What Q says by itself: with no model, and when the model fails or takes too long. */
    const builtIn = (): string => {
      let answer = ''
      if (candle) answer = flow + '\n\nWhat would have to hold on a higher timeframe for this reading to make sense?'
      else if (deep) answer = deep
      else if (flow)
        answer =
          flow +
          '\n\nA busy price tells us where activity concentrated. It doesn’t say which side will win. Was price accepted back inside value or did it stay outside?'
      else if (brief) answer = market
      else if (/^review my .+ on [0-9]{4}-/i.test(asked)) answer = ev.answer
      else if (!back && /\b(remember|memory|my rules|my playbook|my plan|my references)\b/i.test(asked) && refs.length)
        answer = 'From your saved memory\n\n' + refs.slice(0, 4).join('\n\n')
      else if (teaching && lesson && !/review my|learn from this trade/i.test(asked))
        answer = lesson.summary + '\n\nOpen the topic below for a worked example on the original site. Which part is unclear?'
      else if (
        /\b(where (?:is|will|could|might|does|would|do you think) (?:the )?(?:price|market)|draw on liquidity|directional bias|best entry|choose an entry|find an entry|price wants to go)\b/i.test(
          asked
        ) &&
        !images.length
      ) {
        answer =
          'Mark the nearest untouched high and low on your hourly chart. Which one is still in play after the latest 15-minute close? Before looking at a five-minute trigger, measure the room left to that level and the distance to invalidation. If the two readings disagree, record what would resolve them.\n\nFor specific levels, attach your candle CSV with +. To work through a real chart, open Learn → Direction & entry.'
        extra.topic = 'higher'
      } else if (needsCheck) {
        const ready = /\b(stop|invalidat\w*|sl)\b/i.test(asked)
        answer = [
          ...(images.length
            ? ['I can’t read this image in local mode. Choose a vision model in Settings → AI, or use + to check a candle CSV.']
            : []),
          checkingHistory ? ev.answer : '',
          prefs.plan ||
            refs.find((x) => x.startsWith('Rule')) ||
            'A similar trade isn’t confirmation. Check the trigger against your written plan.',
          !ready
            ? 'What specific price action would invalidate this idea?'
            : !/\b(HTF|higher time|[14]\s?h|hourly)\b/i.test(asked)
              ? 'What does the higher timeframe show? Add the wider view beside the entry chart.'
              : 'Which part of the entry rule has already occurred, and which part are you still expecting?'
        ]
          .filter(Boolean)
          .join('\n\n')
      } else if (checkingHistory) answer = ev.answer
      else if (lesson) answer = lesson.summary + '\n\nWhat evidence can you see on your chart?'
      else if (refs.some((r) => r.startsWith('Reference')))
        answer =
          'Related material in your library\n\n' +
          refs
            .filter((r) => r.startsWith('Reference'))
            .slice(0, 2)
            .join('\n')
      else
        answer =
          'I can look up a setup, compare your trading hours, log a thought or teach a lesson. Try “Teach me rejection blocks” or “What if I stopped after two losses?” For open-ended conversation, connect a model in Settings → AI.'
      return answer
    }
    const engine = localStats ? {} : { engine: status.provider, engineModel: status.model }
    const pictures = { images: images.length ? images : undefined, chartCount: images.length }
    const line = addLine('You', question, { thread, chartCount: images.length, source: heard ? 'Voice' : undefined, ...engine })
    if (status.provider === 'off' || localStats) {
      reply(builtIn(), { thread, ...engine, ...extra, ...pictures })
      return
    }
    const canUseMemory = status.provider === 'ollama' || prefs.cloudMemory
    // An answer Q did not keep is not sent again either: it could repeat his notes.
    const recent = history.filter((l) => l.engine === status.provider && l.engineModel === status.model && l.text !== NOTES_ANSWER && l.shown === undefined)
    const context = JSON.stringify({
      journal:
        status.provider === 'ollama' || prefs.cloudStats
          ? [deep, ev.context].filter(Boolean).join('\n')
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
