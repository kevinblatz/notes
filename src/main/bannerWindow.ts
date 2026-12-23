/**
 * The daily banner's window: a bar across the top of the screen he is working on, above every
 * other window, with the words and an X.
 *
 * It never takes the keyboard. The window cannot be focused at all and is shown without being
 * activated, so a key pressed the moment it appears still goes to the chart, and so does every
 * key after. Its X is clicked with the pointer; nothing else closes it.
 *
 * The page (src/renderer/banner.html) has no script of its own and no bridge to this process.
 * The words and the theme are put into it from here, and the X is a link to "#closed": the page
 * moving to that address is the click, and the only thing that counts as closing the banner.
 */
import { BrowserWindow, screen, type Rectangle } from 'electron'
import { BANNER_GROUND, BANNER_TEXT, BANNER_TITLE, BANNER_WINDOW_TITLE } from '@shared/dailyBanner'
import type { ThemeKey } from '@shared/types'
import { MAC, MAC_WINDOW, onEveryDesktop } from './mac'

/** Where the X points. */
const CLOSED_HASH = '#closed'
/** The height the window is made with, before its page has said how tall the words are. */
const FIRST_HEIGHT = 180
/** The words are measured once more this long after showing, in case a font arrived late. */
const SETTLE_MS = 450
/** The longest the first measuring waits for the font before it goes by the stand-in font. */
const FONT_WAIT_MS = 1500
/** The second lift above the notes comes this long after the first. */
const RAISE_AGAIN_MS = 120
const FONT ="720 40px 'Atkinson Hyperlegible Next Variable'"

export interface BannerWindowOptions {
  /** The development server's address, or null to load the built file. */
  rendererUrl: string | null
  rendererFile: string
  iconPath: string
  theme: () => ThemeKey
  reducedMotion: () => boolean
  allowDevTools: boolean
  /** The X was clicked on the banner of this day. */
  onClosed: (day: string) => void
}

export interface BannerWindowState {
  /** The window exists (it may still be loading). */
  open: boolean
  /** It is on screen. */
  visible: boolean
  day: string | null
  bounds: Rectangle | null
  /** How many times a banner has been put on screen since start-up. */
  shown: number
}

export class BannerWindow {
  private win: BrowserWindow | null = null
  private day: string | null = null
  private visible = false
  private shown = 0
  private settle: NodeJS.Timeout | null = null
  private lift: NodeJS.Timeout | null = null
  private readonly onDisplays = (): void => void this.fit()

  constructor(private readonly options: BannerWindowOptions) {
    // A changed resolution or a screen that was unplugged: put the banner back across the top.
    screen.on('display-metrics-changed', this.onDisplays)
    screen.on('display-added', this.onDisplays)
    screen.on('display-removed', this.onDisplays)
  }

  /** Put the banner for `day` on screen. With one already there, only the day it stands for moves on. */
  show(day: string): void {
    this.day = day
    if (this.win) return
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    const theme = this.options.theme()
    const win = new BrowserWindow({
      x: area.x,
      y: area.y,
      width: area.width,
      height: FIRST_HEIGHT,
      show: false,
      ...MAC_WINDOW,
      frame: false,
      thickFrame: false,
      roundedCorners: false,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      // Never the keyboard: not when it appears, and not when it is clicked.
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: BANNER_WINDOW_TITLE,
      icon: this.options.iconPath,
      backgroundColor: BANNER_GROUND[theme],
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false,
        devTools: this.options.allowDevTools
      }
    })
    this.win = win
    this.visible = false
    if (MAC) onEveryDesktop(win)
    else win.setMenu(null)
    // Above the taskbar and every other always-on-top window, the notes included.
    win.setAlwaysOnTop(true, 'screen-saver')

    // The window only ever shows the banner.
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    win.webContents.on('will-attach-webview', (event) => event.preventDefault())
    win.webContents.on('did-navigate-in-page', (_event, url) => {
      if (this.win === win && hashOf(url) === CLOSED_HASH) this.closeByX()
    })
    // A page that could not load or went away is cleared; the next look at the clock tries again.
    win.webContents.on('did-fail-load', (_event, _code, _text, _url, isMainFrame) => {
      if (isMainFrame && this.win === win) this.hide()
    })
    win.webContents.on('render-process-gone', () => {
      if (this.win === win) this.hide()
    })
    win.on('closed', () => {
      if (this.win === win) this.forget()
    })

