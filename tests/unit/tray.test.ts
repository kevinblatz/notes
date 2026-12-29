/** The menu behind the tray icon is built again only when something in it changed. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

interface Item { label?: string; checked?: boolean; submenu?: Item[]; click?: (item: Item) => void }
const built: Item[][] = []

vi.mock('electron', () => ({
  Menu: { buildFromTemplate: (template: Item[]) => (built.push(template), { items: template }) },
  Tray: class {
    setToolTip(): void {}
    setContextMenu(): void {}
    on(): void {}
    isDestroyed(): boolean {
      return false
    }
    destroy(): void {}
  },
  nativeImage: { createFromPath: () => ({ isEmpty: () => true }) }
}))

const { TrayController } = await import('../../src/main/tray')

const state = { shown: true, onTop: false, opacity: 1 }
const nothing = (): void => undefined
const make = (over: Partial<ConstructorParameters<typeof TrayController>[1]> = {}): InstanceType<typeof TrayController> => {
  const tray = new TrayController('icon.ico', {
    toggle: nothing, isShown: () => state.shown, quickNote: nothing, snapshot: nothing, askQ: nothing, stopReplay: nothing, dock: nothing,
    isAlwaysOnTop: () => state.onTop, setAlwaysOnTop: (flag) => void (state.onTop = flag), opacity: () => state.opacity, setOpacity: (value) => void (state.opacity = value), quit: nothing, ...over
  })
  tray.create()
  return tray
}
const item = (label: string): Item => built.at(-1)!.find((entry) => entry.label === label)!

beforeEach(() => {
  built.length = 0
  Object.assign(state, { shown: true, onTop: false, opacity: 1 })
})

describe('the tray menu', () => {
  it('is left alone while nothing in it changed: a click between the chart and the notes costs nothing', () => {
    const tray = make()
    expect(built).toHaveLength(1)
    for (let i = 0; i < 40; i++) tray.refresh()
    expect(built).toHaveLength(1)
  })

  it('follows what did change', () => {
    const tray = make()
    state.shown = false
    tray.refresh()
    expect(item('Show notes')).toBeTruthy()
    state.onTop = true
    tray.refresh()
    expect(item('Always on top').checked).toBe(true)
    state.opacity = 0.65
    tray.refresh()
    expect(item('Opacity').submenu!.find((entry) => entry.checked)!.label).toBe('65%')
    expect(built).toHaveLength(4)
  })

  it('shows what is true after a choice that did not come about (Windows has moved the check mark by itself)', () => {
    make({ setAlwaysOnTop: nothing })
    const entry = item('Always on top')
    entry.checked = true
    entry.click!(entry)
    expect(built).toHaveLength(2)
    expect(item('Always on top').checked).toBe(false)
  })
})
