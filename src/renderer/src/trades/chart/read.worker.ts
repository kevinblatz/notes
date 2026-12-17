/**
 * The chart reader off the window's paint: one message in (the picture's pixels and the hints),
 * one reading out. Built by the app's own bundler as a module worker; nothing else lives here.
 */
import { readChart, type ChartHints, type ChartImage } from '@shared/trades/chart'

interface Scope {
  addEventListener(type: 'message', listener: (event: MessageEvent<{ image: ChartImage; hints: ChartHints }>) => void): void
  postMessage(message: unknown): void
}

const scope = globalThis as unknown as Scope

scope.addEventListener('message', (event) => {
  try {
    scope.postMessage({ ok: true, reading: readChart(event.data.image, event.data.hints) })
  } catch (error) {
    scope.postMessage({ ok: false, message: error instanceof Error ? error.message : String(error) })
  }
})
