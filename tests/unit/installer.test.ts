/**
 * The setup's own part (build/installer.nsh, electron-builder.yml). makensis runs only where the
 * setup is built, so two things are looked at here: that everything the script leans on is in the
 * electron-builder installed now, under the name and with the parameters used, and what it does, one
 * instruction after the other, when it finds the app running. The setup file itself is run on
 * Windows by tests/install/setup.spec.ts.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const BUILDER = 'node_modules/app-builder-lib'
const TEMPLATES = join(BUILDER, 'templates/nsis')
const own = readFileSync('build/installer.nsh', 'utf8')
const settings = readFileSync('electron-builder.yml', 'utf8')
const template = readdirSync(TEMPLATES, { recursive: true, encoding: 'utf8' })
  .map((name) => join(TEMPLATES, name))
  .filter((file) => statSync(file).isFile() && /\.ns[hi]$/.test(file))
  .map((file) => readFileSync(file, 'utf8'))
  .join('\n')
const builder = readFileSync(join(BUILDER, 'out/targets/nsis/NsisTarget.js'), 'utf8')

/** One line's words: quotes of three kinds, and a comment ends it. */
function words(line: string): string[] {
  const found: string[] = []
  for (let at = 0; at < line.length; ) {
    const here = line[at]!
    if (/\s/.test(here)) at++
    else if (here === ';' || here === '#') break
    else if ('"\'`'.includes(here)) {
      const end = line.indexOf(here, at + 1)
      if (end < 0) throw new Error(`a quote is left open: ${line}`)
      found.push(line.slice(at + 1, end))
      at = end + 1
    } else {
      const end = line.slice(at).search(/\s/)
      found.push(end < 0 ? line.slice(at) : line.slice(at, at + end))
      at = end < 0 ? line.length : at + end
    }
  }
  return found
}

interface Macro {
  parameters: string[]
  lines: string[][]
}
/** The macros of a script. NSIS does not tell capitals from small letters in their names. */
function macrosOf(script: string): Map<string, Macro> {
  const found = new Map<string, Macro>()
  let open: Macro | null = null
  for (const line of script.split(/\r?\n/)) {
    const [first, name, ...parameters] = /^\s*!macro(end)?\b/i.test(line) ? words(line) : []
    if (first === '!macro') found.set(name!.toLowerCase(), (open = { parameters, lines: [] }))
    else if (first === '!macroend') open = null
    // Of the template only the names and the parameters are looked at.
    else if (open && script === own && words(line).length > 0) open.lines.push(words(line))
  }
  return found
}
const ours = macrosOf(own)
const theirs = macrosOf(template)

