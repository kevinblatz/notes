import { ensureJournalLoaded } from '../../trades/actions'
import { tradesOnce } from '../../trades/select'
import { getTrades } from '../../trades/store'
import { appNow } from '../../state/store'
import { getSeries } from '../research/data'
import { explainEmpty, search } from './search'
import { findingsNow } from '../findings/now'
import { summary } from './model'

/** Explicitly local. Never upload a screenshot, feature vector, trade or result. */
export async function askMatches(text: string, image?: string): Promise<string> {
  if (!(await ensureJournalLoaded())) return 'I couldn’t read Trades. Reopen the journal and try again.'
  try {
    const series = await getSeries().catch(() => undefined)
    const state = getTrades()
    const report = await search({ text, image }, tradesOnce(state), state.config, series, appNow())
    if (!report.matches.length) return explainEmpty(report)
    const n = report.matches.filter((m) => m.picture !== null).length
    return (
      summary(report.matches, report.series, report.query, findingsNow().weigh) +
      '\n' +
      (image ? n + ' matched with screenshot evidence. ' : '') +
      'Open the comparison to see the examples and check what lined up.'
    )
  } catch (error) {
    return error instanceof Error && error.name === 'Error'
      ? error.message
      : 'I couldn’t compare these charts. Try again from Similar setups.'
  }
}
