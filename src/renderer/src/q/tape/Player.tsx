import { useEffect, useRef, useState } from 'react'
import { FastForward, Rewind, Pause, Play, Maximize2, BookmarkPlus } from 'lucide-react'
import { clock, duration, findPiece, markReceipt, type Clip } from './timeline'
import { withProblem } from './controller'
import { writeMoment } from '../research/moments'
import { receiptOf } from '../research/decisions'

type Seek = { at: number; play: boolean }
export function Player({ clip, zone, at: initial }: { clip: Clip; zone: string; at?: number }) {
  const first = clip.pieces[0]?.start ?? clip.start
  const focus = initial ?? (clip.basis === 'bookmark' ? clip.marks[0]?.at : undefined)
  const begin = focus !== undefined && focus >= clip.start && focus < clip.end ? focus : first
  const [requested, setRequested] = useState<Seek>({ at: begin, play: false })
  const [at, setAt] = useState(begin)
  const [speed, setSpeed] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [loading, load] = useState(true)
  const [issue, setIssue] = useState('')
  const [draft, setDraft] = useState<{ at: number; text: string }>()
  const [saved, report] = useState('')
  const [drag, setDrag] = useState<number>()
  const current = useRef<HTMLVideoElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const index = findPiece(clip.pieces, requested.at)
  const piece = clip.pieces[index]
  const autoplay = useRef(false)
  const rate = useRef(1)
  const span = clip.end - clip.start
  const pct = (t: number) => (100 * (t - clip.start)) / span + '%'
  function jump(target: number, play = false) {
    const at = Math.max(clip.start, Math.min(clip.end - 1, Math.round(target)))
    const v = current.current
    setAt(at)
    setIssue('')
    if (v && piece && piece.start <= at && at < piece.end && !issue && v.readyState >= 1) {
      if (!play) v.pause()
      v.currentTime = (at - piece.segment.start) / 1000
      if (play) void v.play().catch(() => setIssue('Press play to resume.'))
      return
    }
    setRequested({ at, play })
  }
  useEffect(() => {
    const v = current.current
    if (!v || !piece) return
    let disposed = false
    let url = ''
    load(true)
    setPlaying(false)
    setIssue('')
    autoplay.current = requested.play
    const playAtStart = () => {
      if (disposed) return
      v.currentTime = (requested.at - piece.segment.start) / 1000
      v.playbackRate = rate.current
      if (autoplay.current)
        void v.play().catch(() => {
          if (!disposed) setIssue('Press play to resume.')
        })
    }
    const ready = () => load(false)
    const error = () => {
      if (!disposed) {
        load(false)
        setIssue('This segment could not be decoded. Try the next one.')
      }
    }
    v.addEventListener('loadedmetadata', playAtStart)
    v.addEventListener('loadeddata', ready)
    v.addEventListener('error', error)
    window.qReplay
      .read(piece.segment.id)
      .then((bytes) => {
        if (disposed) return
        url = URL.createObjectURL(new Blob([bytes], { type: piece.segment.mime }))
        v.src = url
        v.load()
      })
      .catch((err) => {
        if (!disposed) {
          setIssue(withProblem(err))
          load(false)
        }
      })
    return () => {
      disposed = true
      v.removeEventListener('loadedmetadata', playAtStart)
      v.removeEventListener('loadeddata', ready)
      v.removeEventListener('error', error)
      v.pause()
      v.removeAttribute('src')
      v.load()
      if (url) URL.revokeObjectURL(url)
    }
  }, [requested, piece?.segment.id, piece?.segment.start, piece?.segment.mime])

  function next(auto: boolean) {
    if (!piece) return
    const following = clip.pieces[index + 1]
    current.current?.pause()
    if (following && following.start - piece.end <= 500) {
      jump(following.start, auto)
    } else if (piece.end < clip.end) {
      jump(piece.end)
    } else {
      setAt(piece.end)
      setPlaying(false)
    }
  }
  function toggle() {
    const currentVideo = current.current
    if (!currentVideo || !piece) return
    if (currentVideo.paused) {
      if (at >= clip.end - 1 || (currentVideo.ended && index === clip.pieces.length - 1)) jump(first, true)
      else void currentVideo.play().catch((e) => setIssue(withProblem(e)))
    } else currentVideo.pause()
  }
  const nextPiece = clip.pieces.find((p) => p.start > at)
  const marks = [
    ...(clip.entryAt !== undefined ? [{ at: clip.entryAt, label: 'Entry' }] : []),
    ...(clip.exitAt !== undefined ? [{ at: clip.exitAt, label: 'Exit' }] : []),
    ...clip.marks.map((m) => ({
      at: m.at,
      label: m.kind[0]!.toUpperCase() + m.kind.slice(1),
      text: m.text,
      receipt: markReceipt(m)
    }))
  ].sort((a, b) => a.at - b.at)
  const gaps = clip.gaps.filter((g) => g.end - g.start > 500)
  const missing = gaps.reduce((sum, g) => sum + g.end - g.start, 0)
  const shortGaps = clip.gaps.reduce((sum, g) => sum + g.end - g.start, 0) - missing
  async function bookmark() {
    if (!draft?.text.trim()) return
    try {
      // `at` is the video moment; writeMoment stamps when he wrote it. Written later, it reads as hindsight.
      const saved = await writeMoment({
        kind: 'note',
        text: draft.text.trim(),
        at: draft.at,
        ...(clip.entry ? { entryId: clip.entry.id } : {})
      })
      setDraft(undefined)
      report(
        'Saved for ' +
          clock(draft.at, zone) +
          (receiptOf(saved) === 'hindsight' ? ' · written after that moment, so Q marks it hindsight' : '')
      )
    } catch (e) {
      report(withProblem(e))
    }
  }
  return (
    <div className="qt-player">
      <div className="qt-stage" ref={stage}>
        <div className="qt-film">
          {piece && (
            <video
              aria-label="Recorded TradingView window"
              muted
              playsInline
              ref={current}
              onClick={toggle}
              onTimeUpdate={(e) => {
                const now = piece.segment.start + Math.round(e.currentTarget.currentTime * 1000)
                if (now >= piece.end && !e.currentTarget.paused) next(true)
                else setAt(Math.min(now, piece.end))
              }}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => next(true)}
            />
          )}
          {(!piece || issue || loading) && (
            <div className="qt-video-note">
              {!piece ? 'No recording at ' + clock(at, zone) : issue || 'Opening video…'}
              {(!piece || issue) && nextPiece && (
                <button className="qt-action" onClick={() => jump(nextPiece.start, true)}>
                  Continue at {clock(nextPiece.start, zone)}
                </button>
              )}
              {issue && piece && (
                <button className="qt-action" onClick={() => setRequested({ at: piece.start, play: false })}>
                  Retry segment
                </button>
              )}
              {!piece && !nextPiece && (
                <button className="qt-action" onClick={() => jump(first)}>
                  Go to first frame
                </button>
              )}
            </div>
          )}
        </div>
        <div className="qt-controls">
          <div className="qt-track">
            <div className="qt-progress" style={{ width: pct(drag ?? at) }} />
            {gaps.map((g) => (
              <span
                className="qt-gap"
                key={g.start}
                style={{ left: pct(g.start), width: ((g.end - g.start) / span) * 100 + '%' }}
              />
            ))}
            {marks.map((m, i) => (
              <i key={i} style={{ left: pct(m.at) }} title={'text' in m && m.receipt ? m.label + ' · ' + m.receipt : m.label} />
            ))}
            <input
              aria-label="Recording position"
              aria-valuetext={clock(drag ?? at, zone)}
              type="range"
              min={clip.start}
              max={clip.end - 1}
              step={1}
              value={Math.round(drag ?? at)}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                current.current?.pause()
              }}
              onChange={(e) => {
                const value = Number(e.currentTarget.value)
                if (e.currentTarget.matches(':active')) setDrag(value)
                else jump(value)
              }}
              onPointerUp={(e) => {
                const value = Number(e.currentTarget.value)
                setDrag(undefined)
                jump(value)
              }}
              onPointerCancel={() => setDrag(undefined)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault()
                  jump(at + (e.key === 'ArrowRight' ? 1000 : -1000))
                }
              }}
            />
          </div>
          <div className="qt-row">
            <button aria-label="Back ten seconds" onClick={() => jump(at - 10000, playing)}>
              <Rewind size={15} />
            </button>
            <button aria-label={playing ? 'Pause video' : 'Play video'} disabled={!piece || loading || !!issue} onClick={toggle}>
              {playing ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <button aria-label="Forward ten seconds" onClick={() => jump(at + 10000, playing)}>
              <FastForward size={15} />
            </button>
            <time>{clock(drag ?? at, zone)}</time>
            <div className="qt-space" />
            <select
              aria-label="Playback speed"
              value={speed}
              onChange={(e) => {
                const next = Number(e.target.value)
                setSpeed(next)
                rate.current = next
                if (current.current) current.current.playbackRate = next
              }}
            >
              {[0.5, 1, 1.5, 2, 4].map((x) => (
                <option key={x} value={x}>
                  {x}×
                </option>
              ))}
            </select>
            <button
              aria-label="Bookmark frame"
              disabled={!piece || loading || !!issue}
              onClick={() => {
                const video = current.current
                if (!video || !piece) return
                video.pause()
                report('')
                const frame = piece.segment.start + Math.round(video.currentTime * 1000)
                setDraft({ at: Math.max(piece.start, Math.min(frame, piece.end - 1)), text: '' })
              }}
            >
              <BookmarkPlus size={16} />
            </button>
            <button
              aria-label="Toggle full screen"
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen()
                else
                  void stage.current
                    ?.requestFullscreen()
                    .catch(() => setIssue('Full screen unavailable. Maximize Trading Notes to enlarge the chart.'))
              }}
            >
              <Maximize2 size={16} />
            </button>
          </div>
          {draft && (
            <form
              className="qt-row"
              onSubmit={(e) => {
                e.preventDefault()
                void bookmark()
              }}
            >
              <input
                aria-label="Bookmark note"
                placeholder={'Add a note at ' + clock(draft.at, zone)}
                maxLength={500}
                autoFocus
                value={draft.text}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              />
              <button type="submit" disabled={!draft.text.trim()}>
                Save
              </button>
              <button type="button" onClick={() => setDraft(undefined)}>
                Cancel
              </button>
            </form>
          )}
          {saved && <small role="status">{saved}</small>}
        </div>
      </div>
      <div className="qt-description">
        {duration(span)} window · {zone.replaceAll('_', ' ')} · From the selected window, silent
      </div>
      {shortGaps > 0 && (
        <small>
          {shortGaps < 1000 ? shortGaps + ' ms' : (shortGaps / 1000).toFixed(2) + ' s'} total between files in gaps of at most
          half a second.
        </small>
      )}
      {missing > 0 && (
        <details className="qt-warning qt-gaps">
          <summary>
            {duration(missing)} missing across {gaps.length} gap{gaps.length === 1 ? '' : 's'}. Stripes mark unavailable footage.
          </summary>
          <p>
            Q can only replay saved video. Starting late, stopping early or interrupting the recorder can leave gaps. A trade
            export supplies times only.
          </p>
          <ul>
            {gaps.map((gap) => (
              <li key={gap.start}>
                <time>
                  {clock(gap.start, zone)}–{clock(gap.end, zone)}
                </time>
                {gap.end < clip.end && (
                  <button className="qt-link" onClick={() => jump(gap.end)}>
                    Jump past gap
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {clip.pieces.some((p) => p.segment.recovered) && (
        <p className="qt-warning">Includes an interrupted recording. Its final frames may be missing.</p>
      )}
      {marks.length > 0 && (
        <div className="qt-marks">
          {marks.map((m, i) => {
            const found = findPiece(clip.pieces, m.at) >= 0
            return (
              <button key={i} onClick={() => jump(m.at)} aria-label={m.label + ' at ' + clock(m.at, zone)} data-present={found}>
                <time>{clock(m.at, zone)}</time>
                <span>
                  <b>{m.label}</b>
                  {!found ? ' · No footage' : ''}
                  {'text' in m && <small>{String(m.text)}</small>}
                  {'receipt' in m && m.receipt && <small>{m.receipt}</small>}
                </span>
                <Play size={14} />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
