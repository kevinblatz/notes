import { clockText } from '@shared/trades/time'
import { switchTab, toast } from '../state/actions'
import { entryById, getTrades } from '../trades/store'
import { navigate, q, startThread } from './memory'

/** Build a user-visible prompt. Nothing is sent until the trader reviews and submits it. */
export async function reviewWithQ(id: string) {
  if (q().busy || q().draft.trim() || q().images.length || q().flow) {
    toast('There is an unfinished question in Q. Finish it before starting this review.', {
      action: { label: 'Open Q', run: () => void switchTab('q') }
    })
    return
  }
  const d = entryById(id)?.data
  if (!d) return
  const config = getTrades().config
  const labels = [
    config.setups.find((s) => s.id === d.setup)?.name,
    ...d.confluences.map((c) => config.confluences.find((s) => s.id === c.id)?.name),
    ...d.mistakes.map((c) => config.mistakes.find((s) => s.id === c.id)?.name)
  ]
    .filter(Boolean)
    .join(', ')
  const when = d.day + (d.entryMin !== null ? ' at ' + clockText(d.entryMin) : '')
  const description = [d.instrument, d.direction].filter(Boolean).join(' ') || 'trade'
  const draft = [
    'Review my ' + description + ' on ' + when + '. What can I learn from this trade?',
    labels ? 'Tags · ' + labels : '',
    d.rawText ? 'My notes · ' + d.rawText.slice(0, 1200) : ''
  ]
    .filter(Boolean)
    .join('\n')
  startThread()
  navigate('home', { draft, link: id, warning: 'Review this text before sending. Photos stay private unless you attach them.' })
  await switchTab('q')
}
