// Never follow an HWND into a different app after the original chart closes.
// In a long recording, poll just that window rather than asking Windows to
// enumerate every desktop window on each media timeslice.
import { hwndFromSourceId } from '@shared/pageCrop'
import { isTradingViewWindow } from '@shared/sessionLog'
import { foregroundApi, isReturnTarget } from './foreground'

let caption: ((handle: number) => string) | undefined | null
function readCaption(hwnd: number): string | null {
  if (caption === undefined) {
    try {
      const koffi = require('koffi') as typeof import('koffi')
      const user32 = koffi.load('user32.dll')
      const read = user32.func('int __stdcall GetWindowTextW(intptr_t hWnd, _Out_ uint8_t *lpString, int nMaxCount)')
      caption = (handle) => {
        const bytes = Buffer.alloc(8192)
        const count = Number(read(handle, bytes, 4096))
        return count > 0 ? bytes.toString('utf16le', 0, count * 2) : ''
      }
    } catch {
      caption = null
    }
  }
  return caption?.(hwnd) ?? null
}

export function replayIdentity(id: string): string | null {
  const hwnd = hwndFromSourceId(id)
  if (!hwnd) return null
  if (process.platform !== 'win32') return id
  const info = foregroundApi()?.describe(hwnd) ?? null
  if (!isReturnTarget(info) || info.pid === process.pid) return null
  return id + '|' + info.pid + '|' + info.className
}

/** null means that the platform requires a fresh desktopCapturer lookup. */
export function nativeChartPresent(id: string, identity: string): boolean | null {
  if (process.platform !== 'win32') return null
  try {
    if (replayIdentity(id) !== identity) return false
    const title = readCaption(hwndFromSourceId(id)!)
    return title === null ? null : isTradingViewWindow(title)
  } catch {
    return false
  }
}
