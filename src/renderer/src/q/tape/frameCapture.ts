import { presentedAt, type FrameTarget } from './framePlan'

// Abort renderer work immediately even if an IPC read or JPEG encoder is
// still finishing. Late results never reach the preview grid.
function abortable<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    task.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
    if (signal.aborted) stop()
  })
}

function decode(video: HTMLVideoElement, url: string, target: FrameTarget, signal: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    const seek = (target.at - target.source!.start) / 1000
    let callback: number | undefined
    let metadata: number | undefined
    let sought = false
    const release = () => {
      if (callback !== undefined) video.cancelVideoFrameCallback(callback)
      signal.removeEventListener('abort', stop)
      video.onloadedmetadata = video.onloadeddata = video.onerror = video.onseeked = null
    }
    const fail = () => {
      release()
      reject(Error('No reliable video frame at this time.'))
    }
    const stop = () => {
      release()
      reject(signal.reason)
    }
    const check = () => {
      if (!sought || metadata === undefined || video.readyState < 2 || video.seeking) return
      const at = presentedAt(target, video.currentTime, metadata)
      if (at === undefined) return fail()
      release()
      resolve(at)
    }
    signal.throwIfAborted()
    signal.addEventListener('abort', stop, { once: true })
    video.onerror = fail
    video.onloadedmetadata = () => {
      try {
        // A fresh, paused decoder per timestamp avoids reusing an earlier
        // seek's pixels. Electron may deliver this callback before seeked.
        callback = video.requestVideoFrameCallback((_, frame) => {
          metadata = frame.mediaTime
          check()
        })
        video.currentTime = seek
      } catch {
        fail()
      }
    }
    video.onloadeddata = check
    video.onseeked = () => {
      sought = true
      check()
    }
    try {
      video.src = url
      video.load()
    } catch {
      fail()
    }
  })
}

function toImage(video: HTMLVideoElement): Promise<Blob> {
  const { videoWidth: w, videoHeight: h } = video
  if (!w || !h || w * h > 4096 * 2160) throw Error('Unexpected frame size.')
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw Error('Could not read this frame.')
  ctx.drawImage(video, 0, 0, w, h)
  // A stopped or inaccessible source can decode as a solid black surface.
  // Reject uniform images instead of offering a blank chart to save.
  let min = 765,
    max = 0
  for (const y of [0.25, 0.5, 0.75]) {
    const line = ctx.getImageData(0, Math.floor(y * h), w, 1).data
    for (let x = 0; x < line.length; x += 4) {
      const sum = line[x]! + line[x + 1]! + line[x + 2]!
      min = Math.min(min, sum)
      max = Math.max(max, sum)
    }
  }
  if (max - min < 12) throw Error('Blank frame.')
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        canvas.width = canvas.height = 0
        if (blob?.size && blob.type === 'image/jpeg') resolve(blob)
        else reject(Error('Could not prepare a JPEG.'))
      },
      'image/jpeg',
      0.94
    )
  })
}

/** A local read of a single registered, closed file. Never starts recording. */
export async function extractFrame(target: FrameTarget, signal: AbortSignal) {
  const { source, at, role } = target
  if (!source || source.recovered || source.start > at || source.end <= at || source.bytes <= 0)
    throw Error('No recording at this time.')
  signal.throwIfAborted()
  const limit = AbortSignal.any([signal, AbortSignal.timeout(9000)])
  const bytes = await abortable(window.qReplay.read(source.id), limit)
  limit.throwIfAborted()
  if (bytes.byteLength !== source.bytes) throw Error('Recording changed.')
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.disableRemotePlayback = true
  const url = URL.createObjectURL(new Blob([bytes], { type: source.mime }))
  try {
    const observed = await decode(video, url, target, limit)
    limit.throwIfAborted()
    const blob = await abortable(toImage(video), limit)
    limit.throwIfAborted()
    return {
      role,
      at,
      observed,
      file: new File([blob], 'q-replay-' + role + '-' + at + '.jpg', { type: 'image/jpeg', lastModified: at })
    }
  } finally {
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
