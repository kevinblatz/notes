/** The bridge between Q and the existing journal. The quick-box draft belongs to its own user
 * interaction, so Q writes one undoable journal step without consuming or replacing that draft.
 *
 * A trade Q keeps from his words is said only (types.ts `SaidMark`, math.ts `isSaidOnly`): it is
 * visible, editable and linkable in Trades, and in no figure until his Tradesyncer import confirms
 * a fill. The import then fills that same entry, so the trade is counted once. */
import { isLive } from '@shared/trades/query'
import { MAX_PARAGRAPH, MAX_SHOTS, sanitizeEntryData } from '@shared/trades/sanitize'
import type { Entry, SaidMark, Shot } from '@shared/trades/types'
import { api } from '../../lib/api'
import { importImageFile } from '../../lib/images'
import { loadSpelling } from '../../lib/spelling'
import { switchTab } from '../../state/actions'
import { appNow } from '../../state/store'
import { applyBatch, ensureJournalLoaded, openImport, roleOnArrival, undoJournal, updateEntry } from '../../trades/actions'
import { importOffers } from '../../trades/import/downloads'
import { offersOf } from '../../trades/import/offers'
import { getTrades, type JournalUndo } from '../../trades/store'
import { alreadySaid, matchingEntries, prepareThought, receipt } from './thought'

export interface CaptureReply {
  message: string
  /** Present only when the words are already in the saved journal. */
  entryId?: string
}
const unavailable = { message: 'I couldn’t open the journal. Try again from Trades.' }
const failed = { message: 'I couldn’t save that in Trades. Please try again.' }

/** Accept pasted image bytes only. A supplied URL can never initiate a network request. */
function imageFile(url: string): File {
  const header = /^data:image\/(png|jpeg|webp);base64,/i.exec(url)
  if (!header || url.length > 56_000_000) throw new Error('Unsupported image')
  const type = header[1]!.toLowerCase()
  const bytes = Uint8Array.from(atob(url.slice(header[0].length)), (c) => c.charCodeAt(0))
  return new File([bytes], 'Q-chart.' + type, { type: 'image/' + type })
}

async function pictures(images: string[]): Promise<Shot[]> {
  if (!images.length) return []
  // A retry, including one after restarting, can reuse the original attachment. Match on the
  // image bytes, never on a pasted file name or the dimensions of the chart.
  const held = new Map<string, Shot>()
  for (const entry of Object.values(getTrades().entries)) {
    for (const shot of entry.data.shots) if (shot.id.startsWith('q-')) held.set(shot.id, shot)
  }
  const shots: Shot[] = []
  for (const url of new Set(images)) {
    const file = imageFile(url)
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
    const id = 'q-' + Array.from(new Uint8Array(digest, 0, 16), (b) => b.toString(16).padStart(2, '0')).join('')
    if (shots.some((shot) => shot.id === id)) continue
    const prior = held.get(id)
    if (prior) {
      shots.push({ id, attachmentId: prior.attachmentId, width: prior.width, height: prior.height, role: 'entry', caption: '' })
    } else {
      const { attachment, width, height } = await importImageFile(file)
      shots.push({ id, attachmentId: attachment.id, width, height, role: 'entry', caption: '' })
    }
  }
  return shots
}

// Volatile on purpose. Never reconstruct ownership from a saved message, label or id.
// Both journal actions push their step synchronously before waiting for persistence.
let latest: { entry: Entry; stack: JournalUndo[]; step: JournalUndo; revision: number } | undefined
let queued = 0
function rememberCapture(id: string, stack: JournalUndo[], step: JournalUndo, revision: number) {
  const state = getTrades()
  const entry = state.entries[id]
  if (state.loaded && entry && state.undo === stack && entry.revision === revision && !state.saving[id] && !state.failed[id])
    latest = { entry, stack, step, revision }
}

export function canUndoCapture(entryId: string): boolean {
  if (!latest || queued || latest.entry.id !== entryId) return false
  const state = getTrades()
  // Edits without their own undo step still replace the entry, even before disk I/O.
  return (
    state.loaded &&
    state.undo === latest.stack &&
    state.undo.at(-1) === latest.step &&
    latest.entry.revision === latest.revision &&
    state.entries[entryId] === latest.entry &&
    !state.saving[entryId] &&
    !state.failed[entryId]
  )
}

export async function undoCapture(entryId: string): Promise<boolean> {
  if (!latest || !canUndoCapture(entryId)) return false
  const { step, revision } = latest
  latest = undefined
  // No await between checking identity and undoJournal popping the top step. Queue
  // subsequent Q submissions behind this undo so they see its stored result.
  const result = undoJournal()
    .then(() => {
      const state = getTrades()
      if (!state.loaded || state.failed[entryId] || state.saving[entryId]) return false
      const after = state.entries[entryId]
      if (step.kind === 'batch') return !after
      return (
        step.kind === 'data' &&
        after?.revision === revision + 1 &&
        JSON.stringify(after.data) === JSON.stringify(sanitizeEntryData(step.before, step.before.loggedAt))
      )
    })
    .catch(() => false)
  pending = result.then(() => undefined)
  return result
}

