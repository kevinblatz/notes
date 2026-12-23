/** The check of the packed app (scripts/check-package.cjs): what it lets through and what it stops. */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { expect, it } from 'vitest'
import { ALLOWED_HOSTS } from '@shared/bias/sources'

const load = createRequire(import.meta.url)
const asar = load('@electron/asar') as Archives & { createPackage(from: string, to: string): Promise<void>; uncacheAll(): void }
const { allowedSites, check, checkMac, wrongInCode, wrongNames, wrongPrograms } = load('../../scripts/check-package.cjs') as {
  allowedSites(source: string): Set<string>
  check(folder: string, archives?: Archives): Promise<string>
  checkMac(app: string): Promise<string>
  wrongInCode(name: string, code: string, allowed: Set<string>): string[]
  wrongNames(files: string[]): string[]
  wrongPrograms(folder: string): string[]
}

it('takes the sites from the app’s own list, every one of them', () => {
  expect([...allowedSites(readFileSync('src/shared/bias/sources.ts', 'utf8'))].sort()).toEqual([...ALLOWED_HOSTS].sort())
  expect(() => allowedSites('const NOTHING = []')).toThrow(/not found/)
})

it('stops a site that is not on the list, and anything like a key', () => {
  const allowed = new Set(['www.federalreserve.gov'])
  const fine = 'get("https://www.federalreserve.gov/feeds/press_all.xml"); ask("http://127.0.0.1:11434/api/chat"); schema("http://json-schema.org/draft-07/schema#")'
  expect(wrongInCode('main.js', fine, allowed)).toEqual([])
  expect(wrongInCode('main.js', fine + 'fetch("https://api.openai.com/v1"); fetch(`wss://example.net/x`); fetch("https://api.openai.com/v1/audio")', allowed)).toEqual(['main.js names api.openai.com', 'main.js names example.net'])
  expect(wrongInCode('main.js', `const key = "${'sk-' + 'made_up_'.repeat(4)}"`, allowed)).toEqual(['main.js holds something like a key'])
})

it('stops files that have no business in a package', () => {
  expect(wrongNames(['out/main/index.js', 'package.json', 'resources/icon.png', 'out/renderer/assets/keyboard.js'])).toEqual([])
  expect(wrongNames(['out/main/index.js.map', '.env', 'config/.env.local', 'made-up.pem', 'library/notes.db'])).toHaveLength(5)
})

