import type { LibraryGame, PlayMode } from '@steamlo/shared'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { RankSession, type RankCandidate } from '../components/RankSession'
import { EmptyState, ErrorMessage, Spinner } from '../components/Status'
import { api, ApiRequestError } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { useAsync, useViewState } from '../lib/hooks'
import { startSteam } from '../lib/oauth'

const HOURS_OPTIONS = [0, 1, 5, 10, 25, 50, 100]
const LAST_PLAYED = {
  any: 'Any time',
  month: 'In the past month',
  halfYear: 'In the past 6 months',
  year: 'In the past year',
  older: 'More than a year ago',
} as const
type LastPlayed = keyof typeof LAST_PLAYED
const MODES: Record<PlayMode, string> = { single: 'Single-player', multi: 'Multiplayer', coop: 'Co-op' }
const DECK = { any: 'Any', verified: 'Verified', playable: 'Playable or verified' } as const
type Deck = keyof typeof DECK

interface Filters {
  minHours: number
  lastPlayed: LastPlayed
  genres: string[]
  modes: PlayMode[]
  deck: Deck
  controller: boolean
  includeRanked: boolean
}

const NO_FILTERS: Filters = {
  minHours: 0,
  lastPlayed: 'any',
  genres: [],
  modes: [],
  deck: 'any',
  controller: false,
  includeRanked: false,
}

const DAY = 24 * 60 * 60_000

function matches(game: LibraryGame, f: Filters, now: number): boolean {
  if (!f.includeRanked && game.ranked) return false
  if (game.hours < f.minHours) return false
  if (f.lastPlayed !== 'any') {
    const age = game.lastPlayed ? now - Date.parse(game.lastPlayed) : Infinity
    const limit = { month: 31, halfYear: 183, year: 366, older: 366 }[f.lastPlayed] * DAY
    if (f.lastPlayed === 'older' ? age <= limit : age > limit) return false
  }
  if (f.genres.length && !f.genres.some((g) => game.genres.includes(g))) return false
  if (f.modes.length && !f.modes.some((m) => game.playModes.includes(m))) return false
  if (f.deck === 'verified' && game.steamDeck !== 'verified') return false
  if (f.deck === 'playable' && !game.steamDeck) return false
  if (f.controller && !game.fullController) return false
  return true
}

const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item])

/** Step 3 of getting started: choose library games to rank, then rank them one by one. */
export function RankSetup() {
  const { state } = useAuth()

  return (
    <section className="page">
      <h1>Rankings: Setup</h1>
      {state.status === 'loading' && <Spinner />}
      {state.status === 'signedOut' && (
        <EmptyState
          title="Sign in to set up your rankings"
          action={
            <Link to="/account" className="button">
              Sign in or create an account
            </Link>
          }
        >
          Rankings are saved to your account.
        </EmptyState>
      )}
      {state.status === 'signedIn' &&
        (state.user.hasSteam ? (
          <LibraryPicker />
        ) : (
          <EmptyState
            title="Connect Steam to import your library"
            action={
              <>
                <button type="button" className="button" onClick={() => startSteam('link')}>
                  Connect Steam
                </button>
                <Link to="/" className="button button-secondary">
                  Add games manually
                </Link>
              </>
            }
          >
            Setup picks games from your Steam library. Without Steam, find games on Home and choose “+ Rank it” on each.
          </EmptyState>
        ))}
    </section>
  )
}

