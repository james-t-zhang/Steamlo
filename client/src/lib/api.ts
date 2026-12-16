import type {
  ApiError,
  GameDetails,
  GameSearchResponse,
  OwnedGamesResponse,
  PlayerSummary,
  ResolvedProfile,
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

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${BASE_URL}${path}`, { signal, headers: { Accept: 'application/json' } })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiRequestError(0, 'network', 'Could not reach the Steamlo server')
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | null
    throw new ApiRequestError(
      res.status,
      body?.error.code ?? 'unknown',
      body?.error.message ?? `Request failed (HTTP ${res.status})`,
    )
  }
  return (await res.json()) as T
}

export const api = {
  searchGames: (q: string, signal?: AbortSignal) =>
    get<GameSearchResponse>(`/api/games/search?q=${encodeURIComponent(q)}`, signal),
  getGame: (appId: number, signal?: AbortSignal) => get<GameDetails>(`/api/games/${appId}`, signal),
  resolveProfile: (q: string, signal?: AbortSignal) =>
    get<ResolvedProfile>(`/api/players/resolve?q=${encodeURIComponent(q)}`, signal),
  getPlayer: (steamId: string, signal?: AbortSignal) => get<PlayerSummary>(`/api/players/${steamId}`, signal),
  getOwnedGames: (steamId: string, signal?: AbortSignal) =>
    get<OwnedGamesResponse>(`/api/players/${steamId}/games`, signal),
}
