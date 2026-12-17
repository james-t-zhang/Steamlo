import type { TrendingGame } from '@steamlo/shared'
import { Link } from 'react-router'
import { api } from '../lib/api'
import { useAsync, useViewState } from '../lib/hooks'
import { ReviewBadge } from './ReviewBadge'
import { ErrorMessage, Spinner } from './Status'

const INITIAL_COUNT = 12

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** Steam's weekly most-played games, shown on the home page while not searching. */
export function Trending() {
  const trending = useAsync('trending', (signal) => api.getTrending(signal), { cache: true })
  // Remembered per history entry, so coming back from a game keeps the full list open.
  const [showAll, setShowAll] = useViewState('trending-all', false)

  return (
    <section className="trending" aria-labelledby="trending-title">
      <div className="section-header">
        <h2 id="trending-title">Trending on Steam</h2>
        {trending.status === 'success' && (
          <span className="muted">Most played this week · updated {dateFormat.format(new Date(trending.data.updatedAt))}</span>
        )}
      </div>

      {trending.status === 'loading' && <Spinner label="Loading trending games" />}
      {trending.status === 'error' && <ErrorMessage error={trending.error} onRetry={trending.retry} />}
      {trending.status === 'success' &&
        (trending.data.games.length === 0 ? (
          <p className="muted">
            Steam hasn’t published this week’s chart yet. Search for a game above, or check back in a few hours.
          </p>
        ) : (
          <>
            <ol className="trending-grid">
              {(showAll ? trending.data.games : trending.data.games.slice(0, INITIAL_COUNT)).map((game) => (
                <TrendingCard key={game.appId} game={game} />
              ))}
            </ol>
            {trending.data.games.length > INITIAL_COUNT && (
              <button type="button" className="button button-secondary show-more" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show fewer' : `Show all ${trending.data.games.length}`}
              </button>
            )}
          </>
        ))}
    </section>
  )
}

function RankChange({ change }: { change: number | null }) {
  if (change === null) return <span className="rank-change rank-new">New</span>
  if (change === 0) return <span className="rank-change rank-same" aria-label="Same rank as last week">–</span>
  const up = change > 0
  return (
    <span
      className={`rank-change ${up ? 'rank-up' : 'rank-down'}`}
      aria-label={`${up ? 'Up' : 'Down'} ${Math.abs(change)} since last week`}
    >
      {up ? '▲' : '▼'} {Math.abs(change)}
    </span>
  )
}

function TrendingCard({ game }: { game: TrendingGame }) {
  return (
    <li>
      <Link to={`/games/${game.appId}`} className="trending-card">
        <div className="trending-image">
          <img src={game.headerImageUrl} alt="" loading="lazy" width={460} height={215} />
          <span className="trending-rank">#{game.rank}</span>
        </div>
        <div className="trending-body">
          <div className="trending-title-row">
            <span className="result-name">{game.name}</span>
            <RankChange change={game.rankChange} />
          </div>
          <span className="result-meta">
            {compact.format(game.peakPlayers)} peak players · {game.price ?? 'Not for sale'}
          </span>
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
