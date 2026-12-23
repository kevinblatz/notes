import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { configDefaults, defineConfig } from 'vitest/config'

const root = import.meta.dirname
const unit = 'tests/unit'

/** The ones that read every line of a long text, or do it for every choice there is: five seconds and more for one test. */
const LONG = ['trades/apply', 'trades/dayreader-marks', 'trades/missed-setups', 'trades/writeUp'].map((name) => `${unit}/${name}.test.ts`)

/**
 * The tests that hold the app to a time (they read `performance.now()`), and the longest ones. They
 * run by themselves, one after another, once all the others are done: what they measure is then the
 * app and not the tests beside them.
 */
const alone = readdirSync(join(root, unit), { recursive: true, encoding: 'utf8' })
  .map((name) => `${unit}/${name.replaceAll('\\', '/')}`)
  .filter((file) => file.endsWith('.test.ts') && (LONG.includes(file) || readFileSync(join(root, file), 'utf8').includes('performance.now()')))

export default defineConfig({
  root,
  resolve: { alias: { '@shared': resolve(root, 'src/shared') } },
  // The unit tests cover the OpenAI path of the developer's build too (electron.vite.config.mts).
  define: { __Q_CLOUD__: 'true' },
  test: {
    environment: 'node',
    // The notes files of a test are flushed to the disk as his are, and there are days when a Windows machine on GitHub
    // takes four times as long over that as on others: one test in 20 seconds, the next in 5.
    testTimeout: process.platform === 'win32' ? 90_000 : 20_000,
    projects: [
      { extends: true, test: { name: 'unit', include: [`${unit}/**/*.test.ts`], exclude: [...configDefaults.exclude, ...alone] } },
      { extends: true, test: { name: 'alone', include: alone, maxWorkers: 1, sequence: { groupOrder: 1 } } }
    ]
  }
})
