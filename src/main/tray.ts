/** Notification-area icon: left click shows or hides the notes, right click opens a small menu. */
import { readFileSync } from 'node:fs'
import { Menu, nativeImage, Tray, type MenuItem, type MenuItemConstructorOptions, type NativeImage } from 'electron'
import { formatOpacity, opacityMenuChoices } from '@shared/preferences'
import type { DockSide } from '@shared/types'

export interface TrayActions {
  toggle: () => void
  isShown: () => boolean
  /** The quick note strip, as its hotkey opens it. */
  quickNote: () => void
  /** Capture the chart into today's log, as its hotkey does. */
  snapshot: () => void
  /** The trade box, as its hotkey opens it. The menu offers it when this is given. */
  logTrade?: () => void
  askQ: () => void
  stopReplay: () => void
  dock: (side: DockSide) => void
  isAlwaysOnTop: () => boolean
  setAlwaysOnTop: (flag: boolean) => void
  /** The chosen window opacity (the stored preference). */
  opacity: () => number
  setOpacity: (value: number) => void
  quit: () => void
}

/** A menu entry as the automated desktop tests read it. */
export interface TestMenuEntry {
  label: string
  checked: boolean
  submenu?: TestMenuEntry[]
}

function describe(items: MenuItem[]): TestMenuEntry[] {
  return items
    .filter((item) => item.type !== 'separator')
    .map((item) => (item.submenu ? { label: item.label, checked: item.checked, submenu: describe(item.submenu.items) } : { label: item.label, checked: item.checked }))
}

export class TrayController {
  private tray: Tray | null = null
  private menu: Menu | null = null
  private iconLoaded = false
  private recording = false
  private status: string | null = null
  /** What the menu was built with. */
  private built: string | null = null

  constructor(
    private readonly iconPath: string,
    private readonly actions: TrayActions,
    private readonly mac = false
  ) {}

  /** On a Mac a drawing in black that the menu bar colours itself, light or dark: 18 points wide, twice as many pixels. */
  private image(): NativeImage {
    if (!this.mac) return nativeImage.createFromPath(this.iconPath)
    const image = nativeImage.createFromBuffer(readFileSync(this.iconPath), { scaleFactor: 2 })
    image.setTemplateImage(true)
    return image
  }

  create(): void {
    if (this.tray) return
    const image = this.image()
    this.iconLoaded = !image.isEmpty()
    this.tray = new Tray(image)
    this.tray.setToolTip(this.tooltip())
    // In the Mac's menu bar a click opens the menu, whose first line does this.
    if (!this.mac) this.tray.on('click', () => this.actions.toggle())
    this.refresh()
  }

  /**
   * The menu's labels and check marks match the window. Built again only when one of them changed:
   * this is called on every focus, blur, show and hide, also while he has the menu open.
   */
  refresh(): void {
    if (!this.tray) return
    const opacity = this.actions.opacity()
    const now = [this.actions.isShown(), this.recording, this.actions.isAlwaysOnTop(), opacity].join()
    if (now === this.built) return
    this.built = now
    /** Windows moves the check mark on the click itself; what was chosen may not have come about. */
    const choose = (act: () => void): void => {
      this.built = null
      act()
      this.refresh()
    }
    // The presets, and the current value too when it was set to something in between.
    const opacityItems: MenuItemConstructorOptions[] = opacityMenuChoices(opacity).map((value) => ({
      label: formatOpacity(value),
      type: 'radio',
      checked: value === opacity,
      click: () => choose(() => this.actions.setOpacity(value))
    }))
    const menu = Menu.buildFromTemplate([
      { label: this.actions.isShown() ? 'Hide notes' : 'Show notes', click: () => this.actions.toggle() },
      ...(this.recording ? [{ label: 'Stop recording TradingView', click: () => this.actions.stopReplay() }] : []),
      { label: 'Ask Q', click: () => this.actions.askQ() },
      { label: 'Quick note', click: () => this.actions.quickNote() },
      { label: 'Snapshot chart', click: () => this.actions.snapshot() },
      ...(this.actions.logTrade ? [{ label: 'Log a trade', click: () => this.actions.logTrade?.() }] : []),
      { type: 'separator' },
      { label: 'Dock to right half', click: () => this.actions.dock('right') },
      { label: 'Dock to left half', click: () => this.actions.dock('left') },
      {
        label: 'Always on top',
        type: 'checkbox',
        checked: this.actions.isAlwaysOnTop(),
        click: (item) => choose(() => this.actions.setAlwaysOnTop(item.checked))
      },
      { label: 'Opacity', submenu: opacityItems },
      { type: 'separator' },
      { label: 'Quit Trading Notes', click: () => this.actions.quit() }
    ])
    this.menu = menu
    this.tray.setContextMenu(menu)
  }

  setRecording(active: boolean): void {
    if (this.recording === active || !this.tray || this.tray.isDestroyed()) return
    this.recording = active
    const image = this.image()
    if (this.mac) this.tray.setTitle(active ? '●' : '')
    else if (active && !image.isEmpty()) {
      const icon = image.resize({ width: 32, height: 32 })
      const pixels = icon.toBitmap({ scaleFactor: 1 })
      if (pixels.byteLength === 32 * 32 * 4) {
        for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
          const d = Math.hypot(x - 23, y - 9)
          if (d < 9) pixels.set(d < 7 ? [52, 43, 216, 255] : [255, 255, 255, 255], (x + y * 32) * 4)
        }
        this.tray.setImage(nativeImage.createFromBitmap(pixels, { width: 32, height: 32 }))
      }
    } else this.tray.setImage(image)
    this.tray.setToolTip(this.tooltip())
    this.refresh()
  }

  private tooltip(): string {
    if (this.recording) return `Trading Notes\nRecording TradingView. ${this.mac ? 'Click' : 'Right-click'} to stop.`
    return this.status ? `Trading Notes\n${this.status}` : 'Trading Notes'
  }

  /**
   * A quiet line under the name in the icon's tooltip ("Last chart snapshot 10:32:14"): the
   * feedback for a hotkey used while the notes are hidden. No balloon, no window.
   */
  setStatus(text: string | null): void {
    this.status = text
    this.tray?.setToolTip(this.tooltip())
  }

  /** For the automated desktop tests: the tooltip as it reads now. */
  testTooltip(): string {
    return this.tooltip()
  }

  /** For start-up diagnostics: whether the icon exists and its image file was readable. */
  state(): { created: boolean; iconLoaded: boolean } {
    return { created: this.tray !== null && !this.tray.isDestroyed(), iconLoaded: this.iconLoaded }
  }

  /** For the automated desktop tests: do exactly what a click on the icon does. */
  testClick(): void {
    this.tray?.emit('click')
  }

  /** For the automated desktop tests: the menu as it currently reads, submenus included. */
  testMenu(): TestMenuEntry[] {
    return describe(this.menu?.items ?? [])
  }

  /**
   * For the automated desktop tests: choose a menu entry by its label, as a click on it would.
   * An entry in a submenu is named by the path to it: testChoose('Opacity', '70%').
   */
  testChoose(...path: string[]): boolean {
    let items: MenuItem[] = this.menu?.items ?? []
    let item: MenuItem | undefined
    for (const [index, label] of path.entries()) {
      item = items.find((entry) => entry.label === label)
      if (!item) return false
      if (index < path.length - 1) {
        if (!item.submenu) return false
        items = item.submenu.items
      }
    }
    if (!item || item.submenu) return false
    item.click()
    return true
  }

  destroy(): void {
    this.tray?.destroy()
    this.tray = null
    this.menu = null
    this.built = null
  }
}
