import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router'

// Scroll restoration for client-side navigation. New pages open at the top; Back and Forward
// return to exactly where you were. Positions are saved per history entry (location.key) in
// sessionStorage, so they also survive a reload.

const STORAGE_KEY = 'steamlo.scroll'
/** Content can arrive a moment after navigation (images, async data): keep trying this long. */
const RESTORE_WINDOW_MS = 1000

function readPositions(): Record<string, number> {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

function savePosition(key: string, y: number) {
  try {
    const positions = readPositions()
    positions[key] = y
    // Keep the most recent entries only.
    const keys = Object.keys(positions)
    for (const old of keys.slice(0, Math.max(0, keys.length - 100))) delete positions[old]
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(positions))
  } catch {
    // Storage unavailable: back navigation just starts at the top.
  }
}

export function useScrollRestoration() {
  const location = useLocation()
  const navigationType = useNavigationType()
  const currentKey = useRef(location.key)

  // We handle it; the browser's own restoration would fight ours.
  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual'
  }, [])

  // Record the position as the user scrolls (once per frame at most).
  useEffect(() => {
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => savePosition(currentKey.current, window.scrollY))
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  useLayoutEffect(() => {
    currentKey.current = location.key
    // Typing in the search box replaces the entry; that shouldn't move the page.
    if (navigationType === 'REPLACE') return
    if (navigationType === 'PUSH') {
      window.scrollTo(0, 0)
      return
    }
    // Back/Forward (or a reload): go to the saved spot, retrying while the page fills in.
    const target = readPositions()[location.key] ?? 0
    const started = performance.now()
    let frame = 0
    const restore = () => {
      window.scrollTo(0, target)
      if (Math.abs(window.scrollY - target) > 1 && performance.now() - started < RESTORE_WINDOW_MS) {
        frame = requestAnimationFrame(restore)
      }
    }
    restore()
    // Stop retrying if the user starts scrolling themselves.
    const stop = () => cancelAnimationFrame(frame)
    window.addEventListener('wheel', stop, { passive: true, once: true })
    window.addEventListener('touchstart', stop, { passive: true, once: true })
    return () => {
      stop()
      window.removeEventListener('wheel', stop)
      window.removeEventListener('touchstart', stop)
    }
  }, [location.key, navigationType])
}
