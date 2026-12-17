import { Link } from 'react-router'
import { Spinner } from '../components/Status'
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
        <p>
          <Link to="/settings">Sign in or create an account</Link> to start ranking.
        </p>
      )}
      {state.status === 'signedIn' && (
        <p className="muted">
          Signed in as {state.user.email}. Ranking is coming next. Until then, <Link to="/">search for a game</Link>.
        </p>
      )}
    </section>
  )
}
