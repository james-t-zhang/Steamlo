// @vitest-environment jsdom
import type { AuthSession, AuthUser } from '@steamlo/shared'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountPanel } from './AccountPanel'
import { AuthProvider } from './AuthProvider'

const user: AuthUser = {
  id: 'u1',
  email: 'player@example.com',
  firstName: null,
  lastName: null,
  displayName: null,
  avatarUrl: null,
  hasPassword: false,
  hasGoogle: false,
  hasSteam: false,
  hasDiscord: false,
  steamId: null,
  emailVerified: true,
  createdAt: '2026-12-16T00:00:00.000Z',
  onboardingDone: true,
  rankSetupPending: false,
  skipRankConfirmation: false,
}
const session: AuthSession = { token: 't'.repeat(43), expiresAt: '2027-01-15T00:00:00.000Z', user }

type Handler = (path: string, init: RequestInit) => Response | undefined

const notFound = () => Response.json({ error: { code: 'not_found', message: 'nope' } }, { status: 404 })

const noProviders = { google: null, steam: false, discord: null }

/** Fake API. Unhandled paths 404, and /providers defaults to no third-party sign-in. */
function mockServer(handler: Handler) {
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = String(input)
    const res = handler(path, init)
    if (res) return res
    if (path === '/api/auth/providers') return Response.json(noProviders)
    return notFound()
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

function bodyOf(fetch: ReturnType<typeof mockServer>, path: string) {
  const call = fetch.mock.calls.find(([p]) => p === path)
  return call ? JSON.parse(call[1]!.body as string) : undefined
}

const renderPanel = () =>
  render(
    <AuthProvider>
      <AccountPanel />
    </AuthProvider>,
  )

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete window.google
})

