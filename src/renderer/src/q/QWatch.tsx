import { useEffect, useRef } from 'react'
import { marketOpen } from '@shared/bias/dates'
import { appNow, getState } from '../state/store'
import { toast } from '../state/actions'
import { storedSymbol } from '../news/useBias'
import { getTrades } from '../trades/store'
import { letGoNow } from './ask/letGo'
import { useFindingsReady } from './findings/now'
import { useEvidence } from './insights/evidence'
import { askForLetGo } from './insights/open'
import { keep, keeping } from './keeping'
import { addReminder, navigate, q, useQ, type Navigation } from './memory'
import { toldReady } from './notes/told'
import { openReviewedDay, openTradingDay } from './reviewReminder'
import { isSpeechEnabled, speak } from './voice/VoicePicker'
import { isMorning, letGoNotice, watchNotices, type Notice } from './watch'

/** No key for this long, and he is not in the middle of a line: what can wait waits for it. */
const PAUSE_MS = 5000

export function QWatch(nav: Navigation) {
  const active = useQ((s) => s.prefs.active && !!s.prefs.activatedAt)
  // Whatever his reminders: a pattern waits until he asks for it.
  useFindingsReady()
  return active ? <Watcher {...nav} /> : null
}
function Watcher({ openQ, openNews }: Navigation) {
  const prefs = useQ((s) => s.prefs)
  const ev = useEvidence('')
  const lastKey = useRef(-Infinity)
  useEffect(() => {
    const typed = (): void => void (lastKey.current = performance.now())
    window.addEventListener('keydown', typed, true)
    return () => window.removeEventListener('keydown', typed, true)
  }, [])
  useEffect(() => {
    let cancelled = false
    /**
     * Everything Q says by itself goes through here: with "Enable reminders" off, nothing does.
     * `to`: what its button opens. A reminder about his day opens its page in Trades, never Q's
     * chat, and always comes as a toast so its button is there, and so does one about what he let
     * go; `at` is when it came. Any other stands above the box while Q's clean page shows
     * (QRoot.tsx `Home`), and is not said twice.
     */
    function notice(key: string, text: string, to: Notice['to'] | 'news' = 'stats', at = appNow()) {
      if (cancelled || !q().prefs.active || !addReminder(text, key)) return
      const { screen, lines, thread } = q()
      const cleanPage = getState().tab === 'q' && screen === 'home' && !lines.some((line) => line.thread === thread)
      if (to === 'review' || to === 'today' || to === 'letGo' || !cleanPage) {
        toast('Q   ·   ' + text, {
          duration: 15000,
          action:
            to === 'news'
              ? { label: 'News', run: openNews }
              : to === 'review'
                ? { label: 'Open the day', run: () => void openReviewedDay(at) }
                : to === 'today'
                  ? { label: 'Open the day', run: () => void openTradingDay(at) }
                  : {
                      label: to === 'letGo' ? 'Show them' : 'Review',
                      run: () => {
                        if (to === 'letGo') askForLetGo()
                        navigate('insights')
                        openQ()
                      }
                    }
        })
      }
      if (prefs.spoken && isSpeechEnabled()) void speak(text).catch(() => {})
    }
    /** A setup he keeps letting go, on a trading morning. His notes are read first, in the window's idle moments. */
    async function letGo() {
      if (!isMorning(appNow()) || !ev.loaded || !keeping().on) return
      await toldReady()
      const now = appNow()
      if (cancelled || performance.now() - lastKey.current < PAUSE_MS) return
      const due = letGoNotice(now, letGoNow(), getTrades().config, keeping().said)
      if (!due) return
      notice(due.key, due.text, due.to, now)
      keep({ said: due.said })
    }
    async function tick() {
      const now = appNow()
      for (const due of watchNotices(now, ev, prefs)) notice(due.key, due.text, due.to, now)
      void letGo().catch(() => undefined)
      if (!prefs.events) return
      try {
        const market = await window.tn.bias({ symbol: storedSymbol(), mode: 'cached' })
        const next = market.events
          .filter((e) => e.impact === 'high' && e.country === 'USD' && e.at > now && e.at - now <= 15 * 60000 && marketOpen(e.at))
          .sort((a, b) => a.at - b.at)[0]
        if (next)
          notice(
            'event-' + next.at,
            next.title + ' in ' + Math.ceil((next.at - now) / 60000) + ' min. Check the release calendar.',
            'news'
          )
      } catch {
        /* Offline mode is supported. */
      }
    }
    void tick()
    const timer = window.setInterval(() => void tick(), 25000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [prefs, ev, openQ, openNews])
  return null
}
