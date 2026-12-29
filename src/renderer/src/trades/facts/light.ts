/**
 * Which readings are being pointed at, shared by the fact sheet's chips and the box's paragraph
 * so that each can light the other (spec 6.1 item 4): pointing at or focusing a chip lights its
 * words, and pointing at words lights their chips. Also which chips glow once after a fill.
 *
 * A small store of its own: only the chips and words concerned re-render, and nothing here is
 * ever stored in the journal.
 */
import { create } from 'zustand'

interface LightState {
  /** The entry the pointing is about. */
  entryId: string | null
  /** Reader keys lit now. */
  keys: readonly string[]
  /** Keys just filled on `flashEntry`: their chips glow once. */
  flashEntry: string | null
  flash: readonly string[]
}

const NONE: readonly string[] = []

export const useLight = create<LightState>(() => ({ entryId: null, keys: NONE, flashEntry: null, flash: NONE }))

/** Light these readings of an entry (none: nothing is pointed at any more). */
export function pointAt(entryId: string, keys: readonly string[]): void {
  const state = useLight.getState()
  if (keys.length === 0) {
    if (state.entryId === entryId && state.keys.length > 0) useLight.setState({ entryId: null, keys: NONE })
    return
  }
  if (state.entryId === entryId && state.keys.length === keys.length && keys.every((key, index) => state.keys[index] === key)) return
  useLight.setState({ entryId, keys: [...keys] })
}

/** The chips of these readings glow once (words just became facts). */
export function flashKeys(entryId: string, keys: readonly string[]): void {
  useLight.setState({ flashEntry: keys.length > 0 ? entryId : null, flash: keys.length > 0 ? [...keys] : NONE })
}

/** The glow has played: the chips are ordinary chips again. */
export function clearFlash(): void {
  if (useLight.getState().flashEntry !== null) useLight.setState({ flashEntry: null, flash: NONE })
}

export const useLit = (entryId: string, key: string | null): boolean => useLight((s) => key !== null && s.entryId === entryId && s.keys.includes(key))
export const useFlashed = (entryId: string, key: string | null): boolean => useLight((s) => key !== null && s.flashEntry === entryId && s.flash.includes(key))
/** The keys lit on this entry (the box's paragraph draws them). */
export const useLitKeys = (entryId: string | null): readonly string[] => useLight((s) => (entryId !== null && s.entryId === entryId ? s.keys : NONE))
