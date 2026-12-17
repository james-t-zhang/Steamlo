import type { AuthProviders, AuthUser } from '@steamlo/shared'
import { useRef, useState, type FormEvent, type Ref } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { useAsync } from '../lib/hooks'
import { startDiscord, startSteam } from '../lib/oauth'
import { describedBy } from '../lib/aria'
import { FormAction, FormError, Steps } from './Form'
import { GoogleButton } from './GoogleButton'
import { DiscordButton, SteamButton } from './ProviderButtons'
import { Spinner } from './Status'

const PASSWORD_MIN_LENGTH = 8

/** Wraps an async form action with pending and error state. */
function useAction() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<void>) {
    setPending(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again in a moment.')
    } finally {
      setPending(false)
    }
  }

  return { pending, error, setError, run }
}

export function AccountPanel() {
  const { state } = useAuth()
  return (
    <div className="panel">
      {state.status === 'loading' && <Spinner label="Checking your session" />}
      {state.status === 'signedOut' && <SignIn />}
      {state.status === 'signedIn' && <SignedIn user={state.user} />}
    </div>
  )
}

// ---------- Validation (same rules as the server, checked first so mistakes show in place) ----------

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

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

// ---------- Signed out ----------

type Method = 'password' | 'code'

/** A code was emailed and the user needs to enter it. */
interface PendingCode {
  email: string
  kind: 'verify' | 'sign-in'
  resend: () => Promise<void>
}

/** Labels for the two-step flows, shown by <Steps>. */
const SIGN_UP_STEPS = ['Create your account', 'Confirm your email']
const VERIFY_STEPS = ['Sign in', 'Confirm your email']
const CODE_STEPS = ['Enter your email', 'Enter the code']

