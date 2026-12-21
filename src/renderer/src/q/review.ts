import { CT, ctMinutes } from '@shared/bias/clock'
import { momentsOf } from '@shared/trades/import/entry'
import { withoutQuotedNotes } from '@shared/trades/quotedNotes'
import { clockText, tradingDayAt } from '@shared/trades/time'
import type { EntryData, JournalConfig } from '@shared/trades/types'
import { switchTab, toast } from '../state/actions'
import { entryById, getTrades } from '../trades/store'
import { navigate, q, startThread } from './memory'

/**
 * His notes around the trade for a draft (q/notes/around.ts `draftLines`): his own words with the
 * times he wrote them, from notes with q on only (q/notes/collect.ts). Read when the draft is made,
 * so a note switched off is not in it. `cloud`: a review draft while a cloud engine is chosen keeps
 * them out, since nothing he wrote in his notes goes to a cloud model.
 */
async function notesAround(data: EntryData, config: JournalConfig, cloud: boolean): Promise<{ text: string; held: boolean }> {
  const [{ notesAroundTrade }, { draftLines, tradeSpan }] = await Promise.all([import('./notes/collect'), import('./notes/around')])
  const span = tradeSpan(data, config.profile.timeZone)
  const text = span ? draftLines(notesAroundTrade(data, config), span) : ''
  return cloud && text ? { text: '', held: true } : { text, held: false }
}

/** Add context with Q's draft, with his notes in it: where what he sends goes. */
const ADDED_TO_TRADE = 'What you send goes onto this trade’s words in Trades, your notes too. Keep, change or clear them first.'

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
  const config = getTrades().config
  if (action === 'append') {
    // What he adds goes onto this trade in Trades, on this PC: his notes around it come ready in the
    // draft, to keep, change or clear before he sends it. Nothing goes to any model from here. The
    // lines he keeps are quoted: read as nothing about the trade (shared/trades/quotedNotes.ts), and
    // copied onto its words by his own act, so they stay there if he switches the note off later.
    const around = await notesAround(d, config, false)
    if (await switchTab('q')) {
      startThread()
      navigate('home', { link: id, lane: 'followup', ...(around.text ? { draft: around.text, warning: ADDED_TO_TRADE } : {}) })
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('#q-input')?.focus())
    }
    return
  }
  const status = await import('./QProvider').then(({ getStatus }) => getStatus()).catch(() => null)
  const around = await notesAround(d, config, status?.provider === 'openai')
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
    // His own words on the trade: notes of his he quoted onto it before are not his words about it,
    // and the ones he may share now come below, read from his notes as they are.
    withoutQuotedNotes(d.rawText) ? 'My notes · ' + withoutQuotedNotes(d.rawText).slice(0, 1200) : '',
    around.text
  ]
    .filter(Boolean)
    .join('\n')
  startThread()
  navigate('home', {
    draft,
    link: id,
    review: { id, header: draft.split('\n')[0]! },
    warning: around.held
      ? 'Review this text before sending. Your notes around this trade stay out of it while OpenAI is your engine.'
      : 'Review this text before sending. Photos stay private unless you attach them.'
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
