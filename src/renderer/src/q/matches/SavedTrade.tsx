import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { ctClockLabel } from '@shared/bias/clock'
import { pictureUrl } from './imageCache'
import { intervalLabel } from './context'
import { keyOf, type Picture, type Setup } from './model'
import { hasEvidence, type Reference } from './references'

function Thumbnail({ pic }: { pic: Picture }) {
  const [url, set] = useState<string>()
  useEffect(() => {
    let live = true
    void pictureUrl(pic)
      .then((src) => {
        if (live) set(src ?? '')
      })
      .catch(() => {
        if (live) set('')
      })
    return () => {
      live = false
    }
  }, [pic])
  return url ? <img src={url} alt="" onError={() => set('')} /> : <span>{url === undefined ? '…' : 'Missing'}</span>
}

interface Props {
  list: Reference[]
  current?: { ref: Reference; setup: Setup | null }
  requested?: string
  /** The trade asked for is there, but has no entry time to look back from. */
  untimed: boolean
  choose: (id: string) => void
  favorites: boolean
  toggleFavorites: () => void
  pics: Picture[]
  selected?: string
  select: (id: string) => void
  onOpen: (id: string) => void
  openTrades: () => void
  onData: () => void
  interval?: number
}

export function SavedTrade({
  list,
  current,
  requested,
  untimed,
  choose,
  favorites,
  toggleFavorites,
  pics,
  selected,
  select,
  onOpen,
  openTrades,
  onData,
  interval
}: Props) {
  const { ref, setup } = current ?? {}
  const noted = pics.filter((pic) => pic.noteAt !== undefined).length
  const captured = pics.filter((pic) => pic.kind === 'voice').length
  const before = pics.length - noted - captured
  const summary = [
    setup?.session,
    before ? before + ' Before ' + (before === 1 ? 'picture' : 'pictures') : '',
    noted ? noted + (noted === 1 ? ' chart' : ' charts') + ' from your notes' : '',
    captured ? captured + ' linked ' + (captured === 1 ? 'capture' : 'captures') : '',
    setup?.geometry && interval ? '24 × ' + intervalLabel(interval) + ' bars' : '',
    ...(setup?.tags ?? [])
  ].filter(Boolean)
  const invalid = !!requested && !ref
  return (
    <>
      {list.length > 0 && (
        <div className="qm-trade-select">
          <select aria-label="Reference trade" value={ref?.entry.id ?? ''} onChange={(e) => choose(e.target.value)}>
            {!ref && (
              <option value="" disabled>
                Choose a saved trade
              </option>
            )}
            {list
              .filter((item) => !favorites || item.starred)
              .map((item) => (
                <option key={item.entry.id} value={item.entry.id}>
                  {item.title}
                </option>
              ))}
          </select>
          {list.some((item) => item.starred) && (
            <button type="button" className="qm-link" aria-pressed={favorites} onClick={toggleFavorites}>
              ★ Favorites
            </button>
          )}
          {ref && (
            <button type="button" className="qm-link" onClick={() => onOpen(ref.entry.id)}>
              Open trade <ArrowUpRight size={15} />
            </button>
          )}
        </div>
      )}
      {ref && (
        <>
          {!requested && list[0] !== ref && (
            <p className="qm-soft">Showing the latest trade with information from before the fill.</p>
          )}
          {summary.length > 0 && <p className="qm-soft">{summary.join(' · ')}</p>}
          {!pics.length && hasEvidence(setup) && ref.entry.data.shots.length > 0 && <p className="qm-soft">No chart from before this entry.</p>}
          {!!pics.length && (
            <div className="qm-pictures" role="group" aria-label="Saved pictures">
              {pics.map((pic, i) => {
                const active = keyOf(pic) === selected
                const nth = 1 + pics.slice(0, i).filter((other) => other.kind === pic.kind && other.noteAt === undefined).length
                const label = pic.noteAt !== undefined ? 'Your notes, ' + ctClockLabel(pic.noteAt) : (pic.kind === 'shot' ? 'Before ' : 'Capture ') + nth
                return (
                  <button
                    type="button"
                    key={keyOf(pic)}
                    aria-pressed={active}
                    onClick={() => {
                      if (!active) select(keyOf(pic))
                    }}
                  >
                    <Thumbnail pic={pic} />
                    {label}
                  </button>
                )
              })}
            </div>
          )}
          {!hasEvidence(setup) && (
            <div className="qm-empty">
              <h3>No chart from before this entry.</h3>
              <p>
                A chart or a line about the market in your notes before an entry is enough: Q finds it by itself.
              </p>
              <button type="button" className="qm-link" onClick={onData}>
                Load price history instead
              </button>
            </div>
          )}
        </>
      )}
      {!ref && (
        <div className="qm-empty">
          {invalid && untimed ? (
            <>
              <h3>This trade has no entry time</h3>
              <p>Q compares what came before an entry. Put the time beside In on the trade’s page.</p>
              <button type="button" className="qm-link" onClick={() => onOpen(requested)}>
                Open the trade
              </button>
            </>
          ) : (
            <>
              <h3>{invalid ? 'This trade is unavailable or needs a valid trade time' : 'Your saved trades will appear here'}</h3>
              <p>
                Log or import trades in Trades. Q compares them by itself.
              </p>
              <button type="button" className="qm-link" onClick={openTrades}>
                Open Trades
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}
