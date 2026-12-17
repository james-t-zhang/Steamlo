import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Spinner } from '../components/Status'
import { api } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { callbackUrl, takePendingRedirect, type RedirectProvider } from '../lib/oauth'

const NAMES: Record<RedirectProvider, string> = { steam: 'Steam', discord: 'Discord' }

function isRedirectProvider(value: string | undefined): value is RedirectProvider {
  return value === 'steam' || value === 'discord'
}

/**
 * Where Steam and Discord send the browser back to. Checks the state saved before leaving,
 * hands the provider's response to the server, then returns to Account.
 */
export function AuthCallback() {
  const { provider } = useParams()
  const { search } = useLocation()
  const navigate = useNavigate()
  const { state: auth, startSession, updateUser } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)

  useEffect(() => {
    // Linking needs the saved session restored first. The ref stops a second run (StrictMode).
    if (auth.status === 'loading' || started.current) return
    started.current = true

    const signedIn = auth.status === 'signedIn'
    async function finish() {
      const query = new URLSearchParams(search)
      if (!isRedirectProvider(provider)) throw new Error('Unknown sign-in provider.')
      const name = NAMES[provider]
      const pending = takePendingRedirect(provider, query.get('state'))
      if (!pending) {
        throw new Error(`This ${name} sign-in link has expired or was opened in a different tab. Please try again.`)
      }
      // Discord sends ?error=access_denied when the user cancels; Steam sends openid.mode=cancel.
      if (query.get('error') || query.get('openid.mode') === 'cancel') throw new Error(`${name} sign-in was cancelled.`)
      const { mode } = pending
      if (mode === 'link' && !signedIn) throw new Error(`Sign in first, then connect ${name}.`)

      if (provider === 'steam') {
        const params = Object.fromEntries([...query].filter(([key]) => key.startsWith('openid.')))
        if (mode === 'link') updateUser(await api.auth.link('steam', { params }))
        else startSession(await api.auth.signInWith('steam', { params }))
      } else {
        const body = { code: query.get('code') ?? '', redirectUri: callbackUrl('discord') }
        if (mode === 'link') updateUser(await api.auth.link('discord', body))
        else startSession(await api.auth.signInWith('discord', body))
      }
      navigate('/account', { replace: true })
    }
    finish().catch((err: unknown) => setError(err instanceof Error ? err.message : 'Something went wrong'))
  }, [auth.status, provider, search, navigate, startSession, updateUser])

  return (
    <section className="page">
      <h1>Signing in</h1>
      {error ? (
        <div className="status status-error" role="alert">
          <p>{error}</p>
          <Link to="/account" className="button">
            Back to Account
          </Link>
        </div>
      ) : (
        <Spinner label={`Finishing ${isRedirectProvider(provider) ? NAMES[provider] : ''} sign-in`} />
      )}
    </section>
  )
}
