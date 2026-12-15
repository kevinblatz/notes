/**
 * The trade page of a trade only said (math.ts `isSaidOnly`): told to Q, or typed in the journal
 * ("long MES 6915, out at 6920"). When he told Q or typed it, what it waits for before it counts
 * (model.ts `saidWait`), and the trades of that day the file brought, each with "Link". The import
 * links it by itself when its market, side and time fit one trade of the file; once that day's
 * file is in, no import does, and it says to link it. A run ("took 4-5 trades in the hour") is no
 * one trade: it says that the file's trades of those minutes are the ones counted, and a run he
 * typed offers no Link (one he told Q keeps it). Linking puts his words, pictures and tags on the
 * trade from the file and moves this entry to the Trash, in one step that Undo takes back
 * (model.ts `linkedData`). What Q keeps by the trade's id (its notes, check-in and videos) comes
 * too, and stays on the trade from the file after Undo.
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
import { linkable, linkCandidates, linkedData, saidWait } from './model'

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
  if (!said || !onFile || !linkable(said.data) || !onFile.data.imported) return 'That trade is no longer there to link. Nothing changed.'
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
  const zone = config.profile.timeZone
  const candidates = useMemo(() => linkCandidates(entry, entries, zone), [entry, entries, zone])
  const wait = useMemo(() => saidWait(entry.data, entries, zone), [entry.data, entries, zone])
  if (!isSaidOnly(entry.data)) return null
  // Told to Q: when he told it (its said mark). Typed in the journal: when he logged it.
  const said = entry.data.said
  const how = said ? (said.via === 'voice' ? 'You told Q' : 'You typed it to Q') : 'You typed it'
  const at = toldAt(said?.at ?? entry.data.loggedAt, zone, entry.data.day, today)
  const onDay = day(entry.data.day, today)
  const link = async (id: string): Promise<void> => {
    setBusy(true)
    setProblem('')
    const failed = await linkToTradeOnFile(entry.id, id)
    setBusy(false)
    if (failed) setProblem(failed)
  }
  // What it waits for, in the words the quick box and the page's head use (model.ts `saidWait`).
  const waits =
    wait === 'run'
      ? 'these trades are in no count, money, win rate or R. The trades your Tradesyncer import brings for those minutes are the ones counted, so they never count twice.'
      : wait === 'link'
        ? `this trade is in no count, money, win rate or R. Your file for ${onDay} is in, so no import links it by itself now: link it to the trade it is.`
        : 'this trade is in no count, money, win rate or R until your Tradesyncer import confirms it. The import links it by itself when the market, side and time fit one trade.'
  return (
    <section className="entry-links said-only" aria-label="Said only" data-testid="said-only">
      <h2 className="entry-links-title">Said only</h2>
      <p className="said-only-text" data-testid="said-only-waits">
        {how} at {at}. Your words are not a fill: {waits}
      </p>
      {!linkable(entry.data) ? null : candidates.length > 0 ? (
        <>
          <p className="said-only-text">{wait === 'link' ? `The trades your file brought on ${onDay}:` : `Or link it to a trade your file brought on ${onDay}:`}</p>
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
      ) : wait === 'import' ? (
        <p className="said-only-text">No trade from your file on {onDay} yet.</p>
      ) : null}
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
