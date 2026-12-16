import { useEffect, useRef, useState } from 'react'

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
  | { status: 'error'; error: Error }

/**
 * Runs `load` whenever `key` changes and aborts the previous request.
 * A null key means "nothing to load" and resets to idle.
 */
export function useAsync<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>,
): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T> & { key: string | null }>({ status: 'idle', key: null })

  // Callers pass an inline closure, so keep the latest one in a ref: only `key` should trigger a reload.
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })

  useEffect(() => {
    if (key === null) return
    const controller = new AbortController()
    loadRef.current(controller.signal).then(
      (data) => setState({ status: 'success', data, key }),
      (error: unknown) => {
        if (controller.signal.aborted) return
        setState({ status: 'error', error: error instanceof Error ? error : new Error(String(error)), key })
      },
    )
    return () => controller.abort()
  }, [key])

  // Derive loading/idle during render instead of setting state in the effect.
  if (key === null) return { status: 'idle' }
  if (state.key !== key) return { status: 'loading' }
  return state
}
