import { useEffect } from 'react'
import { useTrades } from '../../trades/store'
import { loadMoments, relinkMoments } from './moments'
import { useQ } from '../memory'

/** Brings what Q has of him up to the journal, without a word. */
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
  return null
}
