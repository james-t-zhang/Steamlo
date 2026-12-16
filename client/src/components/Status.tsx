import type { ReactNode } from 'react'

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="status" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}…</span>
    </div>
  )
}

export function ErrorMessage({ error, children }: { error: Error; children?: ReactNode }) {
  return (
    <div className="status status-error" role="alert">
      <p>{error.message}</p>
      {children}
    </div>
  )
}
