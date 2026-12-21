import { CT } from '@shared/bias/clock'
import { parseTimeWindow } from '@shared/timeWindow'
import { readDecision, names } from './research/decisions'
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
import { addLine, patch, q, relevant, remember, type Lane, type Line } from './memory'
import { readsAsked, timelineAsked } from './notes/ask'
import { NOTES_AROUND_HEADER } from './notes/around'
import { withoutQuotedNotes } from '@shared/trades/quotedNotes'
import { asksBrief, personalStats } from './lanes'

export function intent(text: string, lane: Lane) {
  // Reviewing an unsent voice question must never reinterpret it as a journal command.
  const held = q().pendingVoice
  if (held?.lane === 'ask' && lane === 'ask' && held.draft === text) return { lane, body: text.trim() }
  if (
    lane === 'followup' &&
    // His notes around the trade, put in the draft by "Add context with Q", are words for the trade, whatever they end with.
    !text.trimStart().startsWith(NOTES_AROUND_HEADER) &&
    (/^(explain|describe|analy[sz]e|review|what|when|how|can|did|have|show|compare|why|where|teach|do|does|is|should|could|would)\b/i.test(
      text.trim()
    ) ||
      text.trim().endsWith('?'))
  )
    return { lane: 'ask' as const, body: text.trim() }
  const prefix =
    /^(?:hey\s+)?(?:q[,.:]?\s+)?(?:please\s+)?(log(?:\s+(?:this|my|a|that))?(?:\s+trade)?|journal this|record (?:a|this|my) trade|remember(?: that)?)\b(?:[\s:,]|\.(?!\d)|-(?=\s))*/i.exec(
      text.trim()
    )
  return prefix && (lane === 'ask' || lane === 'followup' || (lane === 'log' && !prefix[1]!.toLowerCase().startsWith('remember')))
    ? {
        lane: (prefix[1]!.toLowerCase().startsWith('remember') ? 'remember' : 'log') as Lane,
        body: text.trim().slice(prefix[0].length)
      }
    : { lane, body: text.trim() }
}
export function issue(e: unknown) {
  return e && typeof e === 'object' && 'message' in e && typeof e.message === 'string'
    ? e.message.slice(0, 550)
    : 'That did not go through. Please try again.'
}
function reply(text: string, extra: Partial<Line> = {}) {
  addLine('Q', text, extra)
  if (isSpeechEnabled() && document.visibilityState === 'visible') void speak(text).catch((e) => patch({ warning: issue(e) }))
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
export async function send(spoken?: { lane: 'log' | 'ask' | 'followup'; body: string; raw: string }) {
  const { draft, lane, link, images, thread, flow } = q()
  if (q().busy || (!draft.trim() && !images.length && !flow)) return
  const proposed = spoken ?? intent(draft, lane)
  const decision =
    !images.length && !flow && proposed.lane !== 'remember' && proposed.lane !== 'log' ? readDecision(proposed.body) : undefined
  const { lane: mode, body } = proposed
  const held = q().pendingVoice
  const heard = spoken?.raw ?? (held?.lane === mode && held.draft === draft ? held.raw : undefined)
  if (!body && mode !== 'ask') {
    patch({
      lane: mode,
      draft: '',
      warning: mode === 'remember' ? 'What should I remember?' : 'Tell me the instrument, direction and what you saw.'
    })
    return
  }
  const candle = flow.startsWith('Candle review')
  const question =
    body ||
    (candle
      ? 'Check the chart levels and explain what lines up. What is missing?'
      : flow
        ? 'Walk me through this profile.'
        : 'Review the visible confluences. What evidence is missing?')
  if (question.length > 12000) {
    patch({ warning: 'Use up to 12,000 characters.' })
    return
  }
  stopSpeaking()
  patch({ busy: mode === 'ask' ? 'Checking' : 'Saving', warning: '' })
  try {
    if (decision) {
      const at = appNow()
      const { logDecision } = await import('./research/moments')
      // His notes quoted in his message stay in his notes: the bookmark keeps his own words.
      const bookmark = await logDecision(decision, withoutQuotedNotes(body), at)
      addLine('You', body, { source: heard ? 'Voice' : 'Decision', heard })
      patch({ link: '', lane: 'ask', draft: '', pendingVoice: undefined })
      const ref = [bookmark.symbol, bookmark.direction].filter(Boolean).join(' ')
      const next =
        decision === 'idea'
          ? 'Say “I’m in” or “I’m passing” when you decide.'
          : decision === 'pass'
            ? 'Kept out of your trading results.'
            : decision === 'entry' || decision === 'exit'
              ? 'I’ll check the time against your imported fills.'
              : ''
      reply(
        [
          names[decision] + (ref ? ' · ' + ref : '') + ' · ' + time(at),
          bookmark.image ? 'Saved with a chart frame.' : 'Saved in Decisions.',
          next
        ]
          .filter(Boolean)
          .join(' '),
        { source: 'Lab', decision: bookmark.id, research: 'moments' }
      )
      return
    }
    if (mode === 'log' || mode === 'followup') {
      const saved =
        mode === 'log' ? await captureTrade(body, images, heard ? 'voice' : 'typed') : await followupTrade(link, body, images)
      if (!saved.entryId) {
        patch({ warning: saved.message })
        return
      }
      let decisionId: string | undefined
      // The replay bookmark keeps his own words: his notes quoted in them (Add context with Q) stay
      // in his notes, so a message of nothing but them makes none.
      const own = withoutQuotedNotes(body)
      if (!saved.message.startsWith('Already saved') && own.trim()) {
        try {
          const { logDecision } = await import('./research/moments')
          decisionId = (await logDecision('note', own, appNow(), saved.entryId)).id
        } catch {
          patch({ warning: 'The trade is saved. Its separate replay bookmark could not be stored.' })
        }
      }
      addLine('You', body, {
        source: heard ? 'Voice note' : mode === 'log' ? 'Trade note' : 'Follow-up',
        heard: heard?.slice(0, 12000),
        chartCount: images.length
      })
      patch({
        link: saved.entryId,
        pendingVoice: undefined,
        lane: mode === 'log' && saved.message.endsWith('?') ? 'followup' : 'ask',
        draft: '',
        images: [],
        flow: ''
      })
      reply(saved.message, {
        entry: saved.entryId,
        source: 'Journal',
        decision: decisionId,
        topic: findLesson(body)?.id ?? findLesson(saved.message)?.id
      })
      return
    }
    if (mode === 'remember') {
      const status = remember(body, 'Rule')
      addLine('You', body, { source: 'Remember' })
      patch({ lane: 'ask', draft: '' })
      reply(status, { source: 'Memory' })
      return
    }
    await ensureJournalLoaded()
    const { facts, prefs, lines } = q()
    const history = lines.filter((l) => l.thread === thread).slice(-8)
    const cue = /\b(this setup|this trade|like that|it look|i taken this|taken it|this set up)\b/i.test(question)
      ? history.filter((l) => l.who === 'You').at(-1)?.text
      : ''
    const search = question + ' ' + (cue || '')
    const ev = getEvidence(/^review my .+ on [0-9]{4}-/.test(search.toLowerCase()) ? search.split('\n')[0]! : search)
    const target = q().review
    const reviewing = !!target && target.id === link && question.split('\n')[0] === target.header
    if (reviewing && !flow && ev.loaded && !images.length) {
      const answer = teachingMoment(ev.journal, target.header, target.id)
      const { entryById } = await import('../trades/store')
      const trade = entryById(target.id)
      if (!trade || !answer) {
        patch({ warning: 'Open the saved trade again before reviewing it.' })
        return
      }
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
      addLine('You', question, { source: 'Trade review' })
      patch({ review: undefined, draft: '', images: [], flow: '', lane: 'ask', pendingVoice: undefined })
      reply([answer, check && 'Earlier check-in · ' + check, around && 'Your notes around this trade · ' + around].filter(Boolean).join('\n\n'), { source: 'Journal', entry: trade.id })
      return
    }
    // His notes: what happened in a window, or earlier reads like this one. Built here, never by a model.
    const when = !flow && !images.length && timelineAsked(question) ? parseTimeWindow(question, appNow()) : null
    // A time Q cannot read leaves a question about his reads to them: "what happened after I saw the triple top yesterday".
    const recall = !flow && !images.length && (!when || 'problem' in when) && readsAsked(question)
    if (when || recall) {
      const notes = await import('./notes/answers')
      const reads = recall ? notes.readsAnswer(question, history.filter((l) => l.who === 'You').at(-1)?.text, appNow()) : null
      const answer = reads ?? (when ? await notes.timelineAnswer(when) : null)
      if (answer) {
        addLine('You', question, { source: heard ? 'Voice' : undefined })
        patch({ draft: '', images: [], flow: '', lane: 'ask', pendingVoice: undefined })
        reply(answer.text, { source: 'Built-in', timeline: answer.timeline, reads: answer.reads })
        return
      }
    }
    if (ev.loaded && !flow && !images.length && ev.timedStats) {
      addLine('You', question, { source: heard ? 'Voice' : undefined })
      patch({ draft: '', images: [], flow: '', lane: 'ask', pendingVoice: undefined })
      reply(ev.answer, { source: 'Built-in', evidence: search })
      return
    }
    if (!flow && ev.loaded) {
      const { researchAnswer, similarityRequest } = await import('./research/answers')
      // Only an already authorized, currently recording chart may supply an automatic frame.
      const frame =
        !images.length && similarityRequest(question)
          ? await import('./tape/TapeWatch').then((t) => t.captureTapeFrame()).catch(() => undefined)
          : undefined
      const compared = frame ? [frame] : images
      const local = await researchAnswer(question, ev.journal, compared, cue ?? '')
      if (local) {
        addLine('You', question, { chartCount: images.length, source: heard ? 'Voice' : undefined })
        patch({ draft: '', images: [], flow: '', lane: 'ask', pendingVoice: undefined })
        reply((frame ? 'Compared the current recording frame locally.\n' : '') + local.text, {
          source: 'Lab',
          research: local.panel,
          researchQuery: local.query ?? question,
          images: compared.length ? compared : undefined,
          chartCount: compared.length
        })
        return
      }
    }
    const status = await getStatus()
    if (spoken && status.provider === 'openai') {
      patch({ lane: 'ask', warning: 'Review your words before sending this question to OpenAI.' })
      return
    }
    // His notes around a trade, put in a draft for him (review.ts), never go to a cloud model.
    if (status.provider === 'openai' && question.includes(NOTES_AROUND_HEADER)) {
      patch({ lane: 'ask', warning: 'Your notes around this trade stay on this PC. Take them out of the message, or choose Built-in or Ollama, to send it.' })
      return
    }
    const lesson = findLesson(question) ?? (/review my|learn from this trade/i.test(question) ? findLesson(ev.answer) : undefined)
    const refs = relevant(facts, question)
    const brief = asksBrief(question)
    const market = brief ? await marketNotes(question) : ''
    const metric = personalStats(question)
    const teaching =
      lesson &&
      !metric &&
      (/\b(explain|teach|learn|lesson|help me understand|what is|what are|how does|how do|define|walk me through|quiz)\b/i.test(
        question
      ) ||
        question.split(' ').length < 4)
    const journalRequest = ev.loaded && !images.length && !flow && !teaching && !brief
    const deep =
      journalRequest && replayQuestion.test(question) && !/\b(chart|bar replay|candles?)\b/i.test(question)
        ? scenarioAnswer(ev.journal, question) || replayHelp
        : journalRequest &&
            !/\b(chart|about to enter|where|target|entry|enter|confirmation|setups?|level|watch|read of)\b/i.test(question)
          ? scenarioAnswer(ev.journal, question) || patternBrief(ev.journal, question)
          : ''
    const checkingHistory = metric || !!deep || historyQuestion.test(question) || ev.matches.length > 0
    const needsCheck =
      images.length > 0 ||
      (preflight.test(question) &&
        (!checkingHistory || /\b(about to|confluences?|evaluate|chart|looks? good|should i|going to enter)\b/i.test(question)))
    const extra: Partial<Line> = {
      source: 'Built-in',
      ...(deep && replayQuestion.test(question) ? { research: 'scenarios' as const, researchQuery: question } : {}),
      evidence: checkingHistory || needsCheck ? search : undefined,
      topic: lesson?.id
    }
    let answer = ''
    // Keep locally computed stats out of both the request and later cloud conversation history.
    const localStats =
      status.provider !== 'ollama' &&
      !prefs.cloudStats &&
      journalRequest &&
      !needsCheck &&
      (metric ||
        !!deep ||
        (/\b(my|me|i|last week|this week|this month|last month|today|stats|win rate)\b/i.test(question) && checkingHistory))
    if (status.provider !== 'off' && !localStats) {
      const canUseMemory = status.provider === 'ollama' || prefs.cloudMemory
      const recent = history.filter((l) => l.engine === status.provider && l.engineModel === status.model)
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
      const result = await ask(question, context, images)
      answer = result.text
      extra.source = status.model
      extra.marks = result.annotations
      if (images.length && result.annotations.length && !ev.matches.length) {
        const auto = result.annotations.map((a) => a.label).join(' ')
        if (getEvidence(auto).matches.length) extra.evidence = auto
      }
    } else if (candle) answer = flow + '\n\nWhat would have to hold on a higher timeframe for this reading to make sense?'
    else if (deep) answer = deep
    else if (flow)
      answer =
        flow +
        '\n\nA busy price tells us where activity concentrated. It doesn’t say which side will win. Was price accepted back inside value or did it stay outside?'
    else if (brief) answer = market
    else if (/^review my .+ on [0-9]{4}-/i.test(question)) answer = ev.answer
    else if (/\b(remember|memory|my rules|my playbook|my plan|my references)\b/i.test(question) && refs.length)
      answer = 'From your saved memory\n\n' + refs.slice(0, 4).join('\n\n')
    else if (teaching && lesson && !/review my|learn from this trade/i.test(question))
      answer = lesson.summary + '\n\nOpen the topic below for a worked example on the original site. Which part is unclear?'
    else if (
      /\b(where (?:is|will|could|might|does|would|do you think) (?:the )?(?:price|market)|draw on liquidity|directional bias|best entry|choose an entry|find an entry|price wants to go)\b/i.test(
        question
      ) &&
      !images.length
    ) {
      answer =
        'Mark the nearest untouched high and low on your hourly chart. Which one is still in play after the latest 15-minute close? Before looking at a five-minute trigger, measure the room left to that level and the distance to invalidation. If the two readings disagree, record what would resolve them.\n\nFor specific levels, attach your candle CSV with +. To work through a real chart, open Learn → Direction & entry.'
      extra.topic = 'higher'
    } else if (needsCheck) {
      const ready = /\b(stop|invalidat\w*|sl)\b/i.test(question)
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
          : !/\b(HTF|higher time|[14]\s?h|hourly)\b/i.test(question)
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
    const engine = localStats ? {} : { engine: status.provider, engineModel: status.model }
    addLine('You', question, { chartCount: images.length, source: heard ? 'Voice' : undefined, ...engine })
    patch({ draft: '', images: [], lane: 'ask', flow: '', pendingVoice: undefined })
    reply(answer, { ...engine, ...extra, images: images.length ? images : undefined, chartCount: images.length })
  } catch (e) {
    patch({ warning: issue(e) })
  } finally {
    patch({ busy: '' })
  }
}
