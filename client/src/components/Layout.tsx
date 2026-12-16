import { NavLink, Outlet } from 'react-router'

const NAV_ITEMS = [
  { to: '/', label: 'Search', icon: '⌕' },
  { to: '/rankings', label: 'Rankings', icon: '★' },
  { to: '/settings', label: 'Settings', icon: '⚙' },
] as const

/** App shell: top bar on desktop, bottom tab bar on mobile (see index.css). */
export function Layout() {
  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/" className="brand">
          Steam<span>lo</span>
        </NavLink>
        <nav className="nav" aria-label="Main">
          {NAV_ITEMS.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'} className="nav-link">
              <span className="nav-icon" aria-hidden="true">
                {item.icon}
              </span>
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  )
}
