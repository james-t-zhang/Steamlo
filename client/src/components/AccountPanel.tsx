import type { AuthProviders, AuthUser } from '@steamlo/shared'
import { useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { useAsync } from '../lib/hooks'
import { startDiscord, startSteam } from '../lib/oauth'
import { GoogleButton } from './GoogleButton'
import { DiscordButton, SteamButton } from './ProviderButtons'
import { Spinner } from './Status'

const PASSWORD_MIN_LENGTH = 8

/** Wraps an async form action with pending, error and notice state. */
function useAction() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<void>) {
    setPending(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setPending(false)
    }
  }

  return { pending, error, setError, run }
}

interface FormActionProps {
  /** Id for the error message, so fields can point at it with aria-describedby. */
  errorId: string
  error: string | null
  pending: boolean
  children: ReactNode
}

/** A form's submit button with its error message right beside it (under it on narrow screens). */
function FormAction({ errorId, error, pending, children }: FormActionProps) {
  return (
    <div className="form-action">
      <button type="submit" className="button" disabled={pending}>
        {children}
      </button>
      {error && (
        <p id={errorId} className="form-error inline-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/** Joins aria-describedby ids, skipping missing ones. */
const describedBy = (...ids: (string | false | null | undefined)[]) => ids.filter(Boolean).join(' ') || undefined

function FormError({ message }: { message: string | null }) {
  return message ? (
    <p className="form-error" role="alert">
      {message}
    </p>
  ) : null
}

export function AccountPanel() {
  const { state } = useAuth()
  return (
    <div className="panel">
      <h2>Account</h2>
      {state.status === 'loading' && <Spinner label="Checking your session" />}
      {state.status === 'signedOut' && <SignIn />}
      {state.status === 'signedIn' && <SignedIn user={state.user} />}
    </div>
  )
}

// ---------- Signed out ----------

type Method = 'password' | 'code'

/** A code was emailed and the user needs to enter it. */
interface PendingCode {
  email: string
  kind: 'verify' | 'sign-in'
  resend: () => Promise<void>
}

function SignIn() {
  const { startSession } = useAuth()
  const providers = useAsync('providers', (signal) => api.auth.providers(signal))
  const [method, setMethod] = useState<Method>('password')
  const [email, setEmail] = useState('')
  const [pending, setPending] = useState<PendingCode | null>(null)
  const google = useAction()

  if (pending) return <CodeEntry pending={pending} onBack={() => setPending(null)} />

  const available = providers.status === 'success' ? providers.data : null
  const hasAlternatives = Boolean(available?.google || available?.steam || available?.discord)

  return (
    <>
      <div className="tabs" role="tablist" aria-label="Sign-in method">
        <button type="button" role="tab" aria-selected={method === 'password'} onClick={() => setMethod('password')}>
          Email &amp; Password
        </button>
        <button type="button" role="tab" aria-selected={method === 'code'} onClick={() => setMethod('code')}>
          One-Time Code
        </button>
      </div>
      {/* The email is shared, so switching tabs keeps what was typed. */}
      {method === 'password' ? (
        <PasswordForm email={email} onEmailChange={setEmail} onCodeSent={setPending} />
      ) : (
        <CodeRequestForm email={email} onEmailChange={setEmail} onCodeSent={setPending} />
      )}

      {available && hasAlternatives && (
        <>
          <div className="divider">
            <span>or</span>
          </div>
          <div className="alt-logins">
            {available.google && (
              <GoogleButton
                clientId={available.google.clientId}
                onCredential={(idToken) =>
                  void google.run(async () => startSession(await api.auth.signInWith('google', { idToken })))
                }
              />
            )}
            {available.steam && <SteamButton label="Continue with Steam" onClick={() => startSteam('signin')} />}
            {available.discord && (
              <DiscordButton
                label="Continue with Discord"
                onClick={() => startDiscord(available.discord!.clientId, 'signin')}
              />
            )}
          </div>
          {google.pending && <Spinner label="Signing in with Google" />}
          <FormError message={google.error} />
        </>
      )}
    </>
  )
}

interface FormProps {
  email: string
  onEmailChange: (email: string) => void
  onCodeSent: (pending: PendingCode) => void
}

interface EmailFieldProps extends Pick<FormProps, 'email' | 'onEmailChange'> {
  /** Id of the element describing a problem with the email, when there is one. */
  errorId?: string
  inputRef?: Ref<HTMLInputElement>
}

function EmailField({ email, onEmailChange, errorId, inputRef }: EmailFieldProps) {
  return (
    <label className="field">
      <span>Email</span>
      <input
        ref={inputRef}
        type="email"
        className="text-input"
        autoComplete="email"
        autoCapitalize="off"
        spellCheck={false}
        required
        maxLength={254}
        aria-invalid={errorId ? true : undefined}
        aria-describedby={errorId}
        value={email}
        onChange={(e) => onEmailChange(e.target.value)}
      />
    </label>
  )
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Same rule as the server, checked first so mistakes show instantly and in place. */
function emailProblem(email: string): string | null {
  const value = email.trim()
  if (!value) return 'Enter your email address.'
  if (!EMAIL_PATTERN.test(value)) return 'Enter a valid email, like name@example.com.'
  return null
}

function passwordProblem(password: string, creating: boolean): string | null {
  if (!password) return creating ? 'Choose a password.' : 'Enter your password.'
  if (creating && password.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters for your password.`
  }
  return null
}

function PasswordForm({ email, onEmailChange, onCodeSent }: FormProps) {
  const { startSession } = useAuth()
  const [creating, setCreating] = useState(false)
  const [password, setPassword] = useState('')
  const [invalid, setInvalid] = useState<'email' | 'password' | null>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const { pending, error, setError, run } = useAction()

  function clearError() {
    setError(null)
    setInvalid(null)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    // Check fields top to bottom; point at the first problem and put the cursor there.
    const emailIssue = emailProblem(email)
    const issue = emailIssue ? { field: 'email' as const, message: emailIssue } : null
    const passwordIssue = passwordProblem(password, creating)
    const problem = issue ?? (passwordIssue ? { field: 'password' as const, message: passwordIssue } : null)
    if (problem) {
      setError(problem.message)
      setInvalid(problem.field)
      ;(problem.field === 'email' ? emailRef : passwordRef).current?.focus()
      return
    }
    setInvalid(null)
    void run(async () => {
      const result = creating ? await api.auth.signUp(email, password) : await api.auth.signIn(email, password)
      if ('verificationRequired' in result) {
        // Resending signs in again, which emails a fresh verification code.
        onCodeSent({ email: result.email, kind: 'verify', resend: async () => void (await api.auth.signIn(email, password)) })
      } else {
        startSession(result)
      }
    })
  }

  return (
    // noValidate: problems show beside the button instead of the browser's popups.
    <form className="form" onSubmit={submit} noValidate>
      <p className="muted">
        {creating ? 'Already have an account? ' : 'New to Steamlo? '}
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setCreating(!creating)
            clearError()
          }}
        >
          {creating ? 'Sign in' : 'Create an account'}
        </button>
      </p>
      <EmailField
        inputRef={emailRef}
        email={email}
        onEmailChange={(value) => {
          onEmailChange(value)
          clearError()
        }}
        errorId={invalid === 'email' ? 'password-form-error' : undefined}
      />
      <div className="field">
        <label className="field">
          <span>Password</span>
          <input
            ref={passwordRef}
            type="password"
            className="text-input"
            autoComplete={creating ? 'new-password' : 'current-password'}
            required
            minLength={creating ? PASSWORD_MIN_LENGTH : undefined}
            maxLength={128}
            aria-invalid={invalid === 'password' ? true : undefined}
            aria-describedby={describedBy(creating && 'password-hint', invalid === 'password' && 'password-form-error')}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              clearError()
            }}
          />
        </label>
        {creating && (
          <small id="password-hint" className="muted">
            At least {PASSWORD_MIN_LENGTH} characters. A passphrase works great.
          </small>
        )}
      </div>
      <FormAction errorId="password-form-error" error={error} pending={pending}>
        {pending ? 'Please wait…' : creating ? 'Create account' : 'Sign in'}
      </FormAction>
    </form>
  )
}

function CodeRequestForm({ email, onEmailChange, onCodeSent }: FormProps) {
  const { pending, error, setError, run } = useAction()
  const [invalid, setInvalid] = useState(false)
  const emailRef = useRef<HTMLInputElement>(null)

  function submit(e: FormEvent) {
    e.preventDefault()
    const problem = emailProblem(email)
    setInvalid(Boolean(problem))
    if (problem) {
      setError(problem)
      emailRef.current?.focus()
      return
    }
    void run(async () => {
      await api.auth.requestCode(email)
      onCodeSent({ email, kind: 'sign-in', resend: async () => void (await api.auth.requestCode(email)) })
    })
  }

  return (
    // noValidate: problems show next to the button instead of the browser's popup.
    <form className="form" onSubmit={submit} noValidate>
      <p className="muted">No password needed. We’ll email you a 6-digit code. New here? This creates your account.</p>
      <EmailField
        inputRef={emailRef}
        email={email}
        onEmailChange={(value) => {
          onEmailChange(value)
          setError(null)
          setInvalid(false)
        }}
        errorId={invalid ? 'code-email-error' : undefined}
      />
      <FormAction errorId="code-email-error" error={error} pending={pending}>
        {pending ? 'Sending…' : 'Send code'}
      </FormAction>
    </form>
  )
}

function CodeEntry({ pending, onBack }: { pending: PendingCode; onBack: () => void }) {
  const { startSession } = useAuth()
  const [code, setCode] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const { pending: busy, error, run } = useAction()

  function verify(e: FormEvent) {
    e.preventDefault()
    void run(async () => startSession(await api.auth.verifyCode(pending.email, code)))
  }

  function resend() {
    setNotice(null)
    void run(async () => {
      await pending.resend()
      setCode('')
      setNotice('If a minute has passed since the last one, a new code is on its way.')
    })
  }

  return (
    <form className="form" onSubmit={verify}>
      {pending.kind === 'verify' ? (
        <p>
          <strong>Confirm your email.</strong> We sent a code to <strong>{pending.email}</strong>. Enter it to finish
          signing in.
        </p>
      ) : (
        <p>
          We sent a sign-in code to <strong>{pending.email}</strong>.
        </p>
      )}
      <p className="muted">
        It expires in 10 minutes. Check your spam folder if you don’t see it.
        {import.meta.env.DEV && ' (Dev: without SMTP_URL, codes are printed in the server terminal.)'}
      </p>
      <label className="field">
        <span>Code</span>
        <input
          className="text-input code-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
      </label>
      <FormError message={error} />
      {notice && <p className="muted">{notice}</p>}
      <button type="submit" className="button" disabled={busy || code.length !== 6}>
        {busy ? 'Checking…' : pending.kind === 'verify' ? 'Confirm and sign in' : 'Sign in'}
      </button>
      <p className="muted">
        <button type="button" className="link-button" disabled={busy} onClick={resend}>
          Resend code
        </button>
        {' · '}
        <button type="button" className="link-button" onClick={onBack}>
          Back
        </button>
      </p>
    </form>
  )
}

// ---------- Signed in ----------

function SignedIn({ user }: { user: AuthUser }) {
  const { signOut } = useAuth()
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.displayName

  return (
    <>
      <div className="account-card">
        {user.avatarUrl && (
          <img src={user.avatarUrl} alt="" width={48} height={48} className="avatar" referrerPolicy="no-referrer" />
        )}
        <div>
          {name && <strong>{name}</strong>}
          <div className={name ? 'muted' : undefined}>
            {user.email ?? 'No email on this account'}
            {user.email && user.emailVerified && <span className="badge">Verified</span>}
          </div>
        </div>
      </div>
      <ConnectedAccounts user={user} />
      {user.email && <PasswordSettings user={user} />}
      <button type="button" className="button button-secondary" onClick={() => void signOut()}>
        Sign out
      </button>
    </>
  )
}

/** Shows how the user can sign in, and lets them link providers they haven't yet. */
function ConnectedAccounts({ user }: { user: AuthUser }) {
  const { updateUser } = useAuth()
  const providers = useAsync('providers', (signal) => api.auth.providers(signal))
  const google = useAction()
  const available: AuthProviders | null = providers.status === 'success' ? providers.data : null

  const methods = [
    user.hasPassword && 'Password',
    user.email && 'One-time code',
    user.hasGoogle && 'Google',
    user.hasSteam && 'Steam',
    user.hasDiscord && 'Discord',
  ].filter(Boolean)

  const canLinkGoogle = available?.google && !user.hasGoogle
  const canLinkSteam = available?.steam && !user.hasSteam
  const canLinkDiscord = available?.discord && !user.hasDiscord

  return (
    <div className="connected">
      <p className="muted">Sign in with: {methods.join(', ')}</p>
      {(canLinkGoogle || canLinkSteam || canLinkDiscord) && (
        <>
          <p className="muted">Connect another account:</p>
          <div className="alt-logins">
            {canLinkGoogle && (
              <GoogleButton
                clientId={available.google!.clientId}
                onCredential={(idToken) =>
                  void google.run(async () => updateUser(await api.auth.link('google', { idToken })))
                }
              />
            )}
            {canLinkSteam && <SteamButton label="Connect Steam" onClick={() => startSteam('link')} />}
            {canLinkDiscord && (
              <DiscordButton label="Connect Discord" onClick={() => startDiscord(available.discord!.clientId, 'link')} />
            )}
          </div>
          {google.pending && <Spinner label="Connecting Google" />}
          <FormError message={google.error} />
        </>
      )}
    </div>
  )
}

function PasswordSettings({ user }: { user: AuthUser }) {
  const { updateUser } = useAuth()
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [saved, setSaved] = useState(false)
  const { pending, error, run } = useAction()

  if (!open) {
    return (
      <div>
        {saved && <p className="form-success">Password saved. Other devices were signed out.</p>}
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setOpen(true)
            setSaved(false)
          }}
        >
          {user.hasPassword ? 'Change password' : 'Add a password (optional)'}
        </button>
      </div>
    )
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    void run(async () => {
      updateUser(await api.auth.setPassword(next, user.hasPassword ? current : undefined))
      setCurrent('')
      setNext('')
      setOpen(false)
      setSaved(true)
    })
  }

  return (
    <form className="form" onSubmit={submit}>
      {user.hasPassword && (
        <label className="field">
          <span>Current password</span>
          <input
            type="password"
            className="text-input"
            autoComplete="current-password"
            required
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </label>
      )}
      <label className="field">
        <span>New password</span>
        <input
          type="password"
          className="text-input"
          autoComplete="new-password"
          required
          minLength={PASSWORD_MIN_LENGTH}
          maxLength={128}
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
      </label>
      <FormError message={error} />
      <div className="row">
        <button type="submit" className="button" disabled={pending}>
          {pending ? 'Saving…' : 'Save password'}
        </button>
        <button type="button" className="button button-secondary" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  )
}
