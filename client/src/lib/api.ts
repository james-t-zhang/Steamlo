import type {
  ApiError,
  AuthProviders,
  AuthSession,
  AuthUser,
  BrowseResponse,
  GameDetails,
  GameSearchResponse,
  Genre,
  LibraryResponse,
  OAuthProvider,
  OAuthRequestBodies,
  OwnedGamesResponse,
  PlayerSummary,
  RankAnswer,
  RankCategory,
  RankedGame,
  RankingsResponse,
  RankResponse,
  RecommendationsResponse,
  ResolvedProfile,
  TrendingResponse,
  UpdatePreferencesRequest,
  UpdateRankingRequest,
  VerificationRequired,
} from '@steamlo/shared'

const BASE_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

export class ApiRequestError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
  }
}

/** Session token sent with every request. Managed by AuthProvider. */
// Kept in hot-reload data too, or editing this file in dev drops the token while the app still looks signed in.
let authToken: string | null = (import.meta.hot?.data.authToken as string | null | undefined) ?? null
export function setAuthToken(token: string | null) {
  authToken = token
  if (import.meta.hot) import.meta.hot.data.authToken = token
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH'
  body?: unknown
  signal?: AbortSignal
}

async function request<T>(path: string, { method = 'GET', body, signal }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (authToken) headers.Authorization = `Bearer ${authToken}`

  let res: Response
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiRequestError(0, 'network', 'Can’t reach Steamlo. Check your internet connection and try again.')
  }

  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as ApiError | null
    throw new ApiRequestError(
      res.status,
      payload?.error.code ?? 'unknown',
      payload?.error.message ?? 'Something went wrong on our end. Try again in a moment.',
    )
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

const get = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal })

export const api = {
  searchGames: (q: string, signal?: AbortSignal) =>
    get<GameSearchResponse>(`/api/games/search?q=${encodeURIComponent(q)}`, signal),
  getGame: (appId: number, signal?: AbortSignal) => get<GameDetails>(`/api/games/${appId}`, signal),
  getTrending: (signal?: AbortSignal) => get<TrendingResponse>('/api/games/trending', signal),
  getRankings: (signal?: AbortSignal) => get<RankingsResponse>('/api/rankings', signal),
  /** One step of placing a game: send every answer so far, get the next comparison or the result. */
  rank: (appId: number, category: RankCategory, answers: RankAnswer[], rerank = false) =>
    request<RankResponse>('/api/rankings', { method: 'POST', body: { appId, category, answers, rerank } }),
  getLibrary: (signal?: AbortSignal) => get<LibraryResponse>('/api/rankings/library', signal),
  updateRanking: (appId: number, changes: UpdateRankingRequest) =>
    request<RankedGame>(`/api/rankings/${appId}`, { method: 'PATCH', body: changes }),
  getRecommendations: (signal?: AbortSignal) => get<RecommendationsResponse>('/api/recommendations', signal),
  /** Rising games, or with genres, the most popular games in any of them. */
  browse: (genres: Genre[], signal?: AbortSignal) =>
    get<BrowseResponse>(genres.length > 0 ? `/api/games/browse?genres=${encodeURIComponent(genres.join(','))}` : '/api/games/browse', signal),
  resolveProfile: (q: string, signal?: AbortSignal) =>
    get<ResolvedProfile>(`/api/players/resolve?q=${encodeURIComponent(q)}`, signal),
  getPlayer: (steamId: string, signal?: AbortSignal) => get<PlayerSummary>(`/api/players/${steamId}`, signal),
  getOwnedGames: (steamId: string, signal?: AbortSignal) =>
    get<OwnedGamesResponse>(`/api/players/${steamId}/games`, signal),

  auth: {
    providers: (signal?: AbortSignal) => get<AuthProviders>('/api/auth/providers', signal),
    signUp: (email: string, password: string) =>
      request<VerificationRequired>('/api/auth/signup', { method: 'POST', body: { email, password } }),
    /** Resolves to a session, or to VerificationRequired if the email still needs confirming. */
    signIn: (email: string, password: string) =>
      request<AuthSession | VerificationRequired>('/api/auth/signin', { method: 'POST', body: { email, password } }),
    /** Sign in (or sign up) with Google, Steam or Discord. */
    signInWith: <P extends OAuthProvider>(provider: P, body: OAuthRequestBodies[P]) =>
      request<AuthSession>(`/api/auth/${provider}`, { method: 'POST', body }),
    /** Add Google, Steam or Discord to the signed-in account. */
    link: <P extends OAuthProvider>(provider: P, body: OAuthRequestBodies[P]) =>
      request<AuthUser>(`/api/auth/${provider}/link`, { method: 'POST', body }),
    requestCode: (email: string) => request<{ ok: true }>('/api/auth/code', { method: 'POST', body: { email } }),
    verifyCode: (email: string, code: string) =>
      request<AuthSession>('/api/auth/code/verify', { method: 'POST', body: { email, code } }),
    me: (signal?: AbortSignal) => get<AuthUser>('/api/auth/me', signal),
    updatePreferences: (changes: UpdatePreferencesRequest) =>
      request<AuthUser>('/api/auth/me', { method: 'PATCH', body: changes }),
    signOut: () => request<void>('/api/auth/signout', { method: 'POST' }),
    setPassword: (newPassword: string, currentPassword?: string) =>
      request<AuthUser>('/api/auth/password', { method: 'PUT', body: { newPassword, currentPassword } }),
  },
}