it('looks into every folder for a program that would miss something', () => {
  const folder = mkdtempSync(join(tmpdir(), 'tn-package-'))
  try {
    mkdirSync(join(folder, 'resources', 'engine'), { recursive: true })
    writeFileSync(join(folder, 'resources', 'engine', 'readme.txt'), 'no program')
    writeFileSync(join(folder, 'resources', 'engine', 'talk.exe'), needing('VCOMP140.DLL'))
    expect(wrongPrograms(folder)).toEqual([join('resources', 'engine', 'talk.exe needs vcomp140.dll')])
    writeFileSync(join(folder, 'resources', 'engine', 'vcomp140.dll'), needing('KERNEL32.dll'))
    expect(wrongPrograms(folder)).toEqual([])
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

it('goes through a whole package, and says everything that is wrong with it at once', async () => {
  await inPackage({}, async (folder) => {
    expect(await check(folder)).toBe(`Package checked: 5 locks, 4 files, ${ALLOWED_HOSTS.length} sites, dictation whole.`)
    // On Windows the archive lists its files with backslashes, and knows them by no other name.
    expect(await check(folder, onWindows)).toBe(await check(folder))
  })
  await inPackage({ locks: '11001100', main: 'fetch("https://api.example.com/v1")', hash: 'of another archive', without: 'ggml.dll' }, async (folder) => {
    const said = await check(folder).then(String, (error: Error) => error.message)
    expect(said.split('\n- ').slice(1)).toEqual([
      'RunAsNode should be off',
      'the program does not hold the archive’s hash',
      'out/main/index.js names api.example.com',
      'dictation is missing ggml.dll'
    ])
  })
})

it('goes through the app for the Mac the same way, and stops what only Windows runs', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'tn-package-'))
  try {
    const app = join(folder, 'Trading Notes.app')
    const inside = join(folder, 'inside')
    const resources = join(app, 'Contents', 'Resources')
    const frameworks = join(app, 'Contents', 'Frameworks', 'Electron Framework.framework')
    for (const name of [join(inside, 'out', 'main'), resources, frameworks]) mkdirSync(name, { recursive: true })
    writeFileSync(join(inside, 'package.json'), '{}')
    writeFileSync(join(inside, 'out', 'main', 'index.js'), 'start()')
    const archive = join(resources, 'app.asar')
    const pack = async (): Promise<void> => {
      asar.uncacheAll()
      await asar.createPackage(inside, archive)
      writeFileSync(join(app, 'Contents', 'Info.plist'), createHash('sha256').update(asar.getRawHeader(archive).headerString).digest('hex'))
    }
    writeFileSync(join(frameworks, 'Electron Framework'), Buffer.concat([Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'), Buffer.from([1, 8]), Buffer.from('01001100')]))
    await pack()
    expect(await checkMac(app)).toMatch(/^Mac app checked: 5 locks, /)

    writeFileSync(join(inside, 'NOTES.md'), 'of the folder it was built in')
    await pack()
    writeFileSync(join(resources, 'whisper.dll'), '')
    writeFileSync(join(app, 'Contents', 'Info.plist'), 'of another archive')
    const said = await checkMac(app).then(String, (error: Error) => error.message)
    expect(said.split('\n- ').slice(1)).toEqual(['the app does not hold the archive’s hash', 'NOTES.md has no business in the app', 'Contents/Resources/whisper.dll is for Windows'])
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

interface Archives {
  listPackage(file: string): string[]
  extractFile(file: string, name: string): Buffer
  getRawHeader(file: string): { headerString: string }
}

const onWindows: Archives = {
  ...asar,
  listPackage: (file) => asar.listPackage(file).map((name) => name.split(sep).join('\\')),
  extractFile: (file, name) => {
    if (name.includes('/')) throw new Error(`"${name}" was not found in this archive`)
    return asar.extractFile(file, name.split('\\').join(sep))
  }
}

/** A made-up package as electron-builder leaves it. `locks`: its eight switches ("1" is on), in Electron's order. */
async function inPackage(
  { locks = '01001100', main = 'fetch("https://www.federalreserve.gov/")', hash, without }: { locks?: string; main?: string; hash?: string; without?: string },
  look: (folder: string) => Promise<void>
): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), 'tn-package-'))
  try {
    const [app, engine, archive] = [join(folder, 'source'), join(folder, 'resources', 'q-dictation'), join(folder, 'resources', 'app.asar')]
    for (const part of [join(app, 'out', 'main'), engine]) mkdirSync(part, { recursive: true })
    writeFileSync(join(app, 'package.json'), '{}')
    writeFileSync(join(app, 'out', 'main', 'index.js'), main)
    await asar.createPackage(app, archive)
    const files = 'whisper-cli.exe whisper.dll ggml.dll ggml-base.dll ggml-cpu-x64.dll ggml-small.en-q5_1.bin msvcp140.dll vcruntime140.dll vcruntime140_1.dll vcomp140.dll'
    for (const name of files.split(' ').filter((file) => file !== without)) writeFileSync(join(engine, name), needing('KERNEL32.dll'))
    const switches = Buffer.concat([Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'), Buffer.from([1, locks.length]), Buffer.from(locks)])
    const known = hash ?? createHash('sha256').update(asar.getRawHeader(archive).headerString).digest('hex')
    writeFileSync(join(folder, 'Trading Notes.exe'), Buffer.concat([needing('KERNEL32.dll'), switches, Buffer.from(known)]))
    await look(folder)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** A made-up 64-bit program that needs one DLL. */
function needing(name: string): Buffer {
  const bytes = Buffer.alloc(0x800)
  bytes.write('MZ')
  bytes.writeUInt32LE(0x80, 0x3c)
  bytes.writeUInt32LE(0x4550, 0x80)
  bytes.writeUInt16LE(1, 0x86)
  bytes.writeUInt16LE(0xf0, 0x94)
  bytes.writeUInt16LE(0x20b, 0x98)
  bytes.writeUInt32LE(0x3000, 0x98 + 120)
  const section = 0x98 + 0xf0
  for (const [at, value] of [[8, 0x400], [12, 0x3000], [16, 0x400], [20, 0x400]] as const) bytes.writeUInt32LE(value, section + at)
  bytes.writeUInt32LE(0x3000 + 40, 0x400 + 12)
  bytes.write(name + '\0', 0x400 + 40)
  return bytes
}
