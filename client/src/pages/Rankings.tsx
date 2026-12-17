import type { RankedGame } from '@steamlo/shared'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { Dialog } from '../components/Dialog'
import { ReviewForm } from '../components/ReviewForm'
import { ScoreCircle } from '../components/ScoreCircle'
import { EmptyState, ErrorMessage, Spinner } from '../components/Status'
import { api } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { useAsync } from '../lib/hooks'

export function Rankings() {
  const { state } = useAuth()

  return (
    <section className="page">
      <div className="page-title-row">
        <h1>Your rankings</h1>
        <ScoreHelp />
        {state.status === 'signedIn' && (
          <Link to="/rankings/setup" className="button button-secondary title-action">
            Setup
          </Link>
        )}
      </div>
      <p className="muted">
        Rank games by picking a favorite in head-to-head matchups. Each game gets a score out of 100.
      </p>
      {state.status === 'loading' && <Spinner />}
      {state.status === 'signedOut' && (
        <EmptyState
          title="Sign in to start ranking"
          action={
            <Link to="/account" className="button">
              Sign in or create an account
            </Link>
          }
        >
          Your rankings are saved to your account, so you need one first. It takes under a minute.
        </EmptyState>
      )}
      {state.status === 'signedIn' && state.user.rankSetupPending && <ResumeBanner />}
      {state.status === 'signedIn' && <RankingList />}
    </section>
  )
}