function SignIn() {
  const { startSession } = useAuth()
  const providers = useAsync('providers', (signal) => api.auth.providers(signal), { cache: true })
  const [method, setMethod] = useState<Method>('password')
  // Kept here, not in the forms, so going back from the code step keeps everything typed.
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [creating, setCreating] = useState(false)
  const [pending, setPending] = useState<PendingCode | null>(null)
  const google = useAction()

  if (pending) {
    const steps = pending.kind === 'sign-in' ? CODE_STEPS : creating ? SIGN_UP_STEPS : VERIFY_STEPS
    return <CodeEntry pending={pending} steps={steps} onBack={() => setPending(null)} />
  }

  const available = providers.status === 'success' ? providers.data : null
  const hasAlternatives = Boolean(available?.google || available?.steam || available?.discord)

  return (
    <>
      <h2>{creating && method === 'password' ? 'Create your account' : 'Sign in'}</h2>
      <div className="tabs" role="tablist" aria-label="Sign-in method">
        <button type="button" role="tab" aria-selected={method === 'password'} onClick={() => setMethod('password')}>
          Email &amp; Password
        </button>
        <button type="button" role="tab" aria-selected={method === 'code'} onClick={() => setMethod('code')}>
          One-Time Code
        </button>
      </div>
      {method === 'password' ? (
        <PasswordForm
          email={email}
          onEmailChange={setEmail}
          password={password}
          onPasswordChange={setPassword}
          creating={creating}
          onCreatingChange={setCreating}
          onCodeSent={setPending}
        />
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

interface EmailFieldProps {
  email: string
  onEmailChange: (email: string) => void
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

interface PasswordFormProps {
  email: string
  onEmailChange: (email: string) => void
  password: string
  onPasswordChange: (password: string) => void
  creating: boolean
  onCreatingChange: (creating: boolean) => void
  onCodeSent: (pending: PendingCode) => void
}

function PasswordForm(props: PasswordFormProps) {
  const { email, password, creating, onCodeSent } = props
  const { startSession } = useAuth()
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
    const passwordIssue = passwordProblem(password, creating)
    const problem = emailIssue
      ? { field: 'email' as const, message: emailIssue }
      : passwordIssue
        ? { field: 'password' as const, message: passwordIssue }
        : null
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
      {creating && <Steps current={1} labels={SIGN_UP_STEPS} />}
      <p className="muted">
        {creating ? 'Already have an account? ' : 'New to Steamlo? '}
        <button
          type="button"
          className="link-button"
          onClick={() => {
            props.onCreatingChange(!creating)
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
          props.onEmailChange(value)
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
              props.onPasswordChange(e.target.value)
              clearError()
            }}
          />
        </label>
        {creating && (
          <small id="password-hint" className="field-hint">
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

interface CodeRequestFormProps {
  email: string
  onEmailChange: (email: string) => void
  onCodeSent: (pending: PendingCode) => void
}

function CodeRequestForm({ email, onEmailChange, onCodeSent }: CodeRequestFormProps) {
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
      <Steps current={1} labels={CODE_STEPS} />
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

interface CodeEntryProps {
  pending: PendingCode
  steps: string[]
  /** Back to step 1, with everything typed there still filled in. */
  onBack: () => void
}

function CodeEntry({ pending, steps, onBack }: CodeEntryProps) {
  const { startSession } = useAuth()
  const [code, setCode] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const codeRef = useRef<HTMLInputElement>(null)
  const { pending: busy, error, setError, run } = useAction()

  function verify(e: FormEvent) {
    e.preventDefault()
    if (code.length !== 6) {
      setInvalid(true)
      setError('Enter the 6-digit code from the email.')
      codeRef.current?.focus()
      return
    }
    void run(async () => startSession(await api.auth.verifyCode(pending.email, code)))
  }

  function resend() {
    setNotice(null)
    setInvalid(false)
    void run(async () => {
      await pending.resend()
      setCode('')
      setNotice('If a minute has passed since the last one, a new code is on its way.')
    })
  }

  return (
    <form className="form" onSubmit={verify} noValidate>
      <h2>{steps[1]}</h2>
      <Steps current={2} labels={steps} />
      <p>
        We sent a {pending.kind === 'verify' ? 'confirmation' : 'sign-in'} code to <strong>{pending.email}</strong>.
        {pending.kind === 'verify' && ' Enter it to finish signing in.'}
      </p>
      <p className="muted">
        It expires in 10 minutes. Check your spam folder if you don’t see it.
        {import.meta.env.DEV && ' (Dev: without SMTP_URL, codes are printed in the server terminal.)'}
      </p>
      <label className="field">
        <span>Code</span>
        <input
          ref={codeRef}
          className="text-input code-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          autoFocus
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? 'code-error' : undefined}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replace(/\D/g, ''))
            setError(null)
            setInvalid(false)
          }}
        />
      </label>
      {notice && <p className="muted">{notice}</p>}
      <FormAction
        errorId="code-error"
        error={error}
        pending={busy}
        secondary={
          <button type="button" className="button button-secondary" disabled={busy} onClick={resend}>
            Resend code
          </button>
        }
      >
        {busy ? 'Checking…' : pending.kind === 'verify' ? 'Confirm and sign in' : 'Sign in'}
      </FormAction>
      <p>
        <button type="button" className="link-button" onClick={onBack}>
          ← Back to step 1 ({steps[0].toLowerCase()})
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
      <h2>Your account</h2>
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
      {/* Kept apart from everything else so it isn't hit by accident. */}
      <div className="account-footer">
        <p className="muted">Signs you out on this device only. Your rankings stay saved.</p>
        <button type="button" className="button button-secondary" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </>
  )
}

/** Shows how the user can sign in, and lets them link providers they haven't yet. */
function ConnectedAccounts({ user }: { user: AuthUser }) {
  const { updateUser } = useAuth()
  const providers = useAsync('providers', (signal) => api.auth.providers(signal), { cache: true })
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
  const [invalid, setInvalid] = useState<'current' | 'next' | null>(null)
  const currentRef = useRef<HTMLInputElement>(null)
  const nextRef = useRef<HTMLInputElement>(null)
  const { pending, error, setError, run } = useAction()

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

  function clearError() {
    setError(null)
    setInvalid(null)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const problem =
      user.hasPassword && !current
        ? { field: 'current' as const, message: 'Enter your current password.' }
        : passwordProblem(next, true)
          ? { field: 'next' as const, message: passwordProblem(next, true)!.replace('your password', 'your new password') }
          : null
    if (problem) {
      setError(problem.message)
      setInvalid(problem.field)
      ;(problem.field === 'current' ? currentRef : nextRef).current?.focus()
      return
    }
    void run(async () => {
      updateUser(await api.auth.setPassword(next, user.hasPassword ? current : undefined))
      setCurrent('')
      setNext('')
      setOpen(false)
      setSaved(true)
    })
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      {user.hasPassword && (
        <label className="field">
          <span>Current password</span>
          <input
            ref={currentRef}
            type="password"
            className="text-input"
            autoComplete="current-password"
            aria-invalid={invalid === 'current' || undefined}
            aria-describedby={invalid === 'current' ? 'password-settings-error' : undefined}
            value={current}
            onChange={(e) => {
              setCurrent(e.target.value)
              clearError()
            }}
          />
        </label>
      )}
      <div className="field">
        <label className="field">
          <span>New password</span>
          <input
            ref={nextRef}
            type="password"
            className="text-input"
            autoComplete="new-password"
            maxLength={128}
            aria-invalid={invalid === 'next' || undefined}
            aria-describedby={describedBy('new-password-hint', invalid === 'next' && 'password-settings-error')}
            value={next}
            onChange={(e) => {
              setNext(e.target.value)
              clearError()
            }}
          />
        </label>
        <small id="new-password-hint" className="field-hint">
          At least {PASSWORD_MIN_LENGTH} characters.
        </small>
      </div>
      <FormAction
        errorId="password-settings-error"
        error={error}
        pending={pending}
        secondary={
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              setOpen(false)
              clearError()
            }}
          >
            Cancel
          </button>
        }
      >
        {pending ? 'Saving…' : 'Save password'}
      </FormAction>
    </form>
  )
}
