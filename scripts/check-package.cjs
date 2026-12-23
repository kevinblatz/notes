// What he installs, checked as it stands on disk, before it is offered to anyone: its locks are
// on, nothing in the main process names a site that is not on the app's own list, no key or map
// slipped in, and every program in it finds what it needs on any PC. Run after electron-builder:
//   node scripts/check-package.cjs release/win-unpacked
// and for the Mac, one after the other:
//   node scripts/check-package.cjs "release/mac-arm64/Trading Notes.app" "release/mac/Trading Notes.app"
const { createHash } = require('node:crypto')
const { existsSync, readFileSync, readdirSync } = require('node:fs')
const { join, relative } = require('node:path')
const { CPP_RUNTIME, missingIn } = require('./windows-programs.cjs')

const root = join(__dirname, '..')
const LOCKS = {
  RunAsNode: false,
  EnableNodeOptionsEnvironmentVariable: false,
  EnableNodeCliInspectArguments: false,
  EnableEmbeddedAsarIntegrityValidation: true,
  OnlyLoadAppFromAsar: true
}
const ON = 0x31
/** Names of formats, not places anything is sent. */
const NOT_ASKED = new Set(['json-schema.org', 'www.w3.org'])
/** This PC only: Ollama and the local voice. */
const LOCAL = new Set(['127.0.0.1'])
const ENGINE = ['whisper-cli.exe', 'whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu-x64.dll', 'ggml-small.en-q5_1.bin', ...CPP_RUNTIME]

/** The sites the app may ask, read from the source: ALLOWED_HOSTS in src/shared/bias/sources.ts. */
function allowedSites(source) {
  const list = /ALLOWED_HOSTS[^=]*=\s*\[([\s\S]*?)\]/.exec(source)
  if (!list) throw new Error('The list of sites was not found in sources.ts.')
  return new Set([...list[1].replace(/\/\/.*$/gm, '').matchAll(/'([^']+)'/g)].map((found) => found[1]))
}

/** What is wrong with one script of the main process or the bridge: a site not on the list, or something like a key. */
function wrongInCode(name, code, allowed) {
  const wrong = new Set()
  for (const [, host] of code.matchAll(/\b(?:https?|wss?):\/\/([a-z0-9.-]+\.[a-z0-9]+)/gi)) {
    if (!allowed.has(host) && !NOT_ASKED.has(host) && !LOCAL.has(host)) wrong.add(`${name} names ${host}`)
  }
  if (/\bsk-[A-Za-z0-9_-]{20,}|\bAKIA[0-9A-Z]{16}|\bgh[pos]_[A-Za-z0-9]{30,}/.test(code)) wrong.add(`${name} holds something like a key`)
  return [...wrong]
}

/** Files that have no business in a package. */
const wrongNames = (files) => files.filter((name) => /\.map$|(^|\/)\.env|\.(pem|key|pfx|db|tnbackup)$/i.test(name)).map((name) => `${name} should not be in the package`)

const foldersIn = (folder) => [folder, ...readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).flatMap((entry) => foldersIn(join(folder, entry.name)))]

/** Each program in the package that would not start on a PC without something the package does not bring. */
function wrongPrograms(folder) {
  const beside = readdirSync(folder)
  return foldersIn(folder).flatMap((inner) => missingIn(inner, beside).map((line) => join(relative(folder, inner), line)))
}

/** Which locks are not as they should be. */
async function wrongLocks(program) {
  const { FuseV1Options, getCurrentFuseWire } = require('@electron/fuses')
  const wire = await getCurrentFuseWire(program)
  return Object.entries(LOCKS).flatMap(([name, on]) => ((wire[FuseV1Options[name]] === ON) !== on ? [`${name} should be ${on ? 'on' : 'off'}`] : []))
}

