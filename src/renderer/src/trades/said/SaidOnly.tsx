/**
 * The trade page of a trade only said to Q (math.ts `isSaidOnly`): when he told Q, that it is in
 * no figure until his Tradesyncer import confirms the fill, and the trades of that day the file
 * brought, each with "Link". Linking puts his words, pictures and tags on the trade from the file
 * and moves this entry to the Trash, in one step that Undo takes back (model.ts `linkedData`).
 * What Q keeps by the trade's id (its notes, check-in and videos) comes too, and stays on the
 * trade from the file after Undo. The import links it by itself when its market, side and time
 * fit one trade of the file.
 */
import '../../styles/trades-study.css'
import { useMemo, useState } from 'react'
import { MAX_TRADE_VIDEOS } from '@shared/qTradeVideo'
import { isSaidOnly } from '@shared/trades/math'
import { realStartMin } from '@shared/trades/query'
import { journalClock } from '@shared/trades/time'
import type { Entry } from '@shared/trades/types'
import { loadSpelling } from '../../lib/spelling'
import { announce } from '../../state/actions'
import { appNow } from '../../state/store'
import { applyBatch, openEntry, openImport } from '../actions'
import { clock, day, tradeName } from '../format'
import { useAllEntries, useConfig, useToday } from '../select'
import { entryById, getTrades } from '../store'
import { linkCandidates, linkedData } from './model'

/** "9:44", or "Tue Dec 8, 9:44" when he told Q on another trading day: the journal's clock, as every time in Trades. */
function toldAt(ms: number, zone: string, onDay: string, today: string): string {
  const at = journalClock(ms, zone)
  const time = clock(at.minutes)
  return at.date === onDay ? time : `${day(at.date, today)}, ${time}`
}

/**
 * What Q keeps by the trade's own id comes with the link (said-only entries can have them like any
 * trade): Q's notes on it (the "Log a trade" note, links he made in Decisions), its trade check-in
 * (only when the trade from the file has none), and its linked videos. Resolves what could not be
 * moved; that stays on the said-only entry in the Trash. Undo takes back the link, not these:
 * they stay on the trade from the file, where nothing of them is lost.
 */
async function carryQRecords(said: Entry, onFile: Entry, videos: boolean): Promise<string[]> {
  const left: string[] = []
  try {
    const { moveMomentLinks } = await import('../../q/research/moments')
    await moveMomentLinks(said.id, onFile.id)
  } catch {
    left.push('Q’s notes')
  }
  try {
    const { moveCheckin } = await import('../../q/behavior/Editor')
    moveCheckin(said, onFile)
  } catch {
    left.push('its check-in')
  }
  if (videos) {
    try {
      await window.qTradeVideo.move(said.id, onFile.id)
    } catch {
      left.push('its videos')
    }
  }
  return left
}

/**
 * Link a said-only entry to a trade the file brought. Resolves a sentence to show when it could
 * not be done (nothing changed then), or null when it was.
 */
export async function linkToTradeOnFile(saidId: string, onFileId: string): Promise<string | null> {
  const said = entryById(saidId)
  const onFile = entryById(onFileId)
  if (!said || !onFile || !isSaidOnly(said.data) || !onFile.data.imported) return 'That trade is no longer there to link. Nothing changed.'
  const speller = await loadSpelling({ urgent: true }).catch(() => null)
  const now = appNow()
  const config = getTrades().config
  const first = linkedData(said.data, onFile.data, now, config, speller)
  if ('warning' in first) return first.warning
  // Its videos go with it: first check the trade from the file has room for them.
  const api = typeof window === 'undefined' ? undefined : window.qTradeVideo
  const clips = api ? await api.list(saidId).catch(() => []) : []
  if (clips.length > 0 && clips.length + (await api!.list(onFileId).catch(() => [])).length > MAX_TRADE_VIDEOS) {
    return `The trade from your file would have more than ${MAX_TRADE_VIDEOS} videos. Unlink some on one of them first. Nothing changed.`
  }
  const { ok } = await applyBatch(
    {
      update: [{ id: onFileId, recipe: (current) => {
        const result = linkedData(said.data, current, now, config, speller)
        return 'data' in result ? result.data : current
      } }],
      trash: [saidId]
    },
    'Link to the trade on file'
  )
  if (!ok) return 'The link could not be saved. Undo (Ctrl+Z) brings the said-only entry back.'
  const left = await carryQRecords(said, onFile, clips.length > 0)
  openEntry(onFileId)
  announce(
    left.length === 0
      ? 'Linked. Your words are on the trade from your file, and it counts once.'
      : `Linked, and it counts once. Not moved: ${left.join(', ')}. They stay on the said-only entry in the Trash; Undo (Ctrl+Z) brings it back.`
  )
  return null
}

export function SaidOnly({ entry }: { entry: Entry }) {
  const entries = useAllEntries()
  const config = useConfig()
  const today = useToday()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const candidates = useMemo(() => linkCandidates(entry, entries, config.profile.timeZone), [entry, entries, config.profile.timeZone])
  const said = entry.data.said
  if (!said || !isSaidOnly(entry.data)) return null
  const how = said.via === 'voice' ? 'You told Q' : 'You typed it to Q'
  const link = async (id: string): Promise<void> => {
    setBusy(true)
    setProblem('')
    const failed = await linkToTradeOnFile(entry.id, id)
    setBusy(false)
    if (failed) setProblem(failed)
  }
  return (
    <section className="entry-links said-only" aria-label="Said only" data-testid="said-only">
      <h2 className="entry-links-title">Said only</h2>
      <p className="said-only-text">
        {how} at {toldAt(said.at, config.profile.timeZone, entry.data.day, today)}. Your words are not a fill: this trade is in no count, money, win rate or R until your
        Tradesyncer import confirms it. The import links it by itself when the market, side and time fit one trade.
      </p>
      {candidates.length > 0 ? (
        <>
          <p className="said-only-text">Or link it to a trade your file brought on {day(entry.data.day, today)}:</p>
          <ul className="entry-links-list">
            {candidates.map((other) => {
              const start = realStartMin(other.data)
              const name = start === null ? tradeName(other.data) : `${clock(start)} ${[other.data.instrument, other.data.direction].filter(Boolean).join(' ')}`
              return (
                <li key={other.id} className="entry-link">
                  <span className="said-only-trade">{name}</span>
                  <button type="button" className="link-button" disabled={busy} onClick={() => void link(other.id)} data-testid="said-link" data-id={other.id}>
                    Link
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      ) : (
        <p className="said-only-text">No trade from your file on {day(entry.data.day, today)} yet.</p>
      )}
      <p className="said-only-actions">
        <button type="button" className="link-button" onClick={() => openImport()} data-testid="said-import">
          Import trades
        </button>
      </p>
      {problem ? (
        <p className="said-only-problem" role="alert">
          {problem}
        </p>
      ) : null}
    </section>
  )
}
