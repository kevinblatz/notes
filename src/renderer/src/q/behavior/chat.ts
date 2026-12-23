import { brief, filters, isBehaviorQuestion } from './questions'
import { report } from './report'
import { readCheckins } from './checkins'
import type { NamedJournal } from '../insights/evidence'
import { answersOf } from '../namedCalendar'
export { isBehaviorQuestion }

// Keep this import safe for both the tiny routing path and offline tests.
export async function askBehavior(text: string): Promise<string> {
  if (!isBehaviorQuestion(text)) return ''
  try {
    const [
      { getSeries },
      { readMoments, loadMoments },
      { keptBars },
      { getEvidence },
      { appNow },
      { getTrades },
      { allEntries },
      { ensureJournalLoaded }
    ] = await Promise.all([
      import('../research/data'),
      import('../research/moments'),
      import('./kept'),
      import('../insights/evidence'),
      import('../../state/store'),
      import('../../trades/store'),
      import('../../trades/select'),
      import('../../trades/actions')
    ])
    if (!(await ensureJournalLoaded())) return 'I couldn’t load your trade history. Try opening Trades.'
    await loadMoments()
    const data = await getSeries()
    const kept = await keptBars(allEntries(), readMoments()).catch(() => [])
    // His day pages, check-ins and what he told Q are about him, in either calendar; the trades are the
    // ones of the calendar he names, else of the one showing, as on Behavior's page.
    const answer = ({ journal, entries }: NamedJournal): string =>
      brief(
        report(
          {
            journal,
            entries,
            days: getTrades().days,
            config: getTrades().config,
            now: appNow(),
            data: data?.id === 'practice' ? undefined : data,
            kept,
            notes: readCheckins(localStorage),
            moments: readMoments()
          },
          filters(text)
        ),
        text
      )
    return answersOf(getEvidence(text).each(), answer, '\n\n')
  } catch {
    return 'I couldn’t read your local research data. Check the journal in Trades and your earlier check-ins in Behavior.'
  }
}
