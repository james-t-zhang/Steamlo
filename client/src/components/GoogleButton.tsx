import { useEffect, useRef, useState } from 'react'

// Minimal types for Google Identity Services (https://developers.google.com/identity/gsi/web).
interface GoogleCredentialResponse {
  credential: string
}

interface GoogleAccountsId {
  initialize(options: {
    client_id: string
    callback: (response: GoogleCredentialResponse) => void
    ux_mode?: 'popup' | 'redirect'
    use_fedcm_for_button?: boolean
  }): void
  renderButton(
    parent: HTMLElement,
    options: {
      type?: 'standard' | 'icon'
      theme?: 'outline' | 'filled_blue' | 'filled_black'
      size?: 'large' | 'medium' | 'small'
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin'
      shape?: 'rectangular' | 'pill' | 'circle' | 'square'
      logo_alignment?: 'left' | 'center'
      width?: number
    },
  ): void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleAccountsId } }
  }
}

const SCRIPT_URL = 'https://accounts.google.com/gsi/client'
let scriptPromise: Promise<void> | null = null

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts.id) return Promise.resolve()
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT_URL
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      scriptPromise = null
      reject(new Error('Could not load Google sign-in'))
    }
    document.head.appendChild(script)
  })
  return scriptPromise
}

interface Props {
  clientId: string
  /** Receives the ID token from Google. */
  onCredential: (idToken: string) => void
}

/**
 * Google's official "Continue with Google" button. Google's script only asks for the
 * basic `openid email profile` scopes here; the server verifies the returned ID token.
 */
export function GoogleButton({ clientId, onCredential }: Props) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const darkRef = useRef<HTMLDivElement>(null)
  const lightRef = useRef<HTMLDivElement>(null)
  const callbackRef = useRef(onCredential)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    callbackRef.current = onCredential
  })

  // Google offers only fixed themes, so both variants are rendered once and CSS shows the
  // one matching the site theme. Re-rendering on toggle would flash an empty, resizing slot.
  useEffect(() => {
    let cancelled = false
    loadGoogleScript().then(
      () => {
        const gsi = window.google?.accounts.id
        const [wrapper, dark, light] = [wrapperRef.current, darkRef.current, lightRef.current]
        if (cancelled || !gsi || !wrapper || !dark || !light) return
        gsi.initialize({
          client_id: clientId,
          callback: (response) => callbackRef.current(response.credential),
          ux_mode: 'popup',
        })
        const width = Math.min(400, wrapper.clientWidth || 320)
        const variants = [
          [dark, 'filled_black'],
          [light, 'outline'],
        ] as const
        for (const [container, theme] of variants) {
          container.replaceChildren()
          gsi.renderButton(container, {
            type: 'standard',
            theme,
            size: 'large',
            text: 'continue_with',
            shape: 'rectangular',
            width,
          })
        }
      },
      (err: Error) => !cancelled && setError(err.message),
    )
    return () => {
      cancelled = true
    }
  }, [clientId])

  return (
    <div ref={wrapperRef}>
      <div className="google-button-stack">
        <div ref={darkRef} className="google-button google-button-dark" />
        <div ref={lightRef} className="google-button google-button-light" />
      </div>
      {error && <p className="form-error">{error}</p>}
    </div>
  )
}
