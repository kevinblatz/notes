/**
 * Before any desktop test: they drive the app as it was last built, so with a build older than the
 * source they would say something about yesterday's app. Then none of them starts. A build named on
 * purpose (TRADING_NOTES_E2E_ENTRY) is taken as it is.
 */
import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { ROOT } from './launch'

const BUILT = ['out/main/index.js', 'out/preload/index.js', 'out/renderer/index.html']

/** Why the build under `root` is not the one to test; null when it is newer than all it is made from. */
export function oldBuild(root: string): string | null {
  const built = Math.min(...BUILT.map((file) => statSync(join(root, file), { throwIfNoEntry: false })?.mtimeMs ?? 0))
  if (built === 0) return 'There is no whole build in out/.'
  const source = readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))
  const changed = [join(root, 'electron.vite.config.mts'), ...source].filter((file) => statSync(file).mtimeMs > built)
  if (changed.length === 0) return null
  return `The build in out/ is older than ${relative(root, changed[0]!).replaceAll('\\', '/')}${changed.length > 1 ? ` and ${changed.length - 1} more` : ''}.`
}

export default function builtNow(): void {
  const why = process.env.TRADING_NOTES_E2E_ENTRY ? null : oldBuild(ROOT)
  if (why) throw new Error(`${why} Run "npm run build" first, or "npm run test:e2e", which does both.`)
}
