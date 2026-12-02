/**
 * Every change on the sheet goes through `change(recipe)`: the config is changed through the
 * shell's `saveConfig` at once (there is no Save button), and one quiet line on the sheet says
 * whether the last change is stored. A recipe that changes nothing writes nothing.
 */
import { create } from 'zustand'
import type { JournalConfig } from '@shared/trades/types'
import { saveConfig } from '../actions'

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed'

/** The sheet's own state: how the last change went. Back to idle each time the sheet opens. */
export const useSetupSave = create<{ status: SaveStatus }>(() => ({ status: 'idle' }))

let counter = 0

/** Change the config; resolves true once stored. */
export function change(recipe: (config: JournalConfig) => JournalConfig): Promise<boolean> {
  let changed = false
  const written = saveConfig((config) => {
    const next = recipe(config)
    // Same content is no change: a field left as it was must not write (or say "Saved").
    if (next === config || JSON.stringify(next) === JSON.stringify(config)) return config
    changed = true
    return next
  })
  if (!changed) return written
  const mine = ++counter
  useSetupSave.setState({ status: 'saving' })
  return written.then((ok) => {
    if (mine === counter) useSetupSave.setState({ status: ok ? 'saved' : 'failed' })
    return ok
  })
}

/** A change that goes through a door of its own (the clock): the sheet's line follows it the same way. */
export function track(written: Promise<boolean>): Promise<boolean> {
  const mine = ++counter
  useSetupSave.setState({ status: 'saving' })
  return written.then((ok) => {
    if (mine === counter) useSetupSave.setState({ status: ok ? 'saved' : 'failed' })
    return ok
  })
}

export function resetSaveStatus(): void {
  counter++
  useSetupSave.setState({ status: 'idle' })
}
