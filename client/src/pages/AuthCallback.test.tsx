// @vitest-environment jsdom
import type { AuthSession, AuthUser } from '@steamlo/shared'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../components/AuthProvider'
import { AuthCallback } from './AuthCallback'

const user: AuthUser = {
  id: 'u1',
  email: null,
  firstName: null,
  lastName: null,
  displayName: 'Gabe',
  avatarUrl: null,
  hasPassword: false,
  hasGoogle: false,
  hasSteam: true,
  hasDiscord: false,
  steamId: '76561197960287930',
  emailVerified: false,
  createdAt: '2026-12-17T00:00:00.000Z',
  onboardingDone: true,
  rankSetupPending: false,
  skipRankConfirmation: false,
}
const session: AuthSession = { token: 't'.repeat(43), expiresAt: '2027-01-16T00:00:00.000Z', user }

function mockApi() {
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input)
    if (path === '/api/auth/steam' || path === '/api/auth/discord') return Response.json(session)
    if (path === '/api/auth/me') return Response.json(user)
    if (path === '/api/auth/discord/link') return Response.json({ ...user, hasDiscord: true })
    return Response.json({ error: { code: 'not_found', message: 'nope' } }, { status: 404 })
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <AuthProvider>
        <Routes>
          <Route path="/auth/callback/:provider" element={<AuthCallback />} />
          <Route path="/account" element={<p>Account page</p>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  )
}

const remember = (provider: string, mode: string, state = 'abc123') =>
  sessionStorage.setItem('steamlo.oauth', JSON.stringify({ provider, state, mode }))

const bodyOf = (fetch: ReturnType<typeof mockApi>, path: string) => {
  const call = fetch.mock.calls.find(([p]) => String(p) === path) as unknown as [string, RequestInit] | undefined
  return call ? JSON.parse(call[1].body as string) : undefined
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AuthCallback', () => {
  it('finishes a Steam sign-in with only the openid parameters, then goes to Account', async () => {
    const fetch = mockApi()
    remember('steam', 'signin')
    renderAt('/auth/callback/steam?state=abc123&openid.mode=id_res&openid.claimed_id=x&other=y')

    expect(await screen.findByText('Account page')).toBeTruthy()
    expect(bodyOf(fetch, '/api/auth/steam')).toEqual({ params: { 'openid.mode': 'id_res', 'openid.claimed_id': 'x' } })
    expect(localStorage.getItem('steamlo.session')).toBe(session.token)
    expect(sessionStorage.getItem('steamlo.oauth')).toBeNull()
  })

  it('rejects a response whose state does not match (login CSRF)', async () => {
    const fetch = mockApi()
    remember('steam', 'signin', 'mine')
    renderAt('/auth/callback/steam?state=attacker&openid.mode=id_res')

    expect((await screen.findByRole('alert')).textContent).toMatch(/expired or was opened in a different tab/)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('reports a cancelled Discord sign-in without calling the server', async () => {
    const fetch = mockApi()
    remember('discord', 'signin')
    renderAt('/auth/callback/discord?state=abc123&error=access_denied')

    expect((await screen.findByRole('alert')).textContent).toMatch(/Discord sign-in was cancelled/)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('links Discord to the signed-in account once the session is restored', async () => {
    const fetch = mockApi()
    localStorage.setItem('steamlo.session', session.token)
    remember('discord', 'link')
    renderAt('/auth/callback/discord?state=abc123&code=the-code')

    expect(await screen.findByText('Account page')).toBeTruthy()
    expect(bodyOf(fetch, '/api/auth/discord/link')).toEqual({
      code: 'the-code',
      redirectUri: `${window.location.origin}/auth/callback/discord`,
    })
    const linkCall = fetch.mock.calls.find(([p]) => String(p) === '/api/auth/discord/link') as unknown as [string, RequestInit]
    expect(new Headers(linkCall[1].headers).get('authorization')).toBe(`Bearer ${session.token}`)
  })
})
