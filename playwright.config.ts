import { defineConfig } from '@playwright/test'

// Desktop tests drive the real Electron app (built into out/). Run `npm run build` first,
// or use `npm run test:e2e`, which does both: they do not start on a build older than the source.
export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/builtNow.ts',
  tsconfig: './tsconfig.e2e.json',
  testMatch: '**/*.spec.ts',
  timeout: 90_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results'
})
