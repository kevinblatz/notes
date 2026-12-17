/**
 * Q and his notes, as he uses them: two made-up market reads in one note, written on two days by
 * the app's clock (the test hook). The second shows "q has seen this before" under the note.
 * In Q, "what happened between 9:30 and 10:15 today" lists that morning's entries in order, on
 * Chicago time, each with an Open that opens the note at it, and "have I seen this before?"
 * finds the first read. With the note's q switch off, the old answers show "no longer shared with
 * Q" in place of his words, and asking again finds nothing. Every word here is made up.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { ctMoment, ctParts, shiftDay } from '../../src/shared/bias/clock'
import { dayName } from '../../src/shared/timeWindow'
import { expect, test } from './fixtures'
import { clickEmptySpace, collectConsoleErrors, editorBody, focusView } from './helpers'
import { launch, removeDataDir } from './launch'

interface StoredNote {
  id: string
  plainText: string
  extra: Record<string, unknown>
}

/** Move the app's clock, and let the window hear of it before the next key is pressed. */
async function setNow(app: ElectronApplication, page: Page, ms: number): Promise<void> {
  await app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: { setNow: (ms: number) => void } }).__tnTest.setNow(at), ms)
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)))
}
const stored = (app: ElectronApplication): Promise<StoredNote[]> =>
  app.evaluate(() => (globalThis as unknown as { __tnTest: { library: { listLive: () => StoredNote[] } } }).__tnTest.library.listLive())

const qSwitch = (page: Page): Locator => focusView(page).getByRole('switch', { name: 'q', exact: true })
const message = (page: Page): Locator => page.getByTestId('q-root').getByRole('textbox', { name: 'Message Q' })
const lastAnswer = (page: Page): Locator => page.locator('.q-line:not(.you)').last()

/** Type one entry on its own new line at the end of the open note. */
async function writeLine(page: Page, words: string): Promise<void> {
  await editorBody(page).locator('p').last().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type(words)
}

async function ask(page: Page, question: string): Promise<void> {
  await message(page).fill(question)
  await message(page).press('Enter')
}

const FIRST_READ = ['Drew the range from the overnight high to the London low.', 'Triple top on the 15m under the high, 4H FVG below.', 'The 4 hour candle closed over the .79.']
const SECOND_READ = ['Same range today, overnight high to London low.', '15m triple top right under the high again, 4H FVG still below.', '4H candle closed back above the 0.79.']
const LATER = 'Expecting a sweep of the internal liquidity, then lower.'
const AFTER = 'Lunch soon, nothing new.'

