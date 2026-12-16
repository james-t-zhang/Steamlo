import type { OwnedGamesResponse, PlayerSummary } from '@steamlo/shared'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ErrorMessage, Spinner } from '../components/Status'
import { api } from '../lib/api'
import { useAsync } from '../lib/hooks'

interface ProfileData {
  player: PlayerSummary
  library: OwnedGamesResponse
}

async function loadProfile(input: string, signal: AbortSignal): Promise<ProfileData> {
  const { steamId } = await api.resolveProfile(input, signal)
  const [player, library] = await Promise.all([api.getPlayer(steamId, signal), api.getOwnedGames(steamId, signal)])
  return { player, library }
}

export function Settings() {
  // The looked-up profile lives in the URL (?profile=) so a reload keeps it.
  const [params, setParams] = useSearchParams()
  const submitted = params.get('profile')
  const [input, setInput] = useState(submitted ?? '')
  const profile = useAsync(submitted, (signal) => loadProfile(submitted!, signal))

  return (
    <section className="page">
      <h1>Settings</h1>

      <div className="panel">
        <h2>Account</h2>
        <p className="muted">Steam sign-in is coming soon.</p>
        <button type="button" className="button" disabled>
          Sign in through Steam
        </button>
      </div>

      <div className="panel">
        <h2>Look up a Steam profile</h2>
        <p className="muted">
          Paste a profile link (steamcommunity.com/id/… or /profiles/…), a custom profile name, or a 17-digit SteamID.
        </p>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault()
            const value = input.trim()
            if (value) setParams({ profile: value })
          }}
        >
          <input
            className="search-input"
            placeholder="https://steamcommunity.com/id/…"
            aria-label="Steam profile"
            value={input}
            maxLength={200}
            enterKeyHint="go"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="button" disabled={!input.trim()}>
            Look up
          </button>
        </form>

        {profile.status === 'loading' && <Spinner label="Loading profile" />}
        {profile.status === 'error' && <ErrorMessage error={profile.error} />}
        {profile.status === 'success' && <ProfileView key={profile.data.player.steamId} {...profile.data} />}
      </div>
    </section>
  )
}

const PAGE_SIZE = 50

function formatHours(minutes: number): string {
  if (minutes === 0) return 'Never played'
  if (minutes < 60) return `${minutes} min`
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(minutes / 60)} hrs`
}

function ProfileView({ player, library }: ProfileData) {
  const [visible, setVisible] = useState(PAGE_SIZE)

  return (
    <div className="profile">
      <a className="profile-card" href={player.profileUrl} target="_blank" rel="noreferrer">
        {player.avatarUrl && <img src={player.avatarUrl} alt="" width={64} height={64} className="avatar" />}
        <div>
          <strong>{player.personaName}</strong>
          <div className="muted">
            {library.gameCount} games · {player.isPublic ? 'Public profile' : 'Private profile'}
          </div>
        </div>
      </a>

      {library.games.length === 0 ? (
        <p className="muted">
          No games visible. The library may be private: Steam → Edit Profile → Privacy Settings → Game details → Public.
        </p>
      ) : (
        <>
          <ul className="library">
            {library.games.slice(0, visible).map((game) => (
              <li key={game.appId}>
                <Link to={`/games/${game.appId}`} className="library-item">
                  {game.iconUrl ? (
                    <img src={game.iconUrl} alt="" width={32} height={32} loading="lazy" />
                  ) : (
                    <span className="icon-placeholder" aria-hidden="true" />
                  )}
                  <span className="library-name">{game.name}</span>
                  <span className="muted library-hours">{formatHours(game.playtimeMinutes)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {visible < library.games.length && (
            <button type="button" className="button button-secondary" onClick={() => setVisible((v) => v + PAGE_SIZE)}>
              Show more ({library.games.length - visible} left)
            </button>
          )}
        </>
      )}
    </div>
  )
}
