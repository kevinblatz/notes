import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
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
  const before = pics.filter((pic) => pic.kind === 'shot').length
  const captured = pics.length - before
  const summary = [
    setup?.session,
    before ? before + ' Before ' + (before === 1 ? 'picture' : 'pictures') : '',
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
          {!pics.length && hasEvidence(setup) && ref.entry.data.shots.some((s) => s.role === 'entry') && (
            <p className="qm-soft">
              Pictures labeled Entry show the fill itself. For image matching, mark only earlier pictures Before on the trade.
            </p>
          )}
          {!!pics.length && (
            <div className="qm-pictures" role="group" aria-label="Saved pictures">
              {pics.map((pic, i) => {
                const active = keyOf(pic) === selected
                const label = pic.kind === 'shot' ? 'Before ' + (i + 1) : 'Capture ' + (i + 1 - before)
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
              <h3>Q needs a picture or candles from before the fill</h3>
              <p>
                Open this trade to label a picture <strong>Before</strong> if it shows the setup before the fill. A picture
                labeled <strong>Entry</strong> shows the fill itself and stays out of the comparison. A market read you wrote
                that day in a note with the q switch on, before the entry, counts too.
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
          <h3>{invalid ? 'This trade is unavailable or needs a valid trade time' : 'Your saved trades will appear here'}</h3>
          <p>
            Log or import trades in Trades. Add pictures there once and mark any taken before the fill as Before. Q will compare
            them automatically.
          </p>
          <button type="button" className="qm-link" onClick={openTrades}>
            Open Trades
          </button>
        </div>
      )}
    </>
  )
}
