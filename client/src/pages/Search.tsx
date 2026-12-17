import type { GameSearchResult } from '@steamlo/shared'
import { Link, useNavigationType, useSearchParams } from 'react-router'
import { ReviewBadge } from '../components/ReviewBadge'
import { Trending } from '../components/Trending'
import { EmptyState, ErrorMessage, Spinner } from '../components/Status'
import { api } from '../lib/api'
import { useAsync, useDebouncedValue } from '../lib/hooks'

const MIN_QUERY_LENGTH = 2

export function Search() {
  // The query lives in the URL (?q=), so back navigation and shared links keep the results.
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const debounced = useDebouncedValue(query.trim(), 300)
  const active = debounced.length >= MIN_QUERY_LENGTH ? debounced : null
  const search = useAsync(active && `search:${active}`, (signal) => api.searchGames(debounced, signal), { cache: true })
  // Focus the box on a fresh visit, but not when coming back: that would jump the page to the top.
  const returning = useNavigationType() === 'POP'

  return (
    <section className="page">
      <p className="hero-logo" aria-hidden="true">
        Steam<span>lo</span>
      </p>
      <form className="search-form" role="search" onSubmit={(e) => e.preventDefault()}>
        {/* The heading is the search box's visible label. */}
        <h1>
          <label htmlFor="game-search">Find a game</label>
        </h1>
        <input
          id="game-search"
          type="search"
          className="search-input"
          placeholder="e.g. Hades, Stardew Valley"
          aria-describedby="game-search-hint"
          value={query}
          autoFocus={!returning}
          maxLength={100}
          enterKeyHint="search"
          onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })}
        />
        <small id="game-search-hint" className="muted field-hint">
          Searches the Steam store. Type at least {MIN_QUERY_LENGTH} letters.
        </small>
      </form>

      {search.status === 'idle' && <Trending />}
      {search.status === 'loading' && <Spinner label="Searching" />}
      {search.status === 'error' && <ErrorMessage error={search.error} onRetry={search.retry} />}
      {search.status === 'success' &&
        (search.data.results.length === 0 ? (
          <EmptyState
            title={`No games match “${search.data.query}”`}
            action={
              <button type="button" className="button button-secondary" onClick={() => setParams({}, { replace: true })}>
                Clear search
              </button>
            }
          >
            Steamlo searches games sold on Steam by name. Check the spelling, try fewer words, or clear the search to
            see what’s trending.
          </EmptyState>
        ) : (
          <ul className="result-list">
            {search.data.results.map((game) => (
              <SearchResultItem key={game.appId} game={game} />
            ))}
          </ul>
        ))}
    </section>
  )
}

function SearchResultItem({ game }: { game: GameSearchResult }) {
  return (
    <li>
      <Link to={`/games/${game.appId}`} className="result">
        <img src={game.imageUrl} alt="" className="result-image" loading="lazy" width={231} height={87} />
        <div className="result-body">
          <span className="result-name">{game.name}</span>
          <span className="result-meta">{game.price ?? 'Not for sale'}</span>
          {game.reviews && (
            <span className="result-meta">
              <ReviewBadge reviews={game.reviews} />
            </span>
          )}
        </div>
      </Link>
    </li>
  )
}
