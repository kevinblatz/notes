/** Q shares the same process, profile and live journal with Notes, even when launched
 * directly from Start. No second renderer gets write access to the library. */
import { app, session, type WebContents } from 'electron'
import { join } from 'node:path'
import type { QChartResult } from '@shared/ipc'
import type { WindowManager } from './windowManager'
import type { CaptureResult } from './snapshot'

export function installQShell(
  manager: WindowManager,
  appIcon: string,
  capture: () => Promise<CaptureResult>,
  onReady: () => void
) {
  let active = false
  let capturing = false
  let ready = false
  const onQ = () => active && !!manager.window?.isVisible() && !manager.window.isMinimized()
  const trusted = (contents: WebContents | null, frame: boolean, url?: string) =>
    onQ() && !!contents && contents === manager.window?.webContents && frame && !!url && manager.isTrustedFrameUrl(url)

  // The Q recorder opens the microphone on explicit input. No camera, screen share,
  // geolocation, subframes, banner window or other permissions.
  session.defaultSession.setPermissionCheckHandler(
    (contents, permission, _origin, details) =>
      permission === 'media' && details.mediaType === 'audio' && trusted(contents, details.isMainFrame, details.requestingUrl)
  )
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const audio = 'mediaTypes' in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'audio'
    callback(permission === 'media' && audio && trusted(contents, details.isMainFrame, details.requestingUrl))
  })

  function syncTaskbar(): void {
    const win = manager.window
    if (!win || !app.isPackaged || process.platform !== 'win32' || process.env.PORTABLE_EXECUTABLE_FILE) return
    try {
      const exe = process.execPath
      const icon = join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'q.ico')
      win.setAppDetails({
        appId: active ? 'com.tradingnotes.app.q' : 'com.tradingnotes.app',
        appIconPath: active ? icon : exe,
        appIconIndex: 0,
        relaunchCommand: '"' + exe + '"' + (active ? ' --q' : ''),
        relaunchDisplayName: active ? 'Q - Trading Notes' : 'Trading Notes'
      })
      win.setIcon(active ? icon : appIcon)
    } catch {
      // Pinning is optional on older Windows builds. The tab and hotkey still work.
    }
  }

  return {
    qActive(next: boolean): void {
      if (next !== active) {
        active = next
        syncTaskbar()
      }
      if (!ready) {
        ready = true
        onReady()
      }
    },
    async qChart(): Promise<QChartResult> {
      if (!onQ() || capturing) return { ok: false, message: 'Open Q and try again when the current snapshot finishes.' }
      capturing = true
      try {
        const result = await capture()
        if (!result.ok) return result
        if (!onQ() || result.from !== 'window') return { ok: false, message: 'No TradingView chart selected.' }
        // Large desktops can exceed model image limits. A Q preview is ephemeral and
        // separate from the journal's original, lossless snapshot.
        const { width, height } = result.image.getSize()
        const max = 2304
        const image =
          Math.max(width, height) > max ? result.image.resize(width >= height ? { width: max } : { height: max }) : result.image
        const dataUrl = 'data:image/jpeg;base64,' + image.toJPEG(93).toString('base64')
        if (dataUrl.length > 8 * 1024 * 1024) return { ok: false, message: 'This chart is too large. Paste a smaller selection.' }
        return {
          ok: true,
          dataUrl,
          title: result.title ?? 'TradingView',
          pageOnly: result.crop?.method === 'page',
          ...image.getSize()
        }
      } catch {
        return { ok: false, message: 'Could not prepare a preview. Paste a chart screenshot instead.' }
      } finally {
        capturing = false
      }
    }
  }
}
