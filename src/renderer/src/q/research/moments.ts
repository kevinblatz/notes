import { create } from 'zustand'
import { allEntries } from '../../trades/select'
import { getTrades } from '../../trades/store'
import { appNow } from '../../state/store'
import { commit, readAll, readOne, type Store } from './db'
import { buildDecision, movedMoments, reconcileMoments, type Moment } from './decisions'
export type { Moment } from './decisions'
/** `loaded` once the log has been read: until then an empty list is not an empty log. */
const store = create<{ raw: Moment[]; visible: Moment[]; error: string; loaded: boolean }>(() => ({ raw: [], visible: [], error: '', loaded: false }))
let pending: Promise<void> | undefined
function rebuild(raw = store.getState().raw) {
  const visible = getTrades().loaded ? reconcileMoments(raw, allEntries()) : raw
  store.setState({ raw, visible, error: '', loaded: true })
}
export function relinkMoments() {
  if (store.getState().raw.length) rebuild()
}
export function loadMoments(): Promise<void> {
  return (pending ??= readAll<Moment>('ideas')
    .then((rows) => rebuild(rows.sort((a, b) => a.at - b.at)))
    .catch((err) => {
      store.setState({ error: 'Could not read the local decision log. Check disk space and reopen Trading Notes.' })
      pending = undefined
      throw err
    }))
}
export const useMoments = () => store((s) => s.visible)
export const useMomentError = () => store((s) => s.error)
export const useMomentsLoaded = () => store((s) => s.loaded)
export const readMoments = () => store.getState().visible
export const readMomentImage = (id: string) => readOne<string>('frames', id)
/** Saves a bookmark with the time it was written, next to the moment it is about. */
export async function writeMoment(input: Omit<Moment, 'id'>, image?: string): Promise<Moment> {
  const writtenAt = input.writtenAt ?? appNow()
  await loadMoments()
  const id = crypto.randomUUID()
  if (!Number.isFinite(input.at) || !Number.isFinite(writtenAt) || !input.text.trim() || input.text.length > 12000)
    throw new Error('Check this bookmark and try again.')
  if (image && (!/^data:image\/(jpeg|png|webp);base64,/.test(image) || image.length > 9000000))
    throw new Error('The bookmark image is too large.')
  const item: Moment = { ...input, writtenAt, id, image: !!image }
  await commit(['ideas', id, item], ['frames', id, image])
  rebuild([...store.getState().raw, item].sort((a, b) => a.at - b.at))
  return item
}
export async function logDecision(kind: Moment['kind'], text: string, at: number, entryId?: string) {
  // His words arrived now. The chart frame below can take a moment; the receipt is when he spoke.
  const writtenAt = appNow()
  await loadMoments()
  const item = buildDecision(kind, text, at, store.getState().raw, crypto.randomUUID())
  const image = await import('../tape/TapeWatch').then((t) => t.captureTapeFrame()).catch(() => undefined)
  const input = { ...(entryId ? { ...item, group: undefined, entryId } : item), writtenAt }
  if (image) {
    try {
      return await writeMoment({ ...input, imageAt: Date.now() }, image)
    } catch {
      /* A full image store should not cost the trader their note. */
    }
  }
  return writeMoment(input)
}
export async function removeMoment(id: string) {
  await loadMoments()
  await commit(['ideas', id], ['frames', id])
  rebuild(store.getState().raw.filter((m) => m.id !== id))
}
export async function linkMoment(id: string, entryId?: string) {
  await loadMoments()
  const index = store.getState().raw
  const row = index.find((m) => m.id === id)
  if (!row) return
  const next = { ...row, manual: true, entryId }
  await commit(['ideas', id, next])
  rebuild(store.getState().raw.map((m) => (m.id === id ? next : m)))
}
/** Every Moment linked to one trade, linked to another in one write (decisions.ts `movedMoments`). Resolves how many moved. */
export async function moveMomentLinks(fromId: string, toId: string): Promise<number> {
  await loadMoments()
  const moved = movedMoments(store.getState().raw, fromId, toId)
  if (!moved.length) return 0
  await commit(...moved.map((m): [Store, string, Moment] => ['ideas', m.id, m]))
  const byId = new Map(moved.map((m) => [m.id, m]))
  rebuild(store.getState().raw.map((m) => byId.get(m.id) ?? m))
  return moved.length
}
