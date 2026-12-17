import type { GameDetails, RankedGame } from '@steamlo/shared'
import { useState } from 'react'
import { Link } from 'react-router'
import { api } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { useAsync } from '../lib/hooks'
import { RankSession } from './RankSession'
import { ScoreCircle } from './ScoreCircle'

/** The game page's ranking button: rank it, or its score if it's already ranked. */
export function RankAction({ game }: { game: GameDetails }) {
  const { state } = useAuth()
  const signedIn = state.status === 'signedIn'
  const rankings = useAsync(signedIn ? 'rankings' : null, (signal) => api.getRankings(signal), { cache: true })
  const [justRanked, setJustRanked] = useState<RankedGame | null>(null)
  const [open, setOpen] = useState(false)

  if (state.status === 'signedOut') {
    return (
      <div className="rank-action">
        <Link to="/account" className="button">
          + Rank it
        </Link>
        <small className="muted">Sign in to rank games</small>
      </div>
    )
  }

  const ranked =
    justRanked?.appId === game.appId
      ? justRanked
      : rankings.status === 'success'
        ? rankings.data.rankings.find((r) => r.appId === game.appId)
        : undefined

  return (
    <div className="rank-action">
      {ranked ? (
        <>
          <span className="your-score">
            <ScoreCircle score={ranked.score} category={ranked.category} />
            <span>Your score</span>
          </span>
          <Link to="/rankings" className="muted">
            See your rankings
          </Link>
        </>
      ) : (
        <button
          type="button"
          className="button"
          aria-busy={state.status === 'loading' || rankings.status === 'loading' || undefined}
          onClick={() => setOpen(true)}
        >
          + Rank it
        </button>
      )}
      {open && (
        <RankSession
          mode="single"
          games={[
            {
              appId: game.appId,
              name: game.name,
              imageUrl: game.headerImageUrl,
              hours: null,
              price: game.isFree ? 'Free' : (game.price?.final ?? null),
            },
          ]}
          onRanked={setJustRanked}
          onExit={() => setOpen(false)}
        />
      )}
    </div>
  )
}
