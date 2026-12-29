/** The second press of a double click, and what came up under it meanwhile (lib/hand.ts): that one press goes, and nothing else ever does. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('Element', class {})
let page: EventTarget
let front: string
let hand: typeof import('../../src/renderer/src/lib/hand')
/** What the app got to see. */
let seen: string[]

beforeEach(async () => {
  vi.resetModules()
  page = new EventTarget()
  vi.stubGlobal('window', page)
  hand = await import('../../src/renderer/src/lib/hand')
  front = 'board'
  seen = []
  hand.installHand(() => front)
  for (const kind of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick']) page.addEventListener(kind, () => seen.push(kind))
})

function send(kind: string, at: number, of: Record<string, unknown> = {}): void {
  const event = new Event(kind, { cancelable: true })
  for (const [name, value] of Object.entries({ button: 0, clientX: 100, clientY: 100, detail: 1, timeStamp: at, ...of })) Object.defineProperty(event, name, { value })
  page.dispatchEvent(event)
}
const press = (at: number, of: Record<string, unknown> = {}): string[] => {
  seen = []
  for (const kind of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) send(kind, at, of)
  return seen
}
const WHOLE = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']

describe('the second press of a double click', () => {
  it('goes when something else has come up under it, and only that one', () => {
    expect(press(0)).toEqual(WHOLE)
    front = 'a note'
    expect(press(200, { clientX: 104, clientY: 97 })).toEqual([])
    send('dblclick', 210, { detail: 2 })
    expect(seen).toEqual([])
    expect(hand.lastPress()).toBeNull()
    expect(press(350)).toEqual(WHOLE)
  })

  it('counts when nothing else has come up', () => {
    press(0)
    expect(press(200)).toEqual(WHOLE)
    expect(press(400)).toEqual(WHOLE)
  })

  it('counts at another place, later, with another button, and after a key', () => {
    for (const [at, of] of [[150, { clientX: 108 }], [150, { clientY: 60 }], [501, {}], [150, { button: 2 }]] as const) {
      front = 'board'
      press(-1000)
      press(0)
      front = 'a note'
      expect(press(at, of), JSON.stringify([at, of])).toEqual(WHOLE)
      front = 'board'
    }
    press(2000)
    front = 'a note'
    send('keydown', 2050)
    expect(press(2100)).toEqual(WHOLE)
  })

  it('a click no hand made is not held back', () => {
    press(0)
    front = 'a note'
    press(200)
    send('click', 210, { detail: 0 })
    expect(seen).toEqual(['click'])
  })
})

it('about where he pressed is up to ten pixels, in whole ones', () => {
  press(0, { clientX: 100.9, clientY: 50 })
  const from = hand.lastPress()!
  expect(hand.isNear({ clientX: 90, clientY: 50 }, from)).toBe(true)
  expect(hand.isNear({ clientX: 107, clientY: 57 }, from)).toBe(true)
  expect(hand.isNear({ clientX: 89, clientY: 50 }, from)).toBe(false)
  expect(hand.isNear({ clientX: 100, clientY: 62 }, from)).toBe(false)
})
