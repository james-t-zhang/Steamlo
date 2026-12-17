// @vitest-environment jsdom
import type { AuthUser, RecommendationsResponse } from '@steamlo/shared'
import { cleanup, render, screen, within } from '@testing-library/react'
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
      recommendations: [
        { ...game, appId: 1422450, name: 'Deadlock', source: 'community', fans: 3 },
        { ...game, appId: 1172470, name: 'Apex Legends', source: 'steam', fans: null },
      ],
    },
  ],
}

function mockApi(response: RecommendationsResponse) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input)
      if (path === '/api/auth/me') return Response.json(user)
      if (path === '/api/recommendations') return Response.json(response)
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

    expect(await screen.findByText('You played these games…')).toBeTruthy()
    const row = screen.getByRole('region', { name: 'Because you played Counter-Strike 2' })
    expect(within(row).getByRole('link', { name: /Counter-Strike 2/ }).getAttribute('href')).toBe('/games/730')

    const list = within(row).getByRole('list', { name: 'Games like Counter-Strike 2' })
    const cards = within(list).getAllByRole('link')
    expect(cards.map((c) => c.getAttribute('href'))).toEqual(['/games/1422450', '/games/1172470'])
    expect(cards[0]!.textContent).toContain('Steamlo pick')
    expect(cards[0]!.textContent).toContain('Loved by 3 players with your taste')
    expect(cards[1]!.textContent).toContain('Similar on Steam')
  })

  it('explains how to get recommendations when there is nothing to go on', async () => {
    localStorage.setItem('steamlo.session', 't'.repeat(43))
    mockApi({ basedOn: null, rows: [] })
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Nothing to go on yet' })).toBeTruthy()
  })

  it('asks signed-out visitors to sign in', async () => {
    mockApi(recs)
    renderPage()

    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/account')
  })
})
