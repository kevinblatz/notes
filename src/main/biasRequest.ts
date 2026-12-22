/**
 * The one way the News tab's sources are asked: a plain GET through Chromium's own network stack (so
 * the system's proxy and certificates apply), in a session of its own that lives in memory only.
 * Nothing is sent along (no cookies, only the mark the source itself put on the copy already held,
 * so that it need not send it again) and nothing is kept. Only https, and only the hosts the app
 * lists: a redirect to anywhere else ends the request.
 *
 * Under test the session answers from stand-ins instead of the network (see `standInFor`), so
 * this very code is what the desktop tests run.
 */
import { net, session, type Session } from 'electron'
import { isAllowedUrl } from '@shared/bias/sources'
import type { Fetched, Validators } from './bias'

/** No "persist:" in front: the session is never written to disk. */
const PARTITION = 'bias-sources'
const MAX_BYTES = 6_000_000
const ACCEPT = 'application/json, application/rss+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5'

let prepared: Session | null = null

/** Chromium's own name with the app's and Electron's taken out, and its version as Chrome gives it. */
export function plainBrowser(agent: string): string {
  return agent.replace(/ (?!Mozilla|AppleWebKit|Chrome|Safari)[\w-]+\/[\d.]+(?= )/g, '').replace(/Chrome\/(\d+)[\d.]*/, 'Chrome/$1.0.0.0')
}

/**
 * The session every request here is made in. A new session starts with Chromium's own spelling
 * checker on, and on Linux and macOS that checker fetches a dictionary: it is switched off here
 * as it is for the window's session, so this session makes the requests below and no others.
 */
export function biasSession(): Session {
  if (!prepared) {
    prepared = session.fromPartition(PARTITION)
    // The sites see an ordinary browser, not this app's name and version: he is its only user.
    prepared.setUserAgent(plainBrowser(prepared.getUserAgent()))
    prepared.setSpellCheckerEnabled(false)
    if (process.platform !== 'darwin') prepared.setSpellCheckerLanguages([])
  }
  return prepared
}

function named(name: string, message: string): Error {
  const error = new Error(message)
  error.name = name
  return error
}

/** A header's first value, when it has one that can be sent back as it is. */
function headerOf(headers: Record<string, string | string[]>, name: string): string | undefined {
  const value = headers[name]
  const first = Array.isArray(value) ? value[0] : value
  return typeof first === 'string' && first !== '' && first.length <= 200 && /^[\x20-\x7e]+$/.test(first) ? first : undefined
}

/** Rejects when nothing answers; the error's name is "TimeoutError" when it took too long. */
export function requestText(url: string, timeoutMs: number, held?: Validators): Promise<Fetched> {
  return new Promise<Fetched>((resolve, reject) => {
    if (!isAllowedUrl(url)) {
      reject(new Error('Not an address this app asks.'))
      return
    }
    const request = net.request({ url, method: 'GET', session: biasSession(), redirect: 'manual', credentials: 'omit', cache: 'no-store' })
    let settled = false
    const settle = (act: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      act()
    }
    const stop = (error: Error): void =>
      settle(() => {
        request.abort()
        reject(error)
      })
    const timer = setTimeout(() => stop(named('TimeoutError', 'The source took too long to answer.')), timeoutMs)
    request.setHeader('Accept', ACCEPT)
    if (held?.etag) request.setHeader('If-None-Match', held.etag)
    if (held?.modified) request.setHeader('If-Modified-Since', held.modified)
    // A redirect is followed only to another address the app lists (it must be decided right here).
    request.on('redirect', (_status, _method, redirectUrl) => {
      if (isAllowedUrl(redirectUrl)) request.followRedirect()
      else stop(new Error('The source sent the request somewhere else.'))
    })
    request.on('response', (response) => {
      const status = response.statusCode
      const chunks: Buffer[] = []
      let size = 0
      response.on('data', (chunk: Buffer) => {
        if (status !== 200) return
        size += chunk.length
        if (size > MAX_BYTES) stop(new Error('The source sent more than expected.'))
        else chunks.push(chunk)
      })
      const etag = headerOf(response.headers, 'etag')
      const modified = headerOf(response.headers, 'last-modified')
      response.on('end', () =>
        settle(() => resolve({ status, body: status === 200 ? Buffer.concat(chunks).toString('utf8') : '', ...(etag ? { etag } : {}), ...(modified ? { modified } : {}) }))
      )
      response.on('error', () => stop(new Error('The answer broke off.')))
      response.on('aborted', () => stop(new Error('The answer broke off.')))
    })
    request.on('error', (error) => settle(() => reject(error)))
    request.end()
  })
}

/**
 * Under test: every request of the Bias session is answered here instead of by the network.
 * `answer` gives the stand-in for an address, or null for "nothing answers". One with a mark on
 * it answers "still the same" when the mark comes back, as a server does.
 */
export function answerFromStandIns(answer: (url: string, headers: Headers) => Fetched | null): void {
  biasSession().protocol.handle('https', (request) => {
    const standIn = answer(request.url, request.headers)
    if (!standIn) return Response.error()
    const { etag } = standIn
    if (etag && request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { etag } })
    return new Response(standIn.status === 200 ? standIn.body : '', { status: standIn.status, headers: etag ? { etag } : {} })
  })
}
