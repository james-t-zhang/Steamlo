import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

/**
 * Catches render errors in a page so one broken component shows a message
 * instead of unmounting the whole app. Layout keys it by route, so navigating resets it.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <section className="page status status-error" role="alert">
        <p>Something went wrong on this page. Reloading usually fixes it.</p>
        <div className="row">
          <button type="button" className="button" onClick={() => window.location.reload()}>
            Reload
          </button>
          <a href="/" className="button button-secondary">
            Go to Home
          </a>
        </div>
      </section>
    )
  }
}
