import { app } from 'electron'
import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { join } from 'node:path'

const model = 'ggml-small.en-q5_1.bin'
const cli = 'whisper-cli.exe'
const prompt = 'Hey Q, my futures journal. Symbols: MES, MNQ, ES, NQ, YM. Time of entry. VWAP, ICT, FVG, CVD, POC, order flow, liquidity sweep, stop loss.'
const noSpeech = 'I couldn’t hear clear speech. Move closer to the mic and try again.'
const invalid = 'Record up to 45 seconds with Q’s microphone and try again.'
const maxBytes = 44 + 45 * 16_000 * 2

/** Only this error's messages can be shown to the renderer. */
export class DictationError extends Error {}

function directory(): string {
  return join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources'), 'q-dictation')
}

export function dictationReady(): boolean {
  if (process.platform !== 'win32' || process.arch !== 'x64') return false
  try {
    const root = directory()
    return (
      statSync(join(root, model)).size === 190_098_681 &&
      [cli, 'whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu-x64.dll'].every((name) =>
        statSync(join(root, name)).isFile()
      )
    )
  } catch {
    return false
  }
}

// Accept only the renderer’s fixed PCM layout. Do not feed arbitrary files,
// extra RIFF chunks, inconsistent lengths or hostile codec settings to a decoder.
function checkedAudio(bytes: ArrayBuffer): Buffer {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < 46 || bytes.byteLength > maxBytes || bytes.byteLength % 2)
    throw new DictationError(invalid)
  const wav = Buffer.from(bytes)
  if (
    wav.toString('latin1', 0, 4) !== 'RIFF' ||
    wav.readUInt32LE(4) !== wav.length - 8 ||
    wav.toString('latin1', 8, 16) !== 'WAVEfmt ' ||
    wav.readUInt32LE(16) !== 16 ||
    wav.readUInt16LE(20) !== 1 ||
    wav.readUInt16LE(22) !== 1 ||
    wav.readUInt32LE(24) !== 16_000 ||
    wav.readUInt32LE(28) !== 32_000 ||
    wav.readUInt16LE(32) !== 2 ||
    wav.readUInt16LE(34) !== 16 ||
    wav.toString('latin1', 36, 40) !== 'data' ||
    wav.readUInt32LE(40) !== wav.length - 44
  ) throw new DictationError(invalid)

  // Reject silence, stuck samples and isolated clicks before Whisper can turn
  // them into phantom words. Require variation in at least four 20 ms windows.
  let active = 0
  for (let offset = 44; offset + 640 <= wav.length; offset += 640) {
    let low = 32767
    let high = -32768
    for (let i = offset; i < offset + 640; i += 2) {
      const sample = wav.readInt16LE(i)
      if (sample < low) low = sample
      if (sample > high) high = sample
    }
    if (high - low >= 180 && ++active === 4) return wav
  }
  throw new DictationError(noSpeech)
}

function transcript(output: string): string {
  const value = output.replace(/\s+/g, ' ').trim()
  if (
    !value || value.length > 4000 || !/[a-z0-9]/i.test(value) ||
    /^(?:\[[^\]]*\]|\([^)]*\)|(?:thank you|thanks) for watching[!.]?|please subscribe[!.]?)$/i.test(value) ||
    value.toLowerCase() === prompt.toLowerCase()
  ) throw new DictationError(noSpeech)
  return value
}

export async function transcribeLocal(bytes: ArrayBuffer): Promise<string> {
  const audio = checkedAudio(bytes)
  if (!dictationReady()) throw new DictationError('Local dictation is unavailable. Check your Windows x64 installation of Trading Notes.')
  const root = directory()
  return new Promise<string>((resolve, reject) => {
    // v1.9.2 opens stdin in binary mode on Windows. No audio file, shell,
    // remote service, caller-provided command line or transcript logs.
    // An explicit base name keeps the CLI segment callback on stdout for
    // piped input. No --output-* format is selected, so it creates no file.
    // 512 encoder steps cover 10.24s. Keep at least two seconds of padding
    // for short questions, and use Whisper’s full context on longer notes.
    const context = audio.length <= 44 + 8 * 32_000 ? ['-ac', '512'] : []
    let failedWrite = false
    const child = execFile(
      join(root, cli),
      [
        '-m', model, '-l', 'en', '-ng', ...context, '-np', '-nt', '-nf', '-bs', '1', '-bo', '1',
        '-sns', '--prompt', prompt, '-of', 'q-memory', '-f', '-'
      ],
      {
        cwd: root,
        env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR },
        encoding: 'utf8',
        timeout: 90_000,
        maxBuffer: 32 * 1024,
        windowsHide: true,
        shell: false
      },
      (err, stdout) => {
        if (err) {
          if (typeof err.code === 'number' && (err.code >>> 0) === 0xc0000135)
            // A file the engine needs is gone. The app brings all of them (scripts/q-dictation.cjs).
            return reject(new DictationError('A part of the dictation is missing. Install Trading Notes again to put it back; your notes stay.'))
          return reject(new DictationError(err.killed
            ? 'Dictation took too long. Try a shorter recording.'
            : 'Local dictation could not start. Check your installation and try again.'))
        }
        if (failedWrite) return reject(new DictationError('The recording was interrupted. Please try again.'))
        try {
          resolve(transcript(stdout))
        } catch (error) {
          reject(error)
        }
      }
    )
    // Early exits (e.g. missing runtime DLLs) close stdin. The authoritative
    // exit status comes from execFile, so do not leak EPIPE or the raw command.
    child.stdin?.on('error', () => { failedWrite = true }).end(audio)
  })
}
