import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router'
import { Layout } from './components/Layout'
import { AuthProvider } from './components/AuthProvider'
import { Account } from './pages/Account'
import { AuthCallback } from './pages/AuthCallback'
import { ForYou } from './pages/ForYou'
import { GameDetail } from './pages/GameDetail'
import { Rankings } from './pages/Rankings'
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
      <Link to="/">Go to search</Link>
    </section>
  )
}
