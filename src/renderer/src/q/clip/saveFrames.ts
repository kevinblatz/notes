import { isLive } from '@shared/trades/query'
import { MAX_SHOTS } from '@shared/trades/sanitize'
import type { Shot } from '@shared/trades/types'
import { importImageFile } from '../../lib/images'
import { updateEntry } from '../../trades/actions'
import { getTrades } from '../../trades/store'
import { clock } from '../tape/timeline'

export type ReviewFrame = { role: 'before' | 'entry' | 'exit'; at: number; file: File }
const saving = new Set<string>()
const frameId = (f: ReviewFrame) => 'qs-' + f.role + '-' + f.at

function currentTrade(id: string, frames: readonly ReviewFrame[]) {
  const entry = getTrades().entries[id]
  const mark = entry?.data.imported
  if (!entry || !isLive(entry) || entry.data.kind !== 'trade' || entry.data.missed || !mark)
    throw Error('Open an imported trade to save chart pictures.')
  const times = { before: mark.tIn - 60_000, entry: mark.tIn, exit: mark.tOut }
  if (frames.some((f) => !Number.isSafeInteger(f.at) || times[f.role] !== f.at))
    throw Error('The fill times changed. Open the replay again to check the chart.')
  return entry
}

// Keep the original execution, text and quick-box draft intact. Re-check the fill
// after decoding images so an import cannot redirect a preview to another time.
export async function saveFrames(entryId: string, frames: readonly ReviewFrame[]): Promise<number> {
  if (!frames.length) return 0
  if (saving.has(entryId)) throw Error('These pictures are already saving.')
  saving.add(entryId)
  try {
    const original = currentTrade(entryId, frames).data
    const pending = [...new Map(frames.map((f) => [frameId(f), f])).values()].filter(
      (f) => !original.shots.some((s) => s.id === frameId(f))
    )
    if (!pending.length) return 0
    const full = 'A trade holds up to ' + MAX_SHOTS + ' pictures. Select fewer charts.'
    if (pending.length + original.shots.length > MAX_SHOTS) throw Error(full)
    const shots: Shot[] = []
    for (const f of pending) {
      if (f.file.type !== 'image/jpeg' || !f.file.size) throw Error('Couldn’t read this frame. Try the replay again.')
      const { attachment, width, height } = await importImageFile(f.file)
      shots.push({
        id: frameId(f),
        attachmentId: attachment.id,
        width,
        height,
        role: f.role,
        caption: 'Session replay · ' + clock(f.at, 'America/Chicago', true) + ' CT'
      })
    }
    const trade = currentTrade(entryId, frames)
    if (trade.data.imported?.contract !== original.imported?.contract || trade.data.direction !== original.direction)
      throw Error('The trade changed. Open the replay again to check the chart.')
    const fresh = shots.filter((s) => !trade.data.shots.some((prior) => prior.id === s.id))
    if (!fresh.length) return 0
    if (fresh.length + trade.data.shots.length > MAX_SHOTS) throw Error(full)
    const ok = await updateEntry(entryId, (data) => ({ ...data, shots: [...data.shots, ...fresh] }), {
      undoLabel: 'Save replay pictures'
    })
    if (!ok) throw Error('Couldn’t save the pictures. Check the trade before trying again.')
    return fresh.length
  } finally {
    saving.delete(entryId)
  }
}