async function save(id: string | undefined, text: string, images: string[], now: number, via: SaidMark['via']): Promise<CaptureReply> {
  latest = undefined
  if (!text.trim() && images.length === 0) return { message: 'What should I add to the journal?' }
  if (text.length > MAX_PARAGRAPH || images.length > MAX_SHOTS)
    return { message: 'That exceeds the journal limit. Shorten the note or send fewer pictures.' }
  if (!(await ensureJournalLoaded())) return unavailable
  const speller = await loadSpelling({ urgent: true }).catch(() => null)
  // Check times and identity before writing an attachment, including on the first log.
  // Validate again against the live entry after the asynchronous image import below.
  if (images.length && text.trim()) {
    const { config, entries } = getTrades()
    const prior = id === undefined ? undefined : entries[id]?.data
    if (
      id === undefined ||
      (prior && !alreadySaid(prior, text) && prior.rawText.length + text.length + Number(!!prior.rawText) <= MAX_PARAGRAPH)
    ) {
      const { warning } = prepareThought(text, now, config, speller, prior)
      if (warning) return { message: warning }
    }
  }
  let shots: Shot[]
  try {
    shots = await pictures(images)
  } catch {
    return { message: 'I couldn’t save the chart. Try a PNG or JPEG, or resend just the text.' }
  }

  // Read the journal after the last await. Any imports or manual edits meanwhile are included.
  const state = getTrades()
  if (!state.loaded) return unavailable
  const { config, entries } = state
  if (id === undefined) {
    const prepared = prepareThought(text, now, config, speller)
    if (prepared.warning) return { message: prepared.warning }
    // His words are not a fill: the entry is said only until an import confirms it.
    const note = { ...prepared.data, shots, said: { at: now, via } }
    const matches = matchingEntries(note, Object.values(entries))
    if (matches.length > 1) return { message: 'More than one trade fits. Open the right trade in Trades to add these words.' }
    if (!matches.length) {
      const write = applyBatch({ create: [note] }, 'Log a trade with Q')
      const stack = getTrades().undo
      const step = stack.at(-1)
      const saved = await write
      const entryId = saved.made[0]
      if (!saved.ok || !entryId) return failed
      if (
        step?.kind === 'batch' &&
        step.made.length === 1 &&
        step.made[0] === entryId &&
        !step.changed.length &&
        !step.trashed?.length &&
        !step.clock
      )
        rememberCapture(entryId, stack, step, 1)
      return { entryId, message: receipt(note, config, false) }
    }
    id = matches[0]!.id
  }
  const entry = entries[id]
  if (!entry || !isLive(entry) || entry.data.kind !== 'trade')
    return { message: 'I couldn’t find that trade. Check the original entry in Trades.' }
  const prior = entry.data
  shots = shots.filter((shot) => !prior.shots.some((held) => held.id === shot.id))
  const words = alreadySaid(prior, text) ? '' : text
  if (!words.trim() && shots.length === 0)
    return { entryId: id, message: 'Already saved on this trade. Include an entry time to distinguish another trade.' }
  if (
    prior.rawText.length + words.length + Number(!!prior.rawText && !!words) > MAX_PARAGRAPH ||
    prior.shots.length + shots.length > MAX_SHOTS
  ) {
    return { message: 'There’s too much for one trade. Try a shorter note or fewer pictures.' }
  }
  const { data: next, warning } = prepareThought(words, now, config, speller, prior)
  if (warning) return { message: warning }
  const role = roleOnArrival(prior)
  next.shots = [...prior.shots, ...shots.map((shot) => ({ ...shot, role }))]
  const write = updateEntry(id, () => next, { undoLabel: 'Add to a trade with Q' })
  const stack = getTrades().undo
  const step = stack.at(-1)
  const ok = await write
  if (ok && step?.kind === 'data' && step.id === id && step.before === prior && !state.saving[id])
    rememberCapture(id, stack, step, entry.revision + 1)
  return ok ? { entryId: id, message: receipt(next, config, true) } : failed
}

// A repeated shortcut while the first write is waiting must see its result, not an empty journal.
let pending = Promise.resolve()
function enqueue(id: string | undefined, text: string, images: string[], via: SaidMark['via']): Promise<CaptureReply> {
  const now = appNow()
  queued++
  const task = pending
    .then(() => save(id, text, images, now, via))
    .catch(() => failed)
    .finally(() => {
      queued--
    })
  pending = task.then(() => undefined)
  return task
}

/** "Log a trade": kept in Trades as said only (or as a missed setup when his words say he did not take it). */
export function captureTrade(text: string, images: string[] = [], via: SaidMark['via'] = 'typed'): Promise<CaptureReply> {
  return enqueue(undefined, text, images, via)
}

export function followupTrade(entryId: string, text: string, images: string[] = []): Promise<CaptureReply> {
  return enqueue(entryId, text, images, 'typed')
}

/** User-initiated only. The normal review sheet handles partial exports, copy accounts, fees,
 * duplicates, and explicit confirmation. Don't replace a review already in progress. */
export async function reviewDownloads(): Promise<CaptureReply> {
  if (!(await ensureJournalLoaded())) return unavailable
  if (!(await switchTab('trades'))) return { message: 'Save your open note before switching to Trades.' }
  if (getTrades().importing) return { message: 'Your import review is already open.' }
  try {
    const files = await api.listImportFiles()
    const offers = offersOf(files, getTrades().config.importing?.dismissed ?? [])
    if (offers.length && !getTrades().importing) await importOffers(offers)
  } catch {
    // The file picker still works when Downloads isn't available.
  }
  const count = getTrades().importing?.files.length ?? 0
  if (count)
    return {
      message: `Opened ${count} ${count === 1 ? 'export' : 'exports'} for review. Check the accounts and any missing pages before importing.`
    }
  if (!getTrades().importing) openImport()
  return { message: 'Choose or drop your Tradesyncer Orders history CSV in Trades to review it.' }
}
