import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router'
import { Layout } from './components/Layout'
import { EmptyState } from './components/Status'
import { AuthProvider } from './components/AuthProvider'
import { Account } from './pages/Account'
import { AuthCallback } from './pages/AuthCallback'
import { ForYou } from './pages/ForYou'
import { GameDetail } from './pages/GameDetail'
import { Rankings } from './pages/Rankings'
import { RankSetup } from './pages/RankSetup'
import { Search } from './pages/Search'
import { Players } from './pages/Players'

/** The app with its router, as mounted by main.tsx. */
export function Root() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  )
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Search />} />
        <Route path="games/:appId" element={<GameDetail />} />
        <Route path="rankings" element={<Rankings />} />
        <Route path="rankings/setup" element={<RankSetup />} />
        <Route path="for-you" element={<ForYou />} />
        <Route path="players" element={<Players />} />
        <Route path="account" element={<Account />} />
        {/* Old links */}
        <Route path="settings" element={<Navigate to="/account" replace />} />
        <Route path="auth/callback/:provider" element={<AuthCallback />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}

function NotFound() {
  return (
    <section className="page">
      <h1>Page not found</h1>
      <EmptyState
        title="This page doesn’t exist"
        action={
          <Link to="/" className="button">
            Go to Home
          </Link>
        }
      >
        The link may be broken, or the page may have moved. Head home to search for a game.
      </EmptyState>
    </section>
  )
}
