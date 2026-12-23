/**
 * The window's locks: what a script in the page could reach if one ever got in. Each of these is a
 * line of src/main that nothing else would notice missing.
 */
import dgram from 'node:dgram'
import net from 'node:net'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from './fixtures'
import { expectWindowError, launch } from './launch'

test('the page has no Node, a closed bridge and a policy that lets nothing in or out', async () => {
  const { app, page, quit } = await launch()
  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]!.webContents as unknown as { getLastWebPreferences(): Record<string, unknown>; getWebRTCIPHandlingPolicy(): string }
    const { contextIsolation, sandbox, nodeIntegration, webSecurity, webviewTag, nodeIntegrationInWorker, nodeIntegrationInSubFrames, allowRunningInsecureContent } = contents.getLastWebPreferences()
    return { contextIsolation, sandbox, nodeIntegration, webSecurity, webviewTag, nodeIntegrationInWorker, nodeIntegrationInSubFrames, allowRunningInsecureContent, rtc: contents.getWebRTCIPHandlingPolicy() }
  })
  expect(prefs).toEqual({
    contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, webviewTag: false,
    nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false, allowRunningInsecureContent: false, rtc: 'disable_non_proxied_udp'
  })
  const seen = await page.evaluate(() => ({
    node: [typeof (window as never)['require'], typeof (window as never)['process'], typeof (window as never)['module']],
    policy: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? ''
  }))
  expect(seen.node).toEqual(['undefined', 'undefined', 'undefined'])
  const policy = new Map(seen.policy.split(';').map((part) => part.trim().split(/\s+/)).map(([name, ...rest]) => [name, rest.join(' ')]))
  expect(policy.get('default-src')).toBe("'none'")
  expect(policy.get('script-src')).toBe("'self'")
  expect(policy.get('connect-src')).toBe("'self'")
  expect(policy.get('object-src')).toBe("'none'")
  expect(policy.get('frame-src')).toBe("'none'")
  expect(policy.get('base-uri')).toBe("'none'")
  expect(policy.get('form-action')).toBe("'none'")
  expect(seen.policy).not.toMatch(/https?:|\*|unsafe-eval/)
  await quit()
})

test('the page reads the app’s own files and no other file on the PC', async () => {
  // Each refused file is also said on the page's console.
  expectWindowError(/Failed to load resource: the server responded with a status of 403/)
  const outside = mkdtempSync(join(tmpdir(), 'tn-outside-'))
  writeFileSync(join(outside, 'private.txt'), 'made up private words')
  writeFileSync(join(outside, 'other.js'), 'window.__otherRan = true')
  const { page, quit } = await launch()
  const got = await page.evaluate(async (base) => {
    const read = async (url: string): Promise<string> => { try { return await (await fetch(url)).text() } catch { return 'refused' } }
    const script = await new Promise<string>((done) => {
      const tag = document.createElement('script')
      tag.onload = () => done('ran')
      tag.onerror = () => done('refused')
      tag.src = `${base}/other.js`
      document.head.append(tag)
    })
    return { file: await read(`${base}/private.txt`), folder: await read(`${base}/`), up: await read(new URL('../main/index.js', location.href).href), script, own: (await read(location.href)).includes('id="root"') }
  }, pathToFileURL(outside).href)
  expect(got).toEqual({ file: 'Not here', folder: 'Not here', up: 'Not here', script: 'refused', own: true })
  await quit()
  rmSync(outside, { recursive: true, force: true })
})

test('the page is there whatever moment of the start a debugger asks its question in', async () => {
  // Every test here has one attached, and its first question reads `performance`. Asked just while Node
  // loads fetch, which hands the page its files, that left it empty for good: no page, and no way to
  // load it again. By chance that is one start in 170; here it is every one.
  const dir = mkdtempSync(join(tmpdir(), 'tn-question-'))
  const first = join(dir, 'ask.cjs')
  writeFileSync(first, `
    require('electron').app.whenReady().then(() => {
      const list = process.moduleLoadList
      const places = Array.from({ length: 300 }, (_, i) => list.length + i)
      for (const at of places) Object.defineProperty(Array.prototype, at, { configurable: true, set(value) {
        Object.defineProperty(this, at, { value, writable: true, configurable: true, enumerable: true })
        if (this === list && value === 'NativeModule internal/perf/resource_timing') void globalThis.performance
      } })
      try { globalThis.fetchIs = new Response('there').status } catch (error) { globalThis.fetchIs = error.message }
      for (const at of places) delete Array.prototype[at]
    })`)
  const { app, quit } = await launch({ first })
  expect(await app.evaluate(() => (globalThis as unknown as { fetchIs: unknown }).fetchIs)).toBe(200)
  await quit()
  rmSync(dir, { recursive: true, force: true })
})

