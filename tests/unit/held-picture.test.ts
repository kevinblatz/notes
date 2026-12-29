/**
 * A chart he pastes while a virus scan holds the file just written: Windows refuses the rename for
 * a moment (EPERM), and the picture must go in all the same. Everything here is made up.
 */
import { afterEach, expect, it, vi } from 'vitest'

const held = vi.hoisted(() => ({ times: 0 }))
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    renameSync: (from: string, to: string) => {
      if (held.times-- > 0) throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}'`), { code: 'EPERM' })
      return actual.renameSync(from, to)
    }
  }
})

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AttachmentStore } from '../../src/main/store/attachments'
import { writeTextFile } from '../../src/main/store/textFile'
import { cleanupTempDirs, tempDir } from './helpers'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

afterEach(() => {
  held.times = 0
  cleanupTempDirs()
})

it('stores a pasted chart whose file is held for a moment', () => {
  const store = new AttachmentStore(join(tempDir(), 'attachments'))
  held.times = 2
  const row = store.store({ bytes: PNG, name: 'chart.png', width: 1, height: 1, preview: null })
  expect(readFileSync(store.originalPath(row)).equals(PNG)).toBe(true)
})

it('writes an exported file that is held for a moment', () => {
  const file = join(tempDir(), 'day.csv')
  held.times = 2
  writeTextFile(file, 'made up')
  expect(existsSync(file)).toBe(true)
})
