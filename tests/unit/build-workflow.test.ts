/**
 * What he downloads is what was tried: the workflow (.github/workflows/build.yml) offers nothing
 * before every check has passed, may do no more than it needs to, and runs no code that could be
 * changed under its name. Nor could a package the app is built from (package-lock.json).
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import desktop from '../../playwright.config'

interface Step {
  name?: string
  uses?: string
  run?: string
  if?: string
  with?: Record<string, unknown>
}
interface Job {
  'runs-on': string
  needs?: string | string[]
  if?: string
  permissions?: Record<string, string>
  strategy?: { matrix?: { part?: number[]; include?: Array<Record<string, string>> } }
  steps: Step[]
}

// electron-builder brings the reader of its own settings file.
const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown }
const text = readFileSync('.github/workflows/build.yml', 'utf8')
const { permissions, jobs } = load(text) as { permissions: Record<string, string>; jobs: Record<string, Job> }
const needs = (job: Job | undefined): string[] => [job?.needs ?? []].flat()
const uploads = (job: Job): Step[] => job.steps.filter((step) => step.uses?.startsWith('actions/upload-artifact@'))

describe('the build on GitHub', () => {
  it('puts the setup and the portable app up only after every other job has passed', () => {
    // The Mac's jobs are beside these: see below.
    const tried = Object.keys(jobs).filter((name) => name !== 'offer' && name !== 'release' && !name.startsWith('mac'))
    expect(tried).toEqual(['package', 'desktop'])
    expect(needs(jobs.offer)).toEqual(tried)
    expect(jobs.offer!.if).toBe(undefined)
    expect(needs(jobs.release)).toEqual(['offer'])
    expect(uploads(jobs.offer!).map((step) => step.with?.path)).toEqual(['files/Trading-Notes-Setup-*.exe', 'files/Trading-Notes-Portable-*.exe'])
    // What the others put up holds no program under a name that runs.
    for (const name of tried) for (const step of uploads(jobs[name]!)) expect(String(step.with?.path)).not.toMatch(/release|\.exe/)
  })

  it('puts the Mac’s two up only after all of its jobs have passed, and neither side waits for the other', () => {
    const tried = Object.keys(jobs).filter((name) => name.startsWith('mac') && !/offer|release/.test(name))
    expect(tried).toEqual(['mac'])
    expect(needs(jobs['mac-offer'])).toEqual(tried)
    expect(jobs['mac-offer']!.if).toBe(undefined)
    expect(uploads(jobs['mac-offer']!).map((step) => [step.with?.name, step.with?.path])).toEqual([
      ['Trading-Notes-Mac-Apple-chip', 'files/Trading-Notes-Mac-*-apple-chip.dmg'],
      ['Trading-Notes-Mac-Intel', 'files/Trading-Notes-Mac-*-intel.dmg']
    ])
    for (const name of tried) for (const step of uploads(jobs[name]!)) expect(String(step.with?.path)).not.toMatch(/release|\.dmg/)
    for (const [name, job] of Object.entries(jobs)) if (!name.startsWith('mac')) expect(needs(job).filter((other) => other.startsWith('mac')), name).toEqual([])
    // It is added to a release that is there, which waits for the Windows files alone.
    expect(needs(jobs['mac-release'])).toEqual(['mac-offer', 'release'])
  })

  it('hands over the very Mac downloads whose app was looked into and started', () => {
    const steps = jobs.mac!.steps
    const order = ['npm run typecheck', 'npm test', 'native.spec.ts', '--grep @mac', 'electron-builder --mac', 'codesign --verify --deep --strict', 'check-package.cjs', 'packed.spec.ts', '.untested'].map((command) => steps.findIndex((step) => step.run?.includes(command)))
    expect(order).not.toContain(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(steps.slice(order.at(-1)).map((step) => step.if)).toEqual([undefined, undefined])
  })

  it('starts each Mac download on its own kind of Mac, and puts up the very file that was started there', () => {
    const { strategy, steps } = jobs.mac!
    expect(jobs.mac!['runs-on']).toBe('${{ matrix.machine }}')
    expect(strategy!.matrix!.include).toEqual([
      { chip: 'Intel', machine: 'macos-15-intel' },
      { chip: 'Apple', machine: 'macos-latest' }
    ])
    // packed.spec.ts takes the one for the chip it runs on.
    expect(readFileSync('tests/mac/packed.spec.ts', 'utf8')).toContain("process.arch === 'arm64' ? '-arm64.dmg' : '-x64.dmg'")
    expect(uploads(jobs.mac!).at(-1)!.with!.name).toBe('untested-mac-${{ matrix.chip }}')
    expect(steps.find((step) => step.run?.includes('.untested'))!.run).toMatch(/-arm64\.dmg" "untested\/\S+-apple-chip\.dmg\.untested"[^]*-x64\.dmg" "untested\/\S+-intel\.dmg\.untested"/)
    const offer = jobs['mac-offer']!.steps
    expect(offer[0]!.with).toEqual({ pattern: 'untested-mac-*', path: 'each' })
    expect(offer[1]!.run).toBe('mkdir files\nmv each/untested-mac-Apple/*-apple-chip.dmg.untested each/untested-mac-Intel/*-intel.dmg.untested files/\n')
  })

  it('hands over the very files that were looked into, installed, started and uninstalled', () => {
    const steps = jobs.package!.steps
    const at = (command: string): number => {
      const found = steps.findIndex((step) => step.run?.includes(command))
      expect(found, command).toBeGreaterThanOrEqual(0)
      return found
    }
    const order = ['npm run typecheck', 'npm test', 'electron-builder --win', 'check-package.cjs release/win-unpacked', 'playwright.install.config.ts', 'windows-native-check.ps1', '.untested'].map(at)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    // A step runs after a failed one only when it says so, and the handing over does not.
    expect(steps.slice(order.at(-1)).map((step) => step.if)).toEqual([undefined, undefined])
    expect(steps.some((step) => step.run?.includes('continue-on-error'))).toBe(false)
    expect(text).not.toContain('continue-on-error')
  })

  it('gives each part of the desktop tests a machine of its own, and leaves none out', () => {
    const parts = jobs.desktop!.strategy!.matrix!.part!
    expect(parts).toEqual(parts.map((_, index) => index + 1))
    expect(jobs.desktop!.steps.map((step) => step.run).filter((run) => run?.includes('playwright'))).toEqual([`npx playwright test --shard=\${{ matrix.part }}/${parts.length}`])
    // Two at once on one screen take the keyboard from each other.
    expect(desktop.workers).toBe(1)
  })

  it('may only read, but for the release', () => {
    expect(permissions).toEqual({ contents: 'read' })
    expect(Object.entries(jobs).filter(([, job]) => job.permissions).map(([name, job]) => [name, job.permissions])).toEqual([
      ['release', { contents: 'write' }],
      ['mac-release', { contents: 'write' }]
    ])
  })

  it('names the actions by their commit, all but the one whose commit no run has shown yet', () => {
    const used = Object.values(jobs).flatMap((job) => job.steps.flatMap((step) => step.uses ?? []))
    expect(used.length).toBeGreaterThan(8)
    const byTag = used.filter((action) => !/^actions\/[a-z-]+@[0-9a-f]{40}$/.test(action))
    expect([...new Set(byTag)]).toEqual(['actions/download-artifact@v4'])
  })
})

describe('what the app is built from', () => {
  const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { packages: Record<string, { version: string; resolved?: string; integrity?: string }> }
  const held = Object.entries(packages).filter(([path]) => path !== '')

  it('is held to one exact file for each package, by its hash', () => {
    expect(held.length).toBeGreaterThan(400)
    expect(held.filter(([, entry]) => !/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity ?? '')).map(([path]) => path)).toEqual([])
    expect(held.filter(([, entry]) => !entry.resolved?.startsWith('https://registry.npmjs.org/')).map(([path]) => path)).toEqual([])
  })

  it('keeps the one prosemirror-view that drops dragged text on the empty last line of a note', () => {
    // From 1.43.0 on it does not (entryTimes.spec.ts shows it). Two of them would each hold half of the editor.
    expect(held.filter(([path]) => path.endsWith('node_modules/prosemirror-view')).map(([, entry]) => entry.version)).toEqual(['1.42.9'])
  })
})
