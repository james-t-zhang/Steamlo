import type { OwnedGamesResponse, PlayerSummary } from '@steamlo/shared'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { FormAction } from '../components/Form'
import { describedBy } from '../lib/aria'
import { ErrorMessage, Spinner } from '../components/Status'
import { api } from '../lib/api'
import { useAsync, useViewState } from '../lib/hooks'

interface ProfileData {
  player: PlayerSummary
  library: OwnedGamesResponse
}

async function loadProfile(input: string, signal: AbortSignal): Promise<ProfileData> {
  const { steamId } = await api.resolveProfile(input, signal)
  const [player, library] = await Promise.all([api.getPlayer(steamId, signal), api.getOwnedGames(steamId, signal)])
  return { player, library }
}

/** Look up any public Steam profile and browse its library. */
export function Players() {
  // The looked-up profile lives in the URL (?profile=) so a reload keeps it.
  const [params, setParams] = useSearchParams()
  const submitted = params.get('profile')
  const [input, setInput] = useState(submitted ?? '')
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const profile = useAsync(submitted && `profile:${submitted}`, (signal) => loadProfile(submitted!, signal), {
    cache: true,
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    const value = input.trim()
    if (!value) {
      setError('Paste a profile link, custom name or SteamID, then select Look up.')
      inputRef.current?.focus()
      return
    }
    setParams({ profile: value })
  }

  return (
    <section className="page">
      <h1>Players</h1>

      <div className="panel">
        <h2>Look up a Steam profile</h2>
        <form className="form" onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="profile-input">
              <span>Steam profile</span>
            </label>
            <input
              ref={inputRef}
              id="profile-input"
              className="text-input"
              placeholder="e.g. steamcommunity.com/id/gaben"
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy('profile-hint', error && 'profile-error')}
              value={input}
              maxLength={200}
              enterKeyHint="go"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => {
                setInput(e.target.value)
                setError(null)
              }}
            />
            <small id="profile-hint" className="field-hint">
              A profile link (steamcommunity.com/id/… or /profiles/…), a custom profile name, or a 17-digit SteamID.
            </small>
          </div>
          <FormAction errorId="profile-error" error={error} pending={false}>
            Look up
          </FormAction>
        </form>

        {profile.status === 'loading' && <Spinner label="Loading profile" />}
        {profile.status === 'error' && <ErrorMessage error={profile.error} onRetry={profile.retry} />}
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
  // Remembered per history entry, so coming back from a game keeps the expanded list.
  const [visible, setVisible] = useViewState('library-visible', PAGE_SIZE)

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
            <button type="button" className="button button-secondary" onClick={() => setVisible(visible + PAGE_SIZE)}>
              Show more ({library.games.length - visible} left)
            </button>
          )}
        </>
      )}
    </div>
  )
}
