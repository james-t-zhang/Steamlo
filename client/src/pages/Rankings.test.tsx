// @vitest-environment jsdom
import type { AuthUser, RankedGame, RankingsResponse } from '@steamlo/shared'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../components/AuthProvider'
import { Rankings } from './Rankings'

const user: AuthUser = {
  id: 'u1',
  email: 'player@example.com',
  firstName: null,
  lastName: null,
  displayName: null,
  avatarUrl: null,
  hasPassword: true,
  hasGoogle: false,
  hasSteam: false,
  hasDiscord: false,
  steamId: null,
  emailVerified: true,
  createdAt: '2026-12-17T00:00:00.000Z',
  onboardingDone: true,
  rankSetupPending: false,
  skipRankConfirmation: false,
}

const ranked = (appId: number, name: string, position: number, score: number, extra: Partial<RankedGame> = {}): RankedGame => ({
  appId,
  name,
  imageUrl: '',
  position,
  score,
  category: score >= 67 ? 'liked' : score >= 34 ? 'okay' : 'disliked',
  review: null,
  hours: null,
  hoursSource: null,
  ...extra,
})

const data: RankingsResponse = {
  steamLinked: false,
  rankings: [
    ranked(1145360, 'Hades', 1, 100, { review: 'Perfect loop.', hours: 40, hoursSource: 'user' }),
    ranked(504230, 'Celeste', 2, 50),
    ranked(367520, 'Hollow Knight', 3, 50),
    ranked(620, 'Portal 2', 4, 0),
  ],
}

function mockApi(response: RankingsResponse, me: AuthUser = user) {
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input)
    if (path === '/api/auth/me' && init?.method !== 'PATCH') return Response.json(me)
    if (path === '/api/auth/me') return Response.json({ ...me, ...JSON.parse(String(init!.body)) })
    if (path === '/api/rankings') return Response.json(response)
    if (path === '/api/rankings/504230' && init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as { review: string | null; hours: number | null }
      return Response.json({ ...response.rankings[1], ...body, hoursSource: body.hours === null ? null : 'user' })
    }
    return Response.json({ error: { code: 'not_found', message: 'nope' } }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const renderPage = () =>
  render(
    <MemoryRouter>
      <AuthProvider>
        <Rankings />
      </AuthProvider>
    </MemoryRouter>,
  )

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('steamlo.session', 't'.repeat(43))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Rankings', () => {
  it('lists score, game and whether there is a review, with ties sharing a score', async () => {
    mockApi(data)
    renderPage()

    const rows = within(await screen.findByRole('list')).getAllByRole('listitem')
    expect(rows.map((r) => within(r).getByLabelText(/^Score/).textContent)).toEqual(['100', '50', '50', '0'])
    expect(within(rows[0]!).getByRole('link', { name: 'Hades' }).getAttribute('href')).toBe('/games/1145360')
    expect(rows[0]!.textContent).toContain('40 hours played')
    // The icon only says whether a review exists, never what it says.
    expect(within(rows[0]!).getByRole('button', { name: 'Edit your review of Hades' })).toBeTruthy()
    expect(rows[0]!.textContent).not.toContain('Perfect loop.')
    expect(within(rows[1]!).getByRole('button', { name: 'Add a review of Celeste' })).toBeTruthy()
  })

  it('adds a review and hours from the row', async () => {
    const fetch = mockApi(data)
    const u = userEvent.setup()
    renderPage()

    await u.click(await screen.findByRole('button', { name: 'Add a review of Celeste' }))
    const dialog = screen.getByRole('dialog', { name: 'Add a review: Celeste' })
    await u.type(within(dialog).getByLabelText('Your review'), 'Tight and kind.')
    await u.type(within(dialog).getByLabelText('Hours played'), '12')
    await u.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('button', { name: 'Edit your review of Celeste' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    const patch = fetch.mock.calls.find(([path]) => String(path) === '/api/rankings/504230')!
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ review: 'Tight and kind.', hours: 12 })
  })

  it('explains inline when hours are not a whole number', async () => {
    mockApi(data)
    const u = userEvent.setup()
    renderPage()

    await u.click(await screen.findByRole('button', { name: 'Add hours played for Celeste' }))
    const hours = screen.getByLabelText('Hours played')
    await u.type(hours, '1.5')
    await u.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert').textContent).toContain('whole number')
    expect(hours.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(hours)
  })

  it('explains what scores mean in a popup', async () => {
    mockApi(data)
    const u = userEvent.setup()
    renderPage()

    await u.click(screen.getByRole('button', { name: 'How scores work' }))
    const help = screen.getByRole('dialog', { name: 'How your scores work' })
    expect(help.textContent).toContain('Scores are relative')
    expect(help.textContent).toContain('Steam’s review ratings')
    await u.click(within(help).getByRole('button', { name: 'Got it' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('offers to resume an unfinished setup, and can dismiss it', async () => {
    mockApi(data, { ...user, rankSetupPending: true })
    const u = userEvent.setup()
    renderPage()

    expect(await screen.findByText(/You left Rank Setup before finishing/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Resume Rank Setup' }).getAttribute('href')).toBe('/rankings/setup')
    await u.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText(/You left Rank Setup/)).toBeNull()
  })

  it('says how to start when nothing is ranked', async () => {
    mockApi({ steamLinked: false, rankings: [] })
    renderPage()
    expect(await screen.findByRole('heading', { name: 'No rankings yet' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Find a game' }).getAttribute('href')).toBe('/')
    expect(screen.getByRole('link', { name: 'Start setup' }).getAttribute('href')).toBe('/rankings/setup')
  })
})