/** Shown after leaving Rankings Setup unfinished: resume it, or dismiss for good. */
function ResumeBanner() {
  const { updateUser } = useAuth()
  const [error, setError] = useState<string | null>(null)
  async function dismiss() {
    try {
      updateUser(await api.auth.updatePreferences({ rankSetupPending: false }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t save. Try again.')
    }
  }
  return (
    <div className="resume-banner" role="status">
      <span>You left Rank Setup before finishing. Would you like to resume?</span>
      <Link to="/rankings/setup" className="resume-button resume-yes" aria-label="Resume Rank Setup" title="Resume">
        ✓
      </Link>
      <button type="button" className="resume-button resume-no" aria-label="Dismiss" title="Dismiss" onClick={() => void dismiss()}>
        ✕
      </button>
      {error && (
        <p className="form-error inline-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/** The [?] button and the popup explaining what scores mean. */
function ScoreHelp() {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="help-button"
        aria-label="How scores work"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        ?
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} labelledBy="score-help-title" originRef={buttonRef}>
        <h2 id="score-help-title">How your scores work</h2>
        <p>
          <strong>Scores are relative.</strong> They show how a game compares with the other games <em>you’ve</em> ranked,
          not how good it is in general.
        </p>
        <p>
          Your favorite is always 100 and your least favorite is 0, with everything else spread evenly between. So a 50
          isn’t a bad game: it’s right in the middle of <em>your</em> library. If you only rank games you love, even your
          lowest score is a game you love.
        </p>
        <p>
          Scores can be completely different from Steam’s review ratings. Steam shows what everyone thinks; Steamlo shows
          what you think.
        </p>
        <p>
          Liked, okay and disliked only decide where comparisons start. If a game you called okay beats your liked games,
          it keeps climbing, so a first impression never traps a game. The circle’s color shows where it ended up.
        </p>
        <p>
          Games you call “about the same” are tied and share a score. Scores shift a little each time you rank a new
          game.
        </p>
        <div className="row">
          <button type="button" className="button" onClick={() => setOpen(false)}>
            Got it
          </button>
        </div>
      </Dialog>
    </>
  )
}

function RankingList() {
  const rankings = useAsync('rankings', (signal) => api.getRankings(signal), { cache: true })
  // Saved edits, shown straight away instead of reloading the list.
  const [edits, setEdits] = useState<Record<number, RankedGame>>({})
  const [editing, setEditing] = useState<RankedGame | null>(null)
  const openerRef = useRef<HTMLElement | null>(null)

  if (rankings.status === 'loading' || rankings.status === 'idle') return <Spinner label="Loading your rankings" />
  if (rankings.status === 'error') return <ErrorMessage error={rankings.error} onRetry={rankings.retry} />

  const list = rankings.data.rankings.map((r) => edits[r.appId] ?? r)
  if (list.length === 0) {
    return (
      <EmptyState
        title="No rankings yet"
        action={
          <>
            <Link to="/rankings/setup" className="button">
              Start setup
            </Link>
            <Link to="/" className="button button-secondary">
              Find a game
            </Link>
          </>
        }
      >
        Setup ranks games from your Steam library, a few at a time. Or open any game and choose “+ Rank it”.
      </EmptyState>
    )
  }

  function edit(ranking: RankedGame, opener: HTMLElement) {
    openerRef.current = opener
    setEditing(ranking)
  }

  return (
    <>
      <ol className="ranking-list">
        {list.map((r) => (
          <RankingRow key={r.appId} ranking={r} onEdit={edit} />
        ))}
      </ol>
      <Dialog open={editing !== null} onClose={() => setEditing(null)} labelledBy="review-title" originRef={openerRef}>
        {editing && (
          <>
            <h2 id="review-title">
              {editing.review ? 'Edit your review' : 'Add a review'}: {editing.name}
            </h2>
            <ReviewForm
              ranking={editing}
              submitLabel="Save"
              onSaved={(saved) => {
                setEdits({ ...edits, [saved.appId]: saved })
                setEditing(null)
              }}
              secondary={
                <button type="button" className="button button-secondary" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              }
            />
          </>
        )}
      </Dialog>
    </>
  )
}

function RankingRow({ ranking: r, onEdit }: { ranking: RankedGame; onEdit: (r: RankedGame, opener: HTMLElement) => void }) {
  const hasReview = Boolean(r.review)
  return (
    <li className="ranking-row">
      <ScoreCircle score={r.score} category={r.category} />
      {/* The whole card opens the game (the link stretches over it); the hours button sits above. */}
      <div className="ranking-game">
        {r.imageUrl ? <img src={r.imageUrl} alt="" loading="lazy" width={460} height={215} /> : <span className="ranking-noimage" />}
        <span className="ranking-text">
          <Link to={`/games/${r.appId}`} className="result-name ranking-link">
            {r.name}
          </Link>
          <span className="result-meta">
            <Hours ranking={r} />
            {r.hoursSource !== 'steam' && (
              <button
                type="button"
                className="link-button hours-button"
                aria-label={`${r.hours === null ? 'Add' : 'Edit'} hours played for ${r.name}`}
                onClick={(e) => onEdit(r, e.currentTarget)}
              >
                {r.hours === null ? 'Add hours' : 'Edit'}
              </button>
            )}
          </span>
        </span>
      </div>
      <button
        type="button"
        className={`review-icon ${hasReview ? 'review-icon-written' : 'review-icon-empty'}`}
        aria-label={hasReview ? `Edit your review of ${r.name}` : `Add a review of ${r.name}`}
        title={hasReview ? 'Edit your review' : 'Add a review'}
        onClick={(e) => onEdit(r, e.currentTarget)}
      >
        {hasReview ? <WrittenIcon /> : <EmptyIcon />}
      </button>
    </li>
  )
}

function Hours({ ranking: r }: { ranking: RankedGame }) {
  if (r.hours === null) return <>No hours yet ·</>
  const amount = `${r.hours.toLocaleString('en-US')} ${r.hours === 1 ? 'hour' : 'hours'}`
  return <>{r.hoursSource === 'steam' ? `${amount} on Steam` : `${amount} played ·`}</>
}

/** A note with lines on it: a review is written. */
function WrittenIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <rect x="3" y="2" width="14" height="16" rx="2.5" fill="currentColor" />
      <path d="M6.5 7h7M6.5 10h7M6.5 13h4.5" stroke="var(--review-icon-ink)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

/** A dashed, blank note with a plus: nothing written yet. */
function EmptyIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <rect x="3" y="2" width="14" height="16" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2.2" />
      <path d="M10 7v6M7 10h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
