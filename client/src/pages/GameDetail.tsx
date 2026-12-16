import type { GameDetails } from '@steamlo/shared'
import type { ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ReviewBadge } from '../components/ReviewBadge'
import { ErrorMessage, Spinner } from '../components/Status'
import { api } from '../lib/api'
import { useAsync } from '../lib/hooks'

export function GameDetail() {
  const { appId } = useParams()
  const navigate = useNavigate()
  const id = Number(appId)
  const valid = Number.isInteger(id) && id > 0
  const game = useAsync(valid ? String(id) : null, (signal) => api.getGame(id, signal))

  return (
    <section className="page">
      <button
        type="button"
        className="back"
        // React Router tracks the history index; on a deep link there is nothing to go back to.
        onClick={() => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate('/'))}
      >
        ← Back
      </button>
      {!valid && <p className="muted">That isn’t a valid game id.</p>}
      {game.status === 'loading' && <Spinner label="Loading game" />}
      {game.status === 'error' && (
        <ErrorMessage error={game.error}>
          <Link to="/">Back to search</Link>
        </ErrorMessage>
      )}
      {game.status === 'success' && <GameView game={game.data} />}
    </section>
  )
}

function formatCount(n: number): string {
  return new Intl.NumberFormat('en-US', { notation: 'compact' }).format(n)
}

function GameView({ game }: { game: GameDetails }) {
  const platforms = (['windows', 'mac', 'linux'] as const).filter((p) => game.platforms[p])

  return (
    <article className="game">
      <img src={game.headerImageUrl} alt="" className="game-header" width={460} height={215} />
      <div className="game-title-row">
        <h1>{game.name}</h1>
        {/* Wired up once Rankings and login exist. */}
        <button type="button" className="button" disabled title="Coming soon">
          + Rank it
        </button>
      </div>

      <p className="game-price">
        {game.isFree ? (
          'Free to play'
        ) : game.price ? (
          <>
            {game.price.initial && <s className="muted">{game.price.initial}</s>} {game.price.final}
            {game.price.discountPercent > 0 && <span className="badge badge-sale">-{game.price.discountPercent}%</span>}
          </>
        ) : game.comingSoon ? (
          'Coming soon'
        ) : (
          'Not for sale'
        )}
      </p>

      {game.shortDescription && <p>{game.shortDescription}</p>}

      {game.reviews && (
        <p>
          <ReviewBadge reviews={game.reviews} detailed />
        </p>
      )}

      <dl className="facts">
        {game.releaseDate && <Fact label="Released">{game.releaseDate}</Fact>}
        {game.developers.length > 0 && <Fact label="Developer">{game.developers.join(', ')}</Fact>}
        {game.publishers.length > 0 && <Fact label="Publisher">{game.publishers.join(', ')}</Fact>}
        {game.metacritic && (
          <Fact label="Metacritic">
            <a href={game.metacritic.url} target="_blank" rel="noreferrer">
              {game.metacritic.score}
            </a>
          </Fact>
        )}
        {game.recommendations !== null && <Fact label="Recommendations">{formatCount(game.recommendations)}</Fact>}
        {platforms.length > 0 && <Fact label="Platforms">{platforms.join(', ')}</Fact>}
      </dl>

      {game.genres.length > 0 && (
        <ul className="tags" aria-label="Genres">
          {game.genres.map((g) => (
            <li key={g} className="tag">
              {g}
            </li>
          ))}
        </ul>
      )}

      {game.screenshots.length > 0 && (
        <div className="screenshots" aria-label="Screenshots">
          {game.screenshots.map((s) => (
            <a key={s.fullUrl} href={s.fullUrl} target="_blank" rel="noreferrer">
              <img src={s.thumbnailUrl} alt="" loading="lazy" width={600} height={338} />
            </a>
          ))}
        </div>
      )}

      <a className="button button-secondary" href={game.storeUrl} target="_blank" rel="noreferrer">
        View on Steam
      </a>
    </article>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
