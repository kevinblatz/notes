/** What the packed programs need on a PC (scripts/windows-programs.cjs), on made-up programs and a made-up Visual Studio. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const { CPP_RUNTIME, compareVersions, findRuntime, importsOf, linkerOf, missingIn } = createRequire(import.meta.url)('../../scripts/windows-programs.cjs') as {
  CPP_RUNTIME: string[]
  compareVersions(a: number[], b: number[]): number
  findRuntime(folders: string[]): { version: number[]; files: Map<string, string> } | null
  importsOf(bytes: Buffer): string[] | null
  linkerOf(bytes: Buffer): number[]
  missingIn(folder: string, beside?: string[]): string[]
}

/** The least a Windows program can be: its headers, one section, and the names of the DLLs it needs. */
function program(needs: string[], wide = true): Buffer {
  const bytes = Buffer.alloc(0x400 + 0x400)
  bytes.write('MZ')
  bytes.writeUInt32LE(0x80, 0x3c)
  bytes.writeUInt32LE(0x4550, 0x80)
  bytes.writeUInt16LE(1, 0x86)
  const options = 0x98
  const size = wide ? 0xf0 : 0xe0
  bytes.writeUInt16LE(size, 0x94)
  bytes.writeUInt16LE(wide ? 0x20b : 0x10b, options)
  bytes.set([14, 51], options + 2)
  // Its one section starts at 0x3000 in memory and at 0x400 in the file.
  const section = options + size
  bytes.writeUInt32LE(0x400, section + 8)
  bytes.writeUInt32LE(0x3000, section + 12)
  bytes.writeUInt32LE(0x400, section + 16)
  bytes.writeUInt32LE(0x400, section + 20)
  if (needs.length) bytes.writeUInt32LE(0x3000, options + (wide ? 112 : 96) + 8)
  let words = 20 * (needs.length + 1)
  needs.forEach((name, i) => {
    bytes.writeUInt32LE(0x3000 + words, 0x400 + i * 20 + 12)
    bytes.write(name + '\0', 0x400 + words, 'latin1')
    words += name.length + 1
  })
  return bytes
}

let folder = ''
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'tn-programs-'))
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))
const put = (name: string, bytes: Buffer | string = ''): void => {
  mkdirSync(dirname(join(folder, name)), { recursive: true })
  writeFileSync(join(folder, name), bytes)
}

describe('what a program needs before it can start', () => {
  it('is read from the program itself, 64-bit and 32-bit', () => {
    expect(importsOf(program(['KERNEL32.dll', 'VCRUNTIME140.dll', 'whisper.dll']))).toEqual(['kernel32.dll', 'vcruntime140.dll', 'whisper.dll'])
    expect(importsOf(program(['USER32.dll'], false))).toEqual(['user32.dll'])
    expect(importsOf(program([]))).toEqual([])
    expect(linkerOf(program([]))).toEqual([14, 51])
  })
  it('is nothing for a file that is no program', () => {
    expect(importsOf(Buffer.from('made up words, long enough to hold a header if they were one: 0123456789'))).toBeNull()
    expect(importsOf(Buffer.alloc(0))).toBeNull()
  })
})

describe('a DLL that is neither packed nor part of Windows', () => {
  it('is named with the program that needs it; what lies beside it or comes with Windows is not', () => {
    put('engine.exe', program(['KERNEL32.dll', 'api-ms-win-crt-heap-l1-1-0.dll', 'Whisper.dll', 'MSVCP140.dll']))
    put('whisper.dll', program(['VCRUNTIME140.dll']))
    put('notes.txt', 'no program')
    expect(missingIn(folder)).toEqual(['engine.exe needs msvcp140.dll', 'whisper.dll needs vcruntime140.dll'])
    for (const name of CPP_RUNTIME) put(name, program(['KERNEL32.dll']))
    expect(missingIn(folder)).toEqual([])
  })
  it('may lie beside the app’s own program instead', () => {
    put('koffi.node', program(['Trading Notes.exe', 'node.dll']))
    expect(missingIn(folder, ['Trading Notes.exe'])).toEqual(['koffi.node needs node.dll'])
  })
})

describe('the C++ runtime of the machine that builds', () => {
  const runtime = (version: string, names = CPP_RUNTIME): void => {
    for (const name of names) put(join(version, 'x64', name.startsWith('vcomp') ? 'Microsoft.VC145.OpenMP' : 'Microsoft.VC145.CRT', name.toUpperCase()), version)
  }
  it('is the newest whole one, by number and not by letter', () => {
    runtime('14.9.100')
    runtime('14.51.36014')
    runtime('14.60.1', CPP_RUNTIME.slice(1))
    put(join('v145', 'readme.txt'))
    const found = findRuntime([join(folder, 'not there'), folder])!
    expect(found.version).toEqual([14, 51, 36014])
    expect([...found.files.keys()].sort()).toEqual([...CPP_RUNTIME].sort())
    expect(found.files.get('vcomp140.dll')).toBe(join(folder, '14.51.36014', 'x64', 'Microsoft.VC145.OpenMP', 'VCOMP140.DLL'))
  })
  it('is null when no Visual Studio has all of it', () => {
    runtime('14.51.36014', ['msvcp140.dll'])
    expect(findRuntime([folder])).toBeNull()
    expect(findRuntime([])).toBeNull()
  })
  it('is never older than the engine it goes with', () => {
    expect(compareVersions([14, 44, 35112], [14, 51])).toBeLessThan(0)
    expect(compareVersions([14, 51, 36014], [14, 51])).toBe(0)
    expect(compareVersions([14, 52], [14, 51])).toBeGreaterThan(0)
  })
})
