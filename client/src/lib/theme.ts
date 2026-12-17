import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'steamlo.theme'
const META_COLORS: Record<Theme, string> = { dark: '#0f141b', light: '#f4f6f9' }
const listeners = new Set<() => void>()

function readStored(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

function systemTheme(): Theme {
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

let current: Theme = typeof window === 'undefined' ? 'dark' : (readStored() ?? systemTheme())

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META_COLORS[theme])
}

if (typeof document !== 'undefined') apply(current)

export function setTheme(theme: Theme) {
  current = theme
  apply(theme)
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // Private mode or storage disabled: the choice just won't persist.
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Current theme; re-renders when it changes. Defaults to the OS preference. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, () => current, () => 'dark')
}
