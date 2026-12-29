// Web Audio resamples the microphone to the Whisper input rate. Keep only one
// bounded utterance in memory. Nothing here writes a recording or sends it out.
const RATE = 16_000
const LIMIT = 45 * RATE
const HEADER = 44

function wave(pcm: Int16Array, count: number): ArrayBuffer {
  const bytes = new ArrayBuffer(HEADER + count * 2)
  const view = new DataView(bytes)
  const label = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i))
  }
  label(0, 'RIFF')
  view.setUint32(4, bytes.byteLength - 8, true)
  label(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  label(36, 'data')
  view.setUint32(40, count * 2, true)
  for (let i = 0; i < count; i++) view.setInt16(HEADER + i * 2, pcm[i]!, true)
  return bytes
}

/** `wait`: after how many seconds without a word it ends. */
export function recordUtterance(listening: () => void, level: (value: number) => void, wait = 12) {
  let done = false
  // Nothing comes in from his other computer while he speaks (state/sync.ts).
  globalThis.document?.documentElement?.toggleAttribute('data-recording', true)
  let stream: MediaStream | undefined
  let context: AudioContext | undefined
  let processor: ScriptProcessorNode | undefined
  let timer = 0
  const pcm = new Int16Array(LIMIT)
  let count = 0
  let voice = 0
  let lastVoice = 0
  let resolve: (clip: ArrayBuffer | null) => void
  let reject: (error: Error) => void
  const result = new Promise<ArrayBuffer | null>((ok, fail) => {
    resolve = ok
    reject = fail
  })

  const release = () => stream?.getTracks().forEach((t) => t.stop())
  const finish = (discard = false, error?: Error) => {
    if (done) return
    done = true
    globalThis.document?.documentElement?.removeAttribute('data-recording')
    window.clearTimeout(timer)
    release()
    if (processor) {
      processor.onaudioprocess = null
      processor.disconnect()
    }
    void context?.close().catch(() => {})
    if (error) reject(error)
    else resolve(discard || voice < RATE * 0.12 ? null : wave(pcm, count))
  }
  const unavailable = () =>
    finish(true, new Error('Microphone unavailable. Check Windows permissions or press Win + H to dictate.'))
  async function open() {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    })
    if (done || document.hidden) {
      release()
      return finish(true)
    }
    stream.getAudioTracks().forEach((track) => track.addEventListener('ended', unavailable, { once: true }))
    context = new AudioContext({ sampleRate: RATE })
    // A mono input node also downmixes stereo USB headsets. Leave the output
    // buffer untouched (silence) to avoid playing the user's speech back.
    processor = context.createScriptProcessor(1024, 1, 1)
    processor.onaudioprocess = ({ inputBuffer }) => {
      if (done || document.hidden) return finish(true)
      const data = inputBuffer.getChannelData(0)
      const size = Math.min(data.length, LIMIT - count)
      let energy = 0
      for (let i = 0; i < size; i++) {
        const sample = Math.max(-1, Math.min(1, data[i]!))
        energy += sample * sample
        pcm[count++] = Math.round(sample * (sample < 0 ? 32768 : 32767))
      }
      const rms = Math.sqrt(energy / size)
      level(Math.min(1, 12 * rms))
      if (rms >= 0.007) {
        if (count - lastVoice > RATE * 0.4 && voice < RATE * 0.12) voice = 0
        voice += size
        lastVoice = count
      }
      const heard = voice >= RATE * 0.12
      if (count >= LIMIT || (heard ? count - lastVoice >= RATE * 1.8 : count >= RATE * wait)) finish()
    }
    context.createMediaStreamSource(stream).connect(processor)
    processor.connect(context.destination)
    timer = window.setTimeout(() => finish(), 45_000)
    await context.resume()
    if (!done) listening()
  }
  void open().catch(unavailable)
  return { result, stop: () => finish(), cancel: () => finish(true) }
}
