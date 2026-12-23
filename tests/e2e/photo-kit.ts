/** Made-up one-minute charts and notes for the specs about pictures and the words under them. */
import type { ElectronApplication, Page } from '@playwright/test'

export interface Handle {
  setNow: (ms: number) => void
  library: {
    listLive: () => Array<{ id: string; title: string | null; plainText: string; content: { content?: Block[] } }>
    importImage: (input: { bytes: Uint8Array; name: string; width: number; height: number; preview: null }) => { id: string }
    createNote: (input: { id: string; title: string | null; content: unknown; tags: string[]; placement: { kind: 'row'; index: number } }) => unknown
  }
}
export interface Block { type: string; attrs?: Record<string, unknown>; content?: Block[]; text?: string }

export function today(hours: number, minutes: number, seconds = 0): number {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, seconds).getTime()
}
export const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_e, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)

/** How wide chart number `n` is: the end of it tells the charts of a note apart. */
export const chartWidth = (n: number): number => 1600 + n

/** A made-up one-minute chart as a PNG, the same every time for a number, on a cream or a dark ground. */
export async function chartPng(page: Page, seed: number, look: 'cream' | 'dark' = 'cream', width = chartWidth(seed), height = 860): Promise<Buffer> {
  const base64 = await page.evaluate(
    ({ seed, look, width, height }) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const g = canvas.getContext('2d')!
      let s = seed * 7919 + 13
      const rnd = (): number => {
        s = (s * 1103515245 + 12345) & 0x7fffffff
        return s / 0x7fffffff
      }
      const dark = look === 'dark'
      g.fillStyle = dark ? '#14161b' : '#e6dccd'
      g.fillRect(0, 0, width, height)
      const right = width - 120
      const bottom = height - 46
      const n = 118
      const step = right / (n + 14)
      const bars: Array<[number, number, number, number]> = []
      let p = 0.5 + (rnd() - 0.5) * 0.2
      let drift = (rnd() - 0.5) * 0.01
      for (let i = 0; i < n; i++) {
        if (i % 17 === 0) drift = (rnd() - 0.5) * 0.018
        const o = p
        const c = Math.min(0.94, Math.max(0.06, o + drift + (rnd() - 0.5) * 0.035))
        const hi = Math.min(0.98, Math.max(o, c) + rnd() * 0.018)
        const lo = Math.max(0.02, Math.min(o, c) - rnd() * 0.018)
        bars.push([o, hi, lo, c])
        p = c
      }
      const y = (v: number): number => 24 + (1 - v) * (bottom - 48)
      // Two zones and a few levels.
      const zone = (from: number, v: number, h: number, colour: string): void => {
        g.fillStyle = colour
        g.fillRect(from * step, y(v), right - from * step, h)
      }
      zone(30 + rnd() * 30, 0.25 + rnd() * 0.5, 34 + rnd() * 26, dark ? 'rgba(190,70,70,.24)' : 'rgba(214,84,84,.26)')
      zone(52 + rnd() * 30, 0.2 + rnd() * 0.5, 30 + rnd() * 30, dark ? 'rgba(70,150,110,.24)' : 'rgba(60,140,110,.24)')
      g.strokeStyle = dark ? 'rgba(235,229,217,.4)' : 'rgba(20,20,20,.55)'
      g.lineWidth = 1.5
      for (let k = 0; k < 2; k++) {
        const v = 0.15 + rnd() * 0.7
        g.beginPath()
        g.moveTo(0, y(v))
        g.lineTo(right, y(v))
        g.stroke()
      }
      bars.forEach(([o, hi, lo, c], i) => {
        const x = (i + 1) * step
        const up = c >= o
        g.strokeStyle = dark ? '#cfcac0' : '#15161a'
        g.lineWidth = 1.6
        g.beginPath()
        g.moveTo(x, y(hi))
        g.lineTo(x, y(lo))
        g.stroke()
        const top = y(Math.max(o, c))
        const h = Math.max(2, Math.abs(y(o) - y(c)))
        g.fillStyle = up ? (dark ? '#e9e4da' : '#fbf8f1') : dark ? '#3a3d45' : '#15161a'
        g.fillRect(x - step * 0.34, top, step * 0.68, h)
        g.strokeRect(x - step * 0.34, top, step * 0.68, h)
      })
      g.fillStyle = dark ? '#8f8a80' : '#6d675b'
      g.font = '20px sans-serif'
      for (let k = 0; k <= 8; k++) g.fillText((1200 + seed * 3 + k * 2.5).toFixed(2), right + 14, bottom - 10 - (k * (bottom - 40)) / 8)
      for (let k = 0; k < 7; k++) g.fillText(`${8 + Math.floor((seed + k) / 2)}:${(seed + k) % 2 ? '30' : '00'}`, 60 + k * ((right - 60) / 7), height - 14)
      return canvas.toDataURL('image/png').split(',')[1]!
    },
    { seed, look, width, height }
  )
  return Buffer.from(base64, 'base64')
}

let ids = 0
/** One block of a made-up note: `chart` is a picture made from that number, `text` a line, `{}` an empty line, `node` any block; `at` when it was written. */
export type Part = { chart?: number; look?: 'cream' | 'dark'; caption?: string; text?: string; at?: number; node?: Block }
/** Store a made-up note, as it would stand after he wrote it. */
export async function seedNote(app: ElectronApplication, page: Page, title: string | null, parts: Part[]): Promise<string> {
  const content: Block[] = []
  for (const part of parts) {
    if (part.node) content.push(part.node)
    else if (part.chart !== undefined) {
      const png = await chartPng(page, part.chart, part.look ?? 'cream')
      const id = await app.evaluate((_e, input) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.importImage({ bytes: new Uint8Array(Buffer.from(input.b64, 'base64')), name: `${input.n}.png`, width: input.width, height: 860, preview: null }).id, { b64: png.toString('base64'), n: part.chart, width: chartWidth(part.chart) })
      content.push({ type: 'noteImage', attrs: { attachmentId: id, width: 100, caption: part.caption ?? '', naturalWidth: chartWidth(part.chart), naturalHeight: 860, ...(part.at === undefined ? {} : { writtenAt: part.at }) } })
    } else content.push({ type: 'paragraph', ...(part.at === undefined || !part.text ? {} : { attrs: { writtenAt: part.at } }), ...(part.text ? { content: [{ type: 'text', text: part.text }] } : {}) })
  }
  const id = `made-up-note-${String(++ids).padStart(4, '0')}`
  await app.evaluate((_e, input) => void (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.createNote({ id: input.id, title: input.title, content: { type: 'doc', content: input.content }, tags: [], placement: { kind: 'row', index: 0 } }), { id, title, content })
  return id
}
export async function setTheme(page: Page, theme: 'paper' | 'charcoal' | 'midnight'): Promise<void> {
  await page.evaluate((value) => window.tn.setPreferences({ theme: value }), theme)
  await page.waitForFunction((value) => document.documentElement.dataset.theme === value, theme)
}
