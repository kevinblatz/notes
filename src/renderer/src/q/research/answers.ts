import { readExperiment, advancedScenarioAnswer, isPriceScenario } from '../scenarios/answer'
import { isBehaviorQuestion } from '../behavior/questions'
import type { NamedJournal } from '../insights/evidence'
import { replayQuestion } from '../insights/model'
import { answersOf, calendarsNamed, withoutCalendar } from '../namedCalendar'
import { getSeries } from './data'
import type { Panel } from './routes'

export function similarityRequest(text: string) {
  return /\b(?:similar (?:charts?|set ?ups?|trades?|patterns?)|compare (?:this|my|the) (?:chart|setup|pattern)|match (?:my|this|the) (?:chart|setup|pattern)|(?:seen|traded|taken|played|done) (?:a |anything )?(?:this|that|it|like this|similar)|(?:trade|traded|take|taken|took|played|done) (?:[\w.]+ ){1,6}like (?:this|that|it)|look(?:s|ed)? like this|pattern search|find (?:me )?(?:a )?match)\b/i.test(
    text
  )
}
export type Finding = { text: string; panel?: Panel; query?: string }
export async function researchAnswer(
  question: string,
  /** The calendars it is answered from, each by itself (Eval | Funded): the ones it names, else the one showing. */
  each: readonly NamedJournal[],
  images: string[],
  cue: string
): Promise<Finding | undefined> {
  const named = calendarsNamed(question)
  if (images.length < 2 && similarityRequest(question)) {
    const { askMatches } = await import('../matches/chat')
    const { loadMoments } = await import('./moments')
    await loadMoments()
    const query = (question + ' ' + cue).trim()
    // Trades like this one are looked for in both calendars, whichever he names: said, so the count is not taken for one's.
    const both = named.length === 1 ? '\nSimilar setups looks in both calendars, Eval and Funded.' : ''
    return { text: (await askMatches(query, images[0])) + both, panel: 'matches', query }
  }
  if (images.length) return
  if (
    /^(?:open|watch|show|play|pull up|find) (?:me )?(?:my |the |a )?(?:(?:last|latest) )?(?:session replay|recordings?|replay clips?|videos?|session footage|trade replay)\b/i.test(
      question
    )
  )
    return { text: 'Open the replay library to watch saved sessions and jump to entry or exit.', panel: 'replay', query: '' }
  if (
    /^(?:launch|start|open|try|practice|run) (?:the |a )?(?:time machine|blind (?:replay|session)|practice session)\b/i.test(
      question
    )
  )
    return {
      text: 'For random practice, open your TradingView chart, choose Bar Replay, then Random bar. Click Play or step forward one bar at a time. Intraday history depends on your TradingView plan.'
    }
  const plain = named.length ? withoutCalendar(question) : question
  if (replayQuestion.test(plain) && readExperiment(plain)) {
    const { appNow } = await import('../../state/store')
    const series = isPriceScenario(plain) ? await getSeries() : undefined
    const text = answersOf(each, (part) => advancedScenarioAnswer(plain, part.journal, part.entries, series, appNow()))
    if (text) return { text, panel: 'scenarios' }
  }
  if (isBehaviorQuestion(question) && !replayQuestion.test(question)) {
    const { askBehavior } = await import('../behavior/chat')
    const { loadMoments } = await import('./moments')
    await loadMoments()
    const text = await askBehavior(question)
    if (text) return { text, panel: 'behavior' }
  }
}
