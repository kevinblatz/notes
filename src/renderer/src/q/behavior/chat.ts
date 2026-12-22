import { brief, filters, isBehaviorQuestion } from './questions'
import { report } from './report'
import { readCheckins } from './checkins'
import type { Entry } from '@shared/trades/types'
import type { Journal } from '../insights/model'
export { isBehaviorQuestion }

// Keep this import safe for both the tiny routing path and offline tests.
export async function askBehavior(text: string): Promise<string> {
  if (!isBehaviorQuestion(text)) return ''
  try {
    const [
      { getSeries },
      { readMoments, loadMoments },
      { getEvidence },
      { appNow },
      { getTrades },
      { allEntries },
      { ensureJournalLoaded }
    ] = await Promise.all([
      import('../research/data'),
      import('../research/moments'),
      import('../insights/evidence'),
      import('../../state/store'),
      import('../../trades/store'),
      import('../../trades/select'),
      import('../../trades/actions')
    ])
    if (!(await ensureJournalLoaded())) return 'I couldn’t load your trade history. Try opening Trades.'
    await loadMoments()
    const data = await getSeries()
    const { journal, calendars } = getEvidence(text)
    // His day pages, check-ins and what he told Q are about him, in either calendar; the trades are the ones he names.
    const answer = (part: { journal: Journal; entries: Entry[] }): string =>
      brief(
        report(
          {
            ...part,
            days: getTrades().days,
            config: getTrades().config,
            now: appNow(),
            data: data?.id === 'practice' ? undefined : data,
            notes: readCheckins(localStorage),
            moments: readMoments()
          },
          filters(text)
        ),
        text
      )
    if (!calendars?.length) return answer({ journal, entries: allEntries() })
    return calendars.map((item) => `${item.name} · ${answer({ journal: item.journal, entries: item.entries })}`).join('\n\n')
  } catch {
    return 'I couldn’t read your local research data. Check the journal in Trades and your earlier check-ins in Behavior.'
  }
}
