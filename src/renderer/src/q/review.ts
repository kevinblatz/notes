import { CT, ctMinutes } from '@shared/bias/clock'
import { momentsOf } from '@shared/trades/import/entry'
import { clockText, tradingDayAt } from '@shared/trades/time'
import { switchTab, toast } from '../state/actions'
import { entryById, getTrades } from '../trades/store'
import { navigate, q, startThread } from './memory'

/** Build a user-visible prompt. Nothing is sent until the trader reviews and submits it. */
export async function reviewWithQ(id: string, action: 'review' | 'append' = 'review') {
  if (q().busy || q().draft.trim() || q().images.length || q().flow) {
    toast('There is an unfinished question in Q. Finish it before starting this review.', {
      action: { label: 'Open Q', run: () => void switchTab('q') }
    })
    return
  }
  const d = entryById(id)?.data
  if (!d) return
  if (action === 'append') {
    if (await switchTab('q')) {
      startThread()
      navigate('home', { link: id, lane: 'followup' })
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('#q-input')?.focus())
    }
    return
  }
  const config = getTrades().config
  const labels = [
    config.setups.find((s) => s.id === d.setup)?.name,
    ...d.confluences.map((c) => config.confluences.find((s) => s.id === c.id)?.name),
    ...d.mistakes.map((c) => config.mistakes.find((s) => s.id === c.id)?.name)
  ]
    .filter(Boolean)
    .join(', ')
  const at = momentsOf(d, config.profile.timeZone)?.tIn
  const when = at === undefined ? d.day : tradingDayAt(at, CT) + ' at ' + clockText(ctMinutes(at)) + ' CT'
  const description = [d.instrument, d.direction].filter(Boolean).join(' ') || 'trade'
  const draft = [
    'Review my ' + description + ' on ' + when + '. What can I learn from this trade?',
    labels ? 'Tags · ' + labels : '',
    d.rawText ? 'My notes · ' + d.rawText.slice(0, 1200) : ''
  ]
    .filter(Boolean)
    .join('\n')
  startThread()
  navigate('home', {
    draft,
    link: id,
    review: { id, header: draft.split('\n')[0]! },
    warning: 'Review this text before sending. Photos stay private unless you attach them.'
  })
  await switchTab('q')
}

export async function replayInLab(entryId: string) {
  const { goLab } = await import('./research/routes')
  if (await switchTab('q')) goLab('replay', { entryId })
}

export async function openJournal() {
  const { closePages, setView, setSearch, ensureJournalLoaded } = await import('../trades/actions')
  await ensureJournalLoaded()
  if (await switchTab('trades')) {
    closePages()
    setView('log')
    setSearch('')
  }
}

export async function inspectTrade(entryId: string, panel: 'matches' | 'moments') {
  const { goLab } = await import('./research/routes')
  if (await switchTab('q')) goLab(panel, { entryId })
}
