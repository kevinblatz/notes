import { test, expect } from './fixtures'
import { launch, removeDataDir } from './launch'

test('Replay starts disabled, denies unselected capture and path access, and always reports a hidden mic', async () => {
  const { page, dataDir, quit } = await launch({ args: ['--q'] })
  await expect(page.getByTestId('q-root')).toBeVisible()
  const checks = await page.evaluate(async () => {
    const api = window.qReplay
    const refused = async (attempt: () => Promise<unknown>) => {
      try {
        await attempt()
        return false
      } catch {
        return true
      }
    }
    const status = await api.list()
    const media = await refused(async () => {
      // Physical capture is disabled entirely in test builds, even for Q.
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
      stream.getTracks().forEach((t) => t.stop())
    })
    return {
      empty: status.selectedId === null && !status.segments.length,
      none: (await api.sources()).length === 0,
      hidden: !(await api.check()),
      media,
      monitor: await refused(() => api.select('screen:1:0')),
      fake: await refused(() => api.select('window:10:0')),
      arm: await refused(() => api.arm()),
      write: await refused(() => api.begin(Date.now(), 'video/webm')),
      read: await refused(() => api.read('../library/notes.db')),
      remove: await refused(() => api.purge(['../library/notes.db'])),
      picker: await refused(() => api.chooseFolder())
    }
  })
  for (const [name, passed] of Object.entries(checks)) expect(passed, name).toBe(true)
  const hidden = await page.evaluate(async () => {
    return await new Promise<boolean>((resolve) => {
      const off = window.qVoice.onHidden(() => {
        off()
        resolve(true)
      })
      void window.tn.windowAction('hide')
    })
  })
  expect(hidden).toBe(true)
  await quit()
  removeDataDir(dataDir)
})
