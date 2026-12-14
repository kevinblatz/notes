import { patch, q } from './memory'

export const voiceOnOpenKey = 'tn.q.voiceOnOpen'
export function voiceOnOpen() {
  try {
    return localStorage.getItem(voiceOnOpenKey) !== 'off'
  } catch {
    return false
  }
}
let lastRequest = 0
let timer: number | undefined

// This is called by a direct Q action only. Never listen when the app restores
// the previous tab, a reminder appears, or a review opens from an entry.
export function requestListen() {
  const now = Date.now()
  if (!voiceOnOpen() || document.hidden || q().busy || now - lastRequest < 350) return
  lastRequest = now
  if (timer !== undefined) window.clearTimeout(timer)
  patch({ listenRequested: true })
  window.dispatchEvent(new Event('q-listen'))
  timer = window.setTimeout(() => {
    if (q().listenRequested) patch({ listenRequested: false })
  }, 2500)
}
