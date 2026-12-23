// What a Windows program needs before it can start, read from its own tables. Used while the app
// is packed: a DLL that is neither in the package nor part of Windows would be missing on some
// PCs, and only there (the machine that builds has all of them).
const { execFileSync } = require('node:child_process')
const { existsSync, readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')

/**
 * Microsoft's C++ runtime. The dictation engine is built against it, Windows does not bring it, and
 * it may be copied beside a program (Visual Studio's VC\\Redist folder is there for that).
 */
const CPP_RUNTIME = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'vcomp140.dll']

/** DLLs every Windows 10 and 11 has (Media Foundation is not in all). A name that is not here stops the build until somebody has looked it up. */
const PART_OF_WINDOWS = new Set(
  `advapi32 bcrypt cfgmgr32 comctl32 comdlg32 crypt32 d3d11 d3d12 dbghelp dwmapi dwrite dxgi gdi32 hid imm32
  iphlpapi kernel32 ncrypt netapi32 ntdll ole32 oleacc oleaut32 opengl32 powrprof propsys psapi
  rpcrt4 secur32 setupapi shcore shell32 shlwapi ucrtbase urlmon user32 userenv uxtheme version winhttp
  wininet winmm winspool.drv wintrust wldap32 ws2_32 wtsapi32`
    .split(/\s+/)
    .map((name) => (name.includes('.') ? name : name + '.dll'))
)

const isPartOfWindows = (name) => /^(api|ext)-ms-win-/i.test(name) || PART_OF_WINDOWS.has(name.toLowerCase())

/** The DLLs a program (.exe, .dll, .node) cannot start without, in lower case. Null when the bytes are no Windows program. */
function importsOf(bytes) {
  if (bytes.length < 64 || bytes.toString('latin1', 0, 2) !== 'MZ') return null
  const header = bytes.readUInt32LE(0x3c)
  if (header + 24 > bytes.length || bytes.readUInt32LE(header) !== 0x4550) return null
  const options = header + 24
  const sections = options + bytes.readUInt16LE(header + 20)
  const count = bytes.readUInt16LE(header + 6)
  // A 64-bit program (0x20b) keeps its list of tables 16 bytes further on than a 32-bit one.
  const tables = options + (bytes.readUInt16LE(options) === 0x20b ? 112 : 96)
  const inFile = (address) => {
    for (let i = 0; i < count; i++) {
      const section = sections + i * 40
      const start = bytes.readUInt32LE(section + 12)
      const size = Math.max(bytes.readUInt32LE(section + 8), bytes.readUInt32LE(section + 16))
      if (address >= start && address < start + size) return address - start + bytes.readUInt32LE(section + 20)
    }
    throw new Error('A table of the program points outside it.')
  }
  const table = bytes.readUInt32LE(tables + 8)
  if (table === 0) return []
  const names = []
  for (let entry = inFile(table); bytes.readUInt32LE(entry + 12) !== 0; entry += 20) {
    const name = inFile(bytes.readUInt32LE(entry + 12))
    names.push(bytes.toString('latin1', name, bytes.indexOf(0, name)).toLowerCase())
  }
  return names
}

/** The compiler's version a program was linked with, such as [14, 51]. The runtime beside it must not be older. */
function linkerOf(bytes) {
  const options = bytes.readUInt32LE(0x3c) + 24
  return [bytes[options + 2], bytes[options + 3]]
}

/**
 * Every program in a folder that needs a DLL which is neither beside it, nor beside the app's own
 * program (`beside`), nor part of Windows: lines for a person to read. Folders inside are not looked into.
 */
function missingIn(folder, beside = []) {
  const files = readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name)
  const here = new Set([...files, ...beside].map((name) => name.toLowerCase()))
  const missing = []
  for (const name of files.filter((file) => /\.(exe|dll|node)$/i.test(file))) {
    for (const needed of importsOf(readFileSync(join(folder, name))) ?? []) {
      if (!here.has(needed) && !isPartOfWindows(needed)) missing.push(`${name} needs ${needed}`)
    }
  }
  return missing
}

const versionOf = (name) => name.split('.').map(Number)
/** Below zero when version `a` ([14, 9]) is older than `b` ([14, 51]). A part one of them does not say counts as the same. */
function compareVersions(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}

/**
 * The newest whole C++ runtime for 64-bit programs in these `VC\\Redist\\MSVC` folders:
 * `{ version: [14, 51, 36014], files: Map(name -> path) }`, or null when none of them has all of it.
 */
function findRuntime(folders = redistFolders()) {
  const found = folders
    .filter((folder) => existsSync(folder))
    .flatMap((folder) => readdirSync(folder).filter((name) => /^\d+\.\d+/.test(name)).map((name) => ({ version: versionOf(name), x64: join(folder, name, 'x64') })))
    .sort((a, b) => compareVersions(b.version, a.version))
  for (const { version, x64 } of found) {
    const files = new Map()
    for (const part of existsSync(x64) ? readdirSync(x64) : []) {
      if (!/^Microsoft\.VC\d+\.(CRT|OpenMP)$/i.test(part)) continue
      for (const name of readdirSync(join(x64, part))) {
        if (CPP_RUNTIME.includes(name.toLowerCase())) files.set(name.toLowerCase(), join(x64, part, name))
      }
    }
    if (files.size === CPP_RUNTIME.length) return { version, files }
  }
  return null
}

/** Where each Visual Studio on this machine keeps the runtime it lets a program bring along. */
function redistFolders() {
  const finder = join(process.env['ProgramFiles(x86)'] ?? '', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
  if (process.platform !== 'win32' || !existsSync(finder)) return []
  return execFileSync(finder, ['-products', '*', '-property', 'installationPath', '-utf8'], { encoding: 'utf8', windowsHide: true })
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => join(line.trim(), 'VC', 'Redist', 'MSVC'))
}

module.exports = { CPP_RUNTIME, compareVersions, findRuntime, importsOf, isPartOfWindows, linkerOf, missingIn }
