import { useEffect, useRef, type ReactNode, type RefObject } from 'react'

interface DialogProps {
  open: boolean
  onClose: () => void
  /** Id of the heading inside, which names the dialog for screen readers. */
  labelledBy: string
  /** The button that opened it: the card grows out of it and focus returns to it on close. */
  originRef?: RefObject<HTMLElement | null>
  children: ReactNode
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/**
 * A modal card over the current page. The page stays put behind it, blurred and dimmed.
 * Built on <dialog>, so focus is trapped inside, Escape closes it, and the rest is inert.
 */
export function Dialog({ open, onClose, labelledBy, originRef, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
      grow(dialog, originRef?.current ?? null)
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open, originRef])

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={labelledBy}
      onClose={onClose}
      // A click on the dimmed page around the card lands on the <dialog> itself.
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="dialog-card">
        <button type="button" className="dialog-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
        {open && children}
      </div>
    </dialog>
  )
}

/** Expands the card out of the button that opened it. */
function grow(dialog: HTMLDialogElement, origin: HTMLElement | null) {
  const card = dialog.firstElementChild as HTMLElement | null
  if (!card || !origin || reducedMotion() || typeof card.animate !== 'function') return
  const from = origin.getBoundingClientRect()
  const to = card.getBoundingClientRect()
  if (!to.width || !to.height) return
  const dx = from.left + from.width / 2 - (to.left + to.width / 2)
  const dy = from.top + from.height / 2 - (to.top + to.height / 2)
  card.animate(
    [
      { transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width}, ${from.height / to.height})`, opacity: 0 },
      { opacity: 1, offset: 0.35 },
      { transform: 'none', opacity: 1 },
    ],
    { duration: 340, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
  )
}
