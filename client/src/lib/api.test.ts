import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiRequestError } from './api'

function stubFetch(impl: () => Promise<Response>) {
  const fn = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => impl())
  vi.stubGlobal('fetch', fn)
  return fn
}

afterEach(() => vi.unstubAllGlobals())

describe('api', () => {
  it('encodes the search query', async () => {
    const fetch = stubFetch(async () => Response.json({ query: 'a&b', results: [] }))
    await api.searchGames('a&b')
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/games/search?q=a%26b')
  })

  it('surfaces the server error message', async () => {
    stubFetch(async () => Response.json({ error: { code: 'not_found', message: 'No Steam app with id 1' } }, { status: 404 }))
    await expect(api.getGame(1)).rejects.toMatchObject({
      name: 'ApiRequestError',
      status: 404,
      code: 'not_found',
      message: 'No Steam app with id 1',
    })
  })

  it('handles non-JSON error bodies', async () => {
    stubFetch(async () => new Response('Bad Gateway', { status: 502 }))
    await expect(api.getGame(1)).rejects.toMatchObject({ status: 502, message: 'Something went wrong on our end. Try again in a moment.' })
  })

  it('reports network failures as ApiRequestError', async () => {
    stubFetch(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(api.getGame(1)).rejects.toBeInstanceOf(ApiRequestError)
  })
})