test('the app’s own recordings load every time they are asked for', async () => {
  const { app, page, quit } = await launch()
  const folder = join(await app.evaluate(({ app: electron }) => electron.getAppPath()), 'out', 'renderer', 'assets')
  const sounds = readdirSync(folder).filter((name) => name.endsWith('.wav')).map((name) => pathToFileURL(join(folder, name)).href)
  expect(sounds.length).toBeGreaterThan(0)
  const failed = await page.evaluate(async (addresses) => {
    const wrong: string[] = []
    for (let round = 0; round < 12; round++) {
      for (const address of addresses) {
        const said = await new Promise<string>((done) => {
          const sound = new Audio(address)
          sound.oncanplay = () => done('')
          sound.onerror = () => done(sound.error?.message ?? 'error')
          sound.load()
        })
        if (said) wrong.push(said)
      }
    }
    return wrong
  }, sounds)
  expect(failed).toEqual([])
  await quit()
})

test('the window has no way online: not a request, not a name look-up, not WebRTC', async () => {
  const arrived: string[] = []
  const udp = dgram.createSocket('udp4')
  udp.on('message', () => arrived.push('udp'))
  await new Promise<void>((ready) => udp.bind(0, '127.0.0.1', ready))
  const tcp = net.createServer((socket) => { arrived.push('tcp'); socket.on('error', () => undefined); socket.end() })
  await new Promise<void>((ready) => tcp.listen(0, '127.0.0.1', ready))
  const ports = { udp: udp.address().port, tcp: (tcp.address() as net.AddressInfo).port }
  const { app, page, quit } = await launch()
  await page.evaluate(async ({ udp, tcp }) => {
    const connection = new RTCPeerConnection({ iceServers: [{ urls: `stun:127.0.0.1:${udp}` }, { urls: `turn:127.0.0.1:${tcp}?transport=tcp`, username: 'made up', credential: 'x' }] })
    connection.createDataChannel('x')
    await connection.setLocalDescription(await connection.createOffer())
    await new Promise((done) => setTimeout(done, 2500))
    connection.close()
  }, ports)
  // Straight from the main process, with no content policy in the way: the session itself refuses.
  const asked = await app.evaluate(async ({ session }, port) => {
    try { await session.defaultSession.fetch(`http://127.0.0.1:${port}/`); return 'answered' } catch { return 'refused' }
  }, ports.tcp)
  expect(asked).toBe('refused')
  expect(arrived).toEqual([])
  await quit()
  udp.close()
  tcp.close()
})

test('the window goes nowhere else, opens nothing and is granted nothing', async () => {
  expectWindowError(/Not allowed to navigate top frame to data URL/)
  const { app, page, quit } = await launch()
  const home = page.url()
  for (const address of ['https://example.com/', 'file:///', 'data:text/html,hi']) {
    await page.evaluate((to) => { location.href = to }, address)
    await page.waitForTimeout(200)
    expect(page.url()).toBe(home)
  }
  const asked = await page.evaluate(async () => {
    const refused = async (work: () => Promise<unknown>): Promise<boolean> => work().then(() => false, () => true)
    return {
      opened: window.open('https://example.com/') === null,
      clipboard: await refused(() => navigator.clipboard.readText()),
      screen: await refused(() => navigator.mediaDevices.getDisplayMedia({ video: true })),
      place: await refused(() => new Promise((yes, no) => navigator.geolocation.getCurrentPosition(yes, no))),
      notify: await Notification.requestPermission()
    }
  })
  expect(asked).toEqual({ opened: true, clipboard: true, screen: true, place: true, notify: 'denied' })
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  await quit()
})