describe('everything the setup’s script leans on is in this electron-builder', () => {
  const lines = [...ours.values()].flatMap((macro) => macro.lines)
  const text = lines.map((line) => line.join(' ')).join('\n')

  it('puts its macros where the template looks for them', () => {
    const called = new Set([...template.matchAll(/!insertmacro\s+(custom\w+)/gi)].map((match) => match[1]!.toLowerCase()))
    const unknown = [...ours.keys()].filter((name) => name.startsWith('custom') && !called.has(name))
    expect(unknown).toEqual([])
    expect([...ours.keys()].sort()).toEqual(['customcheckapprunning', 'customheader', 'custominstall', 'custominstallmode', 'customuninstall', 'endearlierversion'])
    expect(settings).toMatch(/^ {2}include: build\/installer\.nsh$/m)
  })

  it('uses only macros that are there, each with its parameters', () => {
    const used = lines.filter(([first]) => first === '!insertmacro').map(([, name, ...given]) => ({ name: name!, given: given.length }))
    expect(used.length).toBeGreaterThan(5)
    for (const { name, given } of used) {
      const macro = ours.get(name.toLowerCase()) ?? theirs.get(name.toLowerCase())
      expect(macro?.parameters.length, name).toBe(given)
    }
  })

  it('uses only names the template or NSIS itself knows', () => {
    const LOGIC = 'If IfNot AndIf OrIf Else EndIf Do DoWhile Loop Break FileExists'.split(' ')
    const known = (name: string): boolean =>
      LOGIC.includes(name) ||
      name === 'NSIS_MAX_STRLEN' ||
      new RegExp(`!define\\s+(/\\w+\\s+)?${name.replace('.', '\\.')}\\s`).test(template) ||
      new RegExp(`\\b(defines\\.)?${name}( =|:) `).test(builder) ||
      // ${isKeepShortcuts} stands for --keep-shortcuts
      builder.includes(`"${name.replace(/^is/, '').replace(/(?!^)[A-Z]/g, '-$&').toLowerCase()}"`)
    expect([...new Set([...text.matchAll(/\$\{([\w.]+)\}/g)].map((match) => match[1]!))].filter((name) => !known(name))).toEqual([])

    const variables = new Set([...(own + template).matchAll(/^\s*Var\s+(?:\/GLOBAL\s+)?([\w.]+)/gim)].map((match) => match[1]!.toLowerCase()))
    const builtIn = new Set(['instdir', 'smprograms', 'desktop', 'localappdata'])
    const names = [...text.matchAll(/(?<!\$)\$(\w+)/g)].map((match) => match[1]!.toLowerCase())
    expect([...new Set(names)].filter((name) => !/^r?\d$/.test(name) && !variables.has(name) && !builtIn.has(name))).toEqual([])
  })
})

/** What the setup finds on the computer, and what it did there. */
interface Computer {
  /** The installed version's first number. */
  major: number
  powershell: boolean
  /** Every window called "Trading Notes", the topmost first. */
  windows: Array<'browser' | 'app'>
  /** How long after `--quit` the app is gone; null: he keeps editing. */
  quitsAfter: number | null
  running: boolean
  did: string[]
}

