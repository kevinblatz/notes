import { expect, test as base } from '@playwright/test'
import { closeLeftovers, takeWindowErrors } from './launch'

/**
 * Same as Playwright's `test`, plus two guarantees: no app instance outlives its test, and no
 * error inside a window, or in the app behind it that nothing caught, goes by unseen (a test that
 * causes one says so with expectWindowError). */
export const test = base.extend<{ cleanup: void }>({
  cleanup: [
    async ({}, use) => {
      await use()
      await closeLeftovers()
      expect(takeWindowErrors(), 'errors inside the app').toEqual([])
    },
    { auto: true }
  ]
})

export { expect } from '@playwright/test'
