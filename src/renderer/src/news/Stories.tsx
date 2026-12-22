/**
 * The news itself: the section he picks (everything, markets, stocks, the world, technology,
 * energy), the few stories that lead it, the recent ones newest first, and under them the ones
 * from hours ago, each stretch behind its own fold.
 *
 * Every story opens in place: its source's own words about it, what a story on that subject
 * usually bears on, who else carries it, and a button for the article. Nothing here writes a
 * summary of its own or says which way anything will go.
 */
import { ChevronDown, ExternalLink, Search, X } from 'lucide-react'
import { memo, useEffect, useId, useMemo, useState } from 'react'
import { ctClockLabel, ctClockSeconds, ctParts, dayLabel, MINUTE_MS, weekdayLabel, whenLabel } from '@shared/bias/clock'
import { byAge, inFilter, isNewsFilter, leadersFor, matchesQuery, standing, type AgeGroup, type NewsFilter } from '@shared/bias/stream'
import { SECTION_NAMES, touchesOf } from '@shared/bias/touches'
import { NEWS_SECTIONS, type BiasSnapshot, type Headline, type Telling } from '@shared/bias/types'
import { appNow } from '../state/store'
import { useKept } from './place'

const FILTERS: ReadonlyArray<{ value: NewsFilter; label: string }> = [{ value: 'all', label: 'All' }, ...NEWS_SECTIONS.map((section) => ({ value: section, label: SECTION_NAMES[section] }))]

const FILTER_KEY = 'tn.news.section'
const SEEN_KEY = 'tn.news.seenAt'
/** How many rows a list shows before "Show more", and how many more each press adds. */
const FIRST_ROWS = 20
const MORE_ROWS = 30
const TOP_ROWS = 5
const NOTHING: ReadonlySet<string> = new Set()

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Not remembered this time; nothing else changes.
  }
}

/** When he last had the page in front of him; null when he never has. */
function lastSeen(): number | null {
  const found = Number(stored(SEEN_KEY))
  return Number.isFinite(found) && found > 0 ? found : null
}

