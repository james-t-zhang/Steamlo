// @vitest-environment jsdom
import type { LibraryGame, LibraryResponse } from '@steamlo/shared'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../components/AuthProvider'
import { testUser } from '../test/fixtures'
import { RankSetup } from './RankSetup'

const game = (appId: number, name: string, extra: Partial<LibraryGame> = {}): LibraryGame => ({
  appId,
  name,
  imageUrl: '',
  hours: 10,
  lastPlayed: new Date().toISOString(),
  price: '$9.99',
  genres: [],
  playModes: ['single'],
  steamDeck: null,
  fullController: false,
  ranked: false,
  ...extra,
})

const library: LibraryResponse = {
  private: false,
  genres: ['RPG', 'Platformer'],
  games: [
    game(1, 'Elden Ring', { hours: 200, genres: ['RPG'] }),
    game(2, 'Celeste', { hours: 12, genres: ['Platformer'] }),
    game(3, 'Hades', { hours: 80, ranked: true }),
    game(4, 'Old Favorite', { hours: 3, lastPlayed: '2020-01-01T00:00:00.000Z' }),
  ],
}

function mockApi(user = testUser(), response: LibraryResponse = library) {
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input)
    if (path === '/api/auth/me' && init?.method !== 'PATCH') return Response.json(user)
    if (path === '/api/auth/me') return Response.json({ ...user, ...JSON.parse(String(init!.body)) })
    if (path === '/api/rankings/library') return Response.json(response)
    return Response.json({ error: { code: 'not_found', message: 'nope' } }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const renderPage = () =>
  render(
    <MemoryRouter>
      <AuthProvider>
        <RankSetup />
      </AuthProvider>
    </MemoryRouter>,
  )

const listed = () =>
  within(screen.getByRole('list', { name: 'Games to rank' }))
    .getAllByRole('checkbox')
    .map((c) => c.closest('label')!.querySelector('.result-name')!.textContent)

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('steamlo.session', 't'.repeat(43))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Rankings: Setup', () => {
  it('leaves already-ranked games out unless asked, and filters by hours, last played and genre', async () => {
    mockApi()
    const u = userEvent.setup()
    renderPage()

    await screen.findByRole('list', { name: 'Games to rank' })
    expect(listed()).toEqual(['Elden Ring', 'Celeste', 'Old Favorite'])

    await u.click(screen.getByRole('checkbox', { name: /Include games/ }))
    expect(listed()).toContain('Hades')
    await u.click(screen.getByRole('checkbox', { name: /Include games/ }))

    await u.selectOptions(screen.getByLabelText('Hours played'), '10')
    expect(listed()).toEqual(['Elden Ring', 'Celeste'])
    await u.click(screen.getByRole('button', { name: 'RPG' }))
    expect(listed()).toEqual(['Elden Ring'])
    expect(screen.getByRole('button', { name: /RPG/ }).getAttribute('aria-pressed')).toBe('true')

    await u.click(screen.getByRole('button', { name: 'Clear filters' }))
    await u.selectOptions(screen.getByLabelText('Last played'), 'older')
    expect(listed()).toEqual(['Old Favorite'])
  })

  it('explains inline when nothing is selected, then starts ranking the chosen games', async () => {
    const fetch = mockApi()
    const u = userEvent.setup()
    renderPage()

    await screen.findByRole('list', { name: 'Games to rank' })
    for (const box of within(screen.getByRole('list', { name: 'Games to rank' })).getAllByRole('checkbox')) await u.click(box)
    await u.click(screen.getByRole('button', { name: 'Rank 0 games' }))
    expect(screen.getByRole('alert').textContent).toBe('Select at least one game to rank.')

    await u.click(screen.getAllByRole('checkbox', { name: /Celeste/ })[0]!)
    await u.click(screen.getByRole('button', { name: 'Rank 1 game' }))
    expect(await screen.findByRole('dialog', { name: 'Ranking Celeste' })).toBeTruthy()
    const saved = fetch.mock.calls.find(([path, init]) => String(path) === '/api/auth/me' && init?.method === 'PATCH')!
    expect(JSON.parse(String(saved[1]!.body))).toEqual({ rankSetupPending: true })
  })

  it('asks to connect Steam when it is not linked', async () => {
    mockApi(testUser({ hasSteam: false, steamId: null }))
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Connect Steam to import your library' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Add games manually' }).getAttribute('href')).toBe('/')
  })

  it('explains how to make a private library visible', async () => {
    mockApi(testUser(), { private: true, games: [], genres: [] })
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Your Steam game details are private' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open Steam privacy settings' })).toBeTruthy()
  })
})
