import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { startSteam } from '../lib/oauth'
import { Dialog } from './Dialog'
import { Steps } from './Form'

const STEPS = ['Connect Steam', 'Import your library']

/**
 * The prompts a new account sees once: connect Steam (skipped for Steam sign-ins), then import
 * the library to rank it. Answering "not now" to either ends onboarding for good.
 */
export function Onboarding() {
  const { state, updateUser } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Not while a sign-in is finishing or setup is already open.
  const hidden = pathname.startsWith('/auth/callback') || pathname.startsWith('/rankings/setup')
  if (state.status !== 'signedIn' || state.user.onboardingDone || hidden) return null
  const user = state.user

  async function finish(then?: () => void) {
    setPending(true)
    setError(null)
    try {
      updateUser(await api.auth.updatePreferences({ onboardingDone: true }))
      then?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t save. Try again.')
    } finally {
      setPending(false)
    }
  }

  const step = user.hasSteam ? 2 : 1
  return (
    <Dialog open onClose={() => void finish()} labelledBy="onboarding-title">
      <Steps current={step} labels={STEPS} />
      {step === 1 ? (
        <>
          <h2 id="onboarding-title">Connect Steam for easy rankings and more features?</h2>
          <p>
            Steamlo can read your Steam library to show hours played, suggest which games to rank, and recommend games
            based on what you play. It only sees your public profile and games, never your password.
          </p>
          <div className="row">
            {/* Steam sends you back here; with Steam linked, the next prompt (step 2) shows. */}
            <button type="button" className="button" disabled={pending} onClick={() => startSteam('link')}>
              Connect Steam
            </button>
            <button type="button" className="button button-secondary" disabled={pending} onClick={() => void finish()}>
              Not now
            </button>
          </div>
          <p className="muted field-hint">You can connect Steam any time from the Account page.</p>
        </>
      ) : (
        <>
          <h2 id="onboarding-title">Import your library and rank your games?</h2>
          <p>
            Pick games from your Steam library, then sort each one into liked, okay or disliked and settle the details
            with a few quick head-to-head comparisons.
          </p>
          <div className="row">
            <button
              type="button"
              className="button"
              disabled={pending}
              onClick={() => void finish(() => navigate('/rankings/setup'))}
            >
              Import library
            </button>
            <button type="button" className="button button-secondary" disabled={pending} onClick={() => void finish()}>
              Not now
            </button>
          </div>
          <p className="muted field-hint">You can start this later from the Rankings page.</p>
        </>
      )}
      {error && (
        <p className="form-error inline-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
