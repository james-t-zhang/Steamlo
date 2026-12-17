// @vitest-environment jsdom
import type { AuthUser } from '@steamlo/shared'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testUser } from '../test/fixtures'
import { AuthProvider } from './AuthProvider'
import { Onboarding } from './Onboarding'

function mockApi(user: AuthUser) {
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== '/api/auth/me') return Response.json({}, { status: 404 })
    if (init?.method !== 'PATCH') return Response.json(user)
    return Response.json({ ...user, ...JSON.parse(String(init.body)) })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const renderShell = () =>
  render(
    <MemoryRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Onboarding />} />
          <Route path="/rankings/setup" element={<h1>Setup page</h1>} />
        </Routes>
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

describe('Onboarding', () => {
  it('asks a new account without Steam to connect it first', async () => {
    const fetch = mockApi(testUser({ onboardingDone: false, hasSteam: false, steamId: null }))
    const u = userEvent.setup()
    renderShell()

    expect(await screen.findByRole('heading', { name: 'Connect Steam for easy rankings and more features?' })).toBeTruthy()
    expect(screen.getByText(/Step 1 of 2/)).toBeTruthy()
    await u.click(screen.getByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    const saved = fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')!
    expect(JSON.parse(String(saved[1]!.body))).toEqual({ onboardingDone: true })
  })

  it('starts Steam accounts at step 2 and opens setup on yes', async () => {
    mockApi(testUser({ onboardingDone: false }))
    const u = userEvent.setup()
    renderShell()

    expect(await screen.findByRole('heading', { name: 'Import your library and rank your games?' })).toBeTruthy()
    expect(screen.getByText(/Step 2 of 2/)).toBeTruthy()
    await u.click(screen.getByRole('button', { name: 'Import library' }))
    expect(await screen.findByRole('heading', { name: 'Setup page' })).toBeTruthy()
  })

  it('stays out of the way once answered', async () => {
    mockApi(testUser())
    renderShell()
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
