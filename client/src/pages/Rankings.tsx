import { Link } from 'react-router'
import { EmptyState, Spinner } from '../components/Status'
import { useAuth } from '../lib/authContext'

export function Rankings() {
  const { state } = useAuth()

  return (
    <section className="page">
      <h1>Your rankings</h1>
      <p className="muted">
        Rank games by picking a favorite in head-to-head matchups. Each game gets a score from 0.0 to 10.0.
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
      {state.status === 'signedIn' && (
        <EmptyState
          title="No rankings yet"
          action={
            <Link to="/" className="button">
              Find a game
            </Link>
          }
        >
          Head-to-head ranking is coming next. Until then, find games you’ve played so they’re ready to rank.
        </EmptyState>
      )}
    </section>
  )
}
