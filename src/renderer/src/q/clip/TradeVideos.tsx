import { useEffect, useRef, useState } from 'react'
import { FileVideo, Link2, Play, Plus, Unlink, X } from 'lucide-react'
import { MAX_TRADE_VIDEOS, type TradeVideo } from '@shared/qTradeVideo'
import './videos.css'

interface Props {
  entryId: string
  readOnly?: boolean
}
const message = (error: unknown) => (error instanceof Error ? error.message : 'Could not open this video.')
const size = (bytes: number) =>
  bytes >= 2 ** 30
    ? (bytes / 2 ** 30).toFixed(1) + ' GB'
    : (bytes / 2 ** 20).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' MB'

/** Existing videos stay closed until selected. A newly linked clip opens muted. */
function ClipPlayer({ entryId, clip, readOnly }: Props & { clip: TradeVideo }) {
  const player = useRef<HTMLVideoElement>(null)
  const [url, setUrl] = useState('')
  useEffect(() => window.qVoice.onHidden(() => player.current?.pause()), [])
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    let source = ''
    const release = (url: string) => void window.qTradeVideo.release(url).catch(() => {})
    void window.qTradeVideo.play(entryId, clip.id).then(
      (token) => {
        if (!current) return release(token)
        source = token
        setUrl(token)
      },
      (reason) => {
        if (current) setError(message(reason))
      }
    )
    return () => {
      current = false
      if (source) release(source)
    }
  }, [entryId, clip.id])

  if (error)
    return (
      <div role="alert">
        {error} {readOnly ? 'Open this trade in Trades to relink it.' : 'Use Relink to choose the file again.'}
      </div>
    )
  if (!url) return <span role="status">Opening video…</span>
  return (
    <video
      ref={player}
      src={url}
      controls
      autoPlay
      muted
      playsInline
      controlsList="nodownload noremoteplayback"
      aria-label={clip.name}
      onError={() => setError('Playback stopped. Check the original file or try an H.264 MP4 or VP9 WebM.')}
    />
  )
}

/**
 * The videos linked to one trade, and what he can do with them. For the page of one trade: a page
 * that shows another one mounts anew (a `key`).
 */
export function useTradeVideos(entryId: string) {
  /** Null until they are read, and when they cannot be. */
  const [clips, setClips] = useState<TradeVideo[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [playing, play] = useState('')
  const api = window.qTradeVideo
  useEffect(() => {
    let current = true
    void api?.list(entryId).then(
      (items) => {
        if (current) setClips(items)
      },
      (reason) => {
        if (current) setError(message(reason))
      }
    )
    return () => {
      current = false
    }
  }, [entryId, api])
  const change = async (work: () => Promise<TradeVideo[]>): Promise<void> => {
    if (busy || !clips) return
    setError('')
    setBusy(true)
    try {
      setClips(await work())
    } catch (reason) {
      setError(message(reason))
    } finally {
      setBusy(false)
    }
  }
  return {
    entryId,
    clips,
    busy,
    error,
    playing,
    play,
    /** Chooses a file, in place of `clip` when one is given. */
    pick: (clip?: TradeVideo) =>
      change(async () => {
        const chosen = await api.pick(entryId, clip?.id)
        if (!chosen) return clips!
        play(chosen.id)
        return clip ? clips!.map((item) => (item.id === clip.id ? chosen : item)) : [...clips!, chosen]
      }),
    unlink: (clip: TradeVideo) =>
      change(async () => {
        await api.unlink(entryId, clip.id)
        return clips!.filter((item) => item.id !== clip.id)
      })
  }
}

/** The linked videos of a trade: nothing while it has none, unless one could not be linked or read. */
export function TradeVideos({ videos, readOnly }: { videos: ReturnType<typeof useTradeVideos>; readOnly?: boolean }) {
  const { entryId, busy, error, playing, play, pick, unlink } = videos
  const clips = videos.clips ?? []
  if (clips.length === 0 && !error) return null
  return (
    <section className="qv-links" aria-label="Linked videos" data-testid="trade-videos">
      <div className="qv-row">
        <FileVideo size={16} aria-hidden />
        <strong>{readOnly ? 'Linked videos' : 'Trade videos'}</strong>
        {!readOnly && clips.length > 0 && clips.length < MAX_TRADE_VIDEOS && (
          <button type="button" onClick={() => void pick()} disabled={busy} className="qv-add">
            <Plus size={14} /> Add video
          </button>
        )}
      </div>
      {clips.map((clip) => {
        const open = playing === clip.id
        return (
          <div className="qv-item" key={clip.id}>
            <div className="qv-row">
              <button type="button" className="qv-play" aria-expanded={open} onClick={() => play(open ? '' : clip.id)}>
                {open ? <X size={15} /> : <Play size={14} />}
                <span title={clip.name}>{clip.name}</span>
              </button>
              <small>{size(clip.bytes)}</small>
              {!readOnly && (
                <>
                  <button type="button" disabled={busy} onClick={() => void pick(clip)}>
                    <Link2 size={13} /> Relink
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void unlink(clip)}
                    title="Remove this link and keep the original file"
                  >
                    <Unlink size={13} /> Unlink
                  </button>
                </>
              )}
            </div>
            {open && <ClipPlayer clip={clip} entryId={entryId} readOnly={readOnly} />}
          </div>
        )
      })}
      {error && <div role="alert">{error}</div>}
    </section>
  )
}

/** The same beside a recording in Q: to watch, never to change. */
export function LinkedVideos({ entryId }: { entryId: string }) {
  return <TradeVideos videos={useTradeVideos(entryId)} readOnly />
}
