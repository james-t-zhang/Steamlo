// The "paint pour" theme switch: the new theme spreads from the toggle across the screen
// in a blob with a rippling edge, which smooths out as it reaches the corners.
//
// Uses the View Transitions API: the browser snapshots the old page, the theme switches, and
// the new page is revealed through an animated clip-path. Older browsers, users who prefer
// reduced motion, and low-powered devices get an instant switch (see prefersPlainSwitch).

import { flushSync } from 'react-dom'
import { setTheme, type Theme } from './theme'

const DURATION_MS = 1100
/** Points around the blob's edge. Every keyframe needs the same count to interpolate. */
const EDGE_POINTS = 96
const FRAMES = 30
/** How far the edge ripples in and out, relative to the radius, at its wobbliest. */
const MAX_RIPPLE = 0.13

interface Point {
  x: number
  y: number
}

/** Radius of the ripple at angle `angle`, for progress `t` (0 to 1). Overlapping waves read as liquid. */
function ripple(angle: number, t: number): number {
  return (
    0.55 * Math.sin(3 * angle + 5 * t) +
    0.3 * Math.sin(7 * angle - 9 * t + 1.3) +
    0.15 * Math.sin(13 * angle + 14 * t + 0.4)
  )
}

/** clip-path keyframes: a rippling blob that grows from `origin` until it covers the screen. */
export function wipeKeyframes(origin: Point, viewport: { width: number; height: number }): string[] {
  const reach = Math.max(
    Math.hypot(origin.x, origin.y),
    Math.hypot(viewport.width - origin.x, origin.y),
    Math.hypot(origin.x, viewport.height - origin.y),
    Math.hypot(viewport.width - origin.x, viewport.height - origin.y),
  )
  const frames: string[] = []
  for (let f = 0; f <= FRAMES; f++) {
    const t = f / FRAMES
    const radius = reach * t
    // Calm at the start (a drop), wobbliest mid-pour, calm at the end so the screen is fully covered.
    const wobble = MAX_RIPPLE * Math.sin(Math.PI * t) ** 0.8
    const points: string[] = []
    for (let i = 0; i < EDGE_POINTS; i++) {
      const angle = (i / EDGE_POINTS) * Math.PI * 2
      const r = Math.max(0, radius * (1 + wobble * ripple(angle, t)) + (f === FRAMES ? 2 : 0))
      points.push(`${(origin.x + r * Math.cos(angle)).toFixed(1)}px ${(origin.y + r * Math.sin(angle)).toFixed(1)}px`)
    }
    frames.push(`polygon(${points.join(', ')})`)
  }
  return frames
}

/** Hints some browsers give about the device. Each is optional: absent means "unknown". */
interface DeviceHints {
  deviceMemory?: number
  connection?: { saveData?: boolean }
}

/**
 * True when the wipe should be skipped for a plain switch: the user asked for less motion, the
 * browser is too old to support it, or the device looks low powered (where it could stutter).
 */
export function prefersPlainSwitch(): boolean {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true
  // Older browsers: no View Transitions, or no animated polygon clip-paths.
  if (typeof document.startViewTransition !== 'function') return true
  if (typeof CSS === 'undefined' || !CSS.supports('clip-path', 'polygon(0 0, 1px 0, 0 1px)')) return true
  // Low-end hardware or data saver mode (Chrome-based browsers report these; others skip the check).
  const hints = navigator as Navigator & DeviceHints
  if (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 2) return true
  if (hints.deviceMemory !== undefined && hints.deviceMemory <= 2) return true
  if (hints.connection?.saveData) return true
  return false
}

/** Switches the theme, pouring the new one out from `origin` (viewport coordinates). */
export function switchThemeWithWipe(theme: Theme, origin: Point) {
  if (prefersPlainSwitch()) {
    setTheme(theme)
    return
  }

  // flushSync so React has re-rendered (e.g. the switch's knob) before the new snapshot is taken.
  const transition = document.startViewTransition(() => flushSync(() => setTheme(theme)))
  transition.ready
    .then(() => {
      document.documentElement.animate(
        { clipPath: wipeKeyframes(origin, { width: window.innerWidth, height: window.innerHeight }) },
        {
          duration: DURATION_MS,
          // Fast pour that slows as it spreads, like liquid losing momentum.
          easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      )
    })
    .catch(() => {
      // Transition skipped (e.g. clicked again mid-wipe): the theme is already applied.
    })
}
