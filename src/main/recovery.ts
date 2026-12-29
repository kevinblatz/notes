/**
 * The one window he sees when his notes file is missing, empty or damaged: what there is to go on
 * with, and a button that does it (store/recover.ts). Shown before anything opens the file.
 */
import { join } from 'node:path'
import { dialog, shell } from 'electron'
import { type NotesDamage, recoverText } from '@shared/upgrade'
import { finishRecovery, prepareRecovery } from './store/recover'
import { copyError } from './store/upgradeCopy'

/** True once the notes can be opened. False: he chose to quit, and nothing was changed. */
export async function recoverNotes(profile: string, damage: NotesDamage, isTest: boolean): Promise<boolean> {
  for (let problem: string | null = null; ; ) {
    let words = { message: `Your notes file is ${damage}.`, detail: '', button: 'Try again' }
    let ready = false
    try {
      const recovery = prepareRecovery(profile, damage)
      words = recoverText({ damage, copyAt: recovery.copy?.manifest.createdAt ?? null, counts: recovery.counts, since: recovery.since }, Date.now())
      ready = true
    } catch (error) {
      problem ??= `Nothing could be put back yet. ${copyError(error)}`
    }
    if (problem) words = { ...words, detail: `${problem}\n\n${words.detail}`.trim() }
    problem = null
    // Under test there is nobody to click: the answer is given with the start.
    let answer = process.env.TRADING_NOTES_TEST_RECOVER === 'use' ? 0 : 2
    if (isTest) console.error(`[trading-notes] ${words.message} ${words.detail} [${words.button}] [Open folder] [Quit]`)
    else {
      answer = dialog.showMessageBoxSync({
        type: 'warning',
        buttons: [words.button, 'Open folder', 'Quit'],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
        title: 'Trading Notes',
        message: words.message,
        detail: words.detail
      })
    }
    if (answer === 2) return false
    if (answer === 1) {
      await shell.openPath(join(profile, 'library'))
      continue
    }
    if (!ready) continue
    try {
      finishRecovery(profile, Date.now())
      return true
    } catch (error) {
      problem = `It could not be put in place yet. ${copyError(error)}`
      if (isTest) {
        console.error(`[trading-notes] ${problem}`)
        return false
      }
    }
  }
}
