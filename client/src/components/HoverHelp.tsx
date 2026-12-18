import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const GAP = 8
const MARGIN = 12

/**
 * A small [?] that explains something on hover, focus or tap, dimming and blurring the page behind.
 * The popup and backdrop live in a portal, so carousels and cards can't clip or stack over them.
 */
export function HoverHelp({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLSpanElement>(null)
  // A tap also focuses the button (which opens it), so a tap's click decides from the state before it.
  const tap = useRef<{ wasOpen: boolean } | null>(null)
  const id = useId()

  // Below the button, kept inside the viewport (flipped above it if there's no room below).
  useLayoutEffect(() => {
    if (!open) return
    const button = buttonRef.current!.getBoundingClientRect()
    const popup = popupRef.current!.getBoundingClientRect()
    const left = Math.min(Math.max(MARGIN, button.left + button.width / 2 - popup.width / 2), innerWidth - popup.width - MARGIN)
    const below = button.bottom + GAP
    const top = below + popup.height > innerHeight - MARGIN ? button.top - GAP - popup.height : below
    setPosition({ top, left })
  }, [open])

  // Close on Escape, scrolling, or a tap anywhere else.
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    const onPointer = (e: PointerEvent) => !buttonRef.current?.contains(e.target as Node) && close()
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    window.addEventListener('scroll', close, { passive: true, capture: true })
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('scroll', close, { capture: true })
    }
  }, [open])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="help-button help-button-small"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        // Touch has no hover: a tap toggles it. Mouse clicks and Enter leave it to hover and focus.
        onPointerDown={(e) => (tap.current = e.pointerType === 'mouse' ? null : { wasOpen: open })}
        onClick={() => {
          if (tap.current) setOpen(!tap.current.wasOpen)
          tap.current = null
        }}
      >
        ?
      </button>
      {open &&
        createPortal(
          <>
            <div className="hover-help-backdrop" aria-hidden="true" />
            <span
              ref={popupRef}
              id={id}
              role="tooltip"
              className="hover-help-popup"
              style={position ? { top: position.top, left: position.left } : { visibility: 'hidden' }}
            >
              {children}
            </span>
          </>,
          document.body,
        )}
    </>
  )
}