    void this.present(win, area)
  }

  /** Load the page, give it its words, size the window to them, and show it without the keyboard. */
  private async present(win: BrowserWindow, area: Rectangle): Promise<void> {
    try {
      if (this.options.rendererUrl) await win.loadURL(`${this.options.rendererUrl.replace(/\/$/, '')}/banner.html`)
      else await win.loadFile(this.options.rendererFile)
      if (this.win !== win || win.isDestroyed()) return
      const height = await this.measure(win)
      if (this.win !== win || win.isDestroyed()) return
      win.setBounds({ x: area.x, y: area.y, width: area.width, height })
      win.showInactive()
      win.moveTop()
      this.visible = true
      this.shown++
      await win.webContents.executeJavaScript(`document.documentElement.dataset.shown = 'true'`)
      this.settle = setTimeout(() => {
        this.settle = null
        void this.fit()
      }, SETTLE_MS)
    } catch {
      // The window went away while it was loading, or its page could not be read.
      if (this.win === win) this.hide()
    }
  }

  /** Write the theme and the words into the page and ask how tall they are, fonts loaded. */
  private async measure(win: BrowserWindow): Promise<number> {
    const script = `(() => {
      const root = document.documentElement
      root.dataset.theme = ${JSON.stringify(this.options.theme())}
      root.dataset.motion = ${JSON.stringify(this.options.reducedMotion() ? 'reduce' : 'normal')}
      document.getElementById('banner-title').textContent = ${JSON.stringify(BANNER_TITLE)}
      document.getElementById('banner-text').textContent = ${JSON.stringify(BANNER_TEXT)}
      const height = () => Math.ceil(document.getElementById('banner').getBoundingClientRect().height)
      const fonts = document.fonts.load(${JSON.stringify(FONT)}, ${JSON.stringify(BANNER_TITLE + BANNER_TEXT)}).then(() => document.fonts.ready)
      // A font that never arrives must not keep the banner off the screen.
      const patience = new Promise((resolve) => setTimeout(resolve, ${FONT_WAIT_MS}))
      return Promise.race([fonts, patience]).then(height, height)
    })()`
    const height: unknown = await win.webContents.executeJavaScript(script)
    return typeof height === 'number' && Number.isFinite(height) && height > 0 ? Math.min(Math.round(height), 600) : FIRST_HEIGHT
  }

  /** Lay the banner across the top of the screen it is on again, as tall as its words now are. */
  private async fit(): Promise<void> {
    const win = this.win
    if (!win || !this.visible || win.isDestroyed()) return
    try {
      const area = screen.getDisplayMatching(win.getBounds()).workArea
      const before = win.getBounds()
      if (before.x !== area.x || before.y !== area.y || before.width !== area.width) {
        win.setBounds({ x: area.x, y: area.y, width: area.width, height: before.height })
        // The page hears of its new width a moment later.
        await new Promise((resolve) => setTimeout(resolve, 120))
        if (this.win !== win || win.isDestroyed()) return
      }
      const height = await this.measure(win)
      if (this.win !== win || win.isDestroyed()) return
      const now = win.getBounds()
      if (now.height !== height || now.x !== area.x || now.y !== area.y || now.width !== area.width) {
        win.setBounds({ x: area.x, y: area.y, width: area.width, height })
      }
    } catch {
      // Left as it is.
    }
  }

  /**
   * Back above the other always-on-top windows: the notes come forward when they are shown or
   * clicked. Done at once and once more a moment later, because Windows finishes bringing a
   * window forward slightly after it reports the change. Never takes the keyboard.
   */
  raise(): void {
    if (!this.win || !this.visible) return
    const lift = (): void => {
      const win = this.win
      if (win && this.visible && !win.isDestroyed()) win.moveTop()
    }
    lift()
    if (this.lift) clearTimeout(this.lift)
    this.lift = setTimeout(() => {
      this.lift = null
      lift()
    }, RAISE_AGAIN_MS)
  }

  /** The theme or the motion setting changed while the banner is up. */
  refresh(): void {
    const win = this.win
    if (!win || win.isDestroyed()) return
    win.setBackgroundColor(BANNER_GROUND[this.options.theme()])
    if (this.visible) void this.fit()
  }

  private closeByX(): void {
    const day = this.day
    this.hide()
    if (day !== null) this.options.onClosed(day)
  }

  /** Take the banner away without counting it as closed. */
  hide(): void {
    const win = this.win
    this.forget()
    if (!win || win.isDestroyed()) return
    // Off the screen at once. The window itself is done away with a moment later: this is also
    // reached from one of its own page's events (the X), and a window is not destroyed from
    // inside those.
    win.hide()
    setImmediate(() => {
      if (!win.isDestroyed()) win.destroy()
    })
  }

  private forget(): void {
    if (this.settle) clearTimeout(this.settle)
    this.settle = null
    if (this.lift) clearTimeout(this.lift)
    this.lift = null
    this.win = null
    this.visible = false
  }

  /** The window itself, for the desktop tests. */
  get window(): BrowserWindow | null {
    return this.win
  }

  state(): BannerWindowState {
    const win = this.win
    const open = win !== null && !win.isDestroyed()
    return { open, visible: open && this.visible, day: open ? this.day : null, bounds: open ? win.getBounds() : null, shown: this.shown }
  }

  dispose(): void {
    screen.off('display-metrics-changed', this.onDisplays)
    screen.off('display-added', this.onDisplays)
    screen.off('display-removed', this.onDisplays)
    this.hide()
  }
}

function hashOf(url: string): string {
  try {
    return new URL(url).hash
  } catch {
    return ''
  }
}
