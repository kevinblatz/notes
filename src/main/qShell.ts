/** Q shares the same process, profile and live journal with Notes, even when launched
 * directly from Start. No second renderer gets write access to the library. */
import { app, session, type WebContents } from 'electron'
import { join } from 'node:path'
import type { QChartResult } from '@shared/ipc'
import type { QResult } from '@shared/qAi'
import { DictationError, dictationReady, transcribeLocal } from './qDictation'
import type { WindowManager } from './windowManager'
import type { CaptureResult } from './snapshot'

export function installQShell(
  manager: WindowManager,
  appIcon: string,
  capture: () => Promise<CaptureResult>,
  onReady: () => void,
  permitDisplay: (contents: WebContents, url: string | undefined, main: boolean) => boolean
) {
  let active = false
  let capturing = false
  let transcribing = false
  let ready = false
  const onQ = () => active && manager.isShown()
  // Desktop tests must never open a physical microphone, even on a developer's PC.
  const allowMic = process.env.TRADING_NOTES_TEST !== '1' || process.argv.includes('--use-fake-device-for-media-stream')
  const trusted = (contents: WebContents | null, frame: boolean, url?: string) =>
    allowMic && onQ() && !!contents && contents === manager.window?.webContents && frame && !!url && manager.isTrustedFrameUrl(url)

  // One explicitly selected chart can have a pending video-only capture grant.
  // It never grants microphone, system audio, camera or subframe access.
  session.defaultSession.setPermissionCheckHandler(
    (contents, permission, _origin, details) =>
      permission === 'media' && details.mediaType === 'audio' && trusted(contents, details.isMainFrame, details.requestingUrl)
  )
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    if (permission === 'display-capture') {
      const video = 'mediaTypes' in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'video'
      return callback(video && permitDisplay(contents, details.requestingUrl, details.isMainFrame))
    }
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

  function qVoiceReady(): boolean {
    try {
      return allowMic && onQ() && dictationReady()
    } catch {
      return false
    }
  }

  return {
    qVoiceReady,
    async qVoiceTranscribe(wav: unknown): Promise<QResult<string>> {
      // The common IPC guard already checked the sender, its main frame and URL.
      // One 45-second PCM clip at most, with no queue or cloud fallback.
      if (!onQ()) return { ok: false, message: 'Open Q to use local dictation.' }
      if (!(wav instanceof ArrayBuffer) || wav.byteLength <= 44 || wav.byteLength > 44 + 45 * 16000 * 2 || wav.byteLength % 2) {
        return { ok: false, message: 'Record up to 45 seconds of audio in Q.' }
      }
      if (transcribing) return { ok: false, message: 'Q is still transcribing the previous recording.' }
      if (!qVoiceReady()) return { ok: false, message: 'Local dictation is unavailable. Check your voice setup.' }
      transcribing = true
      try {
        // qDictation validates the complete RIFF/WAVE format before decoding.
        const value = await transcribeLocal(wav)
        return onQ() ? { ok: true, value } : { ok: false, message: 'Q closed before dictation finished.' }
      } catch (error) {
        return { ok: false, message: error instanceof DictationError ? error.message : 'Local dictation failed. Try again or type your message.' }
      } finally {
        transcribing = false
      }
    },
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
