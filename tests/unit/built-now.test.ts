/** The desktop tests start only on a build newer than the source (tests/e2e/builtNow.ts). */
import { mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { oldBuild } from '../e2e/builtNow'
import { cleanupTempDirs, tempDir } from './helpers'

afterEach(cleanupTempDirs)

const NOON = Date.UTC(2026, 11, 22, 18) / 1000
let root: string

/** A made-up tree: each file with the minute after noon it was saved in. */
function tree(files: Record<string, number>): void {
  root = tempDir()
  for (const [file, minute] of Object.entries(files)) save(file, minute)
}
function save(file: string, minute: number): void {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), '')
  utimesSync(join(root, file), NOON + minute * 60, NOON + minute * 60)
}
const built = (minute: number): Record<string, number> => ({ 'out/main/index.js': minute, 'out/preload/index.js': minute, 'out/renderer/index.html': minute })

it('takes a build newer than every file it is made from', () => {
  tree({ 'electron.vite.config.mts': 0, 'src/main/index.ts': 1, 'src/renderer/src/styles/app.css': 2, ...built(3) })
  expect(oldBuild(root)).toBeNull()
  // A test, a guide or a package is not in the build.
  save('tests/e2e/board.spec.ts', 9)
  save('README.md', 9)
  expect(oldBuild(root)).toBeNull()
})

it('names what was changed since, however deep it lies', () => {
  tree({ 'electron.vite.config.mts': 0, 'src/main/index.ts': 1, 'src/renderer/src/styles/app.css': 4, ...built(3) })
  expect(oldBuild(root)).toBe('The build in out/ is older than src/renderer/src/styles/app.css.')
  save('electron.vite.config.mts', 5)
  expect(oldBuild(root)).toBe('The build in out/ is older than electron.vite.config.mts and 1 more.')
})

it('takes none that is missing, or that ended half way', () => {
  tree({ 'electron.vite.config.mts': 0, 'src/main/index.ts': 1 })
  expect(oldBuild(root)).toBe('There is no whole build in out/.')
  for (const file of Object.keys(built(3))) save(file, 3)
  rmSync(join(root, 'out/renderer/index.html'))
  expect(oldBuild(root)).toBe('There is no whole build in out/.')
  // The window's part was not built again.
  save('src/main/index.ts', 4)
  save('out/main/index.js', 5)
  save('out/preload/index.js', 5)
  save('out/renderer/index.html', 3)
  expect(oldBuild(root)).toBe('The build in out/ is older than src/main/index.ts.')
})
