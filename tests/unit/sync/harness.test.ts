/** The tests of the sync tried on something that is not the sync: they pass what is right and find what is wrong. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanupTempDirs } from '../helpers'
import { FAIR } from './cloud'
import type { OpenSync } from './computer'
import { live, planOf, shortest, World } from './days'
import { dice, seedIds } from './guard'
import { standIn, type StandInFault } from './standin'

vi.mock('node:fs', async (real) => (await import('./guard')).guardedFs(await real()))
vi.mock('node:fs/promises', async (real) => (await import('./guard')).guardedPromises(await real()))
vi.mock('node:crypto', async (real) => (await import('./guard')).guardedCrypto(await real()))
afterEach(cleanupTempDirs)

/** He works on one computer, everything arrives, and then on the other. */
async function calm(openSync: OpenSync, seed: number, clash = false): Promise<string[]> {
  seedIds(seed)
  const world = new World(openSync)
  const roll = dice(seed)
  world.weather = FAIR
  try {
    await world.add('PC', 'win32')
    await world.add('Mac', 'darwin')
    for (let day = 0; day < 4; day++) {
      for (let n = 0; n < 25; n++) world.act(world.computers[clash ? n % 2 : day % 2]!, roll)
      const wrong = await world.evening()
      if (wrong.length > 0) return wrong
    }
    return []
  } finally {
    await world.end()
    seedIds(null)
  }
}

describe('the tests of the sync, tried on a stand-in', () => {
  it('find nothing wrong where one computer rests while the other works', async () => {
    for (let seed = 1; seed <= 4; seed++) expect(await calm(standIn(), seed), `seed ${seed}`).toEqual([])
  })

  it('find the words that are lost when the later change simply wins', async () => {
    let found = 0
    for (let seed = 1; seed <= 4; seed++) if ((await calm(standIn(), seed, true)).some((what) => /gone|nowhere|instead of|counts/.test(what))) found++
    expect(found).toBeGreaterThan(2)
  })

  it.each<[StandInFault, RegExp]>([
    ['talks for ever', /they still talk/],
    ['doubles', /times|not as he left it|not the same/],
    ['loses pictures', /NO PICTURE|without its picture|not the same/],
    ['throws', /threw tick: Error: not today/],
    ['brings back', /not as he left it|not the same/],
    ['freezes', /existsSync/],
    ['cuts a word', /not the same|nowhere/]
  ])('find that it %s', async (fault, words) => {
    let found: string[] = []
    for (let seed = 1; seed <= 4 && found.length === 0; seed++) found = await calm(standIn(fault), seed)
    expect(found.join('\n')).toMatch(words)
  })

  it('tell a day that goes wrong the same way twice, and make it shorter', async () => {
    const seed = 3
    const [once, twice] = [await live(planOf(seed), standIn(), seed), await live(planOf(seed), standIn(), seed)]
    expect(once.wrong.length).toBeGreaterThan(0)
    expect(twice.story).toEqual(once.story)
    const short = await shortest(planOf(seed), standIn(), seed, 5000)
    expect(short.wrong.length).toBeGreaterThan(0)
    expect(short.plan.steps.length).toBeLessThan(planOf(seed).steps.length)
  })
})
