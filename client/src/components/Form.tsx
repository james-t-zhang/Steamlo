import type { ReactNode } from 'react'

// Shared form pieces, so every form looks and behaves the same:
// labels above fields, the primary button first in its row, and errors that say how to fix
// the problem right beside that button.

interface FormActionProps {
  /** Id for the error message, so fields can point at it with aria-describedby. */
  errorId: string
  error: string | null
  pending: boolean
  /** Primary button text. */
  children: ReactNode
  /** Secondary actions (Cancel, Back). They follow the primary button, never replace it. */
  secondary?: ReactNode
}

/** The form's primary button, always first in the row, with its error beside it. */
export function FormAction({ errorId, error, pending, children, secondary }: FormActionProps) {
  return (
    <div className="form-action">
      <button type="submit" className="button" disabled={pending} aria-busy={pending || undefined}>
        {children}
      </button>
      {secondary}
      {error && (
        <p id={errorId} className="form-error inline-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/** An error not tied to a form submit (e.g. a provider button failed). */
export function FormError({ message }: { message: string | null }) {
  return message ? (
    <p className="form-error inline-error" role="alert">
      {message}
    </p>
  ) : null
}

interface StepsProps {
  /** 1-based. */
  current: number
  labels: string[]
}

/** "Step 2 of 2 · Confirm email" with a progress bar showing what's done and what's left. */
export function Steps({ current, labels }: StepsProps) {
  return (
    <div className="steps">
      <p className="steps-label">
        Step {current} of {labels.length} <span aria-hidden="true">·</span> {labels[current - 1]}
      </p>
      <ol className="steps-track" aria-label="Progress">
        {labels.map((label, i) => {
          const state = i + 1 < current ? 'done' : i + 1 === current ? 'current' : 'todo'
          return (
            <li key={label} className={`step step-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
              <span className="step-marker" aria-hidden="true">
                {state === 'done' ? '✓' : i + 1}
              </span>
              <span className="step-text">
                {label}
                <span className="visually-hidden">{state === 'done' ? ' (done)' : state === 'todo' ? ' (next)' : ''}</span>
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
