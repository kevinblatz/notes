/** The error log (src/main/errorLog.ts): enough to find the cause, never a word he wrote, never big. */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { describeError, ErrorLog } from '../../src/main/errorLog'

const caught = (work: () => unknown): unknown => {
  try {
    work()
  } catch (error) {
    return error
  }
  throw new Error('It did not fail')
}
const failing = (name: string, message: string, stack = ''): Error => Object.assign(new Error(message), { name, stack })

describe('what is written of an error', () => {
  it('says which one, and where in the app, without the folder the app is in', () => {
    const text = describeError(
      failing(
        'TypeError',
        "Cannot read properties of undefined (reading 'width')",
        [
          "TypeError: Cannot read properties of undefined (reading 'width')",
          '    at WindowManager.toggle (C:\\Users\\Made Up\\AppData\\Local\\Programs\\Trading Notes\\resources\\app.asar\\out\\main\\index.js:120:33)',
          '    at file:///C:/Users/Made%20Up/AppData/Local/Programs/Trading%20Notes/resources/app.asar/out/renderer/assets/index-B1.js:12:3456',
          '    at C:\\Program Files (x86)\\Trading Notes\\resources\\app.asar\\out\\main\\index.js:7:1',
          '    at Array.map (<anonymous>)',
          '    at async IpcMainImpl.<anonymous> (node:electron/js2c/browser_init:2:87012)'
        ].join('\n')
      )
    )
    expect(text.split('\n')).toEqual([
      "TypeError: Cannot read properties of undefined (reading 'width')",
      '    at WindowManager.toggle main/index.js:120:33',
      '    at renderer/assets/index-B1.js:12:3456',
      '    at main/index.js:7:1',
      '    at Array.map <anonymous>',
      '    at async IpcMainImpl.<anonymous> node:electron/js2c/browser_init:2:87012'
    ])
  })

  it('says what kind of failure it was: a full disk, a file another program holds', () => {
    expect(describeError(Object.assign(failing('Error', "ENOSPC: no space left on device, open 'C:\\Users\\Made Up\\library\\notes.db'"), { code: 'ENOSPC' }))).toBe('Error [ENOSPC]: ENOSPC: no space left on device, open …')
    expect(describeError(Object.assign(failing('Error', 'database is locked'), { code: 'ERR_SQLITE_ERROR', errcode: 5 }))).toBe('Error [ERR_SQLITE_ERROR 5]: database is locked')
  })

  it('never holds a word he wrote', () => {
    const his = [
      caught(() => JSON.parse('waited for the sweep')),
      caught(() => JSON.parse('{"text": waited for the sweep}')),
      caught(() => JSON.parse('"waited for the sweep')),
      failing('RangeError', 'Invalid content for node paragraph: <text("waited for the sweep, didn\'t \\"chase\\" it")>'),
      failing('TypeError', 'The "path" argument must be of type object. Received type string (\'waited for the sweep, didn\'t cha\'...)'),
      failing('TypeError', "Cannot read properties of undefined. Received 'waited'"),
      failing('SyntaxError', "Unexpected token 'w', \"waited\"... is not valid JSON"),
      failing('Error', '“waited for the sweep” could not be placed'),
      failing('Error', "Unterminated 'waited for the sweep"),
      'waited for the sweep',
      { text: 'waited for the sweep' }
    ]
    for (const error of his) expect(describeError(error), describeError(error)).not.toMatch(/waited|sweep|chase|\bit\b/)
  })
})

describe('the file', () => {
  let dir = ''
  let now = Date.UTC(2026, 11, 22, 16)
  const file = (): string => join(dir, 'errors.log')
  const read = (): string => readFileSync(file(), 'utf8')
  const log = (): ErrorLog => new ErrorLog(file(), '1.0.0 (131-made-up)', () => now)
  beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'tn-errors-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('is not there until something goes wrong', () => {
    const errors = log()
    errors.tidy()
    expect(existsSync(file())).toBe(false)
    expect(errors.any).toBe(false)
    expect(errors.add('main', failing('Error', 'made up'))).toBe(true)
    expect(errors.any).toBe(true)
    expect(read()).toMatch(/^2026-12-\d\d \d\d:\d\d:\d\d {2}1\.0\.0 \(131-made-up\) {2}main: Error: made up\n$/)
  })

  it('has an error that keeps coming back a few times only, with how often it came', () => {
    const errors = log()
    const again = Array.from({ length: 250 }, () => errors.add('main', failing('Error', 'the same')))
    expect(again.filter(Boolean)).toHaveLength(1)
    expect(read().match(/the same/g)).toHaveLength(3)
    expect(read()).toContain('main, 100 times: Error: the same')
  })

  it('stays small, and keeps the newest', () => {
    const errors = log()
    for (let i = 0; i < 4000; i++) errors.add('main', failing('Error', `made up ${i} ${'x'.repeat(120)}`))
    expect(statSync(file()).size).toBeLessThanOrEqual(200_000)
    expect(read()).toContain('made up 3999 ')
    expect(read()).toMatch(/^2026-/)
  })

  it('forgets what is older than a month, and is gone when nothing is left', () => {
    log().add('main', failing('Error', 'an old one', 'Error: an old one\n    at x (/app/out/main/index.js:1:1)'))
    now += 20 * 86_400_000
    log().add('main', failing('Error', 'a newer one'))
    now += 15 * 86_400_000
    log().tidy()
    expect(read()).not.toMatch(/an old one|index\.js/)
    expect(read()).toContain('a newer one')
    now += 31 * 86_400_000
    log().tidy()
    expect(existsSync(file())).toBe(false)
  })

  it('never fails itself: no folder, or a folder where the file should be', () => {
    const nowhere = new ErrorLog(join(dir, 'none', 'errors.log'), 'x')
    expect(nowhere.add('main', new Error('made up'))).toBe(true)
    nowhere.note('the page ended')
    nowhere.tidy()
    expect(nowhere.any).toBe(false)
    writeFileSync(join(dir, 'plain'), '')
    new ErrorLog(dir, 'x').add('main', new Error('made up'))
    new ErrorLog(join(dir, 'plain', 'errors.log'), 'x').tidy()
  })
})
