import { beforeEach } from 'vitest'
import { clearAsyncCache } from '../lib/hooks'

// Pages cache API results for back navigation; each test starts with a clean cache.
beforeEach(() => {
  clearAsyncCache()
  if (typeof window !== 'undefined') window.sessionStorage.clear()
})

// jsdom has <dialog> but not its modal methods: enough of them for components to open and close.
if (typeof window !== 'undefined' && !window.HTMLDialogElement.prototype.showModal) {
  window.HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true
  }
  window.HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.open) return
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
}
