import { defineConfig } from '@playwright/test'

// The setup and the portable file on a real Windows PC without Trading Notes: see tests/install/setup.spec.ts.
export default defineConfig({
  testDir: 'tests/install',
  tsconfig: './tsconfig.e2e.json',
  testMatch: '**/*.spec.ts',
  // A setup unpacks some 900 MB, and a build machine takes its time over it.
  timeout: 420_000,
  expect: { timeout: 30_000 },
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'install-check'
})
