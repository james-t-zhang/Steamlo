import type { ReactNode } from 'react'

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="status" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}…</span>
    </div>
  )
}

interface ErrorMessageProps {
  error: Error
  /** Shows a "Try again" button. */
  onRetry?: () => void
  /** Other ways forward, e.g. a link back to search. */
  children?: ReactNode
}

/** A failed load: the server's message (which says what to do) plus a way forward. */
export function ErrorMessage({ error, onRetry, children }: ErrorMessageProps) {
  return (
    <div className="status status-error" role="alert">
      <p>{error.message}</p>
      {(onRetry || children) && (
        <div className="row">
          {onRetry && (
            <button type="button" className="button" onClick={onRetry}>
              Try again
            </button>
          )}
          {children}
        </div>
      )}
    </div>
  )
}

interface EmptyStateProps {
  title: string
  /** Why it's empty, and what to do about it. */
  children: ReactNode
  /** The next step, as a button or link. */
  action?: ReactNode
}

/** Never a bare "No results": says why it's empty and what to do next. */
export function EmptyState({ title, children, action }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <h2>{title}</h2>
      <p className="muted">{children}</p>
      {action && <div className="row">{action}</div>}
    </div>
  )
}