describe('AccountPanel', () => {
  it('creating a password account asks for the emailed code, then signs in', async () => {
    const fetch = mockServer((path) => {
      if (path === '/api/auth/signup') return Response.json({ verificationRequired: true, email: 'player@example.com' }, { status: 202 })
      if (path === '/api/auth/code/verify') return Response.json({ ...session, user: { ...user, hasPassword: true } })
    })
    const u = userEvent.setup()
    renderPanel()

    await u.click(screen.getByRole('button', { name: 'Create an account' }))
    await u.type(screen.getByLabelText('Email'), 'player@example.com')
    await u.type(screen.getByLabelText('Password'), 'correct horse battery')
    await u.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByRole('heading', { name: 'Confirm your email' })).toBeTruthy()
    await u.type(screen.getByLabelText('Code'), '654321')
    await u.click(screen.getByRole('button', { name: 'Confirm and sign in' }))

    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeTruthy()
    expect(bodyOf(fetch, '/api/auth/code/verify')).toEqual({ email: 'player@example.com', code: '654321' })
    expect(localStorage.getItem('steamlo.session')).toBe(session.token)
  })

  it('signing in to an unverified account shows the code step', async () => {
    mockServer((path) =>
      path === '/api/auth/signin'
        ? Response.json({ verificationRequired: true, email: 'player@example.com' }, { status: 202 })
        : undefined,
    )
    const u = userEvent.setup()
    renderPanel()

    await u.type(screen.getByLabelText('Email'), 'player@example.com')
    await u.type(screen.getByLabelText('Password'), 'correct horse battery')
    await u.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Confirm your email' })).toBeTruthy()
  })

  it('signs in with an emailed code and signs out again', async () => {
    const fetch = mockServer((path) => {
      if (path === '/api/auth/code') return Response.json({ ok: true }, { status: 202 })
      if (path === '/api/auth/code/verify') return Response.json(session)
      if (path === '/api/auth/signout') return new Response(null, { status: 204 })
    })
    const u = userEvent.setup()
    renderPanel()

    await u.click(screen.getByRole('tab', { name: 'One-Time Code' }))
    await u.type(screen.getByLabelText('Email'), 'player@example.com')
    await u.click(screen.getByRole('button', { name: 'Send code' }))

    await u.type(await screen.findByLabelText('Code'), '12a3456')
    expect(screen.getByLabelText('Code')).toHaveProperty('value', '123456')
    await u.click(screen.getByRole('button', { name: 'Sign in' }))

    await u.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('tab', { name: 'Email & Password' })).toBeTruthy()
    expect(localStorage.getItem('steamlo.session')).toBeNull()
    const signOutCall = fetch.mock.calls.find(([path]) => path === '/api/auth/signout')!
    expect((signOutCall[1]!.headers as Record<string, string>).Authorization).toBe(`Bearer ${session.token}`)
  })

  it('shows the Google button when configured and signs in with its credential', async () => {
    let googleCallback: ((r: { credential: string }) => void) | undefined
    const initialize = vi.fn((opts: { client_id: string; callback: (r: { credential: string }) => void }) => {
      googleCallback = opts.callback
    })
    window.google = { accounts: { id: { initialize, renderButton: vi.fn() } } }

    const googleUser = { ...user, firstName: 'Ada', lastName: 'Lovelace', hasGoogle: true }
    const fetch = mockServer((path) => {
      if (path === '/api/auth/providers') return Response.json({ ...noProviders, google: { clientId: 'client-123' } })
      if (path === '/api/auth/google') return Response.json({ ...session, user: googleUser })
    })
    renderPanel()

    await vi.waitFor(() => expect(initialize).toHaveBeenCalled())
    expect(initialize.mock.calls[0]![0].client_id).toBe('client-123')

    await act(async () => googleCallback!({ credential: 'google-id-token' }))
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy()
    expect(bodyOf(fetch, '/api/auth/google')).toEqual({ idToken: 'google-id-token' })
  })

  it('shows the server error for a wrong password', async () => {
    mockServer((path) =>
      path === '/api/auth/signin'
        ? Response.json({ error: { code: 'invalid_credentials', message: 'Incorrect email or password' } }, { status: 401 })
        : undefined,
    )
    const u = userEvent.setup()
    renderPanel()

    await u.type(screen.getByLabelText('Email'), 'player@example.com')
    await u.type(screen.getByLabelText('Password'), 'wrong password')
    await u.click(screen.getByRole('button', { name: 'Sign in' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Incorrect email or password')
  })

  it('restores a saved session on load', async () => {
    localStorage.setItem('steamlo.session', session.token)
    mockServer((path) => (path === '/api/auth/me' ? Response.json(user) : undefined))
    renderPanel()
    expect(await screen.findByText('player@example.com')).toBeTruthy()
  })

  it('forgets a saved token the server rejects', async () => {
    localStorage.setItem('steamlo.session', session.token)
    mockServer((path) =>
      path === '/api/auth/me' ? Response.json({ error: { code: 'unauthorized', message: 'Sign in' } }, { status: 401 }) : undefined,
    )
    renderPanel()
    expect(await screen.findByRole('tab', { name: 'Email & Password' })).toBeTruthy()
    expect(localStorage.getItem('steamlo.session')).toBeNull()
  })

  it('lists Google, Steam and Discord in that order when configured', async () => {
    window.google = { accounts: { id: { initialize: vi.fn(), renderButton: vi.fn() } } }
    mockServer((path) =>
      path === '/api/auth/providers'
        ? Response.json({ google: { clientId: 'g' }, steam: true, discord: { clientId: 'd' } })
        : undefined,
    )
    const { container } = renderPanel()

    await screen.findByRole('button', { name: 'Continue with Discord' })
    const list = container.querySelector('.alt-logins')!
    const order = [...list.children].map((el) =>
      el.querySelector('.google-button') ? 'google' : (el.textContent ?? '').replace('Continue with ', ''),
    )
    expect(order).toEqual(['google', 'Steam', 'Discord'])
  })

  it('shows a Steam-only account and offers to connect the others', async () => {
    localStorage.setItem('steamlo.session', session.token)
    const steamUser = { ...user, email: null, emailVerified: false, displayName: 'Gabe', hasSteam: true, steamId: '76561197960287930' }
    mockServer((path) => {
      if (path === '/api/auth/me') return Response.json(steamUser)
      if (path === '/api/auth/providers') return Response.json({ google: null, steam: true, discord: { clientId: 'd' } })
      return undefined
    })
    renderPanel()

    expect(await screen.findByText('Gabe')).toBeTruthy()
    expect(screen.getByText('No email on this account')).toBeTruthy()
    expect(screen.getByText('Sign in with: Steam')).toBeTruthy()
    expect(await screen.findByRole('button', { name: 'Connect Discord' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Connect Steam' })).toBeNull()
    expect(screen.queryByText(/password/i)).toBeNull()
  })

  it('shows email mistakes beside the Send code button instead of a browser popup', async () => {
    const u = userEvent.setup()
    const fetch = mockServer(() => undefined)
    renderPanel()

    await u.click(screen.getByRole('tab', { name: 'One-Time Code' }))
    const input = screen.getByLabelText('Email')
    await u.click(screen.getByRole('button', { name: 'Send code' }))
    expect(screen.getByRole('alert').textContent).toBe('Enter your email address.')

    await u.type(input, 'not-an-email')
    expect(screen.queryByRole('alert')).toBeNull() // typing clears it
    await u.click(screen.getByRole('button', { name: 'Send code' }))

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('Enter a valid email, like name@example.com.')
    expect(alert.closest('.form-action')?.querySelector('button')?.textContent).toBe('Send code')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(input.getAttribute('aria-describedby')).toBe(alert.id)
    expect(fetch.mock.calls.some(([path]) => path === '/api/auth/code')).toBe(false)
  })

  it('points at the first problem in the password form, beside the button, and focuses that field', async () => {
    const u = userEvent.setup()
    const fetch = mockServer(() => undefined)
    renderPanel()

    await u.click(screen.getByRole('button', { name: 'Create an account' }))
    const email = screen.getByLabelText('Email')
    const password = screen.getByLabelText('Password')
    await u.click(screen.getByRole('button', { name: 'Create account' }))
    expect(screen.getByRole('alert').textContent).toBe('Enter your email address.')
    expect(document.activeElement).toBe(email)

    await u.type(email, 'player@example.com')
    await u.type(password, 'short')
    await u.click(screen.getByRole('button', { name: 'Create account' }))
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('Use at least 8 characters for your password.')
    expect(document.activeElement).toBe(password)
    expect(password.getAttribute('aria-invalid')).toBe('true')
    expect(password.getAttribute('aria-describedby')).toBe('password-hint password-form-error')
    expect(email.getAttribute('aria-invalid')).toBeNull()
    // What was typed stays put.
    expect((email as HTMLInputElement).value).toBe('player@example.com')
    expect(fetch.mock.calls.some(([path]) => path === '/api/auth/signup')).toBe(false)
  })
})
