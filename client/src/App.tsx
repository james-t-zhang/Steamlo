import { BrowserRouter, Link, Route, Routes } from 'react-router'
import { Layout } from './components/Layout'
import { GameDetail } from './pages/GameDetail'
import { Rankings } from './pages/Rankings'
import { Search } from './pages/Search'
import { Settings } from './pages/Settings'

/** The app with its router, as mounted by main.tsx. */
export function Root() {
  return (
    <BrowserRouter>
      <App />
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
        <Route path="settings" element={<Settings />} />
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
