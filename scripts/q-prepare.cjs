// Stage both local tools outside app.asar. Never ship an incomplete Windows kit.
const { execFileSync } = require('node:child_process')
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')

if (process.platform === 'win32' || process.env.Q_PACKAGE_WINDOWS === '1') {
  const cwd = join(__dirname, '..', 'tools', 'q-local')
  const out = join(__dirname, '..', 'resources', 'q-local')
  mkdirSync(out, { recursive: true })
  const options = { cwd, stdio: 'inherit', windowsHide: true }
  execFileSync('go', ['test', './...'], options)
  execFileSync('go', ['build', '-trimpath', '-ldflags', '-s -w', '-o', join(out, 'Q-Local-Setup.exe'), '.'], {
    ...options,
    env: { ...process.env, GOARCH: 'amd64', GOOS: 'windows', CGO_ENABLED: '0' }
  })
  execFileSync(process.execPath, [join(__dirname, 'q-dictation.cjs')], options)
}
