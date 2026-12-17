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
  const containerRef = useRef<HTMLDivElement>(null)
  const callbackRef = useRef(onCredential)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    callbackRef.current = onCredential
  })

  useEffect(() => {
    let cancelled = false
    loadGoogleScript().then(
      () => {
        const container = containerRef.current
        const gsi = window.google?.accounts.id
        if (cancelled || !container || !gsi) return
        gsi.initialize({
          client_id: clientId,
          callback: (response) => callbackRef.current(response.credential),
          ux_mode: 'popup',
        })
        gsi.renderButton(container, {
          type: 'standard',
          theme: 'filled_black',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          width: Math.min(400, container.clientWidth || 320),
        })
      },
      (err: Error) => !cancelled && setError(err.message),
    )
    return () => {
      cancelled = true
    }
  }, [clientId])

  return (
    <div>
      <div ref={containerRef} className="google-button" />
      {error && <p className="form-error">{error}</p>}
    </div>
  )
}
