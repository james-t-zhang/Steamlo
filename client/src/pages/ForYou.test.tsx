// @vitest-environment jsdom
import type { AuthUser, BrowseResponse, RecommendationsResponse } from '@steamlo/shared'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../components/AuthProvider'
import { ForYou } from './ForYou'

const user: AuthUser = {
  id: 'u1',
  email: 'player@example.com',
  firstName: null,
  lastName: null,
  displayName: null,
  avatarUrl: null,
  hasPassword: true,
  hasGoogle: false,
  hasSteam: true,
  hasDiscord: false,
  steamId: '76561197960287930',
  emailVerified: true,
  createdAt: '2026-12-17T00:00:00.000Z',
  onboardingDone: true,
  rankSetupPending: false,
  skipRankConfirmation: false,
}

const game = {
  imageUrl: '',
  headerImageUrl: '',
  price: 'Free to Play',
  reviews: null,
  platforms: { windows: true, mac: false, linux: false },
}

const recs: RecommendationsResponse = {
  basedOn: 'library',
  rows: [
    {
      game: { appId: 730, name: 'Counter-Strike 2', imageUrl: '' },
      genre: null,
      recommendations: [
        { ...game, appId: 1422450, name: 'Deadlock', source: 'community', fans: 3 },
        { ...game, appId: 1172470, name: 'Apex Legends', source: 'steam', fans: null },
      ],
    },
    {
      game: { appId: 216150, name: 'MapleStory', imageUrl: '' },
      genre: 'Platformer',
      recommendations: [{ ...game, appId: 1030300, name: 'Hollow Knight: Silksong', source: 'genre', fans: null }],
    },
  ],
  discover: [
    {
      genre: 'Puzzle',
      insteadOf: 'Shooter',
      games: [{ ...game, appId: 620, name: 'Portal 2', source: 'genre', fans: null }],
    },
  ],
}

const browse = (mode: BrowseResponse['mode'], games: [number, string][]): BrowseResponse => ({
  mode,
  updatedAt: '2026-12-18T12:00:00.000Z',
  genres: ['RPG', 'Platformer'],
  games: games.map(([appId, name]) => ({ ...game, appId, name, players: 3000, growth: mode === 'rising' ? 2.5 : null })),
})

function mockApi(response: RecommendationsResponse) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input)
      if (path === '/api/auth/me') return Response.json(user)
      if (path === '/api/recommendations') return Response.json(response)
      if (path === '/api/games/browse') return Response.json(browse('rising', [[3164500, 'Just Volleyball']]))
      if (path === '/api/games/browse?genres=RPG') return Response.json(browse('genre', [[1245620, 'ELDEN RING']]))
      return Response.json({ error: { code: 'not_found', message: 'nope' } }, { status: 404 })
    }),
  )
}

const renderPage = () =>
  render(
    <MemoryRouter>
      <AuthProvider>
        <ForYou />
      </AuthProvider>
    </MemoryRouter>,
  )

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('For You', () => {
  it('shows a sliding row of recommendations per game played', async () => {
    localStorage.setItem('steamlo.session', 't'.repeat(43))
    mockApi(recs)
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Because you play…' })).toBeTruthy()
    const row = screen.getByRole('region', { name: 'Because you played Counter-Strike 2' })
    expect(within(row).getByRole('link', { name: /Counter-Strike 2/ }).getAttribute('href')).toBe('/games/730')

    const list = within(row).getByRole('list', { name: 'Games like Counter-Strike 2' })
    const cards = within(list).getAllByRole('link')
    expect(cards.map((c) => c.getAttribute('href'))).toEqual(['/games/1422450', '/games/1172470'])
    expect(cards[0]!.textContent).toContain('Steamlo pick')
    expect(cards[0]!.textContent).toContain('Loved by 3 players with your taste')
    expect(cards[1]!.textContent).toContain('Similar on Steam')
  })

  it('labels genre-filled rows with the genre and a hover explanation', async () => {
    localStorage.setItem('steamlo.session', 't'.repeat(43))
    mockApi(recs)
    renderPage()

    const row = await screen.findByRole('region', { name: 'Because you played MapleStory: Platformer' })
    expect(within(row).getByText('Platformer')).toBeTruthy()
    expect(within(row).getByText('Popular in this genre', { exact: false })).toBeTruthy()

    const help = within(row).getByRole('button', { name: 'Why suggested by genre' })
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.mouseEnter(help)
    expect(screen.getByRole('tooltip').textContent).toMatch(/no games in your library, or too few/)
    fireEvent.mouseLeave(help)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('shows Discover rows after the personal ones', async () => {
    localStorage.setItem('steamlo.session', 't'.repeat(43))
    mockApi(recs)
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Discover' })).toBeTruthy()
    const row = screen.getByRole('region', { name: 'Discover Puzzle' })
    expect(row.textContent).toContain('a change from Shooter')
    expect(within(row).getByRole('link', { name: /Portal 2/ }).getAttribute('href')).toBe('/games/620')
  })

  it('shows rising games with a genre filter that resets on leaving, when there is nothing to go on', async () => {
    localStorage.setItem('steamlo.session', 't'.repeat(43))
    mockApi({ basedOn: null, rows: [], discover: [] })
    const { unmount } = renderPage()

    expect(await screen.findByRole('heading', { name: 'Rising now' })).toBeTruthy()
    expect(await screen.findByText(/\+150% players today/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Connect Steam' }).getAttribute('href')).toBe('/account')

    fireEvent.click(screen.getByRole('button', { name: 'RPG' }))
    expect(await screen.findByRole('link', { name: /ELDEN RING/ })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'By genre' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'RPG' }).getAttribute('aria-pressed')).toBe('true')

    unmount()
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Rising now' })).toBeTruthy()
    expect((await screen.findByRole('button', { name: 'RPG' })).getAttribute('aria-pressed')).toBe('false')
  })

  it('asks signed-out visitors to sign in', async () => {
    mockApi(recs)
    renderPage()

    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/account')
    expect(await screen.findByRole('link', { name: /Just Volleyball/ })).toBeTruthy()
  })
})
