import { useEffect } from 'react'
import { useTrades, getTrades } from '../../trades/store'
import { appNow, getState } from '../../state/store'
import { toast } from '../../state/actions'
import { api } from '../../lib/api'
import { offersOf, fileKey } from '../../trades/import/offers'
import { reviewDownloads } from '../capture/log'
import { loadMoments, relinkMoments } from './moments'
import { q, useQ } from '../memory'

export const watchKey = 'tn.q.watch.1'
export function watching() {
  try {
    return localStorage.getItem(watchKey) !== 'off'
  } catch {
    return false
  }
}
const announced = new Set<string>()
export default function LabWatch() {
  const entries = useTrades((s) => s.entries)
  const loaded = useTrades((s) => s.loaded)
  const ready = useQ((s) => !!s.prefs.activatedAt)
  useEffect(() => {
    if (!ready) return
    void loadMoments()
      .then(relinkMoments)
      .catch(() => {})
  }, [ready, loaded, entries])
  // Check-ins he saved before are seen against their pages once the journal is read, before a page
  // changes for anything else (behavior/Editor.tsx `seeEarlierCheckins`).
  useEffect(() => {
    if (ready && loaded) void import('../behavior/Editor').then((m) => m.seeEarlierCheckins()).catch(() => {})
  }, [ready, loaded])
  useEffect(() => {
    if (!ready) return
    let cancelled = false,
      active = false
    const check = async () => {
      if (
        cancelled ||
        active ||
        !watching() ||
        !getTrades().loaded ||
        getTrades().importing ||
        getState().panel ||
        document.hidden ||
        q().busy
      )
        return
      active = true
      try {
        const files = await api.listImportFiles()
        const fresh = offersOf(files, getTrades().config.importing?.dismissed ?? []).filter((file) => {
          const age = appNow() - file.modifiedAt
          return age >= 2000 && age < 12 * 3600000 && !announced.has(fileKey(file))
        })
        if (cancelled || !fresh.length || getTrades().importing || document.hidden || !watching()) return
        for (const file of fresh) announced.add(fileKey(file))
        toast('Q   ·   New order export in Downloads. Review it to match trades to your recordings.', {
          duration: 17000,
          action: { label: 'Review', run: () => void reviewDownloads().catch(() => toast('Open Trades to review this file.')) }
        })
      } catch {
        /* The normal picker remains available. */
      } finally {
        active = false
      }
    }
    const timer = window.setInterval(() => void check(), 30000)
    window.addEventListener('focus', check)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
    }
  }, [ready])
  return null
}
