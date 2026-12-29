/** A hotkey another app had when the notes started is asked for again until it is free. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOTKEY_IDS, type HotkeyBinding, type HotkeyId } from '@shared/hotkeys'

const taken = new Set<string>()
const register = vi.fn((accelerator: string) => !taken.has(accelerator))
vi.mock('electron', () => ({
  globalShortcut: { register: (accelerator: string) => register(accelerator), unregister: () => undefined, unregisterAll: () => undefined, isRegistered: (accelerator: string) => !taken.has(accelerator) }
}))

import { ShortcutManager } from '../../src/main/shortcut'

const bindings = Object.fromEntries(HOTKEY_IDS.map((id, i) => [id, { accelerator: `Control+Alt+${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i]}`, enabled: true }])) as Record<HotkeyId, HotkeyBinding>
const CHART = bindings.snapshot.accelerator
const handlers = Object.fromEntries(HOTKEY_IDS.map((id) => [id, () => undefined])) as unknown as Record<HotkeyId, () => void>

describe('a hotkey another app had', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    taken.clear()
    register.mockClear()
  })
  afterEach(() => void vi.useRealTimers())

  it('is taken back within a minute of being free, and then nothing is asked any more', () => {
    taken.add(CHART)
    const changed = vi.fn()
    const shortcuts = new ShortcutManager(handlers, new Set(), changed)
    expect(shortcuts.start(bindings).snapshot.registered).toBe(false)
    vi.advanceTimersByTime(120_000)
    expect(shortcuts.statuses().snapshot.registered).toBe(false)
    taken.clear()
    changed.mockClear()
    vi.advanceTimersByTime(60_000)
    expect(shortcuts.statuses().snapshot).toMatchObject({ registered: true, error: null })
    expect(changed).toHaveBeenCalledTimes(1)
    register.mockClear()
    vi.advanceTimersByTime(600_000)
    expect(register).not.toHaveBeenCalled()
    shortcuts.dispose()
  })

  it('that he switched off is left alone', () => {
    taken.add(CHART)
    const shortcuts = new ShortcutManager(handlers)
    shortcuts.start({ ...bindings, snapshot: { ...bindings.snapshot, enabled: false } })
    taken.clear()
    register.mockClear()
    vi.advanceTimersByTime(300_000)
    expect(register).not.toHaveBeenCalled()
    shortcuts.dispose()
  })
})
