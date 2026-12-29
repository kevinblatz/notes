// Build-time only. Ship this directory as extraResources outside app.asar.
// Source digests from the GitHub release asset and Hugging Face LFS metadata.
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { createReadStream, createWriteStream } = require('node:fs')
const { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { pipeline } = require('node:stream/promises')
const yauzl = require('yauzl')
const { CPP_RUNTIME, compareVersions, findRuntime, linkerOf, missingIn } = require('./windows-programs.cjs')

const out = join(__dirname, '..', 'resources', 'q-dictation')
const cli = {
  name: 'whisper-bin-x64.zip',
  url: 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.2/whisper-bin-x64.zip',
  sha256: '49dcc16de826f20bd53d44f947a1ae49dfa81f86cad67a64d80820cb192d674a'
}
const model = {
  name: 'ggml-small.en-q5_1.bin',
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small.en-q5_1.bin',
  sha256: 'bfdff4894dcb76bbf647d56263ea2a96645423f1669176f4844a1bf8e478ad30'
}

const notices = `${CPP_RUNTIME.join(', ')}
Microsoft Visual C++ runtime, (c) Microsoft Corporation. Unchanged files that Microsoft's Visual
Studio license allows to be passed on with a program built with them.

whisper.cpp v1.9.2 and ggml, Windows x64 CPU build
Copyright (c) 2023-2026 The ggml authors
${cli.url}
SHA-256 ${cli.sha256}

Whisper small.en weights, GGML quantization by the whisper.cpp project
Copyright (c) 2022 OpenAI
https://github.com/openai/whisper
${model.url}
SHA-256 ${model.sha256}

The following MIT License applies to whisper.cpp with ggml and to the Whisper weights.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`

async function verified(path, expected) {
  const hash = createHash('sha256')
  try {
    for await (const chunk of createReadStream(path)) hash.update(chunk)
  } catch (err) {
    if (err.code === 'ENOENT') return false
    throw err
  }
  return hash.digest('hex') === expected
}

async function download(dir, asset) {
  const file = join(dir, asset.name)
  console.info('Fetching', asset.name)
  // curl is included on current Windows and CI runners. Ignore personal curlrc.
  execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl', [
    '-q', '--fail', '--silent', '--show-error', '--location', '--proto', '=https', '--proto-redir', '=https',
    '--retry', '2', '--connect-timeout', '25', '--max-time', '900', '--output', file, asset.url
  ], { windowsHide: true, stdio: 'inherit' })
  if (!await verified(file, asset.sha256)) throw new Error('SHA-256 mismatch for ' + asset.name)
  return file
}

// The engine is built against Microsoft's C++ runtime, and Windows does not bring it: on a PC
// without it, dictation did not start at all. Its four files go beside the engine, from the
// Visual Studio of the machine that builds.
async function addRuntime(dir) {
  const runtime = findRuntime()
  if (!runtime) {
    const why = 'No Visual Studio with the C++ runtime (VC\\Redist) was found on this machine.'
    if (process.env.CI) throw new Error(why)
    console.warn(why, 'Dictation works on this PC only if the runtime is installed on it.')
    return
  }
  const engine = linkerOf(await readFile(join(dir, 'whisper.dll')))
  if (compareVersions(runtime.version, engine) < 0) {
    throw new Error(`The C++ runtime on this machine (${runtime.version.join('.')}) is older than the one the engine was built with (${engine.join('.')}).`)
  }
  for (const [name, path] of runtime.files) await copyFile(path, join(dir, name))
  const missing = missingIn(dir)
  if (missing.length) throw new Error('Dictation would not start on every PC:\n- ' + missing.join('\n- '))
  console.info('C++ runtime', runtime.version.join('.'), 'goes with the engine')
}

// Exercise the real DLLs, model and binary pipes during a native Windows CI
// build. This public upstream fixture stays in temporary storage.
async function checkWindows(dir, tmp) {
  const sample = await download(tmp, {
    name: 'jfk.wav',
    url: 'https://raw.githubusercontent.com/ggml-org/whisper.cpp/v1.9.2/samples/jfk.wav',
    sha256: '59dfb9a4acb36fe2a2affc14bacbee2920ff435cb13cc314a08c13f66ba7860e'
  })
  const transcript = execFileSync(join(dir, 'whisper-cli.exe'), [
    '-m', model.name, '-l', 'en', '-ng', '-np', '-nt', '-nf', '-bs', '1', '-bo', '1', '-sns', '-of', 'q-memory', '-f', '-'
  ], {
    cwd: dir,
    env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR },
    input: await readFile(sample),
    encoding: 'utf8',
    timeout: 90_000,
    maxBuffer: 32 * 1024,
    windowsHide: true
  })
  if (!/your country can do for you/i.test(transcript)) throw new Error('Whisper failed the local English speech test')
  console.info('Windows local transcription passed')
}

async function stage() {
  const tmp = await mkdtemp(join(tmpdir(), 'q-weights-'))
  const stageDir = join(tmp, 'staged')
  try {
    await mkdir(stageDir)
    const cached = join(out, model.name)
    const source = await verified(cached, model.sha256) ? cached : await download(tmp, model)
    await copyFile(source, join(stageDir, model.name))
    const zip = await yauzl.openPromise(await download(tmp, cli))
    const required = new Set(['whisper-cli.exe', 'whisper.dll', 'ggml-base.dll', 'ggml.dll', 'ggml-cpu-x64.dll'])
    for await (const entry of zip.eachEntry()) {
      const match = /^Release\/(whisper-cli\.exe|whisper\.dll|ggml(?:-base|-cpu-[a-z0-9]+)?\.dll)$/.exec(entry.fileName)
      if (!match) continue
      const name = match[1]
      await pipeline(await zip.openReadStreamPromise(entry), createWriteStream(join(stageDir, name), { flags: 'wx' }))
      required.delete(name)
    }
    if (required.size) throw new Error('Missing Whisper binaries: ' + [...required].join(', '))
    await addRuntime(stageDir)
    await writeFile(join(stageDir, 'THIRD-PARTY-NOTICES.txt'), notices)
    if (process.platform === 'win32' && process.env.CI) await checkWindows(stageDir, tmp)
    await mkdir(out, { recursive: true })
    const assets = await readdir(stageDir)
    // ggml loads CPU plugins by filename. Do not ship old or unknown DLLs.
    for (const existing of await readdir(out, { withFileTypes: true })) {
      if (!existing.isFile() || !(assets.includes(existing.name) || CPP_RUNTIME.includes(existing.name))) {
        throw new Error('Unexpected file in q-dictation: ' + existing.name)
      }
    }
    for (const name of assets) {
      const dest = join(out, name)
      const path = join(stageDir, name)
      try {
        await rename(path, dest)
      } catch (err) {
        if (err.code !== 'EXDEV') throw err
        await copyFile(path, dest)
      }
    }
    console.info('Local Q dictation ready in', out)
  } finally {
    await rm(tmp, { recursive: true, force: true, maxRetries: 3 })
  }
}

stage().catch((err) => {
  console.error(err.message)
  process.exitCode = 1
})
