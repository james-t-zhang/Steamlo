// @vitest-environment jsdom
import type { RankAnswer, RankedGame, RankResponse } from '@steamlo/shared'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testUser } from '../test/fixtures'
import { AuthProvider } from './AuthProvider'
import { RankSession, type RankCandidate } from './RankSession'

const hollow = { appId: 367520, name: 'Hollow Knight', imageUrl: '', hours: 30 }
const celeste = { appId: 504230, name: 'Celeste', imageUrl: '', hours: 12 }
const hades = { appId: 1145360, name: 'Hades', imageUrl: '', hours: 80 }
const portal = { appId: 620, name: 'Portal 2', imageUrl: '', hours: 9 }

const queue: RankCandidate[] = [
  { ...hollow, price: '$14.99' },
  { ...portal, price: '$9.99' },
]

const ranked = (game: typeof hollow, score: number): RankedGame => ({
  ...game,
  position: 2,
  score,
  category: 'liked',
  review: null,
  hoursSource: 'steam',
})

interface RankBody {
  appId: number
  category: string
  answers: RankAnswer[]
}

/** Two comparisons for Hollow Knight (Celeste, then Hades); Portal 2 places straight away. */
function mockServer(user = testUser()) {
  const requests: RankBody[] = []
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input)
    if (path === '/api/auth/me' && init?.method !== 'PATCH') return Response.json(user)
    if (path === '/api/auth/me') return Response.json({ ...user, ...JSON.parse(String(init!.body)) })
    if (path !== '/api/rankings') return Response.json({}, { status: 404 })
    const body = JSON.parse(String(init!.body)) as RankBody
    requests.push(body)
    if (body.appId === portal.appId) return Response.json({ status: 'ranked', ranking: ranked(portal, 0) }, { status: 201 })
    const compare = (against: typeof hades, step: number): RankResponse => ({ status: 'compare', game: hollow, against, step })
    if (body.answers.length === 0) return Response.json(compare(celeste, 1))
    if (body.answers.length === 1) return Response.json(compare(hades, 2))
    return Response.json({ status: 'ranked', ranking: ranked(hollow, 67) }, { status: 201 })
  })
  vi.stubGlobal('fetch', fetch)
  return { requests, fetch }
}

function renderSession(onExit = vi.fn()) {
  render(
    <MemoryRouter>
      <AuthProvider>
        <RankSession games={queue} mode="library" onExit={onExit} />
      </AuthProvider>
    </MemoryRouter>,
  )
  return onExit
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('steamlo.session', 't'.repeat(43))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('RankSession', () => {
  it('sorts, compares (rated game on the right), shows the score, then moves to the next game', async () => {
    const { requests } = mockServer()
    const u = userEvent.setup()
    renderSession()

    expect(screen.getByText('Game 1 of 2')).toBeTruthy()
    expect(screen.getByText(/Step 1 of 3/)).toBeTruthy()
    expect(screen.getByRole('group', { name: /Hollow Knight/ }).textContent).toContain('30 h played · $14.99')
    await u.click(screen.getByRole('button', { name: 'I liked it.' }))

    expect(await screen.findByText(/Comparison 1/)).toBeTruthy()
    const [left, right] = screen.getAllByRole('button', { name: /I liked .* more than/ })
    expect(left!.textContent).toContain('I liked Celeste more than Hollow Knight')
    expect(right!.textContent).toContain('I liked Hollow Knight more than Celeste')
    await u.click(right!)
    await u.click(await screen.findByRole('button', { name: /I liked Hades more than Hollow Knight/ }))

    expect(await screen.findByRole('img', { name: 'Score 67 out of 100, liked' })).toBeTruthy()
    expect(screen.getByText(/Step 3 of 3/)).toBeTruthy()
    expect(requests.at(-1)).toEqual({
      appId: hollow.appId,
      category: 'liked',
      answers: [
        { against: celeste.appId, verdict: 'better' },
        { against: hades.appId, verdict: 'worse' },
      ],
      rerank: false,
    })

    await u.click(screen.getByRole('button', { name: 'Next game →' }))
    expect(screen.getByText('Game 2 of 2')).toBeTruthy()
  })

  it('sorts with the arrow keys and by dragging the card', async () => {
    const { requests } = mockServer()
    renderSession()

    const card = screen.getByRole('group', { name: /Hollow Knight/ })
    fireEvent.keyDown(card, { key: 'ArrowDown' })
    await screen.findByText(/Comparison 1/)
    expect(requests[0]!.category).toBe('okay')

    // Back to sorting, then drag the card left onto "I disliked it."
    fireEvent.click(screen.getByRole('button', { name: /Change liked/ }))
    const again = screen.getByRole('group', { name: /Hollow Knight/ })
    again.setPointerCapture = () => {}
    fireEvent.pointerDown(again, { clientX: 300, clientY: 300, pointerId: 1 })
    fireEvent.pointerMove(again, { clientX: 100, clientY: 310, pointerId: 1 })
    fireEvent.pointerUp(again, { pointerId: 1 })
    await screen.findByText(/Comparison 1/)
    expect(requests.at(-1)!.category).toBe('disliked')
  })

  it('skips the score screen once asked to, and saves that choice', async () => {
    const { fetch } = mockServer()
    const u = userEvent.setup()
    renderSession()

    await u.click(screen.getByRole('button', { name: 'I liked it.' }))
    await u.click(await screen.findByRole('button', { name: /They’re about the same/ }))
    await u.click(await screen.findByRole('button', { name: /They’re about the same/ }))
    await u.click(await screen.findByRole('checkbox', { name: /Skip this confirmation/ }))
    const saved = fetch.mock.calls.find(([path, init]) => String(path) === '/api/auth/me' && init?.method === 'PATCH')!
    expect(JSON.parse(String(saved[1]!.body))).toEqual({ skipRankConfirmation: true })

    await u.click(screen.getByRole('button', { name: 'Next game →' }))
    // Portal 2 places immediately: no score screen, straight to "All done".
    await u.click(screen.getByRole('button', { name: 'I disliked it.' }))
    expect(await screen.findByRole('heading', { name: 'All done' })).toBeTruthy()
  })

  it('stops when the close button is pressed', async () => {
    mockServer()
    const onExit = renderSession()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Stop ranking' }))
    expect(onExit).toHaveBeenCalledWith(false)
  })
})
