// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { setTheme } from '../lib/theme'
import { ThemeToggle } from './ThemeToggle'

afterEach(cleanup)

describe('ThemeToggle', () => {
  it('switches between dark and light and remembers the choice', async () => {
    setTheme('dark')
    render(<ThemeToggle />)
    const toggle = screen.getByRole('switch', { name: 'Dark mode' })
    expect(toggle).toHaveProperty('ariaChecked', 'true')

    await userEvent.click(toggle)
    expect(toggle).toHaveProperty('ariaChecked', 'false')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem('steamlo.theme')).toBe('light')

    await userEvent.click(toggle)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('steamlo.theme')).toBe('dark')
  })
})
