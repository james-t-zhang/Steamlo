// @vitest-environment jsdom
import type { GameSearchResponse } from '@steamlo/shared'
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

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(response)),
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
