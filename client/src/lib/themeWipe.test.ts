// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { switchThemeWithWipe, wipeKeyframes } from './themeWipe'

function points(polygon: string): { x: number; y: number }[] {
  return [...polygon.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }))
}

const viewport = { width: 1280, height: 800 }
const origin = { x: 1240, y: 30 } // the toggle, top right

describe('wipeKeyframes', () => {
  const frames = wipeKeyframes(origin, viewport)

  it('starts as a drop at the toggle', () => {
    for (const p of points(frames[0]!)) {
      expect(p.x).toBeCloseTo(origin.x, 0)
      expect(p.y).toBeCloseTo(origin.y, 0)
    }
  })

  it('ends covering every corner of the screen', () => {
    const last = points(frames.at(-1)!)
    const farthest = Math.hypot(origin.x, viewport.height - origin.y) // bottom-left corner
    for (const p of last) expect(Math.hypot(p.x - origin.x, p.y - origin.y)).toBeGreaterThanOrEqual(farthest)
  })

  it('ripples mid-pour, and keeps the same point count in every frame so it can animate', () => {
    const counts = new Set(frames.map((f) => points(f).length))
    expect(counts.size).toBe(1)

    const mid = points(frames[Math.floor(frames.length / 2)]!).map((p) => Math.hypot(p.x - origin.x, p.y - origin.y))
    expect(Math.max(...mid) / Math.min(...mid)).toBeGreaterThan(1.1)
  })
})

describe('switchThemeWithWipe', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    delete (document as { startViewTransition?: unknown }).startViewTransition
  })

  it('switches instantly when the browser has no view transitions', () => {
    switchThemeWithWipe('light', origin)
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('reveals the new theme through the wipe when supported', async () => {
    const animate = vi.fn()
    document.documentElement.animate = animate
    document.startViewTransition = vi.fn((update: () => void) => {
      update()
      return { ready: Promise.resolve() } as unknown as ViewTransition
    }) as unknown as typeof document.startViewTransition

    switchThemeWithWipe('dark', origin)
    expect(document.documentElement.dataset.theme).toBe('dark')
    await Promise.resolve()
    expect(animate).toHaveBeenCalledWith(
      { clipPath: expect.any(Array) },
      expect.objectContaining({ pseudoElement: '::view-transition-new(root)' }),
    )
  })
})
