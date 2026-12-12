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

function VideoLinks({ entryId, readOnly }: Props) {
  const [clips, setClips] = useState<TradeVideo[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [playing, setPlaying] = useState('')
  const api = window.qTradeVideo
  useEffect(() => {
    if (!api) return
    let current = true
    void api
      .list(entryId)
      .then(
        (items) => {
          if (current) setClips(items)
        },
        (reason) => {
          if (current) setError(message(reason))
        }
      )
      .finally(() => {
        if (current) setBusy(false)
      })
    return () => {
      current = false
    }
  }, [entryId, api])
  async function update(action: 'pick' | 'unlink', clip?: TradeVideo) {
    if (busy || readOnly) return
    setError('')
    setBusy(true)
    try {
      if (action === 'unlink' && clip) {
        await api.unlink(entryId, clip.id)
        setClips((items) => items.filter((item) => item.id !== clip.id))
        if (playing === clip.id) setPlaying('')
      } else {
        const chosen = await api.pick(entryId, clip?.id)
        if (!chosen) return
        setClips((items) => (clip ? items.map((item) => (item.id === clip.id ? chosen : item)) : [...items, chosen]))
        setPlaying(chosen.id)
      }
    } catch (reason) {
      setError(message(reason))
    } finally {
      setBusy(false)
    }
  }

  if (!api || (readOnly && clips.length === 0 && !error)) return null
  return (
    <section className="qv-links" aria-label="Linked videos" data-testid="trade-videos">
      <div className="qv-row">
        <FileVideo size={16} aria-hidden />
        <strong>{readOnly ? 'Linked videos' : 'Trade videos'}</strong>
        {!readOnly && clips.length < MAX_TRADE_VIDEOS && (
          <button type="button" onClick={() => void update('pick')} disabled={busy} className="qv-add">
            <Plus size={14} /> Add video
          </button>
        )}
      </div>
      {!readOnly && (
        <small>
          Link an MP4, MOV, M4V, MKV or WebM on this computer. Keep the original in place. Links stay out of backups.
          Playback depends on the codec.
        </small>
      )}
      {clips.map((clip) => {
        const open = playing === clip.id
        return (
          <div className="qv-item" key={clip.id}>
            <div className="qv-row">
              <button type="button" className="qv-play" aria-expanded={open} onClick={() => setPlaying(open ? '' : clip.id)}>
                {open ? <X size={15} /> : <Play size={14} />}
                <span title={clip.name}>{clip.name}</span>
              </button>
              <small>{size(clip.bytes)}</small>
              {!readOnly && (
                <>
                  <button type="button" disabled={busy} onClick={() => void update('pick', clip)}>
                    <Link2 size={13} /> Relink
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void update('unlink', clip)}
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

export function TradeVideos(props: Props) {
  return <VideoLinks key={props.entryId} {...props} />
}
