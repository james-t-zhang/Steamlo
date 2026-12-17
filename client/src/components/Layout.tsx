import { useLayoutEffect, useRef } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { Onboarding } from './Onboarding'
import { useScrollRestoration } from '../lib/scroll'
import { ErrorBoundary } from './ErrorBoundary'
import { ThemeToggle } from './ThemeToggle'

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: '⌂' },
  { to: '/rankings', label: 'Rankings', icon: '★' },
  { to: '/for-you', label: 'For You', icon: '✦' },
  { to: '/players', label: 'Players', icon: '♟' },
  { to: '/account', label: 'Account', icon: '☺' },
] as const

/** Inset of the highlight inside each bottom-bar tab on mobile. */
const MOBILE_INSET = 6

/**
 * Moves one shared highlight behind the active tab, so switching tabs slides it across
 * (see .nav-indicator). Writes styles directly: it tracks the DOM, so no re-render is needed.
 */
function useNavIndicator(pathname: string) {
  const navRef = useRef<HTMLElement>(null)
  const indicatorRef = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const nav = navRef.current
    const indicator = indicatorRef.current
    if (!nav || !indicator) return

    function place(animate: boolean) {
      const active = nav!.querySelector<HTMLElement>('.nav-link.active')
      const el = indicator!
      // Pages outside the menu (a game's page, a sign-in callback) highlight nothing.
      if (!active) {
        el.style.opacity = '0'
        return
      }
      const inset = window.matchMedia('(min-width: 768px)').matches ? 0 : MOBILE_INSET
      el.classList.toggle('nav-indicator-animate', animate)
      el.style.opacity = '1'
      el.style.width = `${active.offsetWidth - inset * 2}px`
      el.style.height = `${active.offsetHeight - inset * 2}px`
      el.style.transform = `translate(${active.offsetLeft + inset}px, ${active.offsetTop + inset}px)`
    }

    // Slide between tabs, but appear in place on first load.
    place(indicator.dataset.placed === 'true')
    indicator.dataset.placed = 'true'

    const onResize = () => place(false)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [pathname])

  return { navRef, indicatorRef }
}

/** App shell: top bar on desktop, bottom tab bar on mobile (see index.css). */
export function Layout() {
  const { pathname } = useLocation()
  const { navRef, indicatorRef } = useNavIndicator(pathname)
  useScrollRestoration()

  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/" className="brand">
          Steam<span>lo</span>
        </NavLink>
        <nav ref={navRef} className="nav" aria-label="Main">
          <span ref={indicatorRef} className="nav-indicator" aria-hidden="true" />
          {NAV_ITEMS.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'} className="nav-link">
              <span className="nav-icon" aria-hidden="true">
                {item.icon}
              </span>
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <ThemeToggle />
      </header>
      <main className="content">
        <ErrorBoundary key={pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
      <Onboarding />
    </div>
  )
}
