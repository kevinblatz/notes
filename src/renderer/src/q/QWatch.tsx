import { useEffect } from 'react'
import { appNow, getState } from '../state/store'
import { toast } from '../state/actions'
import { storedSymbol } from '../news/useBias'
import { useEvidence } from './insights/evidence'
import { addReminder, navigate, q, useQ, type Navigation } from './memory'
import { isSpeechEnabled, speak } from './voice/VoicePicker'

export function QWatch(nav: Navigation) {
  const active = useQ((s) => s.prefs.active && !!s.prefs.activatedAt)
  return active ? <Watcher {...nav} /> : null
}
function Watcher({ openQ, openNews }: Navigation) {
  const prefs = useQ((s) => s.prefs)
  const ev = useEvidence('')
  useEffect(() => {
    let cancelled = false
    function notice(key: string, text: string, news = false) {
      if (cancelled || !q().prefs.active || !addReminder(text, key)) return
      if (getState().tab !== 'q' || q().lines.length || q().screen !== 'home') {
        toast('Q   ·   ' + text, {
          duration: 15000,
          action: news
            ? { label: 'News', run: openNews }
            : {
                label: 'Review',
                run: () => {
                  navigate('insights')
                  openQ()
                }
              }
        })
      }
      if (prefs.spoken && isSpeechEnabled()) void speak(text).catch(() => {})
    }
    async function tick() {
      const now = appNow()
      const date = new Date(now)
      const day = date.toLocaleDateString('en-CA')
      const wd = date.getDay()
      if (wd !== 0 && wd !== 6 && ev.loaded) {
        const time = String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0')
        if (prefs.daily && prefs.clock === time) {
          notice(
            day + '-review',
            wd === 5
              ? 'Weekly review. ' + ev.weekly + ' · Which rule did you find hardest to follow?'
              : 'Time to import today’s Tradesyncer orders. What would you repeat tomorrow?'
          )
        }
        if (prefs.watchTime && ev.bestHour) {
          const zoneTime = new Intl.DateTimeFormat('en-GB', {
            timeZone: ev.clock,
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23'
          }).format(date)
          if (zoneTime === ev.bestHour)
            notice(
              day + '-hour',
              'Your highest historical average starts in this hour (' +
                ev.clock +
                '). Check the sample and your plan. No forecast.'
            )
        }
        if (prefs.coach) {
          if (prefs.limit > 0 && ev.todayCount >= prefs.limit)
            notice(
              day + '-limit',
              'Your journal has ' + ev.todayCount + ' scored trades today. Your review threshold is ' + prefs.limit + '.'
            )
          if (prefs.streak > 0 && ev.lossStreak >= prefs.streak)
            notice(
              day + '-loss',
              'The last ' + ev.lossStreak + ' recorded trades today were losses. Pause. What would invalidate your next idea?'
            )
          else if (ev.reminder && ev.lossStreak < 2) notice(day + '-rule', ev.reminder)
        }
      }
      if (!prefs.events) return
      try {
        const market = await window.tn.bias({ symbol: storedSymbol(), mode: 'cached' })
        const next = market.events
          .filter((e) => e.impact === 'high' && e.country === 'USD' && e.at > now && e.at - now <= 15 * 60000)
          .sort((a, b) => a.at - b.at)[0]
        if (next)
          notice(
            'event-' + next.at,
            next.title + ' in ' + Math.ceil((next.at - now) / 60000) + ' min. Check the release calendar.',
            true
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