/** Goes through one of our macros as the setup would. */
function run(name: string, computer: Computer, variables: Record<string, string> = {}, defines: string[] = []): Record<string, string> {
  const v: Record<string, string> = { INSTDIR: 'C:\\Notes', ...variables }
  const constants: Record<string, string> = { APP_EXECUTABLE_FILENAME: 'Trading Notes.exe', PRODUCT_NAME: 'Trading Notes', NSIS_MAX_STRLEN: '1024' }
  let clock = 0
  let goneAt = Infinity
  const say = (text: string): string => text.replace(/\$\$|\$\{(\w+)\}|\$(\w+)/g, (all, constant?: string, variable?: string) => (all === '$$' ? '$' : constant ? (constants[constant] ?? all) : (v[variable!] ?? '')))
  const alive = (): boolean => computer.running && clock < goneAt
  const holds = ([a, how, b]: string[]): boolean => {
    const [left, right] = [say(a!), say(b!)]
    if (how === '==') return left.toLowerCase() === right.toLowerCase()
    if (how === '!=') return left.toLowerCase() !== right.toLowerCase()
    if (how === '>=') return Number(left) >= Number(right)
    if (how === '>') return Number(left) > Number(right)
    throw new Error(`no such comparison: ${how}`)
  }
  const lines: string[][] = []
  const unfold = (macro: string): void => {
    let skipping = false
    for (const line of ours.get(macro.toLowerCase())!.lines) {
      if (line[0] === '!ifndef') skipping = defines.includes(line[1]!)
      else if (line[0] === '!endif') skipping = false
      else if (skipping) continue
      else if (line[0] === '!insertmacro' && ours.has(line[1]!.toLowerCase())) unfold(line[1]!)
      else lines.push(line)
    }
  }
  unfold(name)

  /** The line that ends the block opened at `from`, or its `${Else}`. */
  const after = (from: number, open: RegExp, close: RegExp, half?: RegExp): number => {
    for (let at = from + 1, depth = 0; at < lines.length; at++) {
      const first = lines[at]![0]!
      if (depth === 0 && (close.test(first) || half?.test(first))) return at
      if (open.test(first)) depth++
      else if (close.test(first)) depth--
    }
    throw new Error(`never closed: ${lines[from]!.join(' ')}`)
  }
  const IF = /^\$\{If(Not)?\}$/
  const END = /^\$\{EndIf\}$/
  const DO = /^\$\{Do(While)?\}$/
  const LOOP = /^\$\{Loop\}$/
  const loops: number[] = []
  const outputs = (call: string): string[] => [...call.matchAll(/\.(R?\d)/g)].map((match) => match[1]!)

  for (let at = 0, steps = 0; at < lines.length; at++) {
    if (++steps > 5000) throw new Error('the setup never comes to an end')
    const [first = '', ...rest] = lines[at]!
    if (IF.test(first)) {
      if (!holds(rest)) at = after(at, IF, END, /^\$\{Else\}$/)
    } else if (first === '${Else}') at = after(at, IF, END)
    else if (END.test(first)) continue
    else if (DO.test(first)) {
      if (rest.length > 0 && !holds(rest)) at = after(at, DO, LOOP)
      else loops.push(at)
    } else if (LOOP.test(first)) at = loops.pop()! - 1
    else if (first === '${Break}') at = after(loops.pop()!, DO, LOOP)
    else if (first === 'StrCpy') v[rest[0]!.slice(1)] = say(rest[1]!)
    else if (first === 'IntOp') {
      const [a, b] = [Number(say(rest[1]!)), Number(say(rest[3]!))]
      v[rest[0]!.slice(1)] = String(rest[2] === '>>' ? a >> b : a - b)
    } else if (first === 'Sleep') clock += Number(rest[0])
    else if (first === 'GetDLLVersion') Object.assign(v, { [rest[1]!.slice(1)]: String((computer.major << 16) + 9), [rest[2]!.slice(1)]: '0' })
    else if (first === 'Exec') {
      computer.did.push(say(rest[0]!))
      goneAt = computer.quitsAfter === null ? Infinity : clock + computer.quitsAfter
    } else if (first === 'FindWindow') v[rest[0]!.slice(1)] = String((Number(say(rest[4]!)) || 0) < computer.windows.length && alive() ? Number(say(rest[4]!)) + 1 : 0)
    else if (first === 'System::Call') {
      // A window's number is its process's and its handle's too.
      const given = /\(\w (R\d)/.exec(rest[0]!)?.[1] ?? /(R\d)\)/.exec(rest[0]!)![1]!
      const out = outputs(rest[0]!)[0]
      if (out) v[out] = rest[0]!.includes('QueryFullProcessImageName') ? (computer.windows[Number(v[given]) - 1] === 'app' ? 'C:\\Notes\\Trading Notes.exe' : 'C:\\Browser\\browser.exe') : (v[given] ?? '')
    } else if (first === 'SendMessage') computer.did.push(`${{ '0x0011': 'is the session ending?', '0x0016': 'it ends' }[rest[1]!] ?? rest[1]} to the ${computer.windows[Number(say(rest[0]!)) - 1]}`)
    else if (first === 'nsExec::Exec') computer.did.push(/--type=renderer/.test(say(rest[0]!)) ? 'its pages are ended' : say(rest[0]!))
    else if (first === '!insertmacro') {
      const which = rest[0]!
      if (which === 'IS_POWERSHELL_AVAILABLE') v['IsPowerShellAvailable'] = computer.powershell ? '0' : '1'
      else if (which === 'FIND_PROCESS') v[rest[2]!.slice(1)] = alive() ? '0' : '1'
      else if (which === 'KILL_PROCESS') {
        // Without PowerShell it is taskkill /FI "PID ne $pid", which refuses to run without a number.
        if (computer.powershell || /^\d+$/.test(v['pid'] ?? '')) {
          computer.did.push('ended by force')
          computer.running = false
        }
      } else if (which === '_CHECK_APP_RUNNING') {
        if (alive()) computer.did.push('he is asked')
      } else throw new Error(`not expected: ${which}`)
    } else if (!['DetailPrint', 'Pop', 'ClearErrors'].includes(first)) throw new Error(`not expected: ${first}`)
  }
  return v
}

