import { beforeEach } from 'vitest'
import { clearAsyncCache } from '../lib/hooks'

// Pages cache API results for back navigation; each test starts with a clean cache.
beforeEach(() => {
  clearAsyncCache()
  if (typeof window !== 'undefined') window.sessionStorage.clear()
})
