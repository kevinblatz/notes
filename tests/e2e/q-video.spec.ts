import { test, expect } from './fixtures'
import { launch, removeDataDir } from './launch'
import { openTrades, scoredTrade, seedJournal } from './trades-helpers'
import { join } from 'node:path'
import { readFile, rename, writeFile } from 'node:fs/promises'

test('journal links and plays a selected video locally, repairs a moved file and only unlinks its reference', async () => {
  const { app, page, dataDir, quit } = await launch({ size: { width: 980, height: 810 } })
  try {
    const [id, other] = await seedJournal(app, [
      scoredTrade('Recorded ES', 100, 12500, { instrument: 'ES', entryMin: 585 }),
      scoredTrade('Other ES', 200, 13000, { instrument: 'ES', entryMin: 590 })
    ])
    await openTrades(page)
    await page.locator(`[data-testid="log-row"][data-id="${id}"]`).click()
    const area = page.getByTestId('trade-videos')
    // No video: one quiet button, and no box of small print.
    const add = page.getByTestId('trade-add-video')
    await expect(add).toHaveText('Add a video')
    await expect(area).toHaveCount(0)

    // Produce a real local VP8 file without any camera, display or network access.
    const bytes = Buffer.from(
      await page.evaluate(async () => {
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = 180
        const ctx = canvas.getContext('2d')!
        const stream = canvas.captureStream(12)
        const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
        const parts: Blob[] = []
        recorder.ondataavailable = (e) => parts.push(e.data)
        const done = new Promise<void>((resolve) => {
          recorder.onstop = () => resolve()
        })
        recorder.start()
        for (let i = 0; i < 12; i++) {
          ctx.fillStyle = i % 2 ? '#0f3726' : '#daffd2'
          ctx.fillRect(0, 0, 320, 180)
          await new Promise((resolve) => setTimeout(resolve, 85))
        }
        recorder.stop()
        await done
        stream.getTracks().forEach((track) => track.stop())
        return Array.from(new Uint8Array(await new Blob(parts).arrayBuffer()))
      })
    )
    const file = join(dataDir, 'practice.webm')
    const moved = join(dataDir, 'renamed.webm')
    await writeFile(file, bytes)
    const picker = (path: string) =>
      app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = (async (_window: unknown, options: Electron.OpenDialogOptions) => {
          ;(globalThis as { __picker?: Electron.OpenDialogOptions }).__picker = options
          return { canceled: false, filePaths: [path] }
        }) as unknown as typeof dialog.showOpenDialog
      }, path)
    await picker(file)
    await add.click()
    const video = area.locator('video')
    await expect(add).toHaveCount(0)
    await expect(area.getByRole('button', { name: 'Add video' })).toBeVisible()
    await expect(video).toHaveAttribute('src', /^tn-trade-video:\/\/local\/[a-f0-9-]+$/)
    await expect.poll(() => video.evaluate((v) => (v as HTMLVideoElement).videoWidth)).toBe(320)
    // What plays is said where he chooses the file.
    expect(await app.evaluate(() => (globalThis as { __picker?: Electron.OpenDialogOptions }).__picker?.filters?.[0]?.name)).toBe('Videos (MP4, MOV, M4V, MKV, WebM)')
    const checked = await page.evaluate(
      async ([id, other]) => {
        const list = await window.qTradeVideo.list(id!)
        let wrongTrade = false
        try {
          await window.qTradeVideo.play(other!, list[0]!.id)
        } catch {
          wrongTrade = true
        }
        return { list, wrongTrade }
      },
      [id, other]
    )
    expect(checked.wrongTrade).toBe(true)
    expect(checked.list).toEqual([{ id: expect.any(String), name: 'practice.webm', bytes: bytes.length }])
    await area.getByRole('button', { name: 'practice.webm' }).click()
    await expect(video).toHaveCount(0)
    await rename(file, moved)
    await area.getByRole('button', { name: 'practice.webm' }).click()
    await expect(area.getByRole('alert')).toContainText('Relink')
    await picker(moved)
    await area.getByRole('button', { name: 'Relink' }).click()
    await expect.poll(() => video.evaluate((v) => (v as HTMLVideoElement).videoWidth)).toBe(320)
    await area.getByRole('button', { name: 'Unlink' }).click()
    await expect(video).toHaveCount(0)
    // The last link gone: the box goes with it.
    await expect(area).toHaveCount(0)
    await expect(add).toBeVisible()
    expect(await readFile(moved)).toEqual(bytes)
    expect(await page.evaluate((id) => window.qTradeVideo.list(id!), id)).toEqual([])
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})
