// Redirect-based sign-in (Steam OpenID, Discord OAuth). The browser leaves for the provider and
// comes back to /auth/callback/:provider, where AuthCallback finishes the job with the server.
//
// A random `state` is remembered in sessionStorage before leaving and must come back unchanged.
// That stops a login CSRF: someone else's login response planted on this browser is ignored.

export type RedirectProvider = 'steam' | 'discord'
export type RedirectMode = 'signin' | 'link'

interface PendingRedirect {
  provider: RedirectProvider
  state: string
  mode: RedirectMode
}

const STORAGE_KEY = 'steamlo.oauth'
const STEAM_OPENID_URL = 'https://steamcommunity.com/openid/login'
const DISCORD_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize'
const IDENTIFIER_SELECT = 'http://specs.openid.net/auth/2.0/identifier_select'

export function callbackUrl(provider: RedirectProvider): string {
  return `${window.location.origin}/auth/callback/${provider}`
}

function remember(provider: RedirectProvider, mode: RedirectMode): string {
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ provider, state, mode } satisfies PendingRedirect))
  return state
}

/** Sends the browser to Steam's sign-in page. */
export function startSteam(mode: RedirectMode) {
  const state = remember('steam', mode)
  const url = new URL(STEAM_OPENID_URL)
  url.search = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'checkid_setup',
    'openid.return_to': `${callbackUrl('steam')}?state=${state}`,
    'openid.realm': window.location.origin,
    'openid.identity': IDENTIFIER_SELECT,
    'openid.claimed_id': IDENTIFIER_SELECT,
  }).toString()
  window.location.assign(url)
}

/** Sends the browser to Discord's consent page, asking only for `identify email`. */
export function startDiscord(clientId: string, mode: RedirectMode) {
  const state = remember('discord', mode)
  const url = new URL(DISCORD_AUTHORIZE_URL)
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: 'identify email',
    redirect_uri: callbackUrl('discord'),
    state,
  }).toString()
  window.location.assign(url)
}

/**
 * Returns the pending redirect if `state` matches the one saved before leaving, and forgets it
 * either way so a callback URL can't be used twice.
 */
export function takePendingRedirect(provider: RedirectProvider, state: string | null): PendingRedirect | null {
  let pending: PendingRedirect | null = null
  try {
    pending = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as PendingRedirect | null
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    return null
  }
  if (!pending || !state || pending.provider !== provider || pending.state !== state) return null
  return pending
}
