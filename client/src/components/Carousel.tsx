import { useEffect, useRef, useState, type ReactNode } from 'react'

interface Props {
  /** Accessible name for the scrolling list. */
  label: string
  children: ReactNode
}

/**
 * A horizontal row that scrolls sideways: swipe on touch screens, trackpad or the arrow buttons
 * on desktop. Items snap into place. Children should be <li> elements.
 */
export function Carousel({ label, children }: Props) {
  const trackRef = useRef<HTMLUListElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })

  useEffect(() => {
    const track = trackRef.current
    if (!track) return
    const update = () =>
      setEdges({
        start: track.scrollLeft <= 4,
        end: track.scrollLeft + track.clientWidth >= track.scrollWidth - 4,
      })
    // Fires once on observe, and again whenever the row or its contents resize.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(track)
    track.addEventListener('scroll', update, { passive: true })
    return () => {
      observer?.disconnect()
      track.removeEventListener('scroll', update)
    }
  }, [])

  function scroll(direction: 1 | -1) {
    const track = trackRef.current
    if (!track) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    track.scrollBy({ left: direction * track.clientWidth * 0.9, behavior: reduceMotion ? 'auto' : 'smooth' })
  }

  return (
    <div className="carousel">
      <ul ref={trackRef} className="carousel-track" aria-label={label}>
        {children}
      </ul>
      <button
        type="button"
        className="carousel-button carousel-prev"
        aria-label="Scroll left"
        hidden={edges.start}
        onClick={() => scroll(-1)}
      >
        ‹
      </button>
      <button
        type="button"
        className="carousel-button carousel-next"
        aria-label="Scroll right"
        hidden={edges.end}
        onClick={() => scroll(1)}
      >
        ›
      </button>
    </div>
  )
}
