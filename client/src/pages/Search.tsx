import type { GameSearchResult } from '@steamlo/shared'
import { Link, useSearchParams } from 'react-router'
import { ReviewBadge } from '../components/ReviewBadge'
import { Trending } from '../components/Trending'
import { ErrorMessage, Spinner } from '../components/Status'
import { api } from '../lib/api'
import { useAsync, useDebouncedValue } from '../lib/hooks'

const MIN_QUERY_LENGTH = 2

export function Search() {
  // The query lives in the URL (?q=), so back navigation and shared links keep the results.
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const debounced = useDebouncedValue(query.trim(), 300)
  const active = debounced.length >= MIN_QUERY_LENGTH ? debounced : null
  const search = useAsync(active, (signal) => api.searchGames(debounced, signal))

  return (
    <section className="page">
      <p className="hero-logo" aria-hidden="true">
        Steam<span>lo</span>
      </p>
      <h1>Find a game</h1>
      <form className="search-form" role="search" onSubmit={(e) => e.preventDefault()}>
        <input
          type="search"
          className="search-input"
          placeholder="Search Steam, e.g. Hades"
          aria-label="Search Steam games"
          value={query}
          autoFocus
          maxLength={100}
          enterKeyHint="search"
          onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })}
        />
      </form>

      {search.status === 'idle' && <Trending />}
      {search.status === 'loading' && <Spinner label="Searching" />}
      {search.status === 'error' && <ErrorMessage error={search.error} />}
      {search.status === 'success' &&
        (search.data.results.length === 0 ? (
          <p className="muted">No games found for “{search.data.query}”.</p>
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
