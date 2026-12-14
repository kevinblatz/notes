import { readExperiment, advancedScenarioAnswer, isPriceScenario } from '../scenarios/answer'
import { isBehaviorQuestion } from '../behavior/questions'
import { replayQuestion, type Journal } from '../insights/model'
import { getSeries } from './data'
import type { Panel } from './routes'

export function similarityRequest(text: string) {
  return /\b(?:similar (?:charts?|set ?ups?|trades?|patterns?)|compare (?:this|my|the) (?:chart|setup|pattern)|match (?:my|this|the) (?:chart|setup|pattern)|(?:seen|traded|taken|played) (?:a |anything )?(?:this|that|it|like this|similar)|look(?:s|ed)? like this|pattern search|find (?:me )?(?:a )?match)\b/i.test(
    text
  )
}
export type Finding = { text: string; panel?: Panel; query?: string }
export async function researchAnswer(
  question: string,
  journal: Journal,
  images: string[],
  cue: string
): Promise<Finding | undefined> {
  if (images.length < 2 && similarityRequest(question)) {
    const { askMatches } = await import('../matches/chat')
    const { loadMoments } = await import('./moments')
    await loadMoments()
    const query = (question + ' ' + cue).trim()
    return { text: await askMatches(query, images[0]), panel: 'matches', query }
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
  if (replayQuestion.test(question) && readExperiment(question)) {
    const { allEntries } = await import('../../trades/select')
    const { appNow } = await import('../../state/store')
    const series = isPriceScenario(question) ? await getSeries() : undefined
    const text = advancedScenarioAnswer(question, journal, allEntries(), series, appNow())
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
