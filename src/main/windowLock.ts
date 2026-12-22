/**
 * What the notes window's own session can reach: the app's own page, its pictures and videos, and
 * nothing else. The page never goes online (News and Q ask from the main process, each on its own
 * path), so its network is cut altogether, whatever asks and however. The content policy in the
 * page says the same; this holds if a mistake in the page or in a library ever gets past it.
 *
 * The page stays on file://, on purpose: another address would be another origin, and what he keeps
 * in Local Storage (drafts, Q's choices) would be left behind.
 */
import { isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { net, protocol, session, type WebContents } from 'electron'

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

/** Before the window is made. `online` is for the development server only. */
export async function lockWindowSession(rendererDir: string, online = false): Promise<void> {
  protocol.handle('file', (request) => (isOwnFile(request.url, rendererDir) ? net.fetch(request, { bypassCustomProtocolHandlers: true }).catch(refused) : refused()))
  if (online) return
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, answer) => answer({ cancel: true }))
  // A proxy that does not exist, for local addresses too: name look-ups and WebRTC go nowhere either.
  await session.defaultSession.setProxy({ mode: 'fixed_servers', proxyRules: 'socks5://127.0.0.1:1', proxyBypassRules: '<-loopback>' })
}

/** WebRTC may not go around the proxy. */
export function lockWindow(contents: WebContents): void {
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
}
