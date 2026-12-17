import type { RecommendationRow, RecommendedGame } from '@steamlo/shared'
import { Link } from 'react-router'
import { Carousel } from '../components/Carousel'
import { ReviewBadge } from '../components/ReviewBadge'
import { EmptyState, ErrorMessage, Spinner } from '../components/Status'
import { api } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { useAsync } from '../lib/hooks'

/** Recommendations: "You played X => consider ..." with one sliding row per game. */
export function ForYou() {
  const { state } = useAuth()
  const recs = useAsync(
    state.status === 'signedIn' ? `recs:${state.user.id}` : null,
    (signal) => api.getRecommendations(signal),
    { cache: true },
  )

  return (
    <section className="page">
      <h1>For You</h1>

      {state.status === 'loading' && <Spinner />}
      {state.status === 'signedOut' && (
        <EmptyState
          title="Sign in for recommendations"
          action={
            <Link to="/account" className="button">
              Sign in
            </Link>
          }
        >
          Recommendations are based on the games you play and rank, so they need an account.
        </EmptyState>
      )}

      {recs.status === 'loading' && <Spinner label="Finding games for you" />}
      {recs.status === 'error' && <ErrorMessage error={recs.error} onRetry={recs.retry} />}
      {recs.status === 'success' &&
        (recs.data.rows.length === 0 ? (
          <EmptyState
            title="Nothing to go on yet"
            action={
              <Link to="/account" className="button">
                Connect Steam
              </Link>
            }
          >
            Recommendations come from games you rank or play. Connect Steam on your Account page and make your game
            details public (Steam → Edit Profile → Privacy Settings → Game details → Public).
          </EmptyState>
        ) : (
          <>
            <p className="recs-intro">
              {recs.data.basedOn === 'library' ? 'You played these games…' : 'You ranked these games highly…'}
            </p>
            <div className="recs">
              {recs.data.rows.map((row) => (
                <RecommendationRowView key={row.game.appId} row={row} />
              ))}
            </div>
          </>
        ))}
    </section>
  )
}

function RecommendationRowView({ row }: { row: RecommendationRow }) {
  return (
    <section className="rec-row" aria-label={`Because you played ${row.game.name}`}>
      <h2 className="rec-seed">
        <Link to={`/games/${row.game.appId}`} className="rec-seed-link">
          {row.game.imageUrl && <img src={row.game.imageUrl} alt="" width={92} height={35} />}
          <span>{row.game.name}</span>
        </Link>
        <span className="rec-arrow" aria-hidden="true">
          →
        </span>
        <span className="muted">Consider</span>
      </h2>
      <Carousel label={`Games like ${row.game.name}`}>
        {row.recommendations.map((game) => (
          <RecommendationCard key={game.appId} game={game} />
        ))}
      </Carousel>
    </section>
  )
}

function RecommendationCard({ game }: { game: RecommendedGame }) {
  return (
    <li>
      <Link to={`/games/${game.appId}`} className="trending-card">
        <div className="trending-image">
          <img src={game.headerImageUrl} alt="" loading="lazy" width={460} height={215} />
          {game.source === 'community' && <span className="rec-source">Steamlo pick</span>}
        </div>
        <div className="trending-body">
          <span className="result-name">{game.name}</span>
          <span className="result-meta">
            {game.source === 'community'
              ? `Loved by ${game.fans} players with your taste`
              : 'Similar on Steam'}{' '}
            · {game.price ?? 'Not for sale'}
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