/** What is wrong with the app's own archive: its files, and what its scripts name. */
function wrongInArchive(archive, asar, allowed) {
  // The archive gives a file out only by the name it has there: with backslashes on Windows.
  const inArchive = new Map(asar.listPackage(archive).map((name) => [name.slice(1).replace(/\\/g, '/'), name.slice(1)]))
  const files = [...inArchive.keys()]
  const wrong = wrongNames(files)
  const scripts = files.filter((file) => /^out\/(main|preload)\/.*\.js$/.test(file))
  if (!scripts.includes('out/main/index.js')) wrong.push('the main process is not in the package')
  for (const name of scripts) wrong.push(...wrongInCode(name, asar.extractFile(archive, inArchive.get(name)).toString('utf8'), allowed))
  return { files, wrong }
}

const hashOf = (archive, asar) => createHash('sha256').update(asar.getRawHeader(archive).headerString).digest('hex')
const ourSites = () => allowedSites(readFileSync(join(root, 'src/shared/bias/sources.ts'), 'utf8'))
const say = (wrong) => new Error('The package is not as it should be:\n- ' + [...new Set(wrong)].join('\n- '))

/** The app for the Mac: the same locks and the same archive, and nothing in it that only Windows runs. */
async function checkMac(app, asar = require('@electron/asar')) {
  const archive = join(app, 'Contents', 'Resources', 'app.asar')
  const info = join(app, 'Contents', 'Info.plist')
  if (!existsSync(archive) || !existsSync(info)) throw new Error('No Mac app in ' + app)
  const allowed = ourSites()
  const { files, wrong: inside } = wrongInArchive(archive, asar, allowed)
  const wrong = [...(await wrongLocks(app)), ...(readFileSync(info, 'utf8').includes(hashOf(archive, asar)) ? [] : ['the app does not hold the archive’s hash']), ...inside]
  for (const file of files) if (!/^(out|resources|node_modules)(\/|$)|^package\.json$/.test(file)) wrong.push(`${file} has no business in the app`)
  const all = [...files, ...readdirSync(app, { recursive: true }).map((name) => String(name).replace(/\\/g, '/'))]
  for (const name of all) if (/\.(exe|dll)$|ggml-|node_modules\/(koffi|@koromix)/i.test(name)) wrong.push(`${name} is for Windows`)
  if (wrong.length > 0) throw say(wrong)
  return `Mac app checked: ${Object.keys(LOCKS).length} locks, ${files.length} files, ${allowed.size} sites, nothing of Windows.`
}

async function check(folder, asar = require('@electron/asar')) {
  const exe = join(folder, 'Trading Notes.exe')
  const archive = join(folder, 'resources', 'app.asar')
  if (!existsSync(exe) || !existsSync(archive)) throw new Error('No unpacked app in ' + folder)
  const wrong = []

  wrong.push(...(await wrongLocks(exe)))
  if (!readFileSync(exe).includes(hashOf(archive, asar))) wrong.push('the program does not hold the archive’s hash')

  const allowed = ourSites()
  const { files, wrong: inside } = wrongInArchive(archive, asar, allowed)
  wrong.push(...inside)

  for (const name of ENGINE) if (!existsSync(join(folder, 'resources', 'q-dictation', name))) wrong.push(`dictation is missing ${name}`)
  wrong.push(...wrongPrograms(folder))

  if (wrong.length > 0) throw say(wrong)
  return `Package checked: ${Object.keys(LOCKS).length} locks, ${files.length} files, ${allowed.size} sites, dictation whole.`
}

module.exports = { allowedSites, check, checkMac, wrongInCode, wrongNames, wrongPrograms }

if (require.main === module) {
  const given = process.argv.slice(2)
  const apps = given.length > 0 ? given : [join(root, 'release', 'win-unpacked')]
  Promise.all(apps.map((folder) => (folder.endsWith('.app') ? checkMac(folder) : check(folder)))).then(
    (lines) => console.log(lines.join('\n')),
    (error) => {
      console.error(error.message)
      process.exitCode = 1
    }
  )
}