function LibraryPicker() {
  const navigate = useNavigate()
  const { updateUser } = useAuth()
  // A fresh load per visit (so just-ranked games are marked), and on Check again.
  const [reload, setReload] = useState(0)
  const library = useAsync(`library:${reload}`, (signal) => api.getLibrary(signal))
  // Kept for this visit (and Back), but a new visit starts with no filters.
  const [filters, setFilters] = useViewState<Filters>('setup-filters', NO_FILTERS)
  const [excluded, setExcluded] = useViewState<number[]>('setup-excluded', [])
  const [error, setError] = useState<string | null>(null)
  const [queue, setQueue] = useState<RankCandidate[] | null>(null)
  const [now] = useState(() => Date.now())

  if (library.status === 'loading' || library.status === 'idle') return <Spinner label="Loading your Steam library" />
  if (library.status === 'error') {
    const notLinked = library.error instanceof ApiRequestError && library.error.code === 'steam_not_linked'
    return (
      <ErrorMessage error={library.error} onRetry={notLinked ? undefined : library.retry}>
        <Link to="/" className="button button-secondary">
          Add games manually
        </Link>
      </ErrorMessage>
    )
  }

  const { games, genres } = library.data
  if (library.data.private || games.length === 0) {
    return (
      <EmptyState
        title={library.data.private ? 'Your Steam game details are private' : 'No played games found'}
        action={
          <>
            {library.data.private && (
              <a className="button" href="https://steamcommunity.com/my/edit/settings" target="_blank" rel="noreferrer">
                Open Steam privacy settings
              </a>
            )}
            <button type="button" className="button button-secondary" onClick={() => setReload(reload + 1)}>
              Check again
            </button>
            <Link to="/" className="button button-secondary">
              Add games manually
            </Link>
          </>
        }
      >
        {library.data.private
          ? 'Steam only shares your games when Game details is set to Public (Steam › Edit Profile › Privacy Settings). Change it, then check again.'
          : 'Steam doesn’t list any games with playtime on your account yet. Play something, or add games manually.'}
      </EmptyState>
    )
  }

  const matching = games.filter((g) => matches(g, filters, now))
  const selected = matching.filter((g) => !excluded.includes(g.appId))
  const set = (changes: Partial<Filters>) => {
    setFilters({ ...filters, ...changes })
    setError(null)
  }

  async function start() {
    if (selected.length === 0) {
      setError(
        matching.length === 0
          ? 'No games match these filters. Loosen a filter, then try again.'
          : 'Select at least one game to rank.',
      )
      return
    }
    // Saved first, so leaving midway (even closing the tab) offers to resume.
    api.auth.updatePreferences({ rankSetupPending: true }).then(updateUser, () => {})
    setQueue(
      selected.map((g) => ({ appId: g.appId, name: g.name, imageUrl: g.imageUrl, hours: g.hours, price: g.price, rerank: g.ranked })),
    )
  }

  function exit(finished: boolean) {
    if (finished) api.auth.updatePreferences({ rankSetupPending: false }).then(updateUser, () => {})
    setQueue(null)
    navigate('/rankings')
  }

  const filtered = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS)

  return (
    <>
      <p className="muted">
        Choose which games from your Steam library to rank. Only games you’ve played are listed, most played first.
      </p>

      <fieldset className="filters">
        <legend>Filters</legend>
        <div className="filter-row">
          <label className="field">
            <span>Hours played</span>
            <select className="text-input" value={filters.minHours} onChange={(e) => set({ minHours: Number(e.target.value) })}>
              {HOURS_OPTIONS.map((h) => (
                <option key={h} value={h}>
                  {h === 0 ? 'Any amount' : `${h}+ hours`}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Last played</span>
            <select className="text-input" value={filters.lastPlayed} onChange={(e) => set({ lastPlayed: e.target.value as LastPlayed })}>
              {Object.entries(LAST_PLAYED).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Steam Deck</span>
            <select className="text-input" value={filters.deck} onChange={(e) => set({ deck: e.target.value as Deck })}>
              {Object.entries(DECK).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <ChipGroup label="Play mode" options={Object.entries(MODES) as [PlayMode, string][]} chosen={filters.modes} onToggle={(m) => set({ modes: toggle(filters.modes, m) })} />
        {genres.length > 0 && (
          <ChipGroup label="Genre" options={genres.map((g) => [g, g])} chosen={filters.genres} onToggle={(g) => set({ genres: toggle(filters.genres, g) })} />
        )}

        <label className="check">
          <input type="checkbox" checked={filters.controller} onChange={(e) => set({ controller: e.target.checked })} />
          Full controller support
        </label>
        <label className="check">
          <input type="checkbox" checked={filters.includeRanked} onChange={(e) => set({ includeRanked: e.target.checked })} />
          Include games I’ve already ranked (they’ll be ranked again)
        </label>
        {filtered && (
          <button type="button" className="link-button" onClick={() => set(NO_FILTERS)}>
            Clear filters
          </button>
        )}
      </fieldset>

      {matching.length === 0 ? (
        <EmptyState
          title="No games match these filters"
          action={
            <button type="button" className="button button-secondary" onClick={() => set(NO_FILTERS)}>
              Clear filters
            </button>
          }
        >
          {games.length} played {games.length === 1 ? 'game is' : 'games are'} in your library. Loosen a filter to see them.
        </EmptyState>
      ) : (
        <ul className="setup-list" aria-label="Games to rank">
          {matching.map((g) => (
            <li key={g.appId}>
              <label className="setup-game">
                <input
                  type="checkbox"
                  checked={!excluded.includes(g.appId)}
                  onChange={() => {
                    setExcluded(toggle(excluded, g.appId))
                    setError(null)
                  }}
                />
                {g.imageUrl ? <img src={g.imageUrl} alt="" loading="lazy" width={460} height={215} /> : <span className="ranking-noimage" />}
                <span className="ranking-text">
                  <span className="result-name">{g.name}</span>
                  <span className="result-meta">
                    {g.hours.toLocaleString('en-US')} h played
                    {g.lastPlayed && ` · last played ${new Date(g.lastPlayed).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`}
                    {g.ranked && ' · already ranked'}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}

      <div className="setup-bar">
        <div className="form-action">
          <button type="button" className="button" onClick={() => void start()} aria-describedby={error ? 'setup-error' : undefined}>
            Rank {selected.length} {selected.length === 1 ? 'game' : 'games'}
          </button>
          <Link to="/" className="button button-secondary">
            Add games manually
          </Link>
          {error && (
            <p id="setup-error" className="form-error inline-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <span className="muted setup-count">
          {selected.length} of {matching.length} matching selected
        </span>
      </div>

      {queue && <RankSession games={queue} mode="library" onExit={exit} />}
    </>
  )
}

interface ChipGroupProps<T extends string> {
  label: string
  options: [T, string][]
  chosen: T[]
  onToggle: (value: T) => void
}

/** Toggle buttons; pressed ones show a check mark as well as a fill, so it reads without color. */
function ChipGroup<T extends string>({ label, options, chosen, onToggle }: ChipGroupProps<T>) {
  return (
    <div className="chip-group" role="group" aria-label={label}>
      <span className="chip-label">{label}</span>
      {options.map(([value, text]) => {
        const on = chosen.includes(value)
        return (
          <button key={value} type="button" className="chip" aria-pressed={on} onClick={() => onToggle(value)}>
            {on && <span aria-hidden="true">✓ </span>}
            {text}
          </button>
        )
      })}
    </div>
  )
}