export function ago(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / MINUTE_MS))
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`
  return `${Math.floor(minutes / 1440)}d`
}

const openPage = (link: string): void => {
  if (link !== '') void window.tn.openExternal(link)
}

/** How old, whose, and what about. */
export function Meta({ headline, now }: { headline: Headline; now: number }) {
  return (
    <span className="headline-meta">
      <span className="num">{ago(headline.at, now)}</span>
      <span title={headline.also.length > 0 ? `Also: ${headline.also.join(', ')}` : undefined}>
        {headline.source}
        {headline.also.length > 0 ? ` +${headline.also.length}` : ''}
      </span>
      {headline.tags.map((tag) => (
        <span key={tag} className="headline-tag">
          {tag}
        </span>
      ))}
    </span>
  )
}

/** Another source's telling: a click opens its page. */
function TellingRow({ telling, now }: { telling: Telling; now: number }) {
  return (
    <li>
      <button type="button" className="story-telling" onClick={() => openPage(telling.link)} title="Open in the browser">
        <strong>{telling.source}</strong>
        <span>{telling.title}</span>
        {telling.at > 0 ? <span className="num story-telling-at">{whenLabel(telling.at, now)}</span> : null}
      </button>
    </li>
  )
}

/** What an opened story shows under its headline. */
function StoryDetail({ headline, now, id }: { headline: Headline; now: number; id: string }) {
  const text = headline.body.length > 0 ? headline.body : headline.summary !== '' ? [headline.summary] : []
  const touches = touchesOf(headline)
  const same = headline.tellings.filter((telling) => telling.at > 0)
  const related = headline.tellings.filter((telling) => telling.at === 0)
  // A source that carries it with no page of its own to open is still named.
  const named = headline.also.filter((name) => !headline.tellings.some((telling) => telling.source === name))
  // The moment of this telling; the row's own time is when the story broke.
  const day = ctParts(headline.toldAt).day
  return (
    <div className="story-detail" id={id} data-testid="story-detail">
      {text.length > 0 ? (
        <div className="story-text" data-testid="story-text">
          {text.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
          {headline.bodyFrom !== '' ? <p className="story-whose">In the words of {headline.bodyFrom}, which carries the same story.</p> : null}
        </div>
      ) : (
        <p className="story-none" data-testid="story-text">
          {headline.source} sent only the headline. The article has the story.
        </p>
      )}
      {touches.length > 0 ? (
        <div className="story-block" data-testid="story-touches">
          <h4>What it touches</h4>
          <ul className="story-touches">
            {touches.map((line) => (
              <li key={line.about}>
                <span className="headline-tag">{line.about}</span>
                <span>{line.text}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {same.length > 0 || named.length > 0 ? (
        <div className="story-block" data-testid="story-also">
          <h4>Also carried by</h4>
          <ul className="story-tellings">
            {same.map((telling) => (
              <TellingRow key={`${telling.source}:${telling.link}`} telling={telling} now={now} />
            ))}
          </ul>
          {named.length > 0 ? <p className="story-named">{named.join(', ')}</p> : null}
        </div>
      ) : null}
      {related.length > 0 ? (
        <div className="story-block" data-testid="story-related">
          <h4>Related coverage</h4>
          <ul className="story-tellings">
            {related.map((telling) => (
              <TellingRow key={`${telling.source}:${telling.link}`} telling={telling} now={now} />
            ))}
          </ul>
        </div>
      ) : null}
      <div className="story-foot">
        {headline.link !== '' ? (
          <button type="button" className="small-button" onClick={() => openPage(headline.link)} data-testid="story-open">
            <ExternalLink size={14} />
            Open article
          </button>
        ) : null}
        <span className="story-stamp" data-testid="story-stamp">
          {headline.source} · {dayLabel(day)}, {ctClockSeconds(headline.toldAt)} Chicago · {headline.sections.map((section) => SECTION_NAMES[section]).join(', ')}
        </span>
      </div>
    </div>
  )
}

/** When a story broke, for its row: a story from before midnight has its day over the time. */
function StoryTime({ at, now }: { at: number; now: number }) {
  const { day } = ctParts(at)
  return (
    <span className="story-time num">
      {day === ctParts(now).day ? null : <span className="story-day">{weekdayLabel(day)} </span>}
      {ctClockLabel(at)}
    </span>
  )
}

/** A leader's row, apart from the same story's row in the list by time. */
const leaderRow = (id: string): string => `top\n${id}`

interface StoryProps {
  headline: Headline
  now: number
  tier: Headline['tier']
  open: boolean
  /** Told which row was pressed: the same story among the leaders and in the list by time are two rows. */
  onToggle: (row: string) => void
  /** Came in since he last looked at the page. */
  fresh: boolean
  /** Its place among the stories that lead; undefined in the list by time. */
  rank?: number
}

/**
 * One story. Its headline is a button: a click opens what there is to read about it, right
 * there, and a second click folds it away again.
 */
const Story = memo(function Story({ headline, now, tier, open, onToggle, fresh, rank }: StoryProps) {
  const id = useId()
  const top = rank !== undefined
  return (
    <li
      className={`${top ? 'top-story' : 'story'} is-${tier}${open ? ' is-open' : ''}${fresh ? ' is-new' : ''}`}
      data-testid={top ? 'top-story' : 'bias-headline'}
      data-tier={tier}
      data-open={open}
      data-new={fresh}
    >
      <button type="button" className="story-head" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => onToggle(top ? leaderRow(headline.id) : headline.id)}>
        {top ? (
          <span className="top-story-rank num" aria-hidden="true">
            {rank}
          </span>
        ) : (
          <>
            <span className="story-mark" aria-hidden="true" />
            <StoryTime at={headline.at} now={now} />
          </>
        )}
        <span className="story-main">
          <span className={top ? 'top-story-title' : 'story-title'}>{headline.title}</span>
          <Meta headline={headline} now={now} />
        </span>
        <ChevronDown size={16} className="story-chevron" aria-hidden="true" />
      </button>
      {open ? <StoryDetail headline={headline} now={now} id={id} /> : null}
    </li>
  )
})

/** A stretch of older stories behind its own fold. */
function Earlier({
  group,
  now,
  filter,
  opened,
  onOpened,
  open,
  onToggle,
  seenAt
}: {
  group: AgeGroup
  now: number
  filter: NewsFilter
  opened: boolean
  onOpened: (key: string) => void
  open: ReadonlySet<string>
  onToggle: (id: string) => void
  seenAt: number | null
}) {
  const [rows, setRows] = useKept(`rows:${group.key}`, FIRST_ROWS)
  const id = useId()
  const shown = group.headlines.slice(0, rows)
  return (
    <section className={`stream-group${opened ? ' is-open' : ''}`} data-testid="news-earlier" data-group={group.key} data-open={opened}>
      <button type="button" className="stream-group-head" aria-expanded={opened} aria-controls={opened ? id : undefined} onClick={() => onOpened(group.key)}>
        <ChevronDown size={16} className="story-chevron" aria-hidden="true" />
        <strong>{group.label}</strong>
        <span className="num">{group.from === null ? `before ${whenLabel(group.to, now)}` : `${whenLabel(group.from, now)} to ${whenLabel(group.to, now)}`}</span>
        <span className="stream-group-count num">
          {group.headlines.length} {group.headlines.length === 1 ? 'story' : 'stories'}
        </span>
      </button>
      {opened ? (
        <div id={id}>
          <ul className="stories-list">
            {shown.map((item) => (
              <Story key={item.id} headline={item} now={now} tier={standing(item, filter)} open={open.has(item.id)} onToggle={onToggle} fresh={seenAt !== null && item.seenAt > seenAt} />
            ))}
          </ul>
          {group.headlines.length > rows ? (
            <button type="button" className="bias-link stream-more" onClick={() => setRows(rows + MORE_ROWS)} data-testid="news-more">
              Show {Math.min(MORE_ROWS, group.headlines.length - rows)} more
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

/** The news column: the bar that picks what is shown, the stories that lead, the recent ones, the older ones. */
export function Stories({ snapshot, now }: { snapshot: BiasSnapshot; now: number }) {
  const [filter, setFilter] = useState<NewsFilter>(() => {
    const found = stored(FILTER_KEY)
    return isNewsFilter(found) ? found : 'all'
  })
  const [query, setQuery] = useKept('query', '')
  const [bigOnly, setBigOnly] = useKept('big', false)
  const [open, setOpen] = useKept<ReadonlySet<string>>('open', NOTHING)
  const [groups, setGroups] = useKept<ReadonlySet<string>>('groups', NOTHING)
  const [rows, setRows] = useKept('rows', FIRST_ROWS)
  // When he last had the page in front of him: what came in after that is marked as new. The
  // moment is kept as he leaves (another tab, another window) and read as he comes back.
  const [since, setSince] = useState<number | null>(lastSeen)
  useEffect(() => {
    const leave = (): void => store(SEEN_KEY, String(appNow()))
    const back = (): void => setSince(lastSeen())
    window.addEventListener('blur', leave)
    window.addEventListener('focus', back)
    return () => {
      window.removeEventListener('blur', leave)
      window.removeEventListener('focus', back)
      leave()
    }
  }, [])

  const pick = (next: NewsFilter): void => {
    setFilter(next)
    setRows(FIRST_ROWS)
    store(FILTER_KEY, next)
  }
  const toggle = useMemo(
    () =>
      (row: string): void =>
        setOpen((before) => {
          const next = new Set(before)
          if (!next.delete(row)) next.add(row)
          return next
        }),
    [setOpen]
  )
  const toggleGroup = (key: string): void =>
    setGroups((before) => {
      const next = new Set(before)
      if (!next.delete(key)) next.add(key)
      return next
    })

  const searching = query.trim() !== ''
  const listed = useMemo(
    () => snapshot.latest.filter((headline) => inFilter(headline, filter) && matchesQuery(headline, query) && (!bigOnly || standing(headline, filter) !== 'low')),
    [snapshot.latest, filter, query, bigOnly]
  )
  const leaders = useMemo(() => (searching ? [] : leadersFor(snapshot.headlines, snapshot.latest, filter, TOP_ROWS)), [snapshot.headlines, snapshot.latest, filter, searching])
  const { recent, earlier } = useMemo(() => byAge(listed, now), [listed, now])
  /** How many came in since he last looked, by section: the small number on each chip. */
  const fresh = useMemo(() => {
    const counts = new Map<NewsFilter, number>()
    if (since === null) return counts
    for (const headline of snapshot.latest) {
      if (headline.seenAt <= since) continue
      counts.set('all', (counts.get('all') ?? 0) + 1)
      for (const section of headline.sections) counts.set(section, (counts.get(section) ?? 0) + 1)
    }
    return counts
  }, [snapshot.latest, since])

  const name = filter === 'all' ? '' : SECTION_NAMES[filter]
  const { wire } = snapshot.silence
  return (
    <div className="stories" data-testid="stories" data-filter={filter}>
      <div className="stories-bar">
        <div className="chips" role="radiogroup" aria-label="Section">
          {FILTERS.map((item) => {
            const count = fresh.get(item.value) ?? 0
            return (
              <button key={item.value} type="button" role="radio" aria-checked={filter === item.value} className={`news-chip${filter === item.value ? ' is-on' : ''}`} onClick={() => pick(item.value)} data-testid={`news-section-${item.value}`}>
                {item.label}
                {count > 0 ? (
                  <span className="chip-new num" title={`${count} since you last looked`}>
                    {count > 99 ? '99+' : count}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
        <div className="stories-tools">
          <label className="stories-search">
            <Search size={14} aria-hidden="true" />
            <input type="text" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find in the news" aria-label="Find in the news" spellCheck={false} data-testid="news-find" />
            {query !== '' ? (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear">
                <X size={13} />
              </button>
            ) : null}
          </label>
          <button type="button" className={`news-chip${bigOnly ? ' is-on' : ''}`} aria-pressed={bigOnly} onClick={() => setBigOnly(!bigOnly)} title="Hide the small stories" data-testid="news-big">
            Big only
          </button>
        </div>
      </div>

      {wire !== null ? (
        <p className="news-late" data-testid="news-late">
          {snapshot.sources.find((source) => source.key === 'wire')?.label ?? 'The fast wire'} {wire > 0 ? `has not answered since ${whenLabel(wire, now)}` : 'is not answering'}: headlines may be late.
        </p>
      ) : null}

      {/* The leaders step aside for what is found, and a section that has none shows none. */}
      {searching || (leaders.length === 0 && snapshot.latest.length > 0) ? null : (
        <section className="news-top" aria-label={name === '' ? 'Top stories' : `Top stories in ${name}`} data-testid="news-top">
          <header className="bias-card-head">
            <h2>{name === '' ? 'Top stories' : `Top in ${name}`}</h2>
            <span className="bias-fine">{filter === 'all' || filter === 'markets' ? 'What matters most to the index right now' : 'The most carried and the highest on the front page'}</span>
          </header>
          {leaders.length > 0 ? (
            <ol className="top-stories">
              {leaders.map((item, index) => (
                <Story key={item.id} headline={item} now={now} tier={standing(item, filter)} open={open.has(leaderRow(item.id))} onToggle={toggle} fresh={since !== null && item.seenAt > since} rank={index + 1} />
              ))}
            </ol>
          ) : (
            <p className="bias-empty">No headlines yet.</p>
          )}
        </section>
      )}

      <section className="bias-card stream" aria-label="Latest news" data-testid="bias-headlines">
        <header className="bias-card-head">
          <h2>{searching ? `Found ${listed.length}` : 'Latest'}</h2>
          <span className="bias-fine">
            {since !== null && (fresh.get(filter) ?? 0) > 0 ? `${fresh.get(filter)} since you last looked at ${whenLabel(since, now)} · ` : ''}
            Newest first
          </span>
        </header>
        {recent.length > 0 ? (
          <>
            <ul className="stories-list">
              {recent.slice(0, rows).map((item) => (
                <Story key={item.id} headline={item} now={now} tier={standing(item, filter)} open={open.has(item.id)} onToggle={toggle} fresh={since !== null && item.seenAt > since} />
              ))}
            </ul>
            {recent.length > rows ? (
              <button type="button" className="bias-link stream-more" onClick={() => setRows(rows + MORE_ROWS)} data-testid="news-more">
                Show {Math.min(MORE_ROWS, recent.length - rows)} more from the last two hours
              </button>
            ) : null}
          </>
        ) : (
          <p className="bias-empty">{snapshot.latest.length === 0 ? 'No headlines yet.' : searching ? 'Nothing in the news matches that.' : bigOnly ? 'Nothing big here right now.' : name === '' ? 'Nothing here yet.' : `Nothing in ${name} yet.`}</p>
        )}
      </section>

      {earlier.map((group) => (
        <Earlier key={group.key} group={group} now={now} filter={filter} opened={groups.has(group.key)} onOpened={toggleGroup} open={open} onToggle={toggle} seenAt={since} />
      ))}
    </div>
  )
}
