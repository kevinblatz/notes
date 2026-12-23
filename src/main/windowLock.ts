/**
 * What the notes window's own session can reach: the app's own page, its pictures and videos, and
 * nothing else. The page never goes online (News and Q ask from the main process, each on its own
 * path), so its network is cut altogether, whatever asks and however. The content policy in the
 * page says the same; this holds if a mistake in the page or in a library ever gets past it.
 *
 * The page stays on file://, on purpose: another address would be another origin, and what he keeps
 * in Local Storage (drafts, Q's choices) would be left behind.
 */
import { stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { net, protocol, session, type WebContents } from 'electron'

// Node loads fetch, whose Response hands the page its files, when the first file is asked for, and
// fetch needs `performance`. Read once before that, it stays whole; read for the first time by a
// debugger just as fetch is loading, it is empty for good, and no page loads any more.
performance.now()

const refused = (): Response => new Response('Not here', { status: 403 })

/** True for a file inside `root`. A share on another computer (file://server/...) never is. */
export function isOwnFile(address: string, root: string): boolean {
  try {
    const url = new URL(address)
    if (url.protocol !== 'file:' || url.host !== '') return false
    const inside = relative(resolve(root), fileURLToPath(url))
    return inside !== '' && !inside.startsWith('..') && !isAbsolute(inside)
  } catch {
    return false
  }
}

/**
 * One of the app's own files. A sound asks for it by its bytes and has to be told how many are
 * coming: without that, one in every five or ten did not play ("Unable to play this recording").
 */
async function ownFile(request: Request): Promise<Response> {
  const answer = await net.fetch(request, { bypassCustomProtocolHandlers: true })
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '')
  if (!range) return answer
  const { size } = await stat(fileURLToPath(request.url))
  const headers = new Headers(answer.headers)
  headers.set('content-length', String((range[2] ? Math.min(Number(range[2]) + 1, size) : size) - Number(range[1])))
  return new Response(answer.body, { status: answer.status, headers })
}

/** Before the window is made. `online` is for the development server only. */
export async function lockWindowSession(rendererDir: string, online = false): Promise<void> {
  protocol.handle('file', (request) => (isOwnFile(request.url, rendererDir) ? ownFile(request).catch(refused) : refused()))
  if (online) return
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, answer) => answer({ cancel: true }))
  // A proxy that does not exist, for local addresses too: name look-ups and WebRTC go nowhere either.
  await session.defaultSession.setProxy({ mode: 'fixed_servers', proxyRules: 'socks5://127.0.0.1:1', proxyBypassRules: '<-loopback>' })
}

/** WebRTC may not go around the proxy. */
export function lockWindow(contents: WebContents): void {
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
}
