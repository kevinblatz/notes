import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@shared': resolve(import.meta.dirname, 'src/shared') } },
  // The unit tests cover the OpenAI path of the developer's build too (electron.vite.config.mts).
  define: { __Q_CLOUD__: 'true' },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    testTimeout: 20000
  }
})