test('Q remembers a market read, answers what happened between two times, and a note switched off leaves every answer', async () => {
  const { app, page, quit, dataDir } = await launch({ size: { width: 1100, height: 1000 } })
  const errors = await collectConsoleErrors(page)
  try {
    const today = ctParts(Date.now()).day
    const yesterday = shiftDay(today, -1)

    // Yesterday 9:41 CT: a new note, switched on (a read is off until he says so), and the first read.
    await setNow(app, page, ctMoment(yesterday, 9 * 60 + 41))
    await clickEmptySpace(page)
    await expect(focusView(page)).toBeVisible()
    await qSwitch(page).click()
    await expect(qSwitch(page)).toHaveAttribute('aria-checked', 'true')
    await editorBody(page).click()
    await page.keyboard.type(FIRST_READ[0]!)
    for (const line of FIRST_READ.slice(1)) {
      await page.keyboard.press('Enter')
      await page.keyboard.type(line)
    }
    // Nothing earlier is like it.
    await page.waitForTimeout(1600)
    await expect(focusView(page).getByTestId('q-seen-before')).toHaveCount(0)

    // Today 9:35 CT: the same kind of read again. The open note says it has been seen before.
    await setNow(app, page, ctMoment(today, 9 * 60 + 35))
    for (const line of SECOND_READ) await writeLine(page, line)
    const seen = focusView(page).getByTestId('q-seen-before')
    const yesterdayStamp = `${dayName(yesterday).slice(4)}, 9:41 AM CT`
    await expect(seen).toContainText(`q has seen this before · 1 earlier read, last ${yesterdayStamp}`)
    await seen.getByRole('button', { name: 'Show' }).click()
    await expect(seen.locator('li')).toHaveCount(1)
    await expect(seen.locator('li')).toContainText(yesterdayStamp)
    await expect(seen.locator('li')).toContainText(FIRST_READ[0]!)
    // Beside the note, never in it.
    await expect(editorBody(page).locator('p')).toHaveText([...FIRST_READ, ...SECOND_READ])

    // Later that morning, and after the window.
    await setNow(app, page, ctMoment(today, 9 * 60 + 50))
    await writeLine(page, LATER)
    await setNow(app, page, ctMoment(today, 10 * 60 + 30))
    await writeLine(page, AFTER)
    await expect.poll(async () => (await stored(app)).find((note) => note.plainText.includes(AFTER))?.extra.q).toMatchObject({ on: true })

    // Q, with the note still open: what happened between 9:30 and 10:15 today.
    await page.getByTestId('tab-q').click()
    await expect(message(page)).toBeVisible()
    await ask(page, 'what happened between 9:30 and 10:15 today')
    await expect(lastAnswer(page).locator('.q-bubble')).toHaveText(`${dayName(today)} · 9:30–10:15 AM CT · 4 note entries`)
    const rows = lastAnswer(page).getByTestId('q-timeline-row')
    await expect(rows).toHaveCount(4)
    await expect(rows.locator('time')).toHaveText(['9:35 AM CT', '9:35 AM CT', '9:35 AM CT', '9:50 AM CT'])
    await expect(rows.locator('.q-notes-words')).toHaveText([...SECOND_READ, LATER])
    await expect(rows.getByRole('button', { name: 'Open note' })).toHaveCount(4)

    // "This" is the note he had open: its latest read, and the earlier one like it.
    await ask(page, 'have I seen this before?')
    await expect(lastAnswer(page).locator('.q-bubble')).toContainText('Q has seen this before: 1 earlier read like the latest one in the note you had open (written')
    const reads = lastAnswer(page).getByTestId('q-read')
    await expect(reads).toHaveCount(2)
    await expect(reads.first()).toContainText(SECOND_READ[0]!)
    await expect(reads.last()).toContainText(FIRST_READ[0]!)
    await expect(reads.last()).toContainText(yesterdayStamp)

    // Open: the note, at that entry.
    await page.locator('.q-line:not(.you)').nth(-2).getByTestId('q-timeline-row').first().getByRole('button', { name: 'Open note' }).click()
    await expect(focusView(page)).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest('p')?.textContent ?? null)).toBe(SECOND_READ[0])

    // He switches it off: the line under the note goes, Q's old answers keep no word of it, and a new question finds nothing.
    await expect(focusView(page).getByTestId('q-seen-before')).toContainText('q has seen this before')
    await qSwitch(page).click()
    await expect(qSwitch(page)).toHaveAttribute('aria-checked', 'false')
    await expect(focusView(page).getByTestId('q-seen-before')).toHaveCount(0)
    await expect.poll(async () => (await stored(app)).find((note) => note.plainText.includes(AFTER))?.extra.q).toMatchObject({ on: false })
    await page.getByTestId('tab-q').click()
    const timeline = page.locator('.q-line:not(.you)').nth(-2)
    await expect(timeline.getByTestId('q-timeline-row')).toHaveCount(4)
    await expect(timeline.getByTestId('q-timeline-row')).toHaveText(Array(4).fill(/This note is no longer shared with Q\./))
    await expect(timeline).not.toContainText('triple top')
    await expect(lastAnswer(page).locator('.q-notes-gone')).toHaveText(['This note is no longer shared with Q.', 'This note is no longer shared with Q.'])
    await ask(page, 'what happened between 9:30 and 10:15 today')
    await expect(lastAnswer(page).locator('.q-bubble')).toHaveText(
      `${dayName(today)} · 9:30–10:15 AM CT · Nothing written, pictured or logged in this window. No note has the q switch on, so I read none of your notes. Q reads only notes with the q switch on; session logs and notes headed like “12/17 trades” are on by default.`
    )
    await expect(lastAnswer(page).getByTestId('q-timeline-row')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await quit()
    removeDataDir(dataDir)
  }
})