const computer = (what: Partial<Computer>): Computer => ({ major: 1, powershell: true, windows: ['app'], quitsAfter: 1200, running: true, did: [], ...what })
const closing = (what: Partial<Computer>): string[] => {
  const pc = computer(what)
  run('customCheckAppRunning', pc)
  return pc.did
}

describe('the setup finds the app running', () => {
  it('does nothing when it is not', () => {
    expect(closing({ running: false })).toEqual([])
  })

  it('asks 1.0.0 and later to quit, and he is asked nothing', () => {
    expect(closing({})).toEqual(['"C:\\Notes\\Trading Notes.exe" --quit'])
    expect(closing({ major: 12, quitsAfter: 6000 })).toEqual(['"C:\\Notes\\Trading Notes.exe" --quit'])
  })

  it('never ends them by force on its own: he kept editing, so he is asked', () => {
    expect(closing({ quitsAfter: null })).toEqual(['"C:\\Notes\\Trading Notes.exe" --quit', 'he is asked'])
  })

  it('has 0.9 and older store everything before they are ended, and leaves a browser’s window of that name alone', () => {
    const stored = ['is the session ending? to the app', 'its pages are ended', 'it ends to the app', 'ended by force']
    expect(closing({ major: 0 })).toEqual(stored)
    expect(closing({ major: 0, windows: ['browser', 'app'] })).toEqual(stored)
    expect(closing({ major: 0, powershell: false })).toEqual(stored.filter((step) => step !== 'its pages are ended'))
  })

  it('asks him when an older one runs without its window', () => {
    expect(closing({ major: 0, windows: [] })).toEqual(['he is asked'])
    expect(closing({ major: 0, windows: ['browser'] })).toEqual(['he is asked'])
  })
})

describe('an update', () => {
  it('asks who it is for only where it is installed for everyone', () => {
    const forced = (forEveryone: string, defines: string[] = []): string | undefined => run('customInstallMode', computer({}), { hasPerMachineInstallation: forEveryone }, defines)['isForceCurrentInstall']
    expect(forced('0')).toBe('1')
    expect(forced('1')).toBeUndefined()
    expect(forced('0', ['BUILD_UNINSTALLER'])).toBeUndefined()
  })

  it('goes into the folder it is in, without a question, and so keeps the pins and the icons as they are', () => {
    expect(settings).toMatch(/^ {2}allowToChangeInstallationDirectory: false$/m)
    // The one place where the template decides it.
    expect(template).toMatch(/!macro setIsTryToKeepShortcuts\s+StrCpy \$isTryToKeepShortcuts "true"\s+!ifdef allowToChangeInstallationDirectory/)
  })

  it('leaves no copy of the setup behind, and an uninstall no start-up entry and all the notes', () => {
    const install = ours.get('custominstall')!.lines.map((line) => line.join(' '))
    expect(install).toContain('Delete $LOCALAPPDATA\\${APP_INSTALLER_STORE_FILE}')
    expect(settings).toMatch(/^ {2}differentialPackage: false$/m)
    const uninstall = ours.get('customuninstall')!.lines.map((line) => line.join(' '))
    const from = uninstall.indexOf('${IfNot} ${isUpdated}')
    expect(uninstall.slice(from + 1, from + 4)).toEqual(['DeleteRegValue HKCU Software\\Microsoft\\Windows\\CurrentVersion\\Run ${APP_ID}', 'DeleteRegValue HKCU Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run ${APP_ID}', '${EndIf}'])
    expect(settings).toMatch(/^ {2}deleteAppDataOnUninstall: false$/m)
    expect(own).not.toMatch(/RMDir \/r|\$APPDATA/)
  })
})
