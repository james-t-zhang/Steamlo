import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'

export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(id)
  }, [value, delayMs])
  return debounced
}

export type AsyncState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: Error; retry: () => void }

/**
 * Recently loaded results, by key. Lets "back" render a page instantly with the data it had,
 * so the browser can return to the same scroll position instead of a spinner.
 */
const CACHE_MS = 5 * 60_000
const cache = new Map<string, { data: unknown; at: number }>()

function cached(key: string): { data: unknown } | undefined {
  const entry = cache.get(key)
  if (!entry) return undefined
  if (Date.now() - entry.at > CACHE_MS) {
    cache.delete(key)
    return undefined
  }
  return entry
}

/** For tests and sign-out: forget every cached result. */
export function clearAsyncCache() {
  cache.clear()
}

/** Forget cached results whose key starts with `prefix`, after changing that data. */
export function invalidateAsync(prefix: string) {
  for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key)
}

interface AsyncOptions {
  /** Reuse a result loaded in the last few minutes for the same key. Keys must then be unique app-wide. */
  cache?: boolean
}

type Settled<T> = { key: string; attempt: number } & (
  | { status: 'success'; data: T }
  | { status: 'error'; error: Error }
)

/**
 * Runs `load` whenever `key` changes and aborts the previous request.
 * A null key means "nothing to load" and resets to idle. Errors come with a `retry`.
 */
export function useAsync<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>,
  { cache: useCache = false }: AsyncOptions = {},
): AsyncState<T> {
  const [settled, setSettled] = useState<Settled<T> | null>(null)
  const [attempt, setAttempt] = useState(0)

  // Callers pass an inline closure, so keep the latest one in a ref: only `key` should trigger a reload.
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })

  useEffect(() => {
    if (key === null) return
    if (useCache && cached(key)) return
    const controller = new AbortController()
    loadRef.current(controller.signal).then(
      (data) => {
        if (useCache) cache.set(key, { data, at: Date.now() })
        setSettled({ status: 'success', data, key, attempt })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        setSettled({ status: 'error', error: error instanceof Error ? error : new Error(String(error)), key, attempt })
      },
    )
    return () => controller.abort()
  }, [key, attempt, useCache])

  // Derive loading/idle during render instead of setting state in the effect.
  if (key === null) return { status: 'idle' }
  const current = settled?.key === key && settled.attempt === attempt ? settled : null
  if (!current) {
    const hit = useCache ? cached(key) : undefined
    return hit ? { status: 'success', data: hit.data as T } : { status: 'loading' }
  }
  if (current.status === 'error') {
    return { status: 'error', error: current.error, retry: () => setAttempt((n) => n + 1) }
  }
  return { status: 'success', data: current.data }
}

/**
 * Like useState, but remembered for this history entry: going back to a page restores what
 * was open (e.g. "Show all"), while a fresh visit to the same page starts clean.
 */
export function useViewState<T>(name: string, initial: T): [T, (value: T) => void] {
  const { key } = useLocation()
  const storageKey = `steamlo.view:${key}:${name}`
  const [state, setState] = useState<{ key: string; value: T }>(() => ({ key: storageKey, value: read(storageKey, initial) }))
  const value = state.key === storageKey ? state.value : read(storageKey, initial)

  function set(next: T) {
    setState({ key: storageKey, value: next })
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      // Storage unavailable: it just won't survive navigation.
    }
  }
  return [value, set]
}

function read<T>(storageKey: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(storageKey)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}
