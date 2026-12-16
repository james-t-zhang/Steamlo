import { Link } from 'react-router'

export function Rankings() {
  return (
    <section className="page">
      <h1>Your rankings</h1>
      <p className="muted">
        Rank games by picking a favorite in head-to-head matchups. Each game gets a score from 0.0 to 10.0.
      </p>
      <p className="muted">
        Sign in with Steam to start. Until then, <Link to="/">search for a game</Link>.
      </p>
    </section>
  )
}
