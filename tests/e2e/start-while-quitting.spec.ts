/**
 * He quits and starts it again at once, while the first is still storing his words: the second start
 * ends at the single-instance lock, so the first one has to start anew when it is gone. The notes
 * folder has spaces and letters outside ASCII in its name, as a Windows account can have.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './fixtures'
import { writeNote } from './helpers'
import { freshDataDir, launch, removeDataDir } from './launch'

interface Handle {
  quit: () => Promise<boolean>
  windows: { requestFlush: (...args: unknown[]) => Promise<unknown> }
}

test('started again while it is still quitting, it comes back', async () => {
  const root = freshDataDir()
  const dataDir = join(root, 'Zoë’s Ordner – Möwe 日本')
  mkdirSync(dataDir)
  const mark = join(root, 'started-again')
  const { app, page, quit } = await launch({ dataDir })
  await writeNote(page, ['written just before'])
  await app.evaluate(({ app: electron }, file) => {
    const { windows } = (globalThis as unknown as { __tnTest: Handle }).__tnTest
    const flush = windows.requestFlush.bind(windows)
    windows.requestFlush = async (...args) => {
      electron.emit('second-instance', {}, ['Trading Notes'], '', undefined)
      return flush(...args)
    }
    electron.on('start-again' as 'activate', () => process.getBuiltinModule('fs').writeFileSync(file, ''))
  }, mark)
  await quit()
  expect(existsSync(mark)).toBe(true)

  const again = await launch({ dataDir })
  await expect(again.page.getByText('written just before').first()).toBeVisible()
  await again.quit()
  removeDataDir(root)
})
