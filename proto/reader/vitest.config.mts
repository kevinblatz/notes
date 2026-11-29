import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// Runs the reader prototype against the app's own shared modules: npx vitest run --config proto/reader/vitest.config.mts
export default defineConfig({
  root: import.meta.dirname,
  resolve: { alias: { '@shared': resolve(import.meta.dirname, '../../src/shared') } },
  test: { environment: 'node', include: ['*.test.ts'], testTimeout: 60000 }
})
