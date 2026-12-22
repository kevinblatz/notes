/** The check of the packed app (scripts/check-package.cjs): what it lets through and what it stops. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ALLOWED_HOSTS } from '@shared/bias/sources'

const { allowedSites, wrongInCode, wrongNames, wrongPrograms } = createRequire(import.meta.url)('../../scripts/check-package.cjs') as {
  allowedSites(source: string): Set<string>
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
