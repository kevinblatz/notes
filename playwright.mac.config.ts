import { defineConfig } from '@playwright/test'

// Only on a Mac: what it alone has (native.spec.ts), and the app as he gets it, out of its download (packed.spec.ts).
export default defineConfig({
  testDir: 'tests/mac',
  tsconfig: './tsconfig.e2e.json',
  testMatch: '**/*.spec.ts',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'mac-check'
})
