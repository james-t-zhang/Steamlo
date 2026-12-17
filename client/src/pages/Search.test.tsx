// @vitest-environment jsdom
import type { GameSearchResponse, TrendingResponse } from '@steamlo/shared'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Root } from '../App'

const response: GameSearchResponse = {
  query: 'maplestory',
  results: [
    {
      appId: 216150,
      name: 'MapleStory',
      imageUrl: '',
      price: 'Free to Play',
      reviews: { label: 'Mixed', percentPositive: 60, count: 16769 },
      platforms: { windows: true, mac: false, linux: false },
    },
  ],
}

const trending: TrendingResponse = {
  updatedAt: '2026-12-16T00:00:00.000Z',
  games: [
    {
      ...response.results[0]!,
      appId: 730,
      name: 'Counter-Strike 2',
      rank: 1,
      rankChange: 0,
      peakPlayers: 1216964,
      headerImageUrl: '',
    },
    {
      ...response.results[0]!,
      appId: 2694490,
      name: 'Path of Exile 2',
      rank: 2,
      rankChange: 79,
      peakPlayers: 544095,
      headerImageUrl: '',
    },
  ],
}

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) =>
      Response.json(String(input).startsWith('/api/games/trending') ? trending : response),
    ),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('searches as you type and renders results', async () => {
  const user = userEvent.setup()
  render(<Root />)

  const input = screen.getByRole('searchbox', { name: 'Search Steam games' })
  await user.type(input, 'maplestory')

  expect(input).toHaveProperty('value', 'maplestory')
  expect(new URLSearchParams(window.location.search).get('q')).toBe('maplestory')

  const link = await screen.findByRole('link', { name: /MapleStory/ })
  expect(link.getAttribute('href')).toBe('/games/216150')
  expect(screen.getByText('Mixed')).toBeTruthy()
  expect(screen.getByText('Free to Play')).toBeTruthy()
})

it('shows trending games until you search', async () => {
  const user = userEvent.setup()
  render(<Root />)

  expect(await screen.findByRole('heading', { name: 'Trending on Steam' })).toBeTruthy()
  expect(screen.getByText(/updated Dec 16/)).toBeTruthy()
  const cs = screen.getByRole('link', { name: /Counter-Strike 2/ })
  expect(cs.getAttribute('href')).toBe('/games/730')
  expect(cs.textContent).toContain('#1')
  expect(cs.textContent).toContain('1.2M peak players')
  expect(screen.getByLabelText('Up 79 since last week')).toBeTruthy()

  await user.type(screen.getByRole('searchbox', { name: 'Search Steam games' }), 'maplestory')
  await screen.findByRole('link', { name: /MapleStory/ })
  expect(screen.queryByRole('heading', { name: 'Trending on Steam' })).toBeNull()
})
