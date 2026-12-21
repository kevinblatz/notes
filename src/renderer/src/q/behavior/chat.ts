import { brief, filters, isBehaviorQuestion } from './questions'
import { report } from './report'
import { readCheckins } from './checkins'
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
    const { journal } = getEvidence(text)
    const r = report(
      {
        journal,
        entries: allEntries(),
        days: getTrades().days,
        config: getTrades().config,
        now: appNow(),
        data: data?.id === 'practice' ? undefined : data,
        notes: readCheckins(localStorage),
        moments: readMoments()
      },
      filters(text)
    )
    return brief(r, text)
  } catch {
    return 'I couldn’t read your local research data. Check the journal in Trades and your earlier check-ins in Behavior.'
  }
}
